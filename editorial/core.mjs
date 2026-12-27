export const compact = (s,n) => {
 const a=Array.from(s.trim().replace(/\s+/g," "));
 if(a.length<=n) return a.join("");
 const head=a.slice(0,n-1).join("");
 const split=head.lastIndexOf(" ");
 return (split>n*.65?head.slice(0,split):head)+"…";
};
export const escape = s => String(s).replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
export function edition(parts) {
 const raw=parts.join("\n\n").trim();
 const br=raw.indexOf("\n");
 if(br<1) return null;
 const title=raw.slice(0,br).replace(/^#+\s*/,"").trim(), body=raw.slice(br+1).trim();
 if(!title||Array.from(title).length>120||body.length<40||body.length>40000) return null;
 return {title,body,summary:compact(body,480),card:compact(body,150)};
}
export const isId = s => /^[a-f0-9]{20}$/.test(s);
export const allowed = (list,id) => /^\d+$/.test(String(id))&&String(list??"").split(",").some(x=>x.trim()===String(id));
export function origin(value) {
 const u=new URL(value);
 if(u.protocol!=="https:"||u.pathname!=="/"||u.search||u.hash||u.username||u.password) throw Error("Set SITE_ORIGIN to your HTTPS origin");
 return u.origin;
}
export const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).slice(0,10).map(i=>i.toString(16).padStart(2,"0")).join("");
