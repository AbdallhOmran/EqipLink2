// Sends transactional account email through Gmail SMTP or Resend, never from the browser.
import nodemailer from 'nodemailer';

const emailProvider=()=>String(process.env.EMAIL_PROVIDER||'resend').trim().toLowerCase();
let gmailTransporter;

export function mailIsConfigured(){
  if(!process.env.EMAIL_FROM)return false;
  if(emailProvider()==='gmail')return Boolean(process.env.GMAIL_USER&&process.env.GMAIL_APP_PASSWORD);
  return emailProvider()==='resend'&&Boolean(process.env.RESEND_API_KEY);
}

export async function sendTransactionalEmail({to,subject,html}){
  if(!mailIsConfigured()){
    if(process.env.NODE_ENV==='production'&&process.env.APP_ENV!=='preview')throw new Error('Transactional email is not configured.');
    return false;
  }
  if(emailProvider()==='gmail'){
    gmailTransporter??=nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user:process.env.GMAIL_USER,pass:String(process.env.GMAIL_APP_PASSWORD).replace(/\s/g,'')}});
    await gmailTransporter.sendMail({from:process.env.EMAIL_FROM,to,subject,html});
    return true;
  }
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:process.env.EMAIL_FROM,to:[to],subject,html})
  });
  if(!response.ok)throw new Error('Transactional email could not be sent.');
  return true;
}
