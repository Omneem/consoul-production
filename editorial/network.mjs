export async function boundedFetch(url,options={},ms=15000){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),ms);
 try{return await fetch(url,{...options,signal:controller.signal})}finally{clearTimeout(timer)}
}
