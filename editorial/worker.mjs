import {allowed,edition,compact,digest} from "./core.mjs";
import {boundedFetch} from "./network.mjs";
import {categories,validId} from "./render.mjs";
import {readCatalog,publish} from "./publisher.mjs";

const MENU={keyboard:[[{text:"✍️ Новая статья"},{text:"✅ Завершить ввод"}],[{text:"📂 Все черновики"},{text:"📗 Все опубликованные"}],[{text:"🖼 Медиатека"},{text:"🧠 Шеф-редактор"}],[{text:"ℹ️ Помощь"}]],resize_keyboard:true};
const kb=rows=>({inline_keyboard:rows}),btn=(text,callback_data)=>({text,callback_data});
const ok=()=>new Response("OK");
const get=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const run=(db,sql,...args)=>db.prepare(sql).bind(...args).run();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const url=id=>"https://consoulstudio.devs.surf/#"+id;
const publicUrl=url;
const limit=40000;
const intro="Первая строка — заголовок, дальше — статья. Можно прислать несколькими сообщениями. Фото отправляй обычной фотографией, до 4 на статью. Заверши ввод, чтобы открыть предпросмотр.";
const revision=d=>digest(JSON.stringify([d.articleId,d.category,d.title,d.body,d.images,d.baseRevision]));
const same=async(a,b)=>{const [x,y]=await Promise.all([digest(a),digest(b)]);let n=0;for(let i=0;i<x.length;i++)n|=x.charCodeAt(i)^y.charCodeAt(i);return n===0};
function ready(d){return !!d&&!!categories[d.category-1]&&d.title.trim().length>0&&Array.from(d.title).length<=120&&d.body.trim().length>=40&&d.body.length<=limit&&d.images.length<=4}
export default {async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==="/health"&&request.method==="GET")return new Response("ConSoul Editorial 1.0");
 if(path!=="/telegram"||request.method!=="POST")return new Response("Not found",{status:404});
 if(!env.TELEGRAM_WEBHOOK_SECRET||request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET)return new Response("Forbidden",{status:403});
 if(Number(request.headers.get("Content-Length")||0)>65536)return new Response("Too large",{status:413});
 const raw=await request.text();if(raw.length>65536)return new Response("Too large",{status:413});
 let u;try{u=JSON.parse(raw)}catch{return new Response("Bad JSON",{status:400})}
 const c=u.callback_query,m=u.message??c?.message,who=String((u.message?.from??c?.from)?.id??"");
 if(m?.chat?.type!=="private"||!/^\d+$/.test(who))return ok();
 const db=env.EDITORIAL_DB;
 async function call(method,data){
  if(!env.TELEGRAM_BOT_TOKEN)return {kind:"rejected"};
  try{const r=await boundedFetch("https://api.telegram.org/bot"+String(env.TELEGRAM_BOT_TOKEN).trim()+"/"+method,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),redirect:"manual"},10000);
   const j=await r.json();return r.ok&&j.ok?{kind:"success",data:j.result}:{kind:r.status<500?"rejected":"unknown"};
  }catch{return {kind:"unknown"}}
 }
 const reply=(text,reply_markup=MENU)=>call("sendMessage",{chat_id:m.chat.id,text,reply_markup,link_preview_options:{is_disabled:true}});
 try{
  const owner=await get(db,"SELECT owner FROM cs_owner WHERE slot=1");
  if(!owner&&!env.EDITOR_IDS){
   const secret=m.text?.startsWith("/claim ")?m.text.slice(7).trim():"";
   if(env.EDITOR_SETUP_CODE?.length>=16&&secret&&secret.length<=256&&await same(secret,env.EDITOR_SETUP_CODE)){
    const lock=await run(db,"INSERT OR IGNORE INTO cs_owner(slot,owner) VALUES(1,?)",who);
    if(lock.meta.changes){await call("deleteMessage",{chat_id:m.chat.id,message_id:m.message_id});await reply("Редакция привязана к твоему аккаунту.",MENU)}
   }else if(m.text==="/start")await reply("Для первого входа нужен код владельца. Отправь /claim и код настройки.",{remove_keyboard:true});
   return ok();
  }
  if(!(env.EDITOR_IDS?allowed(env.EDITOR_IDS,who):owner?.owner===who))return ok();
  if(c)await call("answerCallbackQuery",{callback_query_id:c.id});
  const state=()=>get(db,"SELECT draft_id,mode FROM cs_session WHERE owner=?",who);
  async function load(id){const r=validId(id)&&await get(db,"SELECT data FROM cs_drafts WHERE id=? AND owner=?",id,who);return r?JSON.parse(r.data):null}
  async function active(){const s=await state();return s?.draft_id?load(s.draft_id):null}
  const mode=(id,value)=>run(db,"INSERT INTO cs_session VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET draft_id=excluded.draft_id,mode=excluded.mode",who,id,value);
  const save=d=>run(db,"INSERT INTO cs_drafts(id,owner,data,updated) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated WHERE cs_drafts.owner=excluded.owner",d.id,who,JSON.stringify(d),Date.now());
  function cats(id){return kb(categories.map((name,i)=>[btn(name,"cat:"+id+":"+(i+1))]))}
  async function controls(d){
   if(!d)return reply("Открой черновик или создай статью.");
   const rows=[[btn("👀 Сайт","vs:"+d.id+":0"),btn("👀 Telegram","vt:"+d.id),btn("👀 Instagram","vi:"+d.id)],
    [btn("🧠 Шеф-редактор","fix:"+d.id)],[btn("🖼 Фотографии ("+d.images.length+")","med:"+d.id)],
    [btn("📂 Черновики","ls:d:0")]];
   if(ready(d))rows.unshift([btn("🌐 Опубликовать на сайте","ask:"+d.id+":"+await revision(d))]);
   await reply("Редакция · "+(d.title||"Без названия")+"\n\nРубрика: "+(categories[d.category-1]||"не выбрана")+"\nТекст: "+d.body.length+" знаков\nФото: "+d.images.length+" / 4\n"+(ready(d)?"Готово к предпросмотру и публикации.":"Нужны рубрика, заголовок (до 120 знаков) и текст (от 40 знаков)."),kb(rows));
  }
  async function list(kind,offset=0){
   if(!["d","p"].includes(kind)||!Number.isSafeInteger(offset)||offset<0||offset>10000)return;
   const items=kind==="d"?(await all(db,"SELECT data FROM cs_drafts WHERE owner=? ORDER BY updated DESC LIMIT 11 OFFSET ?",who,offset)).map(r=>JSON.parse(r.data)):(await readCatalog(env)).sort((a,b)=>b.updated-a.updated).slice(offset,offset+11);
   const rows=items.slice(0,10).map(d=>[btn(compact(d.title||"Без названия",45),(kind==="d"?"open:":"edit:")+d.id)]);
   const nav=[];if(offset)nav.push(btn("←","ls:"+kind+":"+Math.max(0,offset-10)));if(items.length>10)nav.push(btn("→","ls:"+kind+":"+(offset+10)));if(nav.length)rows.push(nav);
   return reply(kind==="d"?"Все черновики":"Все опубликованные · выбери статью для редактирования",rows.length?kb(rows):MENU);
  }
  async function images(d){
   const rows=d.images.map((p,i)=>[btn("🖼 "+compact(p.caption||"Фото "+(i+1),34),"photo:"+d.id+":"+i),btn("Удалить","rmphoto:"+d.id+":"+i)]);
   rows.push([btn("➕ Добавить фото","addphoto:"+d.id)],[btn("К статье","open:"+d.id)]);
   return reply("Медиатека статьи · "+d.images.length+" / 4. Новые фото появятся на сайте после публикации.",kb(rows));
  }
  if(c){
   const [action,id,arg]=String(c.data||"").split(":");
   if(action==="ls"){await list(id,Number(arg));return ok()}
   if(!validId(id))return ok();
   if(action==="edit"){
    const a=(await readCatalog(env)).find(x=>x.id===id);if(!a)return (await reply("Статья не найдена."),ok());
    const existing=(await all(db,"SELECT data FROM cs_drafts WHERE owner=?",who)).map(x=>JSON.parse(x.data)).find(x=>x.articleId===a.id);
    const d=existing||{id:await digest("edit:"+a.id+":"+a.revision+":"+who),articleId:a.id,category:a.category,title:a.title,body:a.body,images:a.images,baseRevision:a.revision,seen:[]};
    await save(d);await mode(d.id,"idle");await controls(d);return ok();
   }
   const d=await load(id);if(!d)return ok();
   if(action==="cat"){
    const i=Number(arg);if(!categories[i-1]||!Number.isInteger(i))return ok();
    d.category=i;await save(d);await mode(id,d.title?"idle":"append");if(d.title)await controls(d);else await reply(intro);return ok();
   }
   if(action==="open"){await mode(id,"idle");await controls(d);return ok()}
   if(action==="fix"){
    await reply("Шеф-редактор · Выбери, что исправить. Изменения остаются черновиком до публикации.",kb([[btn("Заголовок","settitle:"+id),btn("Текст целиком","setbody:"+id)],[btn("Рубрика","setcat:"+id),btn("Изображения","med:"+id)],[btn("Дополнить текст","append:"+id)],[btn("Удалить черновик","discard:"+id)],[btn("К статье","open:"+id)]]));return ok();
   }
   if(action==="setcat"){await reply("Выбери рубрику",cats(id));return ok()}
   if(["settitle","setbody","append","addphoto"].includes(action)){await mode(id,action==="settitle"?"title":action==="setbody"?"replace":action==="append"?"append":"photo");await reply(action==="settitle"?"Пришли новый заголовок одним сообщением.":action==="setbody"?"Пришли новый текст одним или несколькими сообщениями. Первое сообщение заменит весь текст; остальные добавятся.":"Присылай "+(action==="addphoto"?"фотографии.":"фрагменты текста.")+" Когда закончишь, нажми «Завершить ввод».");return ok()}
   if(action==="med"){await mode(id,"idle");await images(d);return ok()}
   if(action==="photo"){const p=d.images[Number(arg)];if(p)await call("sendPhoto",{chat_id:m.chat.id,photo:p.file_id||publicUrl(d.articleId).split("#")[0]+p.path,caption:compact(p.caption||"Фото",900)});return ok()}
   if(action==="rmphoto"){const i=Number(arg);if(Number.isInteger(i)&&i>=0&&i<d.images.length){d.images.splice(i,1);await save(d)}await images(d);return ok()}
   if(action==="discard"){await reply("Удалить этот черновик? Опубликованная версия не изменится.",kb([[btn("Да, удалить","drop:"+id)],[btn("Отмена","open:"+id)]]));return ok()}
   if(action==="drop"){await run(db,"DELETE FROM cs_drafts WHERE id=? AND owner=?",id,who);await mode(id,"idle");await reply("Черновик удалён.");return ok()}
   if(["vs","vt","vi"].includes(action)){
    if(!d.body)return (await reply("Добавь текст статьи."),ok());
    if(action==="vs"){
     const letters=Array.from(d.body),page=Number(arg||0),max=Math.max(1,Math.ceil(letters.length/3200));
     if(!Number.isInteger(page)||page<0||page>=max)return ok();
     const nav=[];if(page)nav.push(btn("←","vs:"+id+":"+(page-1)));if(page+1<max)nav.push(btn("→","vs:"+id+":"+(page+1)));
     const rows=nav.length?[nav]:[];rows.push([btn("К статье","open:"+id)]);
     await reply("Сайт · "+d.title+"\n"+categories[d.category-1]+" · "+(page+1)+"/"+max+"\n\n"+letters.slice(page*3200,(page+1)*3200).join(""),kb(rows));
    }else await reply((action==="vt"?"Черновик Telegram":"Черновик Instagram")+"\n\n"+d.title+"\n\n"+compact(d.body,action==="vt"?750:1200)+"\n\nЧитать: "+publicUrl(d.articleId),kb([[btn("К статье","open:"+id)]]));
    return ok();
   }
   if(action==="ask"){if(!ready(d)||arg!==await revision(d))return(await controls(d),ok());await reply("Опубликовать «"+d.title+"» в рубрике «"+categories[d.category-1]+"»?\nФото: "+d.images.length+".",kb([[btn("✅ Подтвердить публикацию","pub:"+id+":"+arg)],[btn("Отмена","open:"+id)]]));return ok()}
   if(action==="pub"){
    if(!ready(d)||arg!==await revision(d))return(await reply("Черновик изменился. Открой предпросмотр ещё раз."),ok());
    await reply("Публикую статью и изображения…");
    try{
     const result=await publish(env,d,arg);
     await run(db,"DELETE FROM cs_drafts WHERE id=? AND owner=?",id,who);
     await mode(id,"idle");
     // Pages deploys asynchronously; retain the share link without asserting that the build has finished.
     await reply("Статья сохранена в GitHub"+(result.already?" (ранее)":"")+". GitHub Pages опубликует её после сборки.\n"+publicUrl(d.articleId),kb([[{text:"Открыть статью",url:publicUrl(d.articleId)}],[{text:"Поделиться ссылкой",url:"https://t.me/share/url?url="+encodeURIComponent(publicUrl(d.articleId))+"&text="+encodeURIComponent(d.title)}]]));
    }catch(e){const safe=String(e.message||"");await reply("Публикация не подтверждена. Черновик сохранён. "+(/^(GitHub HTTP \d+|Статья уже изменена|Метки журнала|Не подключён|Принимаются фото|Не удалось получить фото|Не удалось скачать фото)/.test(safe)?safe:"Ошибка сети или настройки. Проверь токены и повтори."),kb([[btn("К статье","open:"+id)]]))}
    return ok();
   }
   return ok();
  }
  if(!Number.isSafeInteger(m.message_id))return ok();
  const t=m.text?.trim();
  if(t==="/start"||t==="/help"||t==="ℹ️ Помощь"){await reply("Редакция | ConSoul Production\n\n"+intro);return ok()}
  if(t==="/new"||t==="✍️ Новая статья"){
   const id=await digest("article:"+who+":"+m.message_id);
   const d=await load(id)||{id,articleId:id,category:0,title:"",body:"",images:[],baseRevision:null,seen:[]};
   await save(d);await mode(id,"append");await reply("Выбери рубрику",cats(id));return ok();
  }
  if(t==="/list"||t==="📂 Все черновики"){await list("d");return ok()}
  if(t==="📗 Все опубликованные"){await list("p");return ok()}
  if(t==="🧠 Шеф-редактор"){const d=await active();if(d)await reply("Выбери, что исправить",kb([[btn("Открыть редактор","fix:"+d.id)],[btn("Черновики","ls:d:0")],[btn("Опубликованные","ls:p:0")]]));else await reply("Выбери статью",kb([[btn("Черновики","ls:d:0")],[btn("Опубликованные","ls:p:0")]]));return ok()}
  const d=await active(),s=await state();
  if(t==="🖼 Медиатека"){if(d)await images(d);else await list("d");return ok()}
  if(t==="/cancel"){if(d)await mode(d.id,"idle");await reply("Ввод остановлен. Черновик сохранён.");return ok()}
  if(t==="/preview"||t==="✅ Завершить ввод"){if(d)await mode(d.id,"idle");await controls(d);return ok()}
  if(!d){await reply("Сначала открой или создай черновик.");return ok()}
  if(d.seen.includes(m.message_id))return ok();
  if(Array.isArray(m.photo)&&m.photo.length){
   if(d.images.length>=4){await reply("Лимит 4 фотографии. Удали лишние в медиатеке.");return ok()}
   const pic=m.photo.filter(p=>!p.file_size||p.file_size<=3*1024*1024).at(-1);
   if(!pic){await reply("Фото слишком большое. Пришли обычной фотографией до 3 МБ.");return ok()}
   d.images.push({id:await digest("photo:"+who+":"+m.message_id),file_id:pic.file_id,caption:String(m.caption||"").slice(0,900)});d.seen.push(m.message_id);await save(d);
   await reply("Фото добавлено. Всего "+d.images.length+" из 4. Можно отправить ещё или завершить ввод.");return ok();
  }
  if(!t||t.startsWith("/"))return (await reply("Принимаю текст и фотографии. Для команд используй меню."),ok());
  if(s.mode==="title"){if(Array.from(t).length>120||t.includes("\n"))return(await reply("Заголовок должен быть одной строкой до 120 знаков."),ok());d.title=t}
  else if(s.mode==="replace"){if(t.length>limit)return(await reply("Лимит статьи 40 000 знаков."),ok());d.body=t}
  else if(s.mode==="append"){
   if(!d.title){const newline=t.indexOf("\n");d.title=(newline<0?t:t.slice(0,newline)).replace(/^#+\s*/,"").trim();d.body=newline<0?"":t.slice(newline+1).trim();if(Array.from(d.title).length>120)return(await reply("Первая строка должна содержать заголовок до 120 знаков."),ok())}
   else {if(d.body.length+t.length+2>limit)return(await reply("Лимит статьи 40 000 знаков."),ok());d.body+=(d.body?"\n\n":"")+t}
  }else return(await reply("Чтобы изменить текст, открой «Шеф-редактор» или «Дополнить текст»."),ok());
  d.seen.push(m.message_id);await save(d);
  if(s.mode==="title")await mode(d.id,"idle");else if(s.mode==="replace")await mode(d.id,"append");
  await reply("Сохранено. Можно продолжить или завершить ввод.");
  return ok();
 }catch{if(/^\d+$/.test(who))await reply("Не удалось выполнить запрос. Проверь подключение редакции. Черновик можно открыть повторно.");return ok()}
}};