// Rack Roll Off — booking-email endpoint (DigitalOcean Functions, Node.js).
// Route (via app spec): POST /api/booking/submit
// Receives paid-booking JSON from book.html; emails (1) detail to
// info@rackrolloff.com, (2) confirmation to the customer, via Turbify SMTP.
// Secrets ONLY from env vars — never hardcode:
//   SMTP_USER          info@rackrolloff.com
//   SMTP_APP_PASSWORD  (SECRET env) Turbify app password
//   BOOKING_TO_EMAIL   optional, defaults to info@rackrolloff.com
//   SMTP_HOST/SMTP_PORT optional, default smtp.bizmail.yahoo.com / 465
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
  if(!(Number(p.total)>0)||Number(p.total)>10000)errors.push("total is invalid");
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
let transportFactory=null; // tests inject a mock
function makeTransport(env){
  if(transportFactory)return transportFactory(env);
  const nodemailer=require("nodemailer");
  return nodemailer.createTransport({
    host:env.SMTP_HOST||"smtp.bizmail.yahoo.com",
    port:Number(env.SMTP_PORT||465), secure:true,
    auth:{user:env.SMTP_USER, pass:env.SMTP_APP_PASSWORD}});
}
async function handleBooking(payload, env){
  if(!env.SMTP_USER||!env.SMTP_APP_PASSWORD)
    return{statusCode:500,body:{error:"booking email is not configured"}};
  const errors=validate(payload);
  if(errors.length)return{statusCode:422,body:{error:"validation failed",details:errors}};
  const to=env.BOOKING_TO_EMAIL||"info@rackrolloff.com";
  const table="<table>"+detailRows(payload)+"</table>";
  const transport=makeTransport(env);
  try{
    await transport.sendMail({from:env.SMTP_USER,to,replyTo:payload.email,
      subject:"New paid booking — "+payload.size+", "+payload.city+" "+payload.zip,
      html:"<h2>New paid Rack Roll Off booking</h2>"+table});
    await transport.sendMail({from:env.SMTP_USER,to:payload.email,
      subject:"Your Rack Roll Off booking is confirmed — "+payload.size,
      html:"<h2>Booking confirmed — payment received</h2><p>Thank you, "+esc(payload.contactName)+
        ". Your dumpster booking is confirmed.</p>"+table+"<p>For information, call 832-510-8005.</p>"});
  }catch(e){return{statusCode:502,body:{error:"could not send booking email"}};}
  return{statusCode:200,body:{ok:true,paypalOrderId:payload.paypalOrderId}};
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
module.exports={main,validate,handleBooking,_setTransportFactory:f=>{transportFactory=f;}};
