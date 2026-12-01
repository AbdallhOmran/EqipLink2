// Persists the API's working model as rows in the relational business tables.
// A legacy JSON snapshot is read once during migration and retained as a backup.
import { readFile } from 'node:fs/promises';
import { createStore, store } from '../data/store.js';
import { pool, query } from './pool.js';

const stateId=String(process.env.APP_STATE_ID||(process.env.NODE_ENV==='production'?'equiplink-production':'equiplink-demo'));
let requestQueue=Promise.resolve();

const payloadTables=['companies','inspection_companies','users','equipment','rentals','offers','payments','auth_tokens','claims','statements','inspection_jobs','ledger_transactions','rental_events','notifications'];
const deleteOrder=['auth_tokens','ledger_entries','ledger_transactions','ledger_accounts','inspection_items','inspection_photos','inspection_findings','equipment_photos','agreements','handovers','rental_events','notifications','offers','claims','inspection_jobs','statements','payments','rentals','equipment','users','inspection_companies','companies'];

// Creates the existing schema, migrates a matching legacy snapshot once, and then uses row tables.
export async function initializeDatabase(){
  if(!pool)return;
  const schema=await readFile(new URL('../../schema.sql',import.meta.url),'utf8');
  await query(schema);
  await query("CREATE TABLE IF NOT EXISTS auth_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('verify_email','reset_password')), expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  for(const table of payloadTables){
    await query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb`);
    await query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0`);
  }
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT');
  await query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT true');
  await query('ALTER TABLE companies ADD COLUMN IF NOT EXISTS phone TEXT');
  await query('ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_order_id TEXT, ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT, ADD COLUMN IF NOT EXISTS provider_intention_id TEXT');
  await query('CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_transaction_uq ON payments(provider_transaction_id) WHERE provider_transaction_id IS NOT NULL');
  await query('CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_order_uq ON payments(provider_order_id) WHERE provider_order_id IS NOT NULL');
  await query('CREATE TABLE IF NOT EXISTS equiplink_store_meta (id TEXT PRIMARY KEY, offset_ms BIGINT NOT NULL DEFAULT 0, next_id BIGINT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SET CONSTRAINTS ALL DEFERRED');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);
    const rows=await client.query('SELECT count(*)::int AS count FROM users');
    if(rows.rows[0].count>0){
      await loadNormalized(client);
    }else{
      const legacy=await client.query('SELECT data FROM demo_state WHERE id=$1',[stateId]);
      if(legacy.rowCount)restoreStore(legacy.rows[0].data);
      else restoreStore(snapshot(createStore()));
      await saveNormalized(client,store);
    }
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
}

// Saves timer changes to relational rows.
export async function persistCurrentState(){
  if(!pool)return;
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query('SET CONSTRAINTS ALL DEFERRED');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);await saveNormalized(client,store);await client.query('COMMIT');}
  catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
}

// Refreshes the latest database state before scheduled in-memory changes, so an older server snapshot cannot restore removed records.
export async function updateCurrentState(update){
  const previous=requestQueue;let unlock;requestQueue=new Promise(resolve=>{unlock=resolve;});await previous;
  let client;
  try{
    if(!pool){await update();return;}
    client=await pool.connect();await client.query('BEGIN');await client.query('SET CONSTRAINTS ALL DEFERRED');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);await loadNormalized(client);await update();await saveNormalized(client,store);await client.query('COMMIT');
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client?.release();unlock();}
}

// Locks the snapshot across processes, hydrates before each request, and commits successful writes atomically.
export function attachStatePersistence(app){
  if(!pool)return;
  app.use('/api',(request,response,next)=>{
    const previous=requestQueue;
    let unlock;requestQueue=new Promise(resolve=>{unlock=resolve;});
    previous.then(async()=>{
      let client;let released=false;let finished=false;
      const release=()=>{if(released)return;released=true;unlock();};
      const rollback=async()=>{if(finished)return;finished=true;if(client){await client.query('ROLLBACK').catch(()=>{});client.release();client=null;}release();};
      response.on('finish',()=>{if(!finished)void rollback();});
      response.on('close',()=>{if(!finished)void rollback();});
      try{
        client=await pool.connect();
        await client.query('BEGIN');
        await client.query('SET CONSTRAINTS ALL DEFERRED');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);
        await loadNormalized(client);
        const sendJson=response.json.bind(response);
        let sent=false;
        response.json=(body)=>{
          if(sent)return sendJson(body);
          sent=true;
          const write=request.method!=='GET'&&(response.statusCode<400||response.locals.persistState===true);
          (async()=>{
            if(write)await saveNormalized(client,store);
            await client.query('COMMIT');finished=true;client.release();client=null;release();sendJson(body);
          })().catch(async error=>{
            if(client)await client.query('ROLLBACK').catch(()=>{});
            if(client)client.release();client=null;finished=true;release();
            response.status(500);sendJson({error:'Your change could not be saved. Please try again.'});
            console.error('Database transaction failed:',error.message);
          });
          return response;
        };
        next();
      }catch(error){
        if(client)await client.query('ROLLBACK').catch(()=>{});
        if(client)client.release();client=null;finished=true;release();
        console.error('Database request failed:',error.message);
        response.status(503).json({error:'The database could not complete this request. Please try again.'});
      }
    }).catch(error=>{release();console.error('Request queue failed:',error.message);response.status(503).json({error:'The database could not complete this request.'});});
  });
}

async function loadNormalized(client){
  const rows=Object.fromEntries(payloadTables.map(table=>[table,[]]));
  const payloadQuery=payloadTables.map(table=>`SELECT '${table}' AS table_name,payload,position,id FROM ${table}`).join(' UNION ALL ');
  const payloadResult=await client.query(`${payloadQuery} ORDER BY table_name,position,id`);
  for(const row of payloadResult.rows)rows[row.table_name].push(row.payload);
  const meta=await client.query('SELECT offset_ms,next_id FROM equiplink_store_meta WHERE id=$1',[stateId]);
  const base=createStore({seedDemo:false});
  base.companies=rows.companies;base.inspectionCompanies=rows.inspection_companies;base.users=rows.users;base.equipment=rows.equipment;base.rentals=rows.rentals;base.offers=rows.offers;base.payments=rows.payments;base.authTokens=rows.auth_tokens;base.claims=rows.claims;base.statements=rows.statements;base.jobs=rows.inspection_jobs;base.ledgerTransactions=rows.ledger_transactions;base.events=rows.rental_events;base.notifications=rows.notifications;
  if(meta.rowCount){base.offsetMs=Number(meta.rows[0].offset_ms);base.nextId=Number(meta.rows[0].next_id);}
  restoreStore(snapshot(base));
}

async function saveNormalized(client,current){
  for(const table of deleteOrder)await client.query(`DELETE FROM ${table}`);
  const maps=[
    ['inspection_companies',current.inspectionCompanies||[],x=>[x.id,x.name,x.city||'Cairo',x.certificationPrice,x.returnPrice,x.isActive!==false]],
    ['companies',current.companies||[],x=>[x.id,x.name,x.type,x.status,x.tier||'verified',x.city||'Cairo',x.exposureLimit||0,x.rejectionReason||null,x.phone||null]],
    ['users',current.users||[],x=>[x.id,x.name,x.email,x.passwordHash,x.role,x.companyId||null,x.inspectionCompanyId||null,x.isActive!==false,x.phone||null,x.emailVerified!==false]],
    ['auth_tokens',current.authTokens||[],x=>[x.id,x.userId,x.tokenHash,x.kind,dateValue(x.expiresAt),dateValue(x.consumedAt),dateValue(x.createdAt)]],
    ['equipment',current.equipment||[],x=>[x.id,x.ownerCompanyId,x.name,x.category||'construction',x.city||'Cairo',Number(x.year)||2024,Number(x.hours)||0,x.serialNumber,x.description||'',x.declaredValue||0,x.dailyRate||0,x.listingStatus,x.unitStatus,x.baselineValidUntil?new Date(x.baselineValidUntil):null,x.lastBaselineJobId||null]],
    ['rentals',current.rentals||[],x=>[x.id,x.equipmentId,x.ownerCompanyId,x.renterCompanyId,x.status,x.startDate,x.endDate,x.days||1,x.listedRate||x.agreedRate||0,x.agreedRate||0,x.protectionPlan!==false,x.turn||null,dateValue(x.requestExpiresAt),dateValue(x.agreementDueAt),dateValue(x.paymentDueAt),dateValue(x.claimWindowEndsAt),x.handoverCode||null,JSON.stringify(x.quote||{}),x.depositStatus||null,x.deduction||null,x.shortfall||null,x.ownerPayout||null,x.refundPercent||null,x.cancelledBy||null,x.cancelReason||null,dateValue(x.receiptAt),dateValue(x.completedAt)]],
    ['offers',current.offers||[],x=>[x.id,x.rentalId,x.side,x.amount,x.status,dateValue(x.createdAt)||new Date()]],
    ['payments',current.payments||[],x=>[x.id,x.rentalId||null,x.equipmentId||null,x.payerCompanyId,x.kind,x.amount,x.method||'paymob',x.status,x.providerOrderId||null,x.providerTransactionId||null,x.providerIntentionId||null]],
    ['claims',current.claims||[],x=>[x.id,x.rentalId,x.repairCost||0,x.liability||0,x.status,x.reason||'',dateValue(x.respondBy),x.decidedAmount||null,x.decidedBy||null]],
    ['statements',current.statements||[],x=>[x.id,x.inspectionCompanyId,x.gross||0,x.penalties||0,x.holdback||0,x.net||0,x.status,dateValue(x.paidAt),dateValue(x.holdbackReleaseAt),x.holdbackReleased===true]],
    ['inspection_jobs',current.jobs||[],x=>[x.id,x.type,x.equipmentId,x.rentalId||null,x.inspectionCompanyId,x.inspectorId||null,x.status,dateValue(x.scheduledDate),dateValue(x.acceptDueAt),dateValue(x.reportDueAt),x.basePrice||0,Math.max(0,(x.customerTotal||0)-(x.basePrice||0)),x.customerTotal||0,x.result||null,x.meterReading||null,x.notes||null,x.reworkNote||null,x.cannotPerformReason||null,x.atFault||null,dateValue(x.submittedAt),dateValue(x.approvedAt),x.statementId||null,x.penaltyAmount||0]],
    ['ledger_transactions',current.ledgerTransactions||[],x=>[x.id,x.type,x.metadata?.rentalId||null,x.metadata?.jobId||null,x.metadata?.statementId||null,x.type]],
    ['rental_events',current.events||[],(x,index)=>[x.id||`${x.rentalId}:${x.createdAt}:${index}`,x.rentalId,x.userId||null,x.event||'update',JSON.stringify(x.params||{}),dateValue(x.createdAt)]],
    ['notifications',current.notifications||[],x=>[x.id,x.userId,x.message||'update',JSON.stringify(x.params||{}),x.link||null,x.read===true,dateValue(x.createdAt)]]
  ];
  const columns={
    auth_tokens:['id','user_id','token_hash','kind','expires_at','consumed_at','created_at'],
    inspection_companies:['id','name','city','certification_price','return_price','is_active'],companies:['id','name','type','status','tier','city','exposure_limit','rejection_reason','phone'],users:['id','name','email','password_hash','role','company_id','inspection_company_id','is_active','phone','email_verified'],
    equipment:['id','owner_company_id','name','category','city','year','hours','serial_number','description','declared_value','daily_rate','listing_status','unit_status','baseline_valid_until','last_baseline_job_id'],
    rentals:['id','equipment_id','owner_company_id','renter_company_id','status','start_date','end_date','days','listed_rate','agreed_rate','protection_plan','turn','request_expires_at','agreement_due_at','payment_due_at','claim_window_ends_at','handover_code','quote_json','deposit_status','deduction','shortfall','owner_payout','refund_percent','cancelled_by','cancel_reason','receipt_at','completed_at'],
    offers:['id','rental_id','side','amount','status','created_at'],payments:['id','rental_id','equipment_id','payer_company_id','kind','amount','method','status','provider_order_id','provider_transaction_id','provider_intention_id'],
    claims:['id','rental_id','repair_cost','liability','status','reason','respond_by','decided_amount','decided_by'],statements:['id','inspection_company_id','gross','penalties','holdback','net','status','paid_at','holdback_release_at','holdback_released'],
    inspection_jobs:['id','type','equipment_id','rental_id','inspection_company_id','inspector_id','status','scheduled_date','accept_due_at','report_due_at','base_price','margin','customer_total','result','meter_reading','notes','rework_note','cannot_perform_reason','at_fault','submitted_at','approved_at','statement_id','penalty_amount'],
    ledger_transactions:['id','type','rental_id','job_id','statement_id','description'],rental_events:['id','rental_id','actor_user_id','event_key','params_json','created_at'],notifications:['id','user_id','message_key','params_json','link','is_read','created_at']
  };
  for(const [table,list,build] of maps){
    const fields=columns[table];
    for(let index=0;index<list.length;index++){
      const values=build(list[index],index);values.push(JSON.stringify(list[index]),index);
      const names=[...fields,'payload','position'];
      const slots=names.map((_,i)=>`$${i+1}`).join(',');
      const updates=names.slice(1).map(name=>`${name}=EXCLUDED.${name}`).join(',');
      await client.query(`INSERT INTO ${table} (${names.join(',')}) VALUES (${slots}) ON CONFLICT (id) DO UPDATE SET ${updates}`,[...values]);
    }
  }
  for(const rental of current.rentals||[]){
    const agreement=rental.agreementConfirmedAt||{};
    await client.query('INSERT INTO agreements(rental_id,renter_confirmed_at,owner_confirmed_at) VALUES($1,$2,$3)',[rental.id,dateValue(agreement.renter),dateValue(agreement.owner)]);
    const handover=rental.handoverConfirmedAt||{};
    await client.query('INSERT INTO handovers(rental_id,renter_confirmed_at,owner_confirmed_at) VALUES($1,$2,$3)',[rental.id,dateValue(handover.renter),dateValue(handover.owner)]);
  }
  for(const equipment of current.equipment||[])for(const [index,photo] of (equipment.photos||[]).entries())await client.query('INSERT INTO equipment_photos(id,equipment_id,url) VALUES($1,$2,$3)',[photo.id||`${equipment.id}:photo:${index}`,equipment.id,typeof photo==='string'?photo:photo.url]);
  for(const job of current.jobs||[]){
    for(const item of job.items||[])await client.query('INSERT INTO inspection_items(job_id,checklist_key,result) VALUES($1,$2,$3)',[job.id,item.key,item.result]);
    for(const [index,photo] of (job.photos||[]).entries())await client.query('INSERT INTO inspection_photos(id,job_id,angle,url) VALUES($1,$2,$3,$4)',[photo.id||`${job.id}:photo:${index}`,job.id,typeof photo==='string'?photo:photo.angle||'inspection',typeof photo==='string'?photo:photo.url]);
    for(const [index,finding] of (job.findings||[]).entries())await client.query('INSERT INTO inspection_findings(id,job_id,classification,description,estimated_cost) VALUES($1,$2,$3,$4,$5)',[finding.id||`${job.id}:finding:${index}`,job.id,finding.classification,finding.description||'',finding.estimatedCost||0]);
  }
  for(const [transactionIndex,transaction] of (current.ledgerTransactions||[]).entries()){
    const codes=[...new Set((transaction.entries||[]).map(entry=>entry.account))];
    for(const code of codes)await client.query('INSERT INTO ledger_accounts(id,code) VALUES($1,$2) ON CONFLICT(code) DO NOTHING',[`account:${code}`,code]);
    for(const [index,entry] of (transaction.entries||[]).entries())await client.query('INSERT INTO ledger_entries(id,transaction_id,account_id,direction,amount) VALUES($1,$2,$3,$4,$5)',[`${transaction.id}:${index}`,transaction.id,`account:${entry.account}`,entry.direction,entry.amount]);
  }
  await client.query('INSERT INTO equiplink_store_meta(id,offset_ms,next_id) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET offset_ms=EXCLUDED.offset_ms,next_id=EXCLUDED.next_id,updated_at=now()',[stateId,current.offsetMs||0,current.nextId||1]);
}

function dateValue(value){if(value===undefined||value===null||value==='')return null;const date=new Date(value);return Number.isNaN(date.getTime())?null:date;}

// Restores persisted lists while keeping the store's id helper and active-company getter.
function restoreStore(savedData){
  const fresh=createStore({seedDemo:false});
  for(const key of Object.keys(store))delete store[key];
  for(const key of Object.keys(fresh)){if(key==='inspectionCompany'||key==='createId')continue;store[key]=savedData[key]??fresh[key];}
  store.createId=fresh.createId;
  for(const user of store.users)if(user.emailVerified===undefined)user.emailVerified=true;
  if(!Array.isArray(store.payments))store.payments=[];
  if(!Array.isArray(store.authTokens))store.authTokens=[];
  Object.defineProperty(store,'inspectionCompany',{enumerable:true,configurable:true,get(){return this.inspectionCompanies.find(company=>company.isActive)||this.inspectionCompanies[0];}});
}

function snapshot(currentStore){
  const data={};
  for(const key of Object.keys(currentStore)){if(key!=='inspectionCompany'&&key!=='createId')data[key]=currentStore[key];}
  return data;
}
