"use strict";
const crypto=require("crypto");
const https=require("https");
const STATUSES=["New","Delivered","Picked up","Cancelled"];
const ALLOWED=["https://rackrolloff.com","https://www.rackrolloff.com"];
function clean(v){return String(v||"").trim().replace(/^["']+|["']+$/g,"").trim();}
function passwordOk(g,e){if(!g||!e)return false;const a=crypto.createHash("sha256").update(String(g)).digest();const b=crypto.createHash("sha256").update(String(e)).digest();return crypto.timingSafeEqual(a,b);}
function requestJson(url,method,headers,body){return new Promise((resolve,reject)=>{const u=new URL(url);const data=body?JSON.stringify(body):null;const req=https.request({hostname:u.hostname,path:u.pathname+u.search,method:method,headers:Object.assign({},headers,data?{"Content-Length":Buffer.byteLength(data)}:{})},res=>{let t="";res.on("data",c=>t+=c);res.on("end",()=>{let j=null;try{j=JSON.parse(t);}catch(e){}resolve({status:res.statusCode,json:j,text:t});});});req.on("error",reject);req.setTimeout(15000,()=>req.destroy(new Error("upstream timeout")));if(data)req.write(data);req.end();});}
async function handleAdmin(payload,env,given){
try{
const adminPw=clean(env.ADMIN_PASSWORD);const supaUrl=clean(env.SUPABASE_URL).replace(/\/$/,"");const key=clean(env.SUPABASE_SERVICE_KEY).replace(/\s+/g,"");
if(!adminPw||!supaUrl||!key)return{statusCode:500,body:{error:"admin is not configured"}};
if(!passwordOk(given,adminPw))return{statusCode:401,body:{error:"unauthorized"}};
const hdrs={"apikey":key,"Content-Type":"application/json","Accept":"application/json"};
if(!key.startsWith("sb_"))hdrs["Authorization"]="Bearer "+key;
const base=supaUrl+"/rest/v1/bookings";
const action=(payload&&payload.action)||"list";
if(action==="list"){
const r=await requestJson(base+"?select=*&order=created_at.desc&limit=500","GET",hdrs,null);
if(r.status<200||r.status>=300||!Array.isArray(r.json))return{statusCode:502,body:{error:"Could not load orders (upstream "+r.status+"): "+String(r.text||"").slice(0,160)}};
return{statusCode:200,body:{orders:r.json}};
}
if(action==="updateStatus"){
const id=String((payload&&payload.id)||"");const status=String((payload&&payload.status)||"");
if(!/^[0-9a-fA-F-]{36}$/.test(id))return{statusCode:422,body:{error:"invalid id"}};
if(!STATUSES.includes(status))return{statusCode:422,body:{error:"invalid status"}};
const r=await requestJson(base+"?id=eq."+encodeURIComponent(id),"PATCH",Object.assign({"Prefer":"return=representation"},hdrs),{status:status});
if(r.status<200||r.status>=300)return{statusCode:502,body:{error:"Could not update order (upstream "+r.status+"): "+String(r.text||"").slice(0,160)}};
return{statusCode:200,body:{ok:true,order:Array.isArray(r.json)?r.json[0]:r.json}};
}
return{statusCode:422,body:{error:"unknown action"}};
}catch(e){return{statusCode:502,body:{error:"admin upstream error: "+String(e&&e.message||e).slice(0,200)}};}
}
async function main(args){
try{
args=args||{};const hdrs=args.__ow_headers||{};const method=String(args.__ow_method||"post").toLowerCase();const origin=hdrs.origin||hdrs.Origin||"";
const cors={"Access-Control-Allow-Origin":ALLOWED.includes(origin)?origin:ALLOWED[1],"Access-Control-Allow-Headers":"Content-Type, x-admin-password","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
if(method==="options")return{statusCode:204,headers:cors,body:""};
if(method!=="post")return{statusCode:405,headers:cors,body:{error:"method not allowed"}};
let payload=args;
if(args.__ow_body){try{payload=JSON.parse(Buffer.from(args.__ow_body,"base64").toString("utf8"));}catch(e){try{payload=JSON.parse(args.__ow_body);}catch(e2){payload={};}}}
const given=hdrs["x-admin-password"]||hdrs["X-Admin-Password"]||"";
const out=await handleAdmin(payload,process.env,given);
return{statusCode:out.statusCode,headers:cors,body:out.body};
}catch(e){return{statusCode:500,headers:{"Content-Type":"application/json"},body:{error:"admin error: "+String(e&&e.message||e).slice(0,200)}};}
}
module.exports={main:main,handleAdmin:handleAdmin};
