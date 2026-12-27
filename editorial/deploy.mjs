// Run only in a trusted GitHub Actions job or locally with the required environment variables.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
const name="consoul-editorial", dbName="consoul-editorial";
const target="https://consoul-editorial.oxytaid.workers.dev/telegram";
const env=process.env;
const secretNames=["CLOUDFLARE_API_TOKEN","TELEGRAM_BOT_TOKEN","JOURNAL_GITHUB_TOKEN","EDITOR_IDS"];
for(const k of secretNames)if(!env[k]?.trim())throw Error("Missing secret: "+k);
if(!/^\d+(?:\s*,\s*\d+)*$/.test(env.EDITOR_IDS))throw Error("EDITOR_IDS requires numeric Telegram user ID(s)");
const token=env.TELEGRAM_BOT_TOKEN.trim();
const webhook=createHash("sha256").update("consoul-editorial-webhook:"+token).digest("hex");
async function tg(method,data={}){
 let r,j;
 try{r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data),redirect:"error",signal:AbortSignal.timeout(15000)});j=await r.json()}catch{throw Error("Telegram network error during "+method)}
 if(!r.ok||!j.ok)throw Error("Telegram "+method+" HTTP "+r.status);
 return j.result;
}
const bot=await tg("getMe");
if(bot.username?.toLowerCase()!=="consouleditbot")throw Error("Wrong Telegram bot. Expected @ConSoulEditBot. Nothing deployed.");
const info=await tg("getWebhookInfo");
if(info.url&&info.url!==target)throw Error("Bot already has a different webhook. No changes made.");
const gh=await fetch("https://api.github.com/repos/Omneem/consoul-production/contents/editorial/articles.json",{headers:{Authorization:"Bearer "+env.JOURNAL_GITHUB_TOKEN,Accept:"application/vnd.github+json","User-Agent":"ConSoul-Editorial"},signal:AbortSignal.timeout(15000)});
if(!gh.ok)throw Error("GitHub token does not have access to this repository: HTTP "+gh.status);
const dir=resolve("editorial"),config=join(dir,"wrangler.generated.json");
const tmp=mkdtempSync(join(tmpdir(),"cs-editorial-"));
const cli=(args,capture=false)=>{try{return execFileSync("npx",["--yes","wrangler@4",...args],{cwd:dir,encoding:"utf8",env:{...env,CI:"true",WRANGLER_SEND_METRICS:"false"},stdio:capture?["ignore","pipe","pipe"]:["ignore","inherit","inherit"]})}catch{throw Error("Wrangler command failed: "+args.slice(0,2).join(" "))}};
try{
 const base={name,main:"worker.mjs",compatibility_date:"2026-12-01",workers_dev:true,keep_vars:true};
 writeFileSync(config,JSON.stringify(base));
 const find=()=>JSON.parse(cli(["d1","list","--json","--config",config],true)).find(x=>x.name===dbName);
 let db=find();
 if(!db){cli(["d1","create",dbName,"--config",config]);db=find()}
 if(!db?.uuid)throw Error("D1 database not found after creation");
 writeFileSync(config,JSON.stringify({...base,d1_databases:[{binding:"EDITORIAL_DB",database_name:dbName,database_id:db.uuid}]}));
 cli(["d1","execute","EDITORIAL_DB","--remote","--file","schema.sql","--config",config]);
 cli(["deploy","--config",config]);
 const secretPath=join(tmp,"secrets.json");
 writeFileSync(secretPath,JSON.stringify({TELEGRAM_BOT_TOKEN:token,JOURNAL_GITHUB_TOKEN:env.JOURNAL_GITHUB_TOKEN,EDITOR_IDS:env.EDITOR_IDS,TELEGRAM_WEBHOOK_SECRET:webhook}),{mode:0o600});
 // Wrangler reads and uploads the encrypted secret bindings; never echo the file.
 cli(["secret","bulk",secretPath,"--config",config],true);
 let healthy=false;
 for(let i=0;i<6&&!healthy;i++){try{const h=await fetch(target.replace(/\/telegram$/,"/health"),{signal:AbortSignal.timeout(10000)});healthy=h.ok&&(await h.text()).trim()==="ConSoul Editorial 1.0"}catch{}if(!healthy)await new Promise(r=>setTimeout(r,5000))}
 if(!healthy)throw Error("Worker health check failed; webhook unchanged");
 const latest=await tg("getWebhookInfo");
 if(latest.url&&latest.url!==target)throw Error("A different webhook appeared; will not replace it");
 await tg("setWebhook",{url:target,secret_token:webhook,max_connections:1,allowed_updates:["message","callback_query"],drop_pending_updates:false});
 const check=await tg("getWebhookInfo");
 if(check.url!==target)throw Error("Webhook was not confirmed");
 console.log("Ready: @ConSoulEditBot | webhook confirmed");
}finally{rmSync(tmp,{force:true,recursive:true});rmSync(config,{force:true})}
