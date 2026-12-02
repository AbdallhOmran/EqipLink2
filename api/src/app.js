// Express app runs the EquipLink demo API and its simple mock workflows.
// Authentication and role checks are kept close to the routes for readability.
import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createStore, store } from './data/store.js';
import { pool } from './db/pool.js';
import { attachStatePersistence } from './db/stateStore.js';
import { mailIsConfigured, sendTransactionalEmail } from './services/mailer.js';
import { saveInspectionImage } from './services/objectStorage.js';
import { createPaymobCheckout, paymobIsConfigured, paymobMode, refundPaymobTransaction, verifyPaymobTransaction } from './services/paymob.js';
import { calculateQuote, calculateRentalPrice, bps } from './domain/pricing.js';
import { calculateLiability, settleDeposit } from './domain/claimRules.js';
import { allowedActions } from './domain/rentalRules.js';
import { certificationPaid, renterPaid, returnReserve, inspectionEarned, rentalSettled, ownerShareRecovered, depositReleased, ownerPaidOut, customerRefundPaid, customerRefundToWallet, reverseReturnReserve, rentalCancelled, walletFunded, walletWithdrawal, isBalanced } from './domain/ledgerPostings.js';

// Sends a standard friendly error response to the browser.
function fail(response,status,message){return response.status(status).json({error:message});}
function normalizeVerificationCode(value){return String(value??'').normalize('NFKC').replace(/[٠-٩۰-۹]/g,digit=>String(digit.charCodeAt(0)>0x06ff?digit.charCodeAt(0)-0x06f0:digit.charCodeAt(0)-0x0660)).replace(/[^0-9]/g,'');}
function equipmentInspection(item){
  const job=store.jobs.filter(entry=>entry.equipmentId===item.id&&entry.type==='certification').sort((a,b)=>Number(b.approvedAt||b.submittedAt||b.createdAt)-Number(a.approvedAt||a.submittedAt||a.createdAt))[0];
  if(!job)return null;
  return {id:job.id,status:job.status,result:job.result||null,inspectedAt:job.approvedAt||job.submittedAt||job.scheduledDate||job.createdAt,inspectorName:store.users.find(user=>user.id===job.inspectorId)?.name||null,inspectionCompanyName:store.inspectionCompanies.find(company=>company.id===job.inspectionCompanyId)?.name||null,meterReading:job.meterReading??null,items:job.items||[],findings:job.findings||[],notes:job.notes||'',photos:job.photos||[]};
}
function equipmentWithInspection(item){return {...item,inspection:equipmentInspection(item)};}

function mockPaymentsEnabled(){return process.env.NODE_ENV!=='production'&&process.env.PAYMENT_PROVIDER==='mock';}
function checkoutMode(){return mockPaymentsEnabled()?'mock':paymobMode();}
function checkoutIsConfigured(){return mockPaymentsEnabled()||paymobIsConfigured();}
async function createCheckout(details){
  if(!mockPaymentsEnabled())return createPaymobCheckout(details);
  const origin=String(process.env.WEB_ORIGIN||'http://localhost:5173').replace(/\/$/,'');
  return {orderId:`local-${details.paymentId}`,intentionId:`local-${details.paymentId}`,checkoutUrl:`${origin}/?mock_checkout=${encodeURIComponent(details.paymentId)}`};
}

function authToken(userId){return jwt.sign({userId},process.env.JWT_SECRET||'local-equiplink-demo-key',{expiresIn:`${config.loginTokenHours}h`});}

async function issueAuthEmail(user,kind){
  store.authTokens=store.authTokens.filter(item=>item.userId!==user.id||item.kind!==kind||item.consumedAt);
  const rawToken=randomBytes(32).toString('base64url');
  const token={id:store.createId('auth'),userId:user.id,tokenHash:createHash('sha256').update(rawToken).digest('hex'),kind,expiresAt:Date.now()+(kind==='verify_email'?24:1)*60*60*1000,consumedAt:null,createdAt:Date.now()};
  store.authTokens.unshift(token);
  const base=String(process.env.APP_PUBLIC_URL||'http://localhost:5173').replace(/\/$/,'');
  const action=kind==='verify_email'?'verify':'reset';
  const url=`${base}/?${action}=${encodeURIComponent(rawToken)}`;
  const safeName=String(user.name||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const subject=kind==='verify_email'?'Verify your EquipLink email':'Reset your EquipLink password';
  await sendTransactionalEmail({to:user.email,subject,html:`<p>Hello ${safeName},</p><p>${kind==='verify_email'?'Confirm your email to activate your EquipLink account.':'Choose a new password for your EquipLink account.'}</p><p><a href="${url}">${kind==='verify_email'?'Verify email':'Reset password'}</a></p><p>This link expires in ${kind==='verify_email'?'24 hours':'1 hour'}.</p><p>If you did not request this, ignore this message.</p>`});
  return {url,delivered:mailIsConfigured()};
}

function consumeAuthToken(token,kind){
  const hash=createHash('sha256').update(String(token||'')).digest('hex');
  const record=store.authTokens.find(item=>item.kind===kind&&!item.consumedAt&&item.expiresAt>Date.now()&&item.tokenHash===hash);
  if(!record)return null;
  record.consumedAt=Date.now();
  return {record,user:store.users.find(item=>item.id===record.userId)};
}

function rateLimitAuth({limit,windowMs}){const attempts=new Map();return (request,response,next)=>{const key=String(request.ip||request.socket.remoteAddress||'unknown');const now=Date.now();let entry=attempts.get(key);if(!entry||now-entry.startedAt>=windowMs){entry={startedAt:now,count:0};attempts.set(key,entry);}if(entry.count>=limit)return fail(response,429,'Too many attempts. Please wait before trying again.');entry.count+=1;if(attempts.size>10000){for(const [address,item] of attempts){if(now-item.startedAt>=windowMs)attempts.delete(address);}}next();};}
const loginRateLimit=rateLimitAuth({limit:10,windowMs:15*60*1000});
const registrationRateLimit=rateLimitAuth({limit:8,windowMs:60*60*1000});
const ADMIN_PERMISSIONS=['dashboard','companies','inspections','rentals','claims','finance'];
function isRootAdmin(user){return user?.role==='admin'&&user.isRootAdmin===true;}
function adminHasPermission(user,permission){return isRootAdmin(user)||user?.role==='admin'&&(user.adminPermissions||[]).includes(permission);}
function adminPermissionForPath(path){
  path=String(path||'').replace(/^\/api(?=\/)/,'');
  if(path==='/admin/overview')return 'dashboard';
  if(path==='/companies'||path.startsWith('/companies/'))return 'companies';
  if(path.startsWith('/admin/inspection-companies')||path.startsWith('/admin/jobs'))return 'inspections';
  if(path.startsWith('/admin/rentals/')&&path.endsWith('/recalculate-settlement'))return 'claims';
  if(path.startsWith('/admin/rentals/')&&(path.endsWith('/refund')||path.endsWith('/payout')))return 'finance';
  if(path.startsWith('/admin/rentals'))return 'rentals';
  if(path.startsWith('/admin/claims'))return 'claims';
  if(path.startsWith('/admin/statements')||path.startsWith('/admin/ledger'))return 'finance';
  if(path.startsWith('/dev/'))return 'root';
  return null;
}

// Reads a bearer token and attaches the signed-in account to the request.
function requireLogin(request,response,next){
  try { const token=(request.headers.authorization||'').replace('Bearer ',''); if(!token) return fail(response,401,'Please sign in to continue.'); const payload=jwt.verify(token,process.env.JWT_SECRET||'local-equiplink-demo-key'); request.user=store.users.find(user=>user.id===payload.userId); if(!request.user)return fail(response,401,'Please sign in to continue.'); next(); }
  catch{return fail(response,401,'Please sign in to continue.');}
}

// Blocks an API action unless the signed-in account has one of the listed roles.
function requireRole(...roles){return (request,response,next)=>{
  if(!roles.includes(request.user.role))return fail(response,403,'You do not have access to this action.');
  if(request.user.role==='admin'&&!isRootAdmin(request.user)){
    const permission=adminPermissionForPath(request.path);
    if(!permission||permission==='root'||!adminHasPermission(request.user,permission))return fail(response,403,'Your administrator account does not have permission for this action.');
  }
  next();
};}
function requireRootAdmin(request,response,next){return isRootAdmin(request.user)?next():fail(response,403,'Only the platform administrator can manage administrator accounts.');}

// Adds a small unread notification to the intended account.
function cairoDate(timestamp){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(timestamp);const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));return `${value.year}-${value.month}-${value.day}`;}
function earlyReturnRefundCap(rental,returnDate){if(!/^\d{4}-\d{2}-\d{2}$/.test(returnDate)||!Number.isFinite(Date.parse(`${returnDate}T00:00:00Z`))||new Date(`${returnDate}T00:00:00Z`).toISOString().slice(0,10)!==returnDate||returnDate<cairoDate(Date.now()+store.offsetMs)||returnDate>=rental.endDate)return 0;const end=Date.parse(`${rental.endDate}T00:00:00Z`),returned=Date.parse(`${returnDate}T00:00:00Z`),unusedDays=Math.max(0,Math.ceil((end-returned)/config.dayMs)),rentalDays=Math.max(1,Number(rental.days)||1),unusedRent=Math.round((Number(rental.quote?.rent)||0)*unusedDays/rentalDays),legacyProtection=Number(rental.quote?.protectionFee)||0,ownerNetBeforeDamage=(Number(rental.quote?.rent)||0)+legacyProtection-(Number(rental.quote?.ownerCommission)||0)-(Number(rental.quote?.ownerInspectionShare)||0);return Math.max(0,Math.min(Number(rental.quote?.rent)||0,unusedRent,ownerNetBeforeDamage));}
function renterRefundDue(rental){return Number.isSafeInteger(rental.refund)?rental.refund:(Number(rental.depositRefund)||0)+(Number(rental.earlyReturnRefundAmount)||0);}
function notify(userId,message){store.notifications.unshift({id:store.createId('note'),userId,message,createdAt:Date.now()+store.offsetMs,read:false});}
function beginRentalReturn(rental,earlyReturnOffer=null){rental.status='return';rental.returnCode=String(randomInt(config.handoverCodeMinimum,config.handoverCodeMinimum+config.handoverCodeRange));rental.returnCodeVerifiedAt=null;rental.returnCodeVerifiedBy=null;if(earlyReturnOffer){rental.earlyReturn=true;rental.earlyReturnRequestedAt=Date.now()+store.offsetMs;rental.earlyReturnDate=earlyReturnOffer.returnDate;rental.earlyReturnRefundAmount=earlyReturnOffer.refundAmount;rental.earlyReturnAgreedBy=[rental.renterCompanyId,rental.ownerCompanyId];rental.earlyReturnTurn=null;}}

// Refuses to record a money movement when the two sides do not balance.
function postLedger(type,entries,metadata={}){if(!isBalanced(entries))throw new Error(`Unbalanced ledger transaction: ${type}`);store.ledgerTransactions.push({id:store.createId('ledger'),type,entries,metadata,createdAt:Date.now()+store.offsetMs});}

// Replaces generic example accounts with the specific wallet and receivable.
function withCompanyAccounts(entries,companyId,inspectionCompanyId=store.inspectionCompany.id){return entries.map(item=>({...item,account:item.account==='OWNER_WALLET'?`WALLET:${companyId}`:item.account==='RECEIVABLE_OWNER'?`RECEIVABLE_OWNER:${companyId}`:item.account==='PAYABLE_INSPECTION_CO'?`PAYABLE_INSPECTION_CO:${inspectionCompanyId}`:item.account}));}
function walletIdForUser(user){return user.role==='inspection_admin'?user.inspectionCompanyId:user.companyId;}

// Finds one rental and returns a friendly missing-item response when needed.
function findRental(request,response){const rental=store.rentals.find(item=>item.id===request.params.id);if(!rental){fail(response,404,'Rental not found.');return null;}return rental;}
function ensureReturnCode(rental){if(rental.status!=='return'||rental.returnCode)return false;rental.returnCode=String(randomInt(config.handoverCodeMinimum,config.handoverCodeMinimum+config.handoverCodeRange));rental.returnCodeVerifiedAt=null;rental.returnCodeVerifiedBy=null;return true;}

// Builds a role-aware view of a rental for its participants.
function rentalView(rental,user){
  const side=user.companyId===rental.renterCompanyId?'renter':user.companyId===rental.ownerCompanyId?'owner':user.role==='admin'?'admin':null;
  const claim=store.claims.find(item=>item.rentalId===rental.id)||null;
  const offerCount=store.offers.filter(offer=>offer.rentalId===rental.id&&offer.side===side).length;
  const ownerCompany=store.companies.find(company=>company.id===rental.ownerCompanyId)||null;
  const renterCompany=store.companies.find(company=>company.id===rental.renterCompanyId)||null;
  const representative=company=>{const contact=store.users.find(account=>account.companyId===company?.id);return contact?{name:contact.name,email:contact.email,phone:contact.phone||company?.phone||''}:null;};
  const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental');
  const baselineInspection=store.jobs.filter(job=>job.equipmentId===rental.equipmentId&&job.type==='certification'&&job.status==='approved').sort((a,b)=>(b.approvedAt||0)-(a.approvedAt||0))[0]||null;
  let actions=user.role==='admin'&&rental.status==='settlement'&&claim?.status==='objected'?['decide_claim']:allowedActions(rental.status,side,{isTurn:rental.turn===side,offerCount,returnCodeVerified:Boolean(rental.returnCodeVerifiedAt),returnWindowOpen:cairoDate(Date.now()+store.offsetMs)>=rental.endDate,earlyReturnTurn:rental.earlyReturnTurn});
  if(rental.status==='agreement'&&rental.agreementConfirmedAt?.[side])actions=actions.filter(action=>action!=='confirm_agreement');
  if(rental.status==='handover'){
    const confirmations=rental.handoverConfirmations||[];
    if(side==='owner'&&confirmations.includes('owner'))actions=actions.filter(action=>action!=='confirm_handover');
    if(side==='renter'&&(!confirmations.includes('owner')||confirmations.includes('renter')))actions=actions.filter(action=>action!=='confirm_handover');
  }
  if(rental.status==='settlement'&&side==='owner'&&claim)actions=[];
  if(rental.status==='settlement'&&side==='renter'&&claim?.status!=='raised')actions=[];
  if(rental.status==='settlement'&&side==='owner'&&(!rental.returnReportApproved||!rental.newDamage))actions=actions.filter(action=>action!=='raise_claim');
  return {...rental,handoverCode:side==='renter'&&rental.status==='handover'?rental.handoverCode:null,returnCode:side==='owner'&&rental.status==='return'?rental.returnCode:null,equipment:store.equipment.find(item=>item.id===rental.equipmentId),ownerCompany,renterCompany,ownerRepresentative:representative(ownerCompany),renterRepresentative:representative(renterCompany),inspectionCompany:store.inspectionCompanies.find(company=>company.id===rental.inspectionCompanyId)||null,baselineInspection,payment:payment?{id:payment.id,status:payment.status,amount:payment.amount,paidAt:payment.paidAt||null,method:payment.method}:null,returnReport:store.jobs.find(job=>job.id===rental.returnJobId)||null,actions,offers:store.offers.filter(item=>item.rentalId===rental.id),events:store.events.filter(item=>item.rentalId===rental.id),claim};
}
function quoteRental(rental,equipment,inspectionCompany,unitRate=rental.agreedRate){
  const pricingUnit=rental.pricingUnit||'day';
  const dailyRate=rental.listedDailyRate||equipment.dailyRate;
  const discountBps=rental.pricingDiscountBps||0;
  const price=calculateRentalPrice({dailyRate,days:rental.days,pricingUnit,monthlyDiscountBps:pricingUnit==='month'?discountBps:0,yearlyDiscountBps:pricingUnit==='year'?discountBps:0,unitRate});
  rental.pricingUnits=price.pricingUnits;
  return calculateQuote({dailyRate,days:rental.days,rentAmount:price.rent,pricingUnit,pricingUnits:price.pricingUnits,unitRate:price.unitRate,listedUnitRate:rental.listedRate||price.listedUnitRate,discountAmount:price.discountAmount,returnPrice:inspectionCompany.returnPrice});
}
// Creates the API routes used by the demo website.
export function createApp(){
  const app=express();app.disable('x-powered-by');app.use((request,response,next)=>{response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('X-Frame-Options','DENY');response.setHeader('Referrer-Policy','strict-origin-when-cross-origin');response.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');next();});app.use(cors({origin:process.env.WEB_ORIGIN||'http://localhost:5173'}));app.use(express.json({limit:'64kb'}));
  const uploadDirectory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../uploads');
  const imageExtensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic'};
  const photoUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:config.maxUploadBytes},fileFilter:(req,file,done)=>imageExtensions[file.mimetype]?done(null,true):done(new Error('Choose a valid image to upload.'))});
  function uploadOnePhoto(req,res,next){photoUpload.single('photo')(req,res,error=>{if(error)return fail(res,error.code==='LIMIT_FILE_SIZE'?413:400,error.code==='LIMIT_FILE_SIZE'?'Photo must be 10 MB or smaller.':'Choose a valid image to upload.');next();});}
  function certificationPaymentFor(item,user,company){
    const total=store.inspectionCompany.certificationPrice+bps(store.inspectionCompany.certificationPrice,config.inspectionMarginBps);
    ensureWalletAccount(company.id);
    const balance=getAccountBalance(`WALLET:${company.id}`);
    if(balance<total){const error=new Error('Add funds to your wallet to pay for this inspection.');error.code='wallet_insufficient';error.balance=balance;error.amount=total;throw error;}
    return {id:store.createId('payment'),equipmentId:item.id,payerCompanyId:company.id,kind:'certification',amount:total,method:'wallet',status:'paid',paidAt:Date.now()+store.offsetMs,createdAt:Date.now()+store.offsetMs};
  }
  function recordCertificationJob(item,payment){
    const inspectionCompany=store.inspectionCompany;
    const job={id:store.createId('job'),type:'certification',equipmentId:item.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:inspectionCompany.certificationPrice,customerTotal:payment.amount,createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};
    if(item.unitStatus==='needs_recertification')item.unitStatus='recertification_pending';
    store.jobs.unshift(job);postLedger('certification_wallet_payment',certificationPaid(payment.amount,`WALLET:${payment.payerCompanyId}`),{equipmentId:item.id,companyId:payment.payerCompanyId,paymentId:payment.id});
    notify(store.users.find(user=>user.role==='inspection_admin'&&user.inspectionCompanyId===job.inspectionCompanyId)?.id,`New certification inspection: ${item.name}`);
    return job;
  }
  app.use('/uploads',express.static(uploadDirectory));
  app.get('/api/health',(req,res)=>res.json({status:'ok',name:'EquipLink API',storage:pool?'PostgreSQL':'memory'}));
  app.get('/api/platform/status',(req,res)=>res.json({checkoutMode:checkoutMode(),companyReviewRequired:true,payoutMode:'unavailable',emailMode:mailIsConfigured()?'ready':'unavailable',storageMode:process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY?'supabase':'local',serverNow:Date.now(),minimumLeadTimeMs:config.minimumLeadTimeMs}));
  attachStatePersistence(app);
  app.use('/api/rentals/:id/actions',requireLogin,(req,res,next)=>req.body?.action==='pay'?fail(res,409,'Use secure checkout to pay for this rental.'):next());
  app.post('/api/uploads',requireLogin,requireRole('inspector','company'),uploadOnePhoto,async(req,res)=>{if(!req.file)return fail(res,400,'Choose a valid image to upload.');try{const url=await saveInspectionImage(req.file);res.status(201).json({url});}catch(error){console.error('Image storage failed:',error.message);fail(res,503,'The inspection image could not be saved. Please try again.');}});
  app.post('/api/auth/login',loginRateLimit,async(req,res)=>{try{const email=String(req.body?.email||'').trim().toLowerCase();const password=String(req.body?.password||'');const user=store.users.find(item=>item.email.toLowerCase()===email);if(!user||user.isActive===false||!await bcrypt.compare(password,user.passwordHash))return fail(res,401,'Wrong email or password.');if(user.emailVerified===false)return fail(res,403,'Verify your email before signing in.');res.json({token:authToken(user.id),user:{...user,passwordHash:undefined,company:store.companies.find(c=>c.id===user.companyId)}});}catch{return fail(res,500,'Could not sign in right now.');}});
  app.post('/api/auth/register',registrationRateLimit,async(req,res)=>{try{const body=req.body||{};const companyName=String(body.companyName||'').trim();const name=String(body.name||'').trim();const email=String(body.email||'').trim().toLowerCase();const password=String(body.password||'');const type=String(body.type||'');const city=String(body.city||'').trim();const phone=String(body.phone||'').trim();if(!companyName||companyName.length>120||!name||name.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<8||password.length>128||!['owner','renter','both'].includes(type)||city.length>80||!/^\+?[0-9\s()-]{7,20}$/.test(phone))return fail(res,400,'Enter valid company details, an email, phone number, and a password with at least 8 characters.');if(store.users.some(user=>user.email.toLowerCase()===email))return fail(res,409,'That email is already registered.');const company={id:store.createId('co'),name:companyName,type,city:city||'Cairo',phone,status:'pending',exposureLimit:config.defaultExposurePiasters};const user={id:store.createId('user'),name,email,phone,passwordHash:bcrypt.hashSync(password,config.bcryptRounds),emailVerified:false,role:'company',companyId:company.id};store.companies.push(company);store.users.push(user);const verification=await issueAuthEmail(user,'verify_email');res.status(201).json({message:'Account created. Check your email to verify the address before signing in.',...(!verification.delivered&&process.env.NODE_ENV!=='production'?{devVerificationUrl:verification.url}:{})});}catch(error){console.error('Account registration failed:',error.message);return fail(res,503,'Your account could not be created right now. Please try again.');}});
  app.post('/api/auth/verify-email',(req,res)=>{const consumed=consumeAuthToken(req.body?.token,'verify_email');if(!consumed?.user)return fail(res,400,'This verification link is invalid or expired.');consumed.user.emailVerified=true;res.json({verified:true,message:'Email verified. You can sign in now.'});});
  app.post('/api/auth/resend-verification',loginRateLimit,async(req,res)=>{const email=String(req.body?.email||'').trim().toLowerCase();const user=store.users.find(item=>item.email.toLowerCase()===email&&item.emailVerified===false);const result={message:'If the account needs verification, a new email has been sent.'};if(!user)return res.json(result);try{const verification=await issueAuthEmail(user,'verify_email');if(!verification.delivered&&process.env.NODE_ENV!=='production')result.devVerificationUrl=verification.url;res.json(result);}catch(error){console.error('Verification email resend failed:',error.message);res.json(result);}});
  app.post('/api/auth/forgot-password',loginRateLimit,async(req,res)=>{const email=String(req.body?.email||'').trim().toLowerCase();const user=store.users.find(item=>item.email.toLowerCase()===email&&item.emailVerified!==false);const response={message:'If this account exists, password reset instructions have been sent.'};if(!user)return res.json(response);try{const reset=await issueAuthEmail(user,'reset_password');if(!reset.delivered&&process.env.NODE_ENV!=='production')response.devResetUrl=reset.url;res.json(response);}catch(error){console.error('Password reset email failed:',error.message);res.json(response);}});
  app.post('/api/auth/reset-password',(req,res)=>{const password=String(req.body?.password||'');if(password.length<8||password.length>128)return fail(res,400,'Choose a password with 8 to 128 characters.');const consumed=consumeAuthToken(req.body?.token,'reset_password');if(!consumed?.user)return fail(res,400,'This reset link is invalid or expired.');consumed.user.passwordHash=bcrypt.hashSync(password,config.bcryptRounds);store.authTokens=store.authTokens.filter(item=>item.userId!==consumed.user.id||item.id===consumed.record.id);res.json({reset:true,message:'Password updated. Sign in with your new password.'});});
  app.post('/api/payments/mock/:id/complete',requireLogin,(req,res)=>{
    if(!mockPaymentsEnabled())return fail(res,404,'This checkout is not available.');
    const payment=store.payments.find(item=>item.id===req.params.id&&item.method==='test_simulator');
    if(!payment)return fail(res,404,'Test payment not found.');
    if(req.user.role!=='company'||payment.payerCompanyId!==req.user.companyId)return fail(res,403,'You do not have access to this test payment.');
    if(payment.status!=='pending')return fail(res,409,'This payment has already been completed.');
    const outcome=String(req.body?.outcome||'');
    if(!['approved','declined'].includes(outcome))return fail(res,400,'Choose an approved or declined test result.');
    const paymentMethod=String(req.body?.paymentMethod||'');
    if(!['card','bank_transfer','paypal'].includes(paymentMethod))return fail(res,400,'Choose a supported payment method.');
    payment.testPaymentMethod=paymentMethod;
    const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);
    const equipment=payment.equipmentId&&store.equipment.find(item=>item.id===payment.equipmentId);
    if(outcome==='approved'&&payment.kind==='rental'&&(!rental||rental.status!=='payment'))return fail(res,409,'This rental is no longer waiting for payment.');
    if(outcome==='approved'&&payment.kind==='certification'){
      const eligibleForCertification=equipment&&(equipment.listingStatus==='pending_certification'||equipment.unitStatus==='needs_recertification');
      const activeCertificationJob=store.jobs.some(job=>job.equipmentId===equipment?.id&&job.type==='certification'&&!['approved','cancelled','could_not_be_performed'].includes(job.status));
      if(!eligibleForCertification||activeCertificationJob)return fail(res,409,'This equipment is no longer waiting for a certification or re-inspection payment.');
    }
    payment.providerTransactionId=`local-test-${store.createId('tx')}`;
    if(outcome==='declined')payment.status='failed';
    else{
      payment.status='paid';payment.paidAt=Date.now();
      if(payment.kind==='wallet_topup'){
        postLedger('wallet_topup',walletFunded(payment.amount,payment.payerCompanyId),{companyId:payment.payerCompanyId,paymentId:payment.id});
      }else if(payment.kind==='rental'){
        postLedger('renter_payment',renterPaid(rental.quote.totalPaidByRenter),{rentalId:rental.id,paymentId:payment.id});
        postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});
        rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=rental.quote.totalPaidByRenter;
      }else if(payment.kind==='certification'){
        const inspectionCompany=store.inspectionCompany;const customerTotal=payment.amount;
        const job={id:store.createId('job'),type:'certification',equipmentId:equipment.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:inspectionCompany.certificationPrice,customerTotal,createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};
        store.jobs.unshift(job);postLedger('certification_paid',certificationPaid(customerTotal),{equipmentId:equipment.id,companyId:equipment.ownerCompanyId,paymentId:payment.id});
        notify(store.users.find(user=>user.role==='inspection_admin'&&user.inspectionCompanyId===job.inspectionCompanyId)?.id,`New certification inspection: ${equipment.name}`);
      }
    }
    res.json({payment:{id:payment.id,status:payment.status,amount:payment.amount,kind:payment.kind},simulated:true});
  });
  app.post('/api/payments/paymob/webhook',(req,res)=>{
    const transaction=verifyPaymobTransaction(req.body,req.query.hmac);
    if(!transaction)return fail(res,401,'Invalid payment callback signature.');
    const payment=store.payments.find(item=>item.providerOrderId===String(transaction.order?.id));
    if(!payment)return fail(res,404,'Payment reference not found.');
    if(Number(transaction.amount_cents)!==Number(payment.amount)||transaction.currency!=='EGP'||Number(transaction.integration_id)!==Number(process.env.PAYMOB_INTEGRATION_ID))return fail(res,400,'Payment amount or integration did not match the order.');
    if(payment.status==='paid'&&transaction.is_refunded===true){const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);const refundAmount=rental?renterRefundDue(rental):0;if(rental&&refundAmount>0&&Number(transaction.refunded_amount_cents)>=Number(refundAmount)){rental.refundStatus='refunded';rental.depositStatus='refunded';}return res.json({received:true});}
    if(payment.status==='paid')return res.json({received:true});
    if(transaction.success!==true||transaction.pending===true||transaction.error_occured===true||transaction.is_voided===true){payment.status='failed';payment.providerTransactionId=String(transaction.id);return res.json({received:true});}
    payment.status='paid';payment.providerTransactionId=String(transaction.id);payment.paidAt=Date.now();
    if(payment.kind==='wallet_topup'){
      postLedger('wallet_topup',walletFunded(payment.amount,payment.payerCompanyId),{companyId:payment.payerCompanyId,paymentId:payment.id});
    }else if(payment.kind==='rental'){
      const rental=store.rentals.find(item=>item.id===payment.rentalId);
      if(!rental||rental.status!=='payment')return fail(res,409,'The rental is no longer waiting for payment.');
      postLedger('renter_payment',renterPaid(rental.quote.totalPaidByRenter),{rentalId:rental.id,paymentId:payment.id});
      postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});
      rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=rental.quote.totalPaidByRenter;
    }else if(payment.kind==='certification'){
      const equipment=store.equipment.find(item=>item.id===payment.equipmentId);
      if(!equipment)return fail(res,409,'The equipment listing could not be found.');
      const inspectionCompany=store.inspectionCompany;const customerTotal=payment.amount;
      const job={id:store.createId('job'),type:'certification',equipmentId:equipment.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:inspectionCompany.certificationPrice,customerTotal,createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};
      store.jobs.unshift(job);postLedger('certification_paid',certificationPaid(customerTotal),{equipmentId:equipment.id,companyId:equipment.ownerCompanyId,paymentId:payment.id});
      notify(store.users.find(user=>user.role==='inspection_admin'&&user.inspectionCompanyId===job.inspectionCompanyId)?.id,`New certification inspection: ${equipment.name}`);
    }
    res.json({received:true});
  });
  app.get('/api/wallet',requireLogin,requireRole('company','inspection_admin'),(req,res)=>{const subjectId=walletIdForUser(req.user);if(req.user.role==='company'&&ensureWalletAccount(subjectId))res.locals.persistState=true;const account=`WALLET:${subjectId}`;const balance=getAccountBalance(account);const transactions=store.ledgerTransactions.filter(item=>item.entries?.some(entry=>entry.account===account)).map(item=>{const entries=item.entries.filter(entry=>entry.account===account);return {id:item.id,type:item.type,amount:entries.reduce((sum,entry)=>sum+entry.amount,0),direction:entries.some(entry=>entry.direction==='credit')?'in':'out',status:item.type==='wallet_withdrawal_requested'?'pending':'completed',createdAt:item.createdAt,description:item.metadata?.description||''};}).filter(item=>item.amount>0).sort((a,b)=>b.createdAt-a.createdAt);res.json({balance,pendingWithdrawals:getAccountBalance(`WITHDRAWAL_PENDING:${subjectId}`),transactions});});
  app.post('/api/wallet/topup',requireLogin,requireRole('company'),async(req,res)=>{const amount=Number(req.body?.amount);if(!Number.isSafeInteger(amount)||amount<10000||amount>100000000)return fail(res,400,'Choose an amount between EGP 100 and EGP 1,000,000.');if(!checkoutIsConfigured())return fail(res,503,'Wallet top-up is not available right now.');try{const payment={id:store.createId('payment'),payerCompanyId:req.user.companyId,kind:'wallet_topup',amount,method:mockPaymentsEnabled()?'test_simulator':'paymob',status:'pending',createdAt:Date.now()+store.offsetMs};const company=store.companies.find(item=>item.id===req.user.companyId);const checkout=await createCheckout({amount,customer:{name:req.user.name,email:req.user.email,phone:req.body.phone||req.user.phone,city:company?.city},paymentId:payment.id,label:'EquipLink wallet top-up'});Object.assign(payment,{providerOrderId:checkout.orderId,providerIntentionId:checkout.intentionId,checkoutUrl:checkout.checkoutUrl});store.payments.unshift(payment);res.status(201).json({payment:{id:payment.id,status:payment.status},checkoutUrl:payment.checkoutUrl});}catch(error){fail(res,400,error.message);}});
  app.post('/api/wallet/withdraw',requireLogin,requireRole('company','inspection_admin'),(req,res)=>{const amount=Number(req.body?.amount);if(!Number.isSafeInteger(amount)||amount<10000)return fail(res,400,'Enter a withdrawal of at least EGP 100.');const subjectId=walletIdForUser(req.user);if(req.user.role==='company'&&ensureWalletAccount(subjectId))res.locals.persistState=true;const account=`WALLET:${subjectId}`;const balance=getAccountBalance(account);if(amount>balance)return res.status(409).json({code:'wallet_insufficient',error:'The available balance is not enough for this withdrawal.',balance,amount});const payoutMethod=String(req.body?.payoutMethod||'bank_transfer');if(!['bank_transfer','paypal'].includes(payoutMethod))return fail(res,400,'Choose a bank transfer or PayPal destination.');const destination=String(req.body?.destination||'').trim();if(payoutMethod==='paypal'?!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination):destination.length<8)return fail(res,400,payoutMethod==='paypal'?'Enter a valid PayPal email.':'Enter a valid bank account number or IBAN.');const payoutDestination=`${payoutMethod==='paypal'?'PayPal':'Bank transfer'}: ${destination}`;postLedger('wallet_withdrawal_requested',walletWithdrawal(amount,subjectId),{companyId:req.user.companyId||null,inspectionCompanyId:req.user.inspectionCompanyId||null,description:payoutDestination});res.status(201).json({withdrawal:{amount,status:'pending'}});});
  app.post('/api/rentals/:id/checkout',requireLogin,requireRole('company'),(req,res)=>{const rental=store.rentals.find(item=>item.id===req.params.id);if(!rental)return fail(res,404,'Rental not found.');if(rental.renterCompanyId!==req.user.companyId||rental.status!=='payment')return fail(res,409,'This rental is not ready for payment.');const amount=rental.quote?.totalPaidByRenter;if(!Number.isSafeInteger(amount)||amount<=0)return fail(res,400,'The rental amount is invalid.');ensureWalletAccount(req.user.companyId);const balance=getAccountBalance(`WALLET:${req.user.companyId}`);if(balance<amount)return res.status(409).json({code:'wallet_insufficient',error:'Add funds to your wallet to complete this payment.',balance,amount});const payment={id:store.createId('payment'),rentalId:rental.id,payerCompanyId:req.user.companyId,kind:'rental',amount,method:'wallet',status:'paid',paidAt:Date.now()+store.offsetMs,createdAt:Date.now()+store.offsetMs};store.payments.unshift(payment);postLedger('renter_wallet_payment',renterPaid(amount,`WALLET:${req.user.companyId}`),{rentalId:rental.id,paymentId:payment.id,companyId:req.user.companyId});postLedger('return_inspection_reserve',withCompanyAccounts(returnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id,paymentId:payment.id});rental.status='handover';rental.depositStatus='held';rental.handoverCode=String(Math.floor(config.handoverCodeMinimum+Math.random()*config.handoverCodeRange));rental.paidAmount=amount;res.status(201).json({paid:true,payment:{id:payment.id,status:'paid'}});});
  app.get('/api/payments/:id',requireLogin,(req,res)=>{const payment=store.payments.find(item=>item.id===req.params.id);if(!payment)return fail(res,404,'Payment not found.');const rental=payment.rentalId&&store.rentals.find(item=>item.id===payment.rentalId);if(req.user.role!=='admin'&&payment.payerCompanyId!==req.user.companyId&&rental?.ownerCompanyId!==req.user.companyId)return fail(res,403,'You do not have access to this payment.');res.json({payment:{id:payment.id,status:payment.status,kind:payment.kind,amount:payment.amount,simulated:payment.method==='test_simulator'}});});
  app.post('/api/admin/rentals/:id/refund',requireLogin,requireRole('admin'),async(req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    const refundAmount=renterRefundDue(rental);
    if(rental.refundStatus!=='awaiting_refund_provider'||!Number.isSafeInteger(refundAmount)||refundAmount<=0)return fail(res,409,'This rental has no refund waiting for processing.');
    if(rental.refundSubmittedAt)return fail(res,409,'A refund request has already been sent. Check its status before retrying.');
    const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental'&&item.status==='paid');
    if(payment?.method==='wallet'){
      ensureWalletAccount(rental.renterCompanyId);
      if(getAccountBalance('CUSTOMER_REFUND_PAYABLE')<refundAmount)return fail(res,409,'The customer refund balance is not enough to complete this refund.');
      postLedger('customer_refund_to_wallet',customerRefundToWallet(refundAmount,rental.renterCompanyId),{rentalId:rental.id,paymentId:payment.id,companyId:rental.renterCompanyId});
      rental.refund=refundAmount;rental.refundMode='wallet';rental.refundStatus='refunded';rental.depositStatus='refunded';rental.refundSubmittedAt=Date.now()+store.offsetMs;rental.refundPaymentId=payment.id;
      return res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus,creditedToWallet:true}});
    }
    if(mockPaymentsEnabled()){
      if(!payment||payment.method!=='test_simulator')return fail(res,409,'No completed simulated payment is linked to this rental.');
      if(getAccountBalance('CUSTOMER_REFUND_PAYABLE')<refundAmount)return fail(res,409,'The customer refund payable balance is not enough to record this refund.');
      postLedger('simulated_customer_refund',customerRefundPaid(refundAmount),{rentalId:rental.id,paymentId:payment.id});
      rental.refund=refundAmount;rental.refundMode='simulated';rental.refundStatus='refunded';rental.depositStatus='refunded';rental.refundSubmittedAt=Date.now();rental.refundPaymentId=payment.id;
      return res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus,simulated:true}});
    }
    if(!payment||payment.method!=='paymob'||!payment.providerTransactionId)return fail(res,409,'A completed Paymob payment is required to process this refund.');
    rental.refundSubmittedAt=Date.now();rental.refundPaymentId=payment.id;
    try{
      const result=await refundPaymobTransaction(payment.providerTransactionId,refundAmount);
      rental.refundProviderTransactionId=String(result.id||'');
      if(result.pending===true){rental.refundStatus='processing';rental.depositStatus='refund_processing';}
      else if(result.success===true){rental.refundStatus='refunded';rental.depositStatus='refunded';}
      else{rental.refundStatus='processing';rental.depositStatus='refund_processing';}
      res.json({rental:rentalView(rental,req.user),refund:{status:rental.refundStatus}});
    }catch(error){
      rental.refundStatus='refund_review_required';rental.depositStatus='refund_review_required';res.locals.persistState=true;
      console.error('Paymob refund outcome needs review:',error.message);
      fail(res,502,'The refund outcome could not be confirmed. Check your Paymob dashboard before trying again.');
    }
  });
  app.post('/api/admin/rentals/:id/payout',requireLogin,requireRole('admin'),(req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    if(rental.payoutStatus==='simulated_paid')return fail(res,409,'The owner payout was already recorded.');
    if(rental.payoutStatus!=='awaiting_payout_provider'||!Number.isSafeInteger(rental.ownerPayout)||rental.ownerPayout<=0)return fail(res,409,'This rental has no owner payout waiting to be recorded.');
    if(!mockPaymentsEnabled())return fail(res,503,'Owner payouts are not connected. No transfer was made.');
    const payment=store.payments.find(item=>item.rentalId===rental.id&&item.kind==='rental'&&item.status==='paid'&&['test_simulator','wallet'].includes(item.method));
    if(!payment)return fail(res,409,'A completed test payment is required before recording settlement.');
    const ownerAccount=`WALLET:${rental.ownerCompanyId}`;
    if(getAccountBalance(ownerAccount)<rental.ownerPayout)return fail(res,409,'The owner wallet balance is not enough for this payout.');
    postLedger('simulated_owner_payout',withCompanyAccounts(ownerPaidOut(rental.ownerPayout),rental.ownerCompanyId),{rentalId:rental.id,paymentId:payment.id});
    rental.payoutStatus='simulated_paid';rental.payoutMode='simulated';rental.payoutProcessedAt=Date.now()+store.offsetMs;
    res.json({rental:rentalView(rental,req.user),payout:{status:rental.payoutStatus,recorded:true}});
  });
  app.post('/api/admin/rentals/:id/recalculate-settlement',requireLogin,requireRole('admin'),(req,res)=>{
    const rental=store.rentals.find(item=>item.id===req.params.id);
    if(!rental||!['completed','cancelled'].includes(rental.status))return fail(res,404,'Closed rental not found.');
    if(!mockPaymentsEnabled())return fail(res,503,'Settlement recalculation is only available in the internal simulator.');
    if(rental.settlementRecalculatedAt||rental.payoutProcessedAt||rental.refundSubmittedAt||rental.refundMode==='simulated')return fail(res,409,'This settlement has already been updated or processed.');
    if(!['awaiting_payout_provider','not_due'].includes(rental.payoutStatus)||!['awaiting_refund_provider','not_due'].includes(rental.refundStatus))return fail(res,409,'This settlement is not waiting for processing.');
    const claim=store.claims.find(item=>item.rentalId===rental.id);
    if(!claim||!['accepted','decided'].includes(claim.status))return fail(res,409,'There is no approved damage claim to recalculate.');
    const entries=store.ledgerTransactions.filter(item=>item.metadata?.rentalId===rental.id&&['rental_settlement','owner_inspection_share_recovered','deposit_refund_payable_created'].includes(item.type));
    if(entries.length<2)return fail(res,409,'The original settlement entries could not be found.');
    for(const original of entries){const reversal=original.entries.map(entry=>({...entry,direction:entry.direction==='debit'?'credit':'debit'}));postLedger('settlement_reversal',reversal,{rentalId:rental.id,reverses:original.id});}
    const amount=approvedDamageAmount(claim,rental);claim.liability=amount;claim.decidedAmount=amount;
    finishRental(rental,amount);rental.settlementRecalculatedAt=Date.now()+store.offsetMs;
    res.json({rental:rentalView(rental,req.user),settlement:{damage:amount,depositApplied:Math.min(rental.quote.deposit,amount),depositRefund:rental.depositRefund,shortfall:rental.shortfall,recalculated:true}});
  });
  app.post('/api/auth/demo/:userId',(req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');const user=store.users.find(item=>item.id===req.params.userId);if(!user)return fail(res,404,'Account not found.');res.json({token:authToken(user.id),user:{...user,passwordHash:undefined,company:store.companies.find(c=>c.id===user.companyId)}});});
  app.get('/api/auth/me',requireLogin,(req,res)=>res.json({user:{...req.user,passwordHash:undefined,company:store.companies.find(c=>c.id===req.user.companyId)}}));
  app.get('/api/dev/accounts',requireLogin,(req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');res.json({accounts:store.users.map(user=>({id:user.id,email:user.email,label:user.companyId?store.companies.find(c=>c.id===user.companyId)?.name||user.name:user.name,role:user.role}))});});
  app.get('/api/equipment',requireLogin,(req,res)=>{
    if(reconcileCompletedDamagedEquipment())res.locals.persistState=true;
    for(const item of store.equipment){if(item.baselineValidUntil&&item.baselineValidUntil<=Date.now()+store.offsetMs){item.unitStatus='needs_recertification';item.listingStatus='paused';}}
    const search=String(req.query.q||'').trim().toLowerCase();
    const category=String(req.query.category||'').trim().toLowerCase();
    const equipment=store.equipment.filter(item=>item.listingStatus==='published'&&item.unitStatus==='available'&&(req.user.role!=='company'||item.ownerCompanyId!==req.user.companyId)&&(!category||item.category===category)&&(!search||`${item.name} ${item.city} ${item.category}`.toLowerCase().includes(search))).map(item=>({...equipmentWithInspection(item),owner:store.companies.find(company=>company.id===item.ownerCompanyId)?.name}));
    res.json({equipment});
  });
  app.get('/api/equipment/mine',requireLogin,requireRole('company'),(req,res)=>{if(reconcileCompletedDamagedEquipment())res.locals.persistState=true;res.json({equipment:store.equipment.filter(item=>item.ownerCompanyId===req.user.companyId).map(equipmentWithInspection),certificationPayments:store.payments.filter(item=>item.payerCompanyId===req.user.companyId&&item.kind==='certification').map(({id,equipmentId,status,amount})=>({id,equipmentId,status,amount}))});});
  app.get('/api/equipment/:id',requireLogin,(req,res)=>{const item=store.equipment.find(entry=>entry.id===req.params.id);if(!item)return fail(res,404,'Equipment not found.');const relatedJobs=store.jobs.filter(job=>job.equipmentId===item.id);const isOwner=req.user.role==='company'&&item.ownerCompanyId===req.user.companyId;const isMarketplaceVisible=item.listingStatus==='published'&&item.unitStatus==='available';const isPlatformAdmin=req.user.role==='admin';const isInspectionAdmin=req.user.role==='inspection_admin'&&relatedJobs.some(job=>job.inspectionCompanyId===req.user.inspectionCompanyId);const isAssignedInspector=req.user.role==='inspector'&&relatedJobs.some(job=>job.inspectorId===req.user.id);if(!isOwner&&!isMarketplaceVisible&&!isPlatformAdmin&&!isInspectionAdmin&&!isAssignedInspector)return fail(res,404,'Equipment not found.');res.json({equipment:{...equipmentWithInspection(item),owner:store.companies.find(company=>company.id===item.ownerCompanyId)?.name}});});
  app.patch('/api/equipment/:id/pause',requireLogin,requireRole('company'),(req,res)=>{const item=store.equipment.find(e=>e.id===req.params.id&&e.ownerCompanyId===req.user.companyId);if(!item)return fail(res,404,'Equipment not found.');if(item.unitStatus!=='available')return fail(res,400,'Equipment can only be paused when it is available.');if(item.listingStatus==='published')item.listingStatus='paused';else if(item.listingStatus==='paused'&&item.baselineValidUntil>Date.now()+store.offsetMs)item.listingStatus='published';else return fail(res,400,'This equipment needs a current inspection before it can go live.');res.json({equipment:item});});
  app.post('/api/equipment',requireLogin,requireRole('company'),async(req,res)=>{
    const company=store.companies.find(item=>item.id===req.user.companyId);
    if(!company||company.status!=='approved')return fail(res,403,'Your company is not verified yet.');
    if(company.type==='renter')return fail(res,403,'Your company is not approved to lend equipment.');
    const body=req.body||{};
    const declaredValue=Number(body.declaredValue),dailyRate=Number(body.dailyRate),year=Number(body.year),hours=Number(body.hours)||0;
    if(!String(body.name||'').trim()||!Number.isFinite(declaredValue)||declaredValue<=0||!Number.isFinite(dailyRate)||dailyRate<=0||!Number.isFinite(year)||year<1900||year>new Date().getFullYear()+1||hours<0)return fail(res,400,'Enter an equipment name, valid year, positive declared value and daily rate, and non-negative meter hours.');const monthlyDiscountBps=Number(body.monthlyDiscountBps)||0,yearlyDiscountBps=Number(body.yearlyDiscountBps)||0;if(!Number.isInteger(monthlyDiscountBps)||monthlyDiscountBps<0||monthlyDiscountBps>9000||!Number.isInteger(yearlyDiscountBps)||yearlyDiscountBps<0||yearlyDiscountBps>9000)return fail(res,400,'Monthly and yearly discounts must be between 0 and 90 percent.');
    const manufacturerSerialNumber=String(body.manufacturerSerialNumber||'').trim();
    if(manufacturerSerialNumber&&store.equipment.some(item=>String(item.manufacturerSerialNumber||'').toLowerCase()===manufacturerSerialNumber.toLowerCase()))return fail(res,400,'This manufacturer serial is already listed.');
    const id=store.createId('eq');
    const numericId=id.slice(3);
    let serialNumber=`EQP-${numericId.padStart(6,'0')}`;
    while(store.equipment.some(item=>item.serialNumber===serialNumber))serialNumber=`EQP-${store.createId('eq').slice(3).padStart(6,'0')}`;
    const item={id,name:String(body.name).trim(),category:body.category||'construction',city:String(body.city||company.city||'Cairo').trim(),year,hours,serialNumber,manufacturerSerialNumber,description:String(body.description||'').trim(),declaredValue,dailyRate,monthlyDiscountBps,yearlyDiscountBps,ownerCompanyId:company.id,listingStatus:'pending_certification',unitStatus:'available',baselineValidUntil:null};
    try{const payment=certificationPaymentFor(item,req.user,company);store.equipment.unshift(item);store.payments.unshift(payment);recordCertificationJob(item,payment);res.status(201).json({equipment:item,payment:{id:payment.id,status:payment.status},paid:true});}
    catch(error){if(error.code==='wallet_insufficient'){store.equipment.unshift(item);res.locals.persistState=true;return res.status(409).json({code:error.code,error:error.message,balance:error.balance,amount:error.amount});}fail(res,400,error.message);}
  });
  app.patch('/api/equipment/:id/pricing',requireLogin,requireRole('company'),(req,res)=>{const item=store.equipment.find(entry=>entry.id===req.params.id&&entry.ownerCompanyId===req.user.companyId);if(!item)return fail(res,404,'Equipment not found.');const dailyRate=Number(req.body.dailyRate),monthlyDiscountBps=Number(req.body.monthlyDiscountBps)||0,yearlyDiscountBps=Number(req.body.yearlyDiscountBps)||0;if(!Number.isSafeInteger(dailyRate)||dailyRate<=0||!Number.isInteger(monthlyDiscountBps)||monthlyDiscountBps<0||monthlyDiscountBps>9000||!Number.isInteger(yearlyDiscountBps)||yearlyDiscountBps<0||yearlyDiscountBps>9000)return fail(res,400,'Enter a positive daily rate and discounts between 0 and 90 percent.');item.dailyRate=dailyRate;item.monthlyDiscountBps=monthlyDiscountBps;item.yearlyDiscountBps=yearlyDiscountBps;res.json({equipment:item});});
  app.post('/api/equipment/:id/checkout',requireLogin,requireRole('company'),(req,res)=>{const item=store.equipment.find(entry=>entry.id===req.params.id&&entry.ownerCompanyId===req.user.companyId);if(!item)return fail(res,404,'Equipment not found.');if(item.listingStatus!=='pending_certification'||store.jobs.some(job=>job.equipmentId===item.id&&job.type==='certification'))return fail(res,409,'This item is not waiting for a certification payment.');const company=store.companies.find(entry=>entry.id===req.user.companyId);try{const payment=certificationPaymentFor(item,req.user,company);store.payments.unshift(payment);recordCertificationJob(item,payment);res.status(201).json({payment:{id:payment.id,status:payment.status},paid:true});}catch(error){if(error.code==='wallet_insufficient')return res.status(409).json({code:error.code,error:error.message,balance:error.balance,amount:error.amount});fail(res,400,error.message);}});
  app.post('/api/equipment/:id/recertify',requireLogin,requireRole('company'),(req,res)=>{const item=store.equipment.find(entry=>entry.id===req.params.id&&entry.ownerCompanyId===req.user.companyId);if(!item)return fail(res,404,'Equipment not found.');if(item.unitStatus!=='needs_recertification')return fail(res,400,'This equipment does not need re-certification.');const company=store.companies.find(entry=>entry.id===req.user.companyId);try{const payment=certificationPaymentFor(item,req.user,company);store.payments.unshift(payment);recordCertificationJob(item,payment);res.status(201).json({payment:{id:payment.id,status:payment.status},paid:true});}catch(error){if(error.code==='wallet_insufficient')return res.status(409).json({code:error.code,error:error.message,balance:error.balance,amount:error.amount});fail(res,400,error.message);}});
  app.get('/api/admin/users',requireLogin,requireRootAdmin,(req,res)=>res.json({admins:store.users.filter(user=>user.role==='admin').map(({passwordHash,...user})=>user)}));
  app.post('/api/admin/users',requireLogin,requireRootAdmin,(req,res)=>{const name=String(req.body?.name||'').trim();const email=String(req.body?.email||'').trim().toLowerCase();const password=String(req.body?.password||'');const permissions=[...new Set(Array.isArray(req.body?.permissions)?req.body.permissions:[])];if(!name||name.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<12||password.length>128||!permissions.length||permissions.some(permission=>!ADMIN_PERMISSIONS.includes(permission)))return fail(res,400,'Enter a name, valid email, password of at least 12 characters, and one or more valid permissions.');if(store.users.some(user=>user.email.toLowerCase()===email))return fail(res,409,'That email is already registered.');const admin={id:store.createId('user'),name,email,passwordHash:bcrypt.hashSync(password,config.bcryptRounds),role:'admin',isActive:true,emailVerified:true,isRootAdmin:false,adminPermissions:permissions,createdAt:Date.now()+store.offsetMs};store.users.push(admin);res.status(201).json({admin:{id:admin.id,name:admin.name,email:admin.email,role:admin.role,isActive:true,isRootAdmin:false,adminPermissions:permissions}});});
  app.patch('/api/admin/users/:id',requireLogin,requireRootAdmin,(req,res)=>{const admin=store.users.find(user=>user.id===req.params.id&&user.role==='admin'&&!isRootAdmin(user));if(!admin)return fail(res,404,'Administrator account not found.');if(Array.isArray(req.body?.permissions)){const permissions=[...new Set(req.body.permissions)];if(permissions.some(permission=>!ADMIN_PERMISSIONS.includes(permission)))return fail(res,400,'Choose valid permissions.');admin.adminPermissions=permissions;}if(typeof req.body?.isActive==='boolean')admin.isActive=req.body.isActive;const {passwordHash,...safeAdmin}=admin;res.json({admin:safeAdmin});});
  app.delete('/api/admin/users/:id',requireLogin,requireRootAdmin,(req,res)=>{const index=store.users.findIndex(user=>user.id===req.params.id&&user.role==='admin'&&!isRootAdmin(user));if(index<0)return fail(res,404,'Administrator account not found.');const [admin]=store.users.splice(index,1);store.authTokens=store.authTokens.filter(token=>token.userId!==admin.id);store.notifications=store.notifications.filter(item=>item.userId!==admin.id);store.events=store.events.map(item=>item.userId===admin.id?{...item,userId:null}:item);for(const claim of store.claims)if(claim.decidedBy===admin.id)claim.decidedBy=null;res.json({deleted:true});});
  app.get('/api/companies',requireLogin,requireRole('admin'),(req,res)=>res.json({companies:store.companies}));
  app.post('/api/companies/:id/approve',requireLogin,requireRole('admin'),(req,res)=>{const company=store.companies.find(c=>c.id===req.params.id);if(!company)return fail(res,404,'Company not found.');company.status='approved';res.json({company});});
  app.post('/api/companies/:id/reject',requireLogin,requireRole('admin'),(req,res)=>{const company=store.companies.find(c=>c.id===req.params.id);if(!company)return fail(res,404,'Company not found.');const reason=String(req.body.reason||'').trim();if(!reason)return fail(res,400,'Add a short reason for this decision.');company.status='rejected';company.rejectionReason=reason;const user=store.users.find(item=>item.companyId===company.id);if(user)notify(user.id,`Your company needs changes: ${reason}`);res.json({company});});
  app.get('/api/admin/inspection-companies',requireLogin,requireRole('admin'),(req,res)=>res.json({inspectionCompanies:store.inspectionCompanies}));
  app.post('/api/admin/inspection-companies',requireLogin,requireRole('admin'),(req,res)=>{const {name,city,certificationPrice,returnPrice,adminName,adminEmail,password}=req.body;if(!name||!adminName||!adminEmail||!password||String(password).length<8)return fail(res,400,'Complete the company and admin details.');if(store.users.some(user=>user.email.toLowerCase()===String(adminEmail).toLowerCase()))return fail(res,409,'That email is already registered.');const company={id:store.createId('inspect-co'),name,city:city||'Cairo',certificationPrice:Math.round(Number(certificationPrice)*config.piastersPerEgp),returnPrice:Math.round(Number(returnPrice)*config.piastersPerEgp),isActive:true};if(company.certificationPrice<=0||company.returnPrice<=0)return fail(res,400,'Enter valid inspection prices.');for(const existing of store.inspectionCompanies)existing.isActive=false;store.inspectionCompanies.push(company);const user={id:store.createId('user'),name:adminName,email:adminEmail,passwordHash:bcrypt.hashSync(password,config.bcryptRounds),role:'inspection_admin',inspectionCompanyId:company.id};store.users.push(user);res.status(201).json({inspectionCompany:company,user:{...user,passwordHash:undefined}});});
  app.get('/api/inspection/inspectors',requireLogin,requireRole('inspection_admin'),(req,res)=>res.json({inspectors:store.users.filter(user=>user.role==='inspector'&&user.inspectionCompanyId===req.user.inspectionCompanyId).map(({passwordHash,...user})=>user)}));
  app.post('/api/inspection/inspectors',requireLogin,requireRole('inspection_admin'),(req,res)=>{const {name,email,password}=req.body;if(!name||!email||!password||String(password).length<8)return fail(res,400,'Enter a name, email, and password with at least 8 characters.');if(store.users.some(user=>user.email.toLowerCase()===String(email).toLowerCase()))return fail(res,409,'That email is already registered.');const inspector={id:store.createId('user'),name,email,passwordHash:bcrypt.hashSync(password,config.bcryptRounds),role:'inspector',inspectionCompanyId:req.user.inspectionCompanyId};store.users.push(inspector);res.status(201).json({inspector:{id:inspector.id,name,email,role:inspector.role}});});
  app.get('/api/inspection/jobs',requireLogin,requireRole('inspection_admin','inspector','admin'),(req,res)=>{const jobs=store.jobs.filter(job=>req.user.role==='inspector'?job.inspectorId===req.user.id:req.user.role==='inspection_admin'?job.inspectionCompanyId===req.user.inspectionCompanyId:true).map(job=>({...job,equipment:store.equipment.find(e=>e.id===job.equipmentId),inspectorName:store.users.find(user=>user.id===job.inspectorId)?.name||null,inspectionCompanyName:store.inspectionCompanies.find(company=>company.id===job.inspectionCompanyId)?.name||null}));res.json({jobs,checklist:config.inspectionChecklist,demoNow:Date.now()+store.offsetMs,inspectors:req.user.role==='inspection_admin'?store.users.filter(user=>user.role==='inspector'&&user.inspectionCompanyId===req.user.inspectionCompanyId).map(({id,name,email})=>({id,name,email})):[]});});
  app.post('/api/inspection/jobs/:id/accept',requireLogin,requireRole('inspection_admin'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectionCompanyId===req.user.inspectionCompanyId);if(!job)return fail(res,404,'Inspection job not found.');if(!['pending_acceptance','assigned'].includes(job.status))return fail(res,400,'This inspection cannot be assigned now.');const inspector=store.users.find(user=>user.id===(req.body.inspectorId||'u-inspector1')&&user.role==='inspector'&&user.inspectionCompanyId===req.user.inspectionCompanyId);if(!inspector)return fail(res,400,'Choose an inspector from your company.');job.status='assigned';job.inspectorId=inspector.id;job.scheduledDate=req.body.scheduledDate||new Date(Date.now()+store.offsetMs+config.defaultScheduleOffsetMs).toISOString().slice(0,10);notify(job.inspectorId,'A new inspection was assigned to you.');res.json({job});});
  app.post('/api/inspection/jobs/:id/reassign',requireLogin,requireRole('inspection_admin'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectionCompanyId===req.user.inspectionCompanyId);if(!job||job.status!=='assigned')return fail(res,400,'Only an assigned inspection can be reassigned.');const inspector=store.users.find(user=>user.id===req.body.inspectorId&&user.role==='inspector'&&user.inspectionCompanyId===req.user.inspectionCompanyId);if(!inspector)return fail(res,400,'Choose an inspector from your company.');job.inspectorId=inspector.id;job.scheduledDate=req.body.scheduledDate||job.scheduledDate;notify(inspector.id,'An inspection was assigned to you.');res.json({job});});
  app.post('/api/inspection/jobs/:id/start',requireLogin,requireRole('inspector'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectorId===req.user.id);if(!job)return fail(res,404,'Assigned inspection job not found.');job.status='in_progress';res.json({job});});
  app.post('/api/inspection/jobs/:id/submit',requireLogin,requireRole('inspector'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectorId===req.user.id);if(!job)return fail(res,404,'Assigned inspection job not found.');const photos=req.body.photos||[];const items=req.body.items||[];const checklistComplete=config.inspectionChecklist.every(key=>items.some(item=>item.key===key&&['pass','fail','na'].includes(item.result)));if(photos.length<4||!checklistComplete)return fail(res,400,'Add at least 4 photos and answer every checklist item.');job.status='submitted';job.result=items.some(item=>item.result==='fail')?'failed':(req.body.findings||[]).length?'passed_with_notes':'passed';job.photos=photos;job.items=items;job.findings=req.body.findings||[];job.notes=req.body.notes||'';job.meterReading=Number(req.body.meterReading)||0;job.submittedAt=Date.now()+store.offsetMs;res.json({job});});
  app.post('/api/inspection/jobs/:id/cannot-perform',requireLogin,requireRole('inspector','inspection_admin'),(req,res)=>{const job=store.jobs.find(item=>item.id===req.params.id&&(req.user.role==='inspector'?item.inspectorId===req.user.id:item.inspectionCompanyId===req.user.inspectionCompanyId));if(!job)return fail(res,404,'Inspection job not found.');if(['approved','cancelled','could_not_be_performed'].includes(job.status))return fail(res,400,'This inspection is already closed.');const reason=String(req.body.reason||'').trim();const atFault=req.body.atFault||'nobody';if(!reason||!['owner','renter','nobody'].includes(atFault))return fail(res,400,'Add a reason and choose who was at fault.');job.status='could_not_be_performed';job.cannotPerformReason=reason;job.atFault=atFault;notify('u-admin',`Inspection could not be performed: ${reason}`);if(job.rentalId&&atFault!=='nobody'){const rental=store.rentals.find(item=>item.id===job.rentalId);const companyId=atFault==='owner'?rental?.ownerCompanyId:rental?.renterCompanyId;notify(store.users.find(user=>user.companyId===companyId)?.id,`An inspection could not be performed: ${reason}`);}res.json({job});});
  app.post('/api/inspection/jobs/:id/approve',requireLogin,requireRole('inspection_admin'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectionCompanyId===req.user.inspectionCompanyId);if(!job||job.status!=='submitted')return fail(res,400,'This report is not ready for review.');job.status='approved';job.approvedAt=Date.now()+store.offsetMs;const e=store.equipment.find(item=>item.id===job.equipmentId);postLedger('inspection_job_earned',withCompanyAccounts(inspectionEarned(job.basePrice,job.customerTotal),e?.ownerCompanyId,job.inspectionCompanyId),{jobId:job.id,inspectionCompanyId:job.inspectionCompanyId});if(e&&job.type==='certification'&&job.result!=='failed'){e.listingStatus='published';e.unitStatus='available';e.baselineValidUntil=job.approvedAt+config.baselineValidityMs;e.lastBaselineDate=job.approvedAt;}if(e&&job.type==='certification'&&job.result==='failed'){e.listingStatus='paused';e.unitStatus='needs_recertification';}if(e&&job.type==='return'){const rental=store.rentals.find(r=>r.id===job.rentalId);if(rental){rental.returnReportApproved=true;rental.newDamage=(job.findings||[]).some(f=>f.classification==='new_damage');rental.damageCost=(job.findings||[]).filter(f=>f.classification==='new_damage').reduce((sum,f)=>sum+Number(f.estimatedCost||0),0);if(rental.newDamage){if(Date.now()+store.offsetMs>rental.claimWindowEndsAt)rental.claimWindowEndsAt=Math.min(Date.now()+store.offsetMs+config.claimWindowExtensionMs,rental.receiptAt+config.claimHardStopMs);rental.status='settlement';}else{finishRental(rental,0);}}}res.json({job,equipment:e||null});});
  app.post('/api/inspection/jobs/:id/rework',requireLogin,requireRole('inspection_admin'),(req,res)=>{const job=store.jobs.find(j=>j.id===req.params.id&&j.inspectionCompanyId===req.user.inspectionCompanyId);if(!job||job.status!=='submitted')return fail(res,404,'Inspection report not found.');job.status='rework_requested';job.reworkNote=req.body.note||'Please add the missing report details.';res.json({job});});
  app.get('/api/rentals',requireLogin,(req,res)=>{const rentals=store.rentals.filter(r=>req.user.role==='admin'||r.renterCompanyId===req.user.companyId||r.ownerCompanyId===req.user.companyId);if(rentals.some(ensureReturnCode))res.locals.persistState=true;res.json({rentals:rentals.map(r=>rentalView(r,req.user))});});
  app.post('/api/rentals',requireLogin,requireRole('company'),(req,res)=>{
    const equipment=store.equipment.find(item=>item.id===req.body.equipmentId);
    if(!equipment)return fail(res,404,'Equipment not found.');
    const company=store.companies.find(item=>item.id===req.user.companyId);
    if(!company||company.status!=='approved')return fail(res,403,'Your company is not verified yet.');
    if(company.type==='owner')return fail(res,403,'Your company is not approved to rent equipment.');
    if(equipment.ownerCompanyId===req.user.companyId)return fail(res,400,'You cannot rent your own equipment.');
    if(equipment.listingStatus!=='published'||equipment.unitStatus!=='available')return fail(res,400,'This equipment is waiting for re-certification.');
    if(store.rentals.some(r=>r.equipmentId===equipment.id&&r.renterCompanyId===company.id&&!['completed','rejected','cancelled','expired'].includes(r.status)))return fail(res,409,'You already have a rental request for this equipment. Open your rentals to follow its status.');
    const start=new Date(req.body.startDate).getTime(),end=new Date(req.body.endDate).getTime();
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return fail(res,400,'Choose valid rental dates.');
    if(String(req.body.startDate)<cairoDate(Date.now()+config.minimumLeadTimeMs))return fail(res,400,'Start date must be at least 72 hours (3 days) from now.');
    const taken=store.rentals.some(r=>r.equipmentId===equipment.id&&['payment','handover','active','return','inspection','settlement'].includes(r.status)&&start<=new Date(r.endDate).getTime()&&end>=new Date(r.startDate).getTime());
    if(taken)return fail(res,409,'Those dates are already reserved.');
    let exposure=equipment.declaredValue;
    for(const current of store.rentals)if(current.renterCompanyId===company.id&&['payment','handover','active','return','inspection','settlement'].includes(current.status)){const held=store.equipment.find(item=>item.id===current.equipmentId);exposure+=held?.declaredValue||0;}
    if(exposure>company.exposureLimit)return fail(res,400,'This rental is above your company limit.');
    const days=Math.floor((end-start)/config.dayMs)+1;
    const pricingUnit=['day','month','year'].includes(req.body.pricingUnit)?req.body.pricingUnit:'day';
    const listedPrice=calculateRentalPrice({dailyRate:equipment.dailyRate,days,pricingUnit,monthlyDiscountBps:equipment.monthlyDiscountBps||0,yearlyDiscountBps:equipment.yearlyDiscountBps||0});
    const offerUnitRate=req.body.offerUnitRate===undefined?listedPrice.unitRate:Number(req.body.offerUnitRate);
    if(!Number.isSafeInteger(offerUnitRate)||offerUnitRate<=0)return fail(res,400,'Enter a valid offer for the selected rental period.');
    const quotePrice=calculateRentalPrice({dailyRate:equipment.dailyRate,days,pricingUnit,monthlyDiscountBps:equipment.monthlyDiscountBps||0,yearlyDiscountBps:equipment.yearlyDiscountBps||0,unitRate:offerUnitRate});
    const inspectionCompany=store.inspectionCompany;
    const quote=calculateQuote({dailyRate:equipment.dailyRate,days,rentAmount:quotePrice.rent,pricingUnit,pricingUnits:quotePrice.pricingUnits,unitRate:quotePrice.unitRate,listedUnitRate:quotePrice.listedUnitRate,discountAmount:quotePrice.discountAmount,returnPrice:inspectionCompany.returnPrice});
    const now=Date.now()+store.offsetMs;
    const rental={id:store.createId('rental'),equipmentId:equipment.id,ownerCompanyId:equipment.ownerCompanyId,renterCompanyId:company.id,status:'requested',startDate:req.body.startDate,endDate:req.body.endDate,days,listedDailyRate:equipment.dailyRate,pricingUnit,pricingUnits:quotePrice.pricingUnits,pricingDiscountBps:quotePrice.discountBps,listedRate:listedPrice.unitRate,agreedRate:offerUnitRate,quote,inspectionCompanyId:inspectionCompany.id,turn:'owner',requestExpiresAt:now+config.requestExpiryMs,createdAt:now};
    store.rentals.unshift(rental);
    store.offers.push({id:store.createId('offer'),rentalId:rental.id,side:'renter',amount:offerUnitRate,status:'open',createdAt:now,unit:pricingUnit,expiresAt:now+config.requestExpiryMs});
    notify(store.users.find(user=>user.companyId===equipment.ownerCompanyId)?.id,'New rental request for '+equipment.name);
    res.status(201).json({rental:rentalView(rental,req.user)});
  });
  app.get('/api/rentals/:id',requireLogin,(req,res)=>{const rental=findRental(req,res);if(!rental)return;if(ensureReturnCode(rental))res.locals.persistState=true;res.json({rental:rentalView(rental,req.user),equipment:store.equipment.find(e=>e.id===rental.equipmentId)});});
  app.post('/api/rentals/:id/agreement-code',requireLogin,requireRole('company'),async(req,res)=>{const rental=store.rentals.find(item=>item.id===req.params.id);if(!rental||!['agreement','payment'].includes(rental.status)||![rental.ownerCompanyId,rental.renterCompanyId].includes(req.user.companyId))return fail(res,404,'Agreement not found.');if(!mailIsConfigured())return fail(res,503,'Agreement email delivery is not configured. No code was sent.');const side=req.user.companyId===rental.renterCompanyId?'renter':'owner';if(rental.agreementConfirmedAt?.[side])return fail(res,409,'You have already confirmed this rental agreement.');rental.agreementCodeRecords=rental.agreementCodeRecords||{};const prior=rental.agreementCodeRecords[side];if(prior?.sentAt&&Date.now()-prior.sentAt<60_000)return fail(res,429,'Wait one minute before requesting another code.');const code=String(randomInt(0,1_000_000)).padStart(6,'0');rental.agreementCodeRecords[side]={hash:createHash('sha256').update(code).digest('hex'),expiresAt:Date.now()+10*60_000,sentAt:Date.now(),attempts:0};try{await sendTransactionalEmail({to:req.user.email,subject:'EquipLink rental agreement code',html:`<p>Your one-time code to confirm the rental agreement is <strong>${code}</strong>.</p><p>It expires in 10 minutes. Do not share this code.</p>`});res.json({sent:true,message:`A confirmation code was sent to ${req.user.email}.`});}catch(error){delete rental.agreementCodeRecords[side];console.error('Agreement code email failed:',error.message);fail(res,503,'The confirmation email could not be sent. Please try again.');}});
  app.post('/api/rentals/:id/actions',requireLogin,(req,res)=>{const rental=findRental(req,res);if(!rental)return;const side=req.user.companyId===rental.renterCompanyId?'renter':req.user.companyId===rental.ownerCompanyId?'owner':req.user.role==='admin'?'admin':null;const action=req.body.action;if(action==='decide_claim'&&req.user.role==='admin'&&!adminHasPermission(req.user,'claims'))return fail(res,403,'Your administrator account does not have permission for this action.');const offerCount=store.offers.filter(offer=>offer.rentalId===rental.id&&offer.side===side).length;const permitted=allowedActions(rental.status,side,{isTurn:rental.turn===side,offerCount,returnCodeVerified:Boolean(rental.returnCodeVerifiedAt),returnWindowOpen:cairoDate(Date.now()+store.offsetMs)>=rental.endDate,earlyReturnTurn:rental.earlyReturnTurn});if(!permitted.includes(action)&&!(action==='decide_claim'&&req.user.role==='admin'&&rental.status==='settlement'))return fail(res,400,'This action is not available now.');if(action==='raise_claim'&&store.claims.some(claim=>claim.rentalId===rental.id))return fail(res,400,'A claim has already been raised for this rental.');if(action==='raise_claim'&&(!rental.returnReportApproved||!rental.newDamage))return fail(res,400,'A damage claim requires an approved return report with documented new damage.');if(['accept_claim','object_claim'].includes(action)&&!store.claims.some(claim=>claim.rentalId===rental.id&&claim.status==='raised'))return fail(res,400,'There is no open claim.');
    if(['request_early_return','counter_early_return'].includes(action)){const returnDate=String(req.body.returnDate||'');const refundAmount=Number(req.body.refundAmount);const cap=earlyReturnRefundCap(rental,returnDate);if(cap<=0||!Number.isSafeInteger(refundAmount)||refundAmount<0||refundAmount>cap)return fail(res,400,'Choose a valid early return date and a refund no greater than the unused rental amount.');if(action==='counter_early_return'&&(rental.earlyReturnOffers||[]).filter(offer=>offer.side===side).length>=config.maxOffersPerSide)return fail(res,409,'No more early return counteroffers are available.');}
    if(action==='accept_early_return'){const proposal=(rental.earlyReturnOffers||[]).at(-1);if(!proposal||proposal.side===side)return fail(res,409,'There is no offer from the other party to accept.');if(earlyReturnRefundCap(rental,proposal.returnDate)<proposal.refundAmount)return fail(res,409,'That return date has passed or the offer is no longer valid. Send a new counteroffer.');}
    if(action==='confirm_agreement'){const code=String(req.body.otp||'');const record=rental.agreementCodeRecords?.[side];if(!/^\d{6}$/.test(code)||!record||record.expiresAt<Date.now()||record.attempts>=5)return fail(res,400,'Request a current email confirmation code first.');record.attempts++;const supplied=createHash('sha256').update(code).digest();const expected=Buffer.from(record.hash,'hex');if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return fail(res,400,'The confirmation code is incorrect. Request a new one if it expired.');delete rental.agreementCodeRecords[side];}
    if(action==='confirm_handover'){
      const confirmations=rental.handoverConfirmations||[];
      if(!['owner','renter'].includes(side))return fail(res,403,'Only the rental companies can confirm handover.');
      if(confirmations.includes(side))return fail(res,409,'You have already confirmed this handover.');
      if(side==='owner'&&String(req.body.otp||'')!==rental.handoverCode)return fail(res,400,'The handover code does not match.');
      if(side==='renter'&&!confirmations.includes('owner'))return fail(res,409,'The owner must verify the renter’s handover code first.');
    }
    if(action==='confirm_return_code'){
      if(side!=='renter')return fail(res,403,'Only the renter can confirm the return code.');
      if(rental.earlyReturn&&cairoDate(Date.now()+store.offsetMs)<rental.earlyReturnDate)return fail(res,409,'The agreed early return date has not arrived yet.');
      if(rental.returnCodeVerifiedAt)return fail(res,409,'The return code has already been confirmed.');
      const suppliedCode=normalizeVerificationCode(req.body.otp);const expectedCode=normalizeVerificationCode(rental.returnCode);
      if(!/^\d{6}$/.test(expectedCode)||suppliedCode!==expectedCode)return fail(res,400,'The return code does not match. Check the six digits shown to the owner and try again.');
    }
    if(action==='confirm_receipt'&&!rental.returnCodeVerifiedAt)return fail(res,409,'The renter must verify the return code before you confirm receipt.');
    const record=(event)=>store.events.unshift({id:store.createId('event'),rentalId:rental.id,userId:req.user.id,event,createdAt:Date.now()+store.offsetMs});
    if(action==='accept'){store.offers.filter(o=>o.rentalId===rental.id&&o.status==='open').forEach(o=>o.status='accepted');rental.status='agreement';rental.turn=null;const equipment=store.equipment.find(item=>item.id===rental.equipmentId);const inspectionCompany=store.inspectionCompanies.find(company=>company.id===rental.inspectionCompanyId)||store.inspectionCompany;rental.quote=quoteRental(rental,equipment,inspectionCompany);}
    if(action==='counter'){const amount=Number(req.body.amount);if(!Number.isSafeInteger(amount)||amount<=0)return fail(res,400,'Enter a positive rental rate in EGP for the selected period.');store.offers.filter(o=>o.rentalId===rental.id&&o.status==='open').forEach(o=>o.status='countered');const now=Date.now()+store.offsetMs;store.offers.push({id:store.createId('offer'),rentalId:rental.id,side,amount,status:'open',createdAt:now,expiresAt:now+config.offerValidityMs});rental.agreedRate=amount;rental.turn=side==='owner'?'renter':'owner';rental.status='negotiating';rental.offerExpiresAt=now+config.offerValidityMs;const equipment=store.equipment.find(item=>item.id===rental.equipmentId);const inspectionCompany=store.inspectionCompanies.find(company=>company.id===rental.inspectionCompanyId)||store.inspectionCompany;rental.quote=quoteRental(rental,equipment,inspectionCompany,amount);}
    if(action==='reject'||action==='withdraw'){rental.status=action==='reject'?'rejected':'cancelled';}
    if(action==='cancel'){if(rental.status==='handover')cancelPaidRental(rental,side);rental.status='cancelled';}
    if(action==='confirm_agreement'){const confirmedAt=Date.now()+store.offsetMs;rental.agreementConfirmations=rental.agreementConfirmations||[];rental.agreementConfirmedAt=rental.agreementConfirmedAt||{};if(!rental.agreementConfirmations.includes(side))rental.agreementConfirmations.push(side);rental.agreementConfirmedAt[side]=confirmedAt;if(!rental.agreementDueAt)rental.agreementDueAt=confirmedAt+config.agreementWindowMs;if(rental.agreementConfirmations.length===2){rental.status='payment';rental.paymentDueAt=confirmedAt+config.paymentWindowMs;const equipment=store.equipment.find(item=>item.id===rental.equipmentId);equipment.unitStatus='reserved';}}
    if(action==='confirm_handover'){rental.handoverConfirmations=rental.handoverConfirmations||[];rental.handoverConfirmedAt=rental.handoverConfirmedAt||{};if(!rental.handoverConfirmations.includes(side))rental.handoverConfirmations.push(side);rental.handoverConfirmedAt[side]=Date.now()+store.offsetMs;if(rental.handoverConfirmations.length===2){rental.status='active';const e=store.equipment.find(item=>item.id===rental.equipmentId);e.unitStatus='rented';}}
    if(action==='start_return')beginRentalReturn(rental);
    if(action==='request_early_return'){rental.earlyReturnOffers=[];rental.earlyReturnOffers.push({side,returnDate:String(req.body.returnDate),refundAmount:Number(req.body.refundAmount),createdAt:Date.now()+store.offsetMs});rental.earlyReturnTurn='owner';rental.status='early_return_negotiation';notify(store.users.find(user=>user.companyId===rental.ownerCompanyId)?.id,'The renter proposed an early return date and refund amount.');}
    if(action==='counter_early_return'){rental.earlyReturnOffers=rental.earlyReturnOffers||[];rental.earlyReturnOffers.push({side,returnDate:String(req.body.returnDate),refundAmount:Number(req.body.refundAmount),createdAt:Date.now()+store.offsetMs});rental.earlyReturnTurn=side==='owner'?'renter':'owner';notify(store.users.find(user=>user.companyId===(side==='owner'?rental.renterCompanyId:rental.ownerCompanyId))?.id,'The other company sent a counteroffer for the early return.');}
    if(action==='accept_early_return'){const proposal=(rental.earlyReturnOffers||[])[(rental.earlyReturnOffers||[]).length-1];beginRentalReturn(rental,proposal);notify(store.users.find(user=>user.companyId===(side==='owner'?rental.renterCompanyId:rental.ownerCompanyId))?.id,'The early return terms were accepted. The return handover can now continue.');}
    if(action==='reject_early_return'){rental.status='active';rental.earlyReturnTurn=null;notify(store.users.find(user=>user.companyId===(side==='owner'?rental.renterCompanyId:rental.ownerCompanyId))?.id,'The early return proposal was declined. The original rental remains active.');}
    if(action==='confirm_return_code'){rental.returnCodeVerifiedAt=Date.now()+store.offsetMs;rental.returnCodeVerifiedBy=req.user.companyId;}
    if(action==='confirm_receipt'){rental.status='inspection';rental.receiptAt=Date.now()+store.offsetMs;rental.claimWindowEndsAt=rental.receiptAt+config.claimWindowMs;const inspectionCompany=store.inspectionCompanies.find(company=>company.id===rental.inspectionCompanyId)||store.inspectionCompany;const returnPrice=inspectionCompany.returnPrice;const job={id:store.createId('job'),type:'return',equipmentId:rental.equipmentId,rentalId:rental.id,status:'pending_acceptance',inspectionCompanyId:inspectionCompany.id,basePrice:returnPrice,customerTotal:returnPrice+Math.round(returnPrice*config.inspectionMarginBps/10000),createdAt:Date.now()+store.offsetMs,acceptDueAt:Date.now()+store.offsetMs+config.inspectionAcceptanceMs,reportDueAt:Date.now()+store.offsetMs+config.returnInspectionDeadlineMs};store.jobs.unshift(job);rental.returnJobId=job.id;const e=store.equipment.find(item=>item.id===rental.equipmentId);e.unitStatus='awaiting_return_inspection';}
    if(action==='raise_claim'){const now=Date.now()+store.offsetMs;if(!rental.returnReportApproved||!rental.newDamage||now>rental.claimWindowEndsAt||now>rental.receiptAt+config.claimHardStopMs)return fail(res,400,'A claim is not available for this rental.');const repairCost=Number(req.body.repairCost)||rental.damageCost||0;const liability=calculateLiability(repairCost,store.equipment.find(e=>e.id===rental.equipmentId)?.declaredValue||0);const claim={id:store.createId('claim'),rentalId:rental.id,repairCost,liability,status:'raised',reason:req.body.reason||'',respondBy:now+config.claimResponseMs};store.claims.push(claim);rental.status='settlement';}
    if(action==='accept_claim'||action==='object_claim'){const claim=store.claims.find(c=>c.rentalId===rental.id);if(!claim)return fail(res,400,'There is no open claim.');claim.status=action==='accept_claim'?'accepted':'objected';if(action==='accept_claim'){claim.liability=approvedDamageAmount(claim,rental);finishRental(rental,claim.liability);}}
    if(action==='decide_claim'&&req.user.role==='admin'){const claim=store.claims.find(c=>c.rentalId===rental.id);if(!claim||claim.status!=='objected')return fail(res,400,'There is no objected claim.');claim.liability=approvedDamageAmount(claim,rental);claim.status='decided';claim.decidedAmount=Math.min(claim.liability,Math.max(0,Number(req.body.decidedAmount)||0));finishRental(rental,claim.decidedAmount);}
    record(action);notify(store.users.find(u=>u.companyId===(side==='owner'?rental.renterCompanyId:rental.ownerCompanyId))?.id,`Rental update: ${action.replaceAll('_',' ')}`);res.json({rental:rentalView(rental,req.user)});
  });
  app.get('/api/admin/statements',requireLogin,requireRole('admin','inspection_admin'),(req,res)=>res.json({statements:store.statements.filter(statement=>req.user.role==='admin'||statement.inspectionCompanyId===req.user.inspectionCompanyId)}));
  app.get('/api/inspection/statements',requireLogin,requireRole('inspection_admin'),(req,res)=>res.json({statements:store.statements.filter(statement=>statement.inspectionCompanyId===req.user.inspectionCompanyId)}));
  app.get('/api/admin/jobs',requireLogin,requireRole('admin'),(req,res)=>res.json({jobs:store.jobs.map(job=>({...job,equipment:store.equipment.find(item=>item.id===job.equipmentId)}))}));
  app.get('/api/admin/rentals',requireLogin,requireRole('admin'),(req,res)=>res.json({rentals:store.rentals.map(rental=>rentalView(rental,req.user))}));
  app.get('/api/admin/claims',requireLogin,requireRole('admin'),(req,res)=>res.json({claims:store.claims.map(claim=>({...claim,rental:store.rentals.find(rental=>rental.id===claim.rentalId)}))}));
  app.get('/api/admin/ledger',requireLogin,requireRole('admin'),(req,res)=>{const balances={};let balanced=true;for(const transaction of store.ledgerTransactions){if(!isBalanced(transaction.entries))balanced=false;for(const entry of transaction.entries){const change=entry.direction==='debit'?-entry.amount:entry.amount;balances[entry.account]=(balances[entry.account]||0)+change;}}res.json({balanced,transactions:store.ledgerTransactions,balances});});
  app.post('/api/admin/jobs/:id/penalty',requireLogin,requireRole('admin'),(req,res)=>{const job=store.jobs.find(item=>item.id===req.params.id);if(!job)return fail(res,404,'Inspection job not found.');const kind=req.body.kind;const basisPoints=kind==='no_show'&&job.lateAcceptance?config.inspectorNoShowPenaltyBps:kind==='late_report'&&job.lateReport?config.lateReportPenaltyBps:0;if(!basisPoints||job.status!=='approved')return fail(res,400,'Choose a valid penalty for an approved late job.');job.penalties=job.penalties||[];if(job.penalties.some(penalty=>penalty.kind===kind))return fail(res,400,'That penalty is already on this job.');const amount=bps(job.basePrice,basisPoints);job.penalties.push({kind,amount});job.penaltyAmount=job.penalties.reduce((sum,penalty)=>sum+penalty.amount,0);res.json({job});});
  app.post('/api/admin/statements/generate',requireLogin,requireRole('admin'),(req,res)=>{const inspectionCompanyId=req.body.inspectionCompanyId||store.inspectionCompany.id;const jobs=store.jobs.filter(job=>job.inspectionCompanyId===inspectionCompanyId&&job.status==='approved'&&!job.paid);if(!jobs.length)return fail(res,400,'There are no unpaid approved jobs for this inspection company.');const gross=jobs.reduce((sum,job)=>sum+job.basePrice,0);const penalties=jobs.reduce((sum,job)=>sum+(job.penaltyAmount||0),0);const holdback=bps(gross-penalties,config.holdbackBps);const statement={id:store.createId('statement'),inspectionCompanyId,gross,penalties,holdback,net:gross-penalties-holdback,status:'draft',jobIds:jobs.map(job=>job.id)};store.statements.unshift(statement);for(const job of jobs)job.statementId=statement.id;res.json({statement});});
  app.post('/api/admin/statements/:id/pay',requireLogin,requireRole('admin'),(req,res)=>{const statement=store.statements.find(item=>item.id===req.params.id);if(!statement)return fail(res,404,'Statement not found.');if(statement.status!=='draft')return fail(res,400,'This statement has already been paid.');const companyId=statement.inspectionCompanyId;postLedger('inspection_statement_paid',[{account:`PAYABLE_INSPECTION_CO:${companyId}`,direction:'debit',amount:statement.gross},{account:`WALLET:${companyId}`,direction:'credit',amount:statement.net},{account:`HOLDBACK:${companyId}`,direction:'credit',amount:statement.holdback},{account:'PLATFORM_REVENUE',direction:'credit',amount:statement.penalties}],{statementId:statement.id});statement.status='paid';statement.paidAt=Date.now()+store.offsetMs;statement.holdbackReleaseAt=statement.paidAt+config.holdbackReleaseMs;for(const job of store.jobs.filter(item=>statement.jobIds.includes(item.id)))job.paid=true;res.json({statement});});
  app.post('/api/admin/statements/:id/release-holdback',requireLogin,requireRole('admin'),(req,res)=>{const statement=store.statements.find(item=>item.id===req.params.id);if(!statement||statement.status!=='paid')return fail(res,404,'Paid statement not found.');if(!statement.holdback||statement.holdbackReleasedAt)return fail(res,409,'There is no holdback waiting for release.');if(Date.now()+store.offsetMs<statement.holdbackReleaseAt)return fail(res,409,'The holdback release date has not arrived.');postLedger('inspection_holdback_released',[{account:`HOLDBACK:${statement.inspectionCompanyId}`,direction:'debit',amount:statement.holdback},{account:`WALLET:${statement.inspectionCompanyId}`,direction:'credit',amount:statement.holdback}],{statementId:statement.id,inspectionCompanyId:statement.inspectionCompanyId});statement.holdbackReleasedAt=Date.now()+store.offsetMs;res.json({statement});});
  app.get('/api/notifications',requireLogin,(req,res)=>res.json({notifications:store.notifications.filter(n=>n.userId===req.user.id)}));
  app.post('/api/notifications/read-all',requireLogin,(req,res)=>{for(const notification of store.notifications.filter(item=>item.userId===req.user.id))notification.read=true;res.json({updated:true});});
  app.post('/api/notifications/:id/read',requireLogin,(req,res)=>{const notification=store.notifications.find(item=>item.id===req.params.id&&item.userId===req.user.id);if(!notification)return fail(res,404,'Notification not found.');notification.read=true;res.json({notification});});
  app.get('/api/admin/overview',requireLogin,requireRole('admin'),(req,res)=>res.json({pendingCompanies:store.companies.filter(company=>company.status==='pending').length,activeRentals:store.rentals.filter(rental=>!['completed','cancelled','rejected','expired'].includes(rental.status)).length,openClaims:store.claims.filter(claim=>['raised','objected'].includes(claim.status)).length,jobs:store.jobs.length,lateJobs:store.jobs.filter(job=>job.lateAcceptance||job.lateReport).length,pendingStatements:store.statements.filter(statement=>statement.status==='draft').length,escrowBalance:getAccountBalance('ESCROW')}));
  app.post('/api/dev/advance-time',requireLogin,requireRole('admin'),(req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');const hours=Number(req.body.hours);if(!hours||hours<0)return fail(res,400,'Enter a positive number of hours.');store.offsetMs+=hours*config.hourMs;sweepDemo();res.json({offsetMs:store.offsetMs});});
  app.post('/api/dev/reset',requireLogin,requireRole('admin'),(req,res)=>{if(process.env.NODE_ENV==='production')return fail(res,404,'This page is not available.');const fresh=createStore();for(const key of Object.keys(store))delete store[key];Object.assign(store,fresh);Object.defineProperty(store,'inspectionCompany',{enumerable:true,configurable:true,get(){return this.inspectionCompanies.find(company=>company.isActive)||this.inspectionCompanies[0];}});res.json({reset:true});});
  return app;
}

// Applies expiries, automatic claim acceptance, baseline expiry, and holdback release.
export function sweepDemo(){
  const now=Date.now()+store.offsetMs;
  for(const rental of store.rentals){
    if(rental.status==='requested'&&rental.requestExpiresAt<=now)rental.status='expired';
    if(rental.status==='negotiating'&&rental.offerExpiresAt<=now)rental.status='expired';
    if(rental.status==='agreement'&&rental.agreementDueAt&&rental.agreementDueAt<=now)rental.status='expired';
    if(rental.status==='payment'&&rental.paymentDueAt<=now){rental.status='expired';const item=store.equipment.find(e=>e.id===rental.equipmentId);if(item)item.unitStatus='available';}
    const claim=store.claims.find(item=>item.rentalId===rental.id);
    if(['inspection','settlement'].includes(rental.status)&&rental.receiptAt&&!claim){const approvedReturn=store.jobs.find(job=>job.id===rental.returnJobId&&job.type==='return'&&job.status==='approved');if(approvedReturn){rental.returnReportApproved=true;rental.newDamage=(approvedReturn.findings||[]).some(finding=>finding.classification==='new_damage');rental.damageCost=(approvedReturn.findings||[]).filter(finding=>finding.classification==='new_damage').reduce((sum,finding)=>sum+Number(finding.estimatedCost||0),0);if(!rental.newDamage){finishRental(rental,0);continue;}rental.status='settlement';}}
    if(claim?.status==='raised'&&claim.respondBy<=now){claim.liability=approvedDamageAmount(claim,rental);claim.status='accepted';finishRental(rental,claim.liability);}
    const hardStop=rental.receiptAt&&rental.receiptAt+config.claimHardStopMs<=now;
    const claimEnded=rental.returnReportApproved&&rental.claimWindowEndsAt<=now;
    if(['inspection','settlement'].includes(rental.status)&&!claim&&rental.receiptAt&&(hardStop||claimEnded)){if(!rental.returnReportApproved){rental.newDamage=true;postLedger('unperformed_return_reserve_reversed',withCompanyAccounts(reverseReturnReserve(rental.quote.renterInspectionShare,rental.quote.ownerInspectionShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});postLedger('unperformed_return_share_refund_payable',[{account:'ESCROW',direction:'debit',amount:rental.quote.renterInspectionShare},{account:'CUSTOMER_REFUND_PAYABLE',direction:'credit',amount:rental.quote.renterInspectionShare}],{rentalId:rental.id});rental.returnShareReversed=true;}finishRental(rental,0);}
  }
  for(const item of store.equipment){
    if(!item.baselineValidUntil)continue;
    const ownerUser=store.users.find(user=>user.companyId===item.ownerCompanyId);
    item.remindersSent=item.remindersSent||{};
    if(item.baselineValidUntil<=now){item.listingStatus='paused';item.unitStatus='needs_recertification';continue;}
    if(item.baselineValidUntil-now<=config.baselineReminder14Ms&&!item.remindersSent.fourteenDays){notify(ownerUser?.id,`Certification expires soon: ${item.name}`);item.remindersSent.fourteenDays=true;}
    if(item.baselineValidUntil-now<=config.baselineReminder7Ms&&!item.remindersSent.sevenDays){notify(ownerUser?.id,`Certification expires in 7 days: ${item.name}`);item.remindersSent.sevenDays=true;}
  }
  for(const job of store.jobs){if(job.status==='pending_acceptance'&&job.createdAt+config.inspectionAcceptanceMs<=now)job.lateAcceptance=true;if(job.type==='return'&&job.status!=='approved'&&job.createdAt+config.returnInspectionDeadlineMs<=now)job.lateReport=true;}
}

// Finishes the mock money outcome and records the deposit shortfall if needed.
function approvedDamageAmount(claim,rental){const equipment=store.equipment.find(item=>item.id===rental.equipmentId);return calculateLiability(claim.repairCost,equipment?.declaredValue||0);}
function returnInspectionFailed(rental){return Boolean(store.jobs.find(job=>job.id===rental.returnJobId)?.result==='failed');}
function finishRental(rental,deduction){
  const result=settleDeposit(rental.quote.deposit,deduction);
  const earlyRefund=Number(rental.earlyReturnRefundAmount)||0;
  rental.deduction=deduction;rental.depositRefund=result.refund;rental.earlyReturnRefundAmount=earlyRefund;rental.refund=result.refund+earlyRefund;rental.shortfall=result.shortfall;
  const legacyProtection=Number(rental.quote.protectionFee)||0;
  rental.ownerPayout=rental.quote.rent+legacyProtection-rental.quote.ownerCommission+result.appliedDeduction-(rental.returnShareReversed?0:rental.quote.ownerInspectionShare)-earlyRefund;
  rental.platformRevenue=rental.quote.serviceFee+rental.quote.ownerCommission+rental.quote.platformMarginOnInspection;
  const ownerAccount=`WALLET:${rental.ownerCompanyId}`;
  postLedger('rental_settlement',withCompanyAccounts(rentalSettled(rental.quote.rent+rental.quote.serviceFee+legacyProtection-earlyRefund,rental.quote.rent+legacyProtection-rental.quote.ownerCommission-earlyRefund,rental.quote.serviceFee+rental.quote.ownerCommission),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});
  if(!rental.returnShareReversed)postLedger('owner_inspection_share_recovered',withCompanyAccounts(ownerShareRecovered(rental.quote.ownerInspectionShare),rental.ownerCompanyId),{rentalId:rental.id});
  postLedger('deposit_refund_payable_created',withCompanyAccounts(depositReleased(rental.quote.deposit,result.appliedDeduction,earlyRefund),rental.ownerCompanyId),{rentalId:rental.id});
  rental.payoutStatus=getAccountBalance(ownerAccount)>0?'awaiting_payout_provider':'not_due';
  rental.refundStatus=renterRefundDue(rental)>0?'awaiting_refund_provider':'not_due';
  rental.status='completed';rental.completedAt=Date.now()+store.offsetMs;rental.depositStatus=rental.refundStatus==='not_due'?'released':'refund_pending';
  const equipment=store.equipment.find(item=>item.id===rental.equipmentId);
  if(equipment){const needsRecertification=Boolean(rental.newDamage||deduction>0||returnInspectionFailed(rental));equipment.unitStatus=needsRecertification?'needs_recertification':'available';if(needsRecertification)equipment.listingStatus='paused';}
}
function reconcileCompletedDamagedEquipment(){let changed=false;const equipmentIds=new Set(store.rentals.filter(rental=>rental.status==='completed'&&(rental.newDamage||Number(rental.deduction)>0||returnInspectionFailed(rental))).map(rental=>rental.equipmentId));for(const equipmentId of equipmentIds){const lastUnsafeReturn=store.rentals.filter(rental=>rental.equipmentId===equipmentId&&rental.status==='completed'&&(rental.newDamage||Number(rental.deduction)>0||returnInspectionFailed(rental))).reduce((latest,rental)=>Math.max(latest,Number(rental.completedAt)||0),0);const lastPassingRecertification=store.jobs.filter(job=>job.equipmentId===equipmentId&&job.type==='certification'&&job.status==='approved'&&job.result!=='failed').reduce((latest,job)=>Math.max(latest,Number(job.approvedAt)||0),0);const equipment=store.equipment.find(item=>item.id===equipmentId);if(lastPassingRecertification>lastUnsafeReturn){if(equipment&&(equipment.unitStatus!=='available'||equipment.listingStatus!=='published')){equipment.unitStatus='available';equipment.listingStatus='published';changed=true;}continue;}if(equipment&&(equipment.unitStatus!=='needs_recertification'||equipment.listingStatus!=='paused')){equipment.unitStatus='needs_recertification';equipment.listingStatus='paused';changed=true;}}return changed;}

// Reverses inspection reserves and returns the correct amounts on cancellation.
function cancelPaidRental(rental,side){const renterShare=rental.quote.renterInspectionShare;const ownerShare=rental.quote.ownerInspectionShare;const legacyProtection=Number(rental.quote.protectionFee)||0;postLedger('cancel_reverse_return_reserve',withCompanyAccounts(reverseReturnReserve(renterShare,ownerShare),rental.ownerCompanyId,rental.inspectionCompanyId),{rentalId:rental.id});let refund=0;let ownerCredit=0;let platformCredit=0;if(side==='owner'){refund=rental.quote.totalPaidByRenter;}else{const hoursUntilStart=new Date(rental.startDate).getTime()-(Date.now()+store.offsetMs);const refundBps=hoursUntilStart>=config.cancellationFullRefundMs?config.cancellationFullRefundBps:hoursUntilStart>=config.cancellationPartialRefundMs?config.cancellationPartialRefundBps:0;const rentRefund=bps(rental.quote.rent,refundBps);const protectionRefund=bps(legacyProtection,refundBps);refund=rental.quote.deposit+renterShare+rentRefund+protectionRefund;const retainedRent=rental.quote.rent-rentRefund;const retainedProtection=legacyProtection-protectionRefund;const commission=bps(retainedRent+retainedProtection,config.ownerCommissionBps);ownerCredit=retainedRent+retainedProtection-commission;platformCredit=rental.quote.serviceFee+commission;}postLedger('rental_cancelled',withCompanyAccounts(rentalCancelled(rental.quote.totalPaidByRenter,refund,ownerCredit,platformCredit),rental.ownerCompanyId),{rentalId:rental.id});rental.refund=refund;rental.refundStatus=refund>0?'awaiting_refund_provider':'not_due';rental.cancelledBy=side;rental.depositStatus=refund>0?'refund_pending':'released';rental.payoutStatus=ownerCredit>0?'awaiting_payout_provider':'not_due';const equipment=store.equipment.find(item=>item.id===rental.equipmentId);if(equipment&&equipment.unitStatus==='reserved')equipment.unitStatus='available';}

// Calculates an account's credit-minus-debit balance from its posted entries.
function getAccountBalance(account){let balance=0;for(const transaction of store.ledgerTransactions){for(const entry of transaction.entries){if(entry.account===account)balance+=entry.direction==='credit'?entry.amount:-entry.amount;}}return balance;}
function ensureWalletAccount(companyId){const legacy=`OWNER_WALLET:${companyId}`;const amount=getAccountBalance(legacy);if(amount<=0)return false;postLedger('wallet_balance_migrated',[{account:legacy,direction:'debit',amount},{account:`WALLET:${companyId}`,direction:'credit',amount}],{companyId});return true;}
