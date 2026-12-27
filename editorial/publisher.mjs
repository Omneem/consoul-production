import {boundedFetch} from "./network.mjs";
import {validate,render,validImage} from "./render.mjs";
const root="https://api.github.com/repos/Omneem/consoul-production";
const ref="heads/main";
const enc=new TextEncoder(),dec=new TextDecoder();
export function b64(bytes){let s="";for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
const decode=s=>dec.decode(Uint8Array.from(atob(s.replace(/\s/g,"")),x=>x.charCodeAt(0)));
export function git(env){
 if(!env.JOURNAL_GITHUB_TOKEN)throw Error("Не подключён токен публикации GitHub");
 const headers={Authorization:"Bearer "+env.JOURNAL_GITHUB_TOKEN,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"ConSoul-Editorial","Content-Type":"application/json"};
 return async(path,method="GET",data)=>{
  const r=await boundedFetch(root+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:"error"},15000);
  if(!r.ok)throw Error("GitHub HTTP "+r.status);
  return r.json();
 };
}
async function file(api,path,sha){const f=await api("/contents/"+path+"?ref="+sha);if(f.encoding!=="base64")throw Error("Неизвестный формат файла");return decode(f.content)}
export async function readCatalog(env){
 const api=git(env),refdata=await api("/git/ref/"+ref);
 return validate(JSON.parse(await file(api,"editorial/articles.json",refdata.object.sha)));
}
async function uploadPhoto(api,env,article,photo){
 if(photo.path){if(!validImage(photo.path))throw Error("Некорректный путь изображения");return {image:{path:photo.path,caption:photo.caption||""}}}
 if(!photo.file_id||!/^([a-f0-9]{20})$/.test(photo.id))throw Error("Некорректное фото");
 const token=String(env.TELEGRAM_BOT_TOKEN).trim();
 const r=await boundedFetch("https://api.telegram.org/bot"+token+"/getFile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({file_id:photo.file_id}),redirect:"error"},12000);
 const j=await r.json();
 const fp=j.result?.file_path;
 if(!r.ok||!j.ok||!fp||!/^photos\/[A-Za-z0-9_.-]+$/.test(fp)||j.result.file_size>3*1024*1024)throw Error("Не удалось получить фото Telegram или размер больше 3 МБ");
 const res=await boundedFetch("https://api.telegram.org/file/bot"+token+"/"+fp,{redirect:"error"},15000);
 if(!res.ok||Number(res.headers.get("content-length")||0)>3*1024*1024)throw Error("Не удалось скачать фото");
 const bytes=new Uint8Array(await res.arrayBuffer());
 if(bytes.length>3*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw Error("Принимаются фотографии JPEG до 3 МБ");
 const blob=await api("/git/blobs","POST",{content:b64(bytes),encoding:"base64"});
 const path="journal-media/"+article+"/"+photo.id+".jpg";
 return {image:{path,caption:photo.caption||""},entry:{path,mode:"100644",type:"blob",sha:blob.sha}};
}
export async function publish(env,d,revision){
 const api=git(env);
 const pointer=await api("/git/ref/"+ref),head=pointer.object.sha;
 const parent=await api("/git/commits/"+head);
 const [html,raw]=await Promise.all([file(api,"index.html",head),file(api,"editorial/articles.json",head)]);
 const list=validate(JSON.parse(raw)),current=list.find(a=>a.id===d.articleId);
 if(current?.revision===revision)return {already:true};
 if((current?.revision??null)!==(d.baseRevision??null))throw Error("Статья уже изменена. Открой опубликованный материал заново, чтобы не затереть правки.");
 const images=[],entries=[];
 for(const image of d.images){const uploaded=await uploadPhoto(api,env,d.articleId,image);images.push(uploaded.image);if(uploaded.entry)entries.push(uploaded.entry)}
 const article={id:d.articleId,category:d.category,title:d.title,body:d.body,images,updated:Date.now(),revision};
 const next=[article,...list.filter(a=>a.id!==article.id)];
 entries.push({path:"editorial/articles.json",mode:"100644",type:"blob",content:JSON.stringify(next,null,2)+"\n"});
 entries.push({path:"index.html",mode:"100644",type:"blob",content:render(html,next)});
 const tree=await api("/git/trees","POST",{base_tree:parent.tree.sha,tree:entries});
 const commit=await api("/git/commits","POST",{message:"Journal: "+d.articleId,tree:tree.sha,parents:[head]});
 await api("/git/refs/"+ref,"PATCH",{sha:commit.sha,force:false});
 return {sha:commit.sha};
}
