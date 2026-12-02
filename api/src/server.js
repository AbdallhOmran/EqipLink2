// Starts the EquipLink API after validating environment-specific requirements.
import 'dotenv/config';
import { createApp } from './createApp.js';
import { sweepDemo } from './services/settlementService.js';
import cron from 'node-cron';
import { initializeDatabase, updateCurrentState } from './db/stateStore.js';

// Starts listening on the configured local port.
const port = Number(process.env.PORT || 4000);
if(process.env.NODE_ENV==='production'){
  const required=['DATABASE_URL','JWT_SECRET','WEB_ORIGIN','APP_PUBLIC_URL','INITIAL_ADMIN_EMAIL','INITIAL_ADMIN_PASSWORD','EMAIL_PROVIDER','EMAIL_FROM','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','PAYMENT_PROVIDER','PAYMOB_MODE','PAYMOB_SECRET_KEY','PAYMOB_PUBLIC_KEY','PAYMOB_INTEGRATION_ID','PAYMOB_HMAC_SECRET'];
  const missing=required.filter(name=>!String(process.env[name]||'').trim());
  if(missing.length)throw new Error(`Production startup requires: ${missing.join(', ')}`);
  if(String(process.env.JWT_SECRET).length<32)throw new Error('JWT_SECRET must contain at least 32 characters in production.');
  if(String(process.env.INITIAL_ADMIN_PASSWORD).length<12)throw new Error('INITIAL_ADMIN_PASSWORD must contain at least 12 characters.');
  if(!String(process.env.WEB_ORIGIN).startsWith('https://'))throw new Error('WEB_ORIGIN must use HTTPS in production.');
  if(!String(process.env.APP_PUBLIC_URL).startsWith('https://'))throw new Error('APP_PUBLIC_URL must use HTTPS in production.');
  if(String(process.env.INITIAL_ADMIN_EMAIL).toLowerCase().endsWith('@demo.com'))throw new Error('Use a real administrator email, not a demo address.');
  if(String(process.env.APP_STATE_ID||'').toLowerCase()==='equiplink-demo')throw new Error('APP_STATE_ID cannot point to the development snapshot in production.');
  if(process.env.PGSSL!=='true')throw new Error('PGSSL=true is required for production database connections.');
  if(!['gmail','resend'].includes(String(process.env.EMAIL_PROVIDER||'').toLowerCase()))throw new Error('EMAIL_PROVIDER must be gmail or resend in production.');
  if(process.env.EMAIL_PROVIDER==='gmail'&&(!process.env.GMAIL_USER||!process.env.GMAIL_APP_PASSWORD))throw new Error('Gmail SMTP requires GMAIL_USER and GMAIL_APP_PASSWORD.');
  if(process.env.EMAIL_PROVIDER==='resend'&&!process.env.RESEND_API_KEY)throw new Error('Resend requires RESEND_API_KEY.');
  if(process.env.PAYMENT_PROVIDER!=='paymob')throw new Error('Production requires a real payment provider; the local test simulator is disabled.');
  if(process.env.PAYMOB_MODE!=='live')throw new Error('PAYMOB_MODE=live is required for production.');
}
await initializeDatabase();
await updateCurrentState(()=>sweepDemo());
const app=createApp();
app.listen(port, () => console.log(`EquipLink API listening on http://localhost:${port}`));
cron.schedule('* * * * *',async()=>{try{await updateCurrentState(()=>sweepDemo());}catch(error){console.error('Demo sweep failed:',error.message);}});
