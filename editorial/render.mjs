import {escape,compact} from "./core.mjs";
export const categories=["Запись на площадке и в студии","Сведение музыки и аудиобрендинг","Нейросети в музыке и речи","Игровой саунд-дизайн","Организация работы, фокус и мотивация"];
export const markers={lead:["<!-- CS-JOURNAL-LEAD -->","<!-- /CS-JOURNAL-LEAD -->"],body:["<!-- CS-JOURNAL-BODY -->","<!-- /CS-JOURNAL-BODY -->"]};
export const validId=id=>/^[a-z0-9][a-z0-9-]{0,31}$/.test(String(id));
export const validImage=p=>/^journal-media\/[a-z0-9-]+\/[a-f0-9]{20}\.jpg$/.test(String(p));
export const order=items=>items.slice().sort((a,b)=>(b.updated||0)-(a.updated||0));
export function validate(items){
 if(!Array.isArray(items)||items.length>2000)throw Error("Неверный каталог");
 const seen=new Set();
 for(const a of items){
  if(!validId(a.id)||seen.has(a.id)||!categories[a.category-1]||typeof a.title!=="string"||a.title.length>240||typeof a.body!=="string"||a.body.length>40000||!Array.isArray(a.images)||a.images.length>4||a.images.some(i=>!validImage(i.path)||typeof i.caption!=="string"))throw Error("Неверный материал в каталоге");
  seen.add(a.id);
 }
 return items;
}
export function fragments(items){
 validate(items);
 const list=order(items);
 const lead=list.slice(0,3).map(a=>'<a href="#'+a.id+'">'+escape(a.title)+'</a>').join("");
 const body=categories.map((c,i)=>'<section class="topic" aria-labelledby="rubric-'+(i+1)+'"><h3 id="rubric-'+(i+1)+'">'+escape(c)+'</h3><div class="stories">'+list.filter(a=>a.category===i+1).map(a=>'<details id="'+a.id+'"><summary>'+escape(a.title)+'</summary>'+a.images.map(x=>'<figure class="journal-image"><img src="'+x.path+'" alt="'+escape(x.caption||a.title)+'" loading="lazy" decoding="async">'+(x.caption?'<figcaption>'+escape(x.caption)+'</figcaption>':'')+'</figure>').join("")+a.body.split(/\n\s*\n/).filter(Boolean).map(p=>'<p>'+escape(p).replace(/\n/g,'<br>')+'</p>').join("")+'<a class="permalink" href="#'+a.id+'">Ссылка на статью</a></details>').join("")+'</div></section>').join("\n");
 return {lead,body};
}
export function render(html,items){
 const parts=fragments(items);
 for(const k of ["lead","body"]){
  const [start,end]=markers[k],a=html.indexOf(start),b=html.indexOf(end);
  if(a<0||b<a||html.indexOf(start,a+start.length)>=0||html.indexOf(end,b+end.length)>=0)throw Error("Метки журнала отсутствуют или дублируются");
  html=html.slice(0,a+start.length)+"\n"+parts[k]+"\n"+html.slice(b);
 }
 return html;
}
