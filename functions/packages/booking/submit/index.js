// Rack Roll Off — booking endpoint (DigitalOcean Functions, Node.js).
// Route: POST /api/booking/submit
// Order of operations (admin-panel version):
//   1. Validate paid-booking payload.
//   2. Insert order into Supabase FIRST — order is saved even if email fails.
//   3. Send booking-detail email + customer confirmation via Turbify SMTP.
//      Email failure returns ok:true with emailWarning:true (order is safe
//      in the admin panel). Storage failure returns 502 so the client can
//      retry; a duplicate PayPal order ID is treated as already-saved.
// Secrets ONLY from env vars — never hardcode:
//   SUPABASE_URL          https://<project>.supabase.co
//   SUPABASE_SERVICE_KEY  (SECRET) Supabase service-role key
//   SMTP_USER / SMTP_APP_PASSWORD (SECRET) / BOOKING_TO_EMAIL / SMTP_HOST / SMTP_PORT
"use strict";
const SIZES = ["11 Yard", "20 Yard", "25 Yard", "40 Yard"];
const CITIES = ["Houston", "Pasadena", "Baytown", "Spring", "Katy", "Sugar Land",
  "Cypress", "Conroe", "The Woodlands", "Tomball"];
const REQUIRED = ["size", "waste", "rentalDays", "total", "street", "city", "zip",
  "contactName", "contactPhone", "email", "paymentStatus", "paypalOrderId"];
const ALLOWED_ORIGINS = ["https://rackrolloff.com", "https://www.rackrolloff.com"];

function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function money(n){return "$"+Number(n).toFixed(2);}

function validate(p){
  const errors=[];
  if(!p||typeof p!=="object")return["payload must be a JSON object"];
  for(const f of REQUIRED){if(p[f]===undefined||p[f]===null||String(p[f]).trim()==="")errors.push(f+" is required");}
  if(errors.length)return errors;
  if(!SIZES.includes(p.size))errors.push("size is invalid");
  if(!CITIES.includes(p.city))errors.push("city is not a service city");
  if(!/^\d{5}$/.test(String(p.zip)))errors.push("zip must be 5 digits");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(p.email)))errors.push("email is invalid");
  if(!(Number(p.total)>=0)||Number(p.total)>10000)errors.push("total is invalid");
  if(Number(p.total)===0&&p.paymentMethod!=="TEST $0")errors.push("zero total is test only");
  if(!(Number(p.rentalDays)>=7)||Number(p.rentalDays)>90)errors.push("rentalDays is invalid");
  if(p.paymentStatus!=="paid")errors.push("paymentStatus must be paid");
  if(!/^[A-Za-z0-9-]{6,64}$/.test(String(p.paypalOrderId)))errors.push("paypalOrderId is invalid");
  for(const f of["street","contactName","contactPhone","waste"]){if(String(p[f]).length>200)errors.push(f+" is too long");}
  return errors;
}
function detailRows(p){
  const rows=[["Size",p.size+(p.dimensions?" ("+p.dimensions+")":"")],["Waste type",p.waste],
  ["Rental days",p.rentalDays],["Total paid",money(p.total)],["Delivery date",p.deliveryDate||"—"],
  ["Address",p.street+(p.unit?", "+p.unit:"")],["City / ZIP",p.city+" "+p.zip],
  ["Placement",p.placement||"—"],["Contact",p.contactName+" · "+p.contactPhone],
  ["Customer email",p.email],["Payment",(p.paymentMethod||"PayPal")+" · Order "+p.paypalOrderId],
  ["PayPal payer",p.paypalPayer||"—"]];
  return rows.map(r=>"<tr><td><strong>"+esc(r[0])+"</strong></td><td>"+esc(r[1])+"</td></tr>").join("");
}
function toRow(p){
  return {size:p.size,dimensions:p.dimensions||null,waste:p.waste,
    rental_days:Number(p.rentalDays),total:Number(p.total),street:p.street,
    unit:p.unit||null,city:p.city,zip:String(p.zip),placement:p.placement||null,
    contact_name:p.contactName,contact_phone:p.contactPhone,email:p.email,
    delivery_date:p.deliveryDate||null,payment_status:p.paymentStatus,
    payment_method:p.paymentMethod||"PayPal",paypal_order_id:p.paypalOrderId,
    paypal_payer:p.paypalPayer||null,status:"New",email_sent:false};
}
let transportFactory=null, fetchImpl=null; // tests inject mocks
function makeTransport(env){
  if(transportFactory)return transportFactory(env);
  const nodemailer=require("nodemailer");
  return nodemailer.createTransport({
    host:env.SMTP_HOST||"smtp.bizmail.yahoo.com",
    port:Number(env.SMTP_PORT||465), secure:true,
    auth:{user:env.SMTP_USER, pass:env.SMTP_APP_PASSWORD}});
}
function supabaseHeaders(env){
  const h={"apikey":env.SUPABASE_SERVICE_KEY,"Content-Type":"application/json"};
  // Legacy service_role JWTs need Bearer; new sb_secret_ keys use apikey only.
  if(!String(env.SUPABASE_SERVICE_KEY).startsWith("sb_"))
    h["Authorization"]="Bearer "+env.SUPABASE_SERVICE_KEY;
  return h;
}
async function insertOrder(payload, env){
  const doFetch=fetchImpl||fetch;
  const res=await doFetch(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/bookings",{
    method:"POST",
    headers:Object.assign(supabaseHeaders(env),{"Prefer":"return=representation"}),
    body:JSON.stringify(toRow(payload))});
  if(res.status===409)return{duplicate:true}; // paypal_order_id unique: already saved
  if(!res.ok)throw new Error("supabase insert failed: "+res.status);
  const rows=await res.json();
  return{row:Array.isArray(rows)?rows[0]:rows};
}
async function markEmailSent(env, id){
  if(!id)return;
  const doFetch=fetchImpl||fetch;
  try{await doFetch(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/bookings?id=eq."+encodeURIComponent(id),{
    method:"PATCH",headers:supabaseHeaders(env),body:JSON.stringify({email_sent:true})});}
  catch(e){/* best effort only */}
}
async function handleBooking(payload, env){
  if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_KEY)
    return{statusCode:500,body:{error:"order storage is not configured"}};
  const errors=validate(payload);
  if(errors.length)return{statusCode:422,body:{error:"validation failed",details:errors}};
  // 1) Save the order FIRST.
  let saved;
  try{saved=await insertOrder(payload,env);}
  catch(e){return{statusCode:502,body:{error:"could not save booking"}};}
  // 2) Emails are best-effort now; failure must not lose the order.
  let emailWarning=false;
  if(!env.SMTP_USER||!env.SMTP_APP_PASSWORD){emailWarning=true;}
  else{
    const to=env.BOOKING_TO_EMAIL||"info@rackrolloff.com";
    const table="<table>"+detailRows(payload)+"</table>";
    const transport=makeTransport(env);
    try{
      await transport.sendMail({from:env.SMTP_USER,to,replyTo:payload.email,
        subject:"New paid booking — "+payload.size+", "+payload.city+" "+payload.zip,
        html:"<h2>New paid Rack Roll Off booking</h2>"+table+
          "<p>Full order is also saved in the admin panel.</p>"});
      await transport.sendMail({from:env.SMTP_USER,to:payload.email,
        subject:"Your Rack Roll Off booking is confirmed — "+payload.size,
        html:"<h2>Booking confirmed — payment received</h2><p>Thank you, "+esc(payload.contactName)+
          ". Your dumpster booking is confirmed.</p>"+table+"<p>For information, call 832-510-8005.</p>"});
      await markEmailSent(env,saved.row&&saved.row.id);
    }catch(e){emailWarning=true;}
  }
  return{statusCode:200,body:{ok:true,paypalOrderId:payload.paypalOrderId,
    orderId:(saved.row&&saved.row.id)||null,duplicate:!!saved.duplicate,
    emailWarning}};
}
async function main(args){
  args=args||{};
  const headers=args.__ow_headers||{};
  const origin=headers.origin||headers.Origin||"";
  if(origin&&!ALLOWED_ORIGINS.includes(origin))
    return{statusCode:403,headers:{"Content-Type":"application/json"},body:{error:"origin not allowed"}};
  const method=(args.__ow_method||"post").toLowerCase();
  if(method!=="post")
    return{statusCode:405,headers:{"Content-Type":"application/json"},body:{error:"method not allowed"}};
  let payload=args;
  if(typeof args.__ow_body==="string"){try{payload=JSON.parse(args.__ow_body);}catch(e){
    return{statusCode:400,headers:{"Content-Type":"application/json"},body:{error:"invalid JSON"}};}}
  const res=await handleBooking(payload,process.env);
  return{statusCode:res.statusCode,headers:{"Content-Type":"application/json"},body:res.body};
}
module.exports={main,validate,handleBooking,toRow,
  _setTransportFactory:f=>{transportFactory=f;},
  _setFetch:f=>{fetchImpl=f;}};
