// Rack Roll Off — admin orders API (DigitalOcean Functions, Node.js).
// Route: POST /api/admin/orders
// Body: {action:"list"} | {action:"updateStatus", id, status}
// Auth: header  x-admin-password  compared server-side against the
// ADMIN_PASSWORD secret env var (constant-time compare of SHA-256 hashes).
// No password exists in frontend code; admin.html only sends what the
// admin typed. Data access uses the Supabase service-role key server-side.
// Env: ADMIN_PASSWORD (SECRET), SUPABASE_URL, SUPABASE_SERVICE_KEY (SECRET)
"use strict";
const crypto=require("crypto");
const STATUSES=["New","Delivered","Picked up","Cancelled"];
const ALLOWED_ORIGINS=["https://rackrolloff.com","https://www.rackrolloff.com"];
let fetchImpl=null; // tests inject a mock

function passwordOk(given, expected){
  if(!given||!expected)return false;
  const a=crypto.createHash("sha256").update(String(given)).digest();
  const b=crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a,b);
}
function headers(env){
  const h={"apikey":env.SUPABASE_SERVICE_KEY,"Content-Type":"application/json"};
  // Legacy service_role JWTs need Bearer; new sb_secret_ keys use apikey only.
  if(!String(env.SUPABASE_SERVICE_KEY).startsWith("sb_"))
    h["Authorization"]="Bearer "+env.SUPABASE_SERVICE_KEY;
  return h;
}
function base(env){return env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/bookings";}
async function handleAdmin(payload, env, givenPassword){
  if(!env.ADMIN_PASSWORD||!env.SUPABASE_URL||!env.SUPABASE_SERVICE_KEY)
    return{statusCode:500,body:{error:"admin is not configured"}};
  if(!passwordOk(givenPassword,env.ADMIN_PASSWORD))
    return{statusCode:401,body:{error:"unauthorized"}};
  const doFetch=fetchImpl||fetch;
  const action=payload&&payload.action;
  if(action==="list"){
    const res=await doFetch(base(env)+"?select=*&order=created_at.desc&limit=500",
      {headers:headers(env)});
    if(!res.ok)return{statusCode:502,body:{error:"could not load orders"}};
    return{statusCode:200,body:{ok:true,orders:await res.json()}};
  }
  if(action==="updateStatus"){
    const id=String(payload.id||"");
    if(!/^[0-9a-fA-F-]{36}$/.test(id))
      return{statusCode:422,body:{error:"invalid order id"}};
    if(!STATUSES.includes(payload.status))
      return{statusCode:422,body:{error:"invalid status",allowed:STATUSES}};
    const res=await doFetch(base(env)+"?id=eq."+encodeURIComponent(id),{
      method:"PATCH",
      headers:Object.assign(headers(env),{"Prefer":"return=representation"}),
      body:JSON.stringify({status:payload.status})});
    if(!res.ok)return{statusCode:502,body:{error:"could not update status"}};
    const rows=await res.json();
    if(!Array.isArray(rows)||!rows.length)
      return{statusCode:404,body:{error:"order not found"}};
    return{statusCode:200,body:{ok:true,order:rows[0]}};
  }
  return{statusCode:422,body:{error:"unknown action"}};
}
async function main(args){
  args=args||{};
  const hdrs=args.__ow_headers||{};
  const origin=hdrs.origin||hdrs.Origin||"";
  if(origin&&!ALLOWED_ORIGINS.includes(origin))
    return{statusCode:403,headers:{"Content-Type":"application/json"},body:{error:"origin not allowed"}};
  const method=(args.__ow_method||"post").toLowerCase();
  if(method!=="post")
    return{statusCode:405,headers:{"Content-Type":"application/json"},body:{error:"method not allowed"}};
  let payload=args;
  if(typeof args.__ow_body==="string"){try{payload=JSON.parse(args.__ow_body);}catch(e){
    return{statusCode:400,headers:{"Content-Type":"application/json"},body:{error:"invalid JSON"}};}}
  const given=hdrs["x-admin-password"]||hdrs["X-Admin-Password"]||"";
  const res=await handleAdmin(payload,process.env,given);
  return{statusCode:res.statusCode,headers:{"Content-Type":"application/json"},body:res.body};
}
module.exports={main,handleAdmin,passwordOk,STATUSES,_setFetch:f=>{fetchImpl=f;}};
