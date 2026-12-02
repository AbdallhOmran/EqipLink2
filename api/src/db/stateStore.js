// Persists the API's working model as rows in the relational business tables.
// A legacy JSON snapshot is read once during migration and retained as a backup.
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { createStore, store } from '../models/store.js';
import { pool, query } from './pool.js';
import { config } from '../config.js';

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
  await query("ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_kind_check; ALTER TABLE payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('rental','certification','wallet_topup'))");
  await query('ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_order_id TEXT, ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT, ADD COLUMN IF NOT EXISTS provider_intention_id TEXT');
  await query('CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_transaction_uq ON payments(provider_transaction_id) WHERE provider_transaction_id IS NOT NULL');
  await query('CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_order_uq ON payments(provider_order_id) WHERE provider_order_id IS NOT NULL');
  await query('CREATE TABLE IF NOT EXISTS equiplink_store_meta (id TEXT PRIMARY KEY, offset_ms BIGINT NOT NULL DEFAULT 0, next_id BIGINT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SET CONSTRAINTS ALL DEFERRED');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);
    await client.query(`WITH ranked AS (
      SELECT ctid,row_number() OVER (
        PARTITION BY rental_id,COALESCE(actor_user_id,''),event_key,params_json,created_at
        ORDER BY id
      ) AS duplicate_number
      FROM rental_events
    ) DELETE FROM rental_events event USING ranked
      WHERE event.ctid=ranked.ctid AND ranked.duplicate_number>1`);
    await client.query("CREATE UNIQUE INDEX IF NOT EXISTS rental_events_identity_uq ON rental_events (rental_id, (COALESCE(actor_user_id,'')), event_key, created_at)");
    const rows=await client.query('SELECT count(*)::int AS count FROM users');
    if(rows.rows[0].count>0){
      await loadNormalized(client);
      const baseline=structuredClone(snapshot(store));
      let migrated=false;
      for(const rental of store.rentals){if(rental.status==='return'&&!rental.returnCode){rental.returnCode=String(randomInt(config.handoverCodeMinimum,config.handoverCodeMinimum+config.handoverCodeRange));rental.returnCodeVerifiedAt=null;rental.returnCodeVerifiedBy=null;migrated=true;}}
      if(migrated)await saveNormalized(client,store,baseline);
    }else{
      const legacy=await client.query('SELECT data FROM demo_state WHERE id=$1',[stateId]);
      if(legacy.rowCount)restoreStore(legacy.rows[0].data);
      else restoreStore(snapshot(createStore()));
      await saveNormalized(client,store,{});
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
    client=await pool.connect();await client.query('BEGIN');await client.query('SET CONSTRAINTS ALL DEFERRED');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);await loadNormalized(client);const baseline=structuredClone(snapshot(store));await update();await saveNormalized(client,store,baseline);await client.query('COMMIT');
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client?.release();unlock();}
}

// Locks the snapshot across processes, hydrates before each request, and commits successful writes atomically.
export function attachStatePersistence(app){
  if(!pool)return;
  app.use('/api',(request,response,next)=>{
    if(request.method==='GET'||request.path==='/uploads'){
      const previous=requestQueue;let unlock;requestQueue=new Promise(resolve=>{unlock=resolve;});
      let released=false;const release=()=>{if(released)return;released=true;unlock();};
      response.once('finish',release);response.once('close',release);
      previous.then(async()=>{
        let client;
        try{
          if(request.path!=='/uploads'){
            client=await pool.connect();
            await client.query('BEGIN');
            await client.query('SET CONSTRAINTS ALL DEFERRED');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[stateId]);
            await loadNormalized(client);
            await client.query('COMMIT');
            client.release();client=null;
          }
          next();
        }catch(error){
          if(client)await client.query('ROLLBACK').catch(()=>{});
          if(client)client.release();
          release();
          console.error('Read request failed:',error.message);
          if(!response.headersSent)response.status(503).json({error:'The database could not complete this request. Please try again.'});
        }
      }).catch(error=>{release();console.error('Read queue failed:',error.message);if(!response.headersSent)response.status(503).json({error:'The database could not complete this request. Please try again.'});});
      return;
    }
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
        const baseline=structuredClone(snapshot(store));
        const sendJson=response.json.bind(response);
        let sent=false;
        response.json=(body)=>{
          if(sent)return sendJson(body);
          sent=true;
          const write=(request.method!=='GET'&&response.statusCode<400)||response.locals.persistState===true;
          (async()=>{
            if(write)await saveNormalized(client,store,baseline);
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
  for(const row of payloadResult.rows){
    const payload=row.table_name==='rental_events'?{...row.payload,id:row.id}:row.payload;
    rows[row.table_name].push(payload);
  }
  const meta=await client.query('SELECT offset_ms,next_id FROM equiplink_store_meta WHERE id=$1',[stateId]);
  const base=createStore({seedDemo:false});
  base.companies=rows.companies;base.inspectionCompanies=rows.inspection_companies;base.users=rows.users;base.equipment=rows.equipment;base.rentals=rows.rentals;base.offers=rows.offers;base.payments=rows.payments;base.authTokens=rows.auth_tokens;base.claims=rows.claims;base.statements=rows.statements;base.jobs=rows.inspection_jobs;base.ledgerTransactions=rows.ledger_transactions;base.events=rows.rental_events;base.notifications=rows.notifications;
  if(meta.rowCount){base.offsetMs=Number(meta.rows[0].offset_ms);base.nextId=Number(meta.rows[0].next_id);}
  restoreStore(snapshot(base));
}

async function saveNormalized(client,current,baseline=null){
  const maps=[
    ['inspection_companies','inspectionCompanies',current.inspectionCompanies||[],x=>[x.id,x.name,x.city||'Cairo',x.certificationPrice,x.returnPrice,x.isActive!==false]],
    ['companies','companies',current.companies||[],x=>[x.id,x.name,x.type,x.status,x.tier||'verified',x.city||'Cairo',x.exposureLimit||0,x.rejectionReason||null,x.phone||null]],
    ['users','users',current.users||[],x=>[x.id,x.name,x.email,x.passwordHash,x.role,x.companyId||null,x.inspectionCompanyId||null,x.isActive!==false,x.phone||null,x.emailVerified!==false]],
    ['auth_tokens','authTokens',current.authTokens||[],x=>[x.id,x.userId,x.tokenHash,x.kind,dateValue(x.expiresAt),dateValue(x.consumedAt),dateValue(x.createdAt)]],
    ['equipment','equipment',current.equipment||[],x=>[x.id,x.ownerCompanyId,x.name,x.category||'construction',x.city||'Cairo',Number(x.year)||2024,Number(x.hours)||0,x.serialNumber,x.description||'',x.declaredValue||0,x.dailyRate||0,x.listingStatus,x.unitStatus,x.baselineValidUntil?new Date(x.baselineValidUntil):null,x.lastBaselineJobId||null]],
    ['rentals','rentals',current.rentals||[],x=>[x.id,x.equipmentId,x.ownerCompanyId,x.renterCompanyId,x.status,x.startDate,x.endDate,x.days||1,x.listedRate||x.agreedRate||0,x.agreedRate||0,false,x.turn||null,dateValue(x.requestExpiresAt),dateValue(x.agreementDueAt),dateValue(x.paymentDueAt),dateValue(x.claimWindowEndsAt),x.handoverCode||null,JSON.stringify(x.quote||{}),x.depositStatus||null,x.deduction||null,x.shortfall||null,x.ownerPayout||null,x.refundPercent||null,x.cancelledBy||null,x.cancelReason||null,dateValue(x.receiptAt),dateValue(x.completedAt)]],
    ['offers','offers',current.offers||[],x=>[x.id,x.rentalId,x.side,x.amount,x.status,dateValue(x.createdAt)||new Date()]],
    ['payments','payments',current.payments||[],x=>[x.id,x.rentalId||null,x.equipmentId||null,x.payerCompanyId,x.kind,x.amount,x.method||'paymob',x.status,x.providerOrderId||null,x.providerTransactionId||null,x.providerIntentionId||null]],
    ['claims','claims',current.claims||[],x=>[x.id,x.rentalId,x.repairCost||0,x.liability||0,x.status,x.reason||'',dateValue(x.respondBy),x.decidedAmount||null,x.decidedBy||null]],
    ['statements','statements',current.statements||[],x=>[x.id,x.inspectionCompanyId,x.gross||0,x.penalties||0,x.holdback||0,x.net||0,x.status,dateValue(x.paidAt),dateValue(x.holdbackReleaseAt),x.holdbackReleased===true]],
    ['inspection_jobs','jobs',current.jobs||[],x=>[x.id,x.type,x.equipmentId,x.rentalId||null,x.inspectionCompanyId,x.inspectorId||null,x.status,dateValue(x.scheduledDate),dateValue(x.acceptDueAt),dateValue(x.reportDueAt),x.basePrice||0,Math.max(0,(x.customerTotal||0)-(x.basePrice||0)),x.customerTotal||0,x.result||null,x.meterReading||null,x.notes||null,x.reworkNote||null,x.cannotPerformReason||null,x.atFault||null,dateValue(x.submittedAt),dateValue(x.approvedAt),x.statementId||null,x.penaltyAmount||0]],
    ['ledger_transactions','ledgerTransactions',current.ledgerTransactions||[],x=>[x.id,x.type,x.metadata?.rentalId||null,x.metadata?.jobId||null,x.metadata?.statementId||null,x.type]],
    ['rental_events','events',current.events||[],(x,index)=>[x.id||`${x.rentalId}:${x.createdAt}:${index}`,x.rentalId,x.userId||null,x.event||'update',JSON.stringify(x.params||{}),dateValue(x.createdAt)]],
    ['notifications','notifications',current.notifications||[],x=>[x.id,x.userId,x.message||'update',JSON.stringify(x.params||{}),x.link||null,x.read===true,dateValue(x.createdAt)]]
  ];
  const columns={
    auth_tokens:['id','user_id','token_hash','kind','expires_at','consumed_at','created_at'],inspection_companies:['id','name','city','certification_price','return_price','is_active'],companies:['id','name','type','status','tier','city','exposure_limit','rejection_reason','phone'],users:['id','name','email','password_hash','role','company_id','inspection_company_id','is_active','phone','email_verified'],
    equipment:['id','owner_company_id','name','category','city','year','hours','serial_number','description','declared_value','daily_rate','listing_status','unit_status','baseline_valid_until','last_baseline_job_id'],rentals:['id','equipment_id','owner_company_id','renter_company_id','status','start_date','end_date','days','listed_rate','agreed_rate','protection_plan','turn','request_expires_at','agreement_due_at','payment_due_at','claim_window_ends_at','handover_code','quote_json','deposit_status','deduction','shortfall','owner_payout','refund_percent','cancelled_by','cancel_reason','receipt_at','completed_at'],
    offers:['id','rental_id','side','amount','status','created_at'],payments:['id','rental_id','equipment_id','payer_company_id','kind','amount','method','status','provider_order_id','provider_transaction_id','provider_intention_id'],claims:['id','rental_id','repair_cost','liability','status','reason','respond_by','decided_amount','decided_by'],statements:['id','inspection_company_id','gross','penalties','holdback','net','status','paid_at','holdback_release_at','holdback_released'],
    inspection_jobs:['id','type','equipment_id','rental_id','inspection_company_id','inspector_id','status','scheduled_date','accept_due_at','report_due_at','base_price','margin','customer_total','result','meter_reading','notes','rework_note','cannot_perform_reason','at_fault','submitted_at','approved_at','statement_id','penalty_amount'],ledger_transactions:['id','type','rental_id','job_id','statement_id','description'],rental_events:['id','rental_id','actor_user_id','event_key','params_json','created_at'],notifications:['id','user_id','message_key','params_json','link','is_read','created_at']
  };
  const old=baseline||{};const changedByTable=new Map();const removedByTable=new Map();
  for(const [table,key,list] of maps){const previous=old[key]||[];const previousMap=new Map(previous.map((item,index)=>[item.id,{item,index}]));const nextIds=new Set(list.map(item=>item.id));const removed=previous.filter(item=>!nextIds.has(item.id)).map(item=>item.id);const changed=list.filter((item,index)=>{const prior=previousMap.get(item.id);return !prior||prior.index!==index||JSON.stringify(prior.item)!==JSON.stringify(item);});changedByTable.set(table,changed);removedByTable.set(table,removed);}
  const hasChanges=maps.some(([table])=>changedByTable.get(table).length||removedByTable.get(table).length)||(old.offsetMs||0)!==(current.offsetMs||0)||(old.nextId||1)!==(current.nextId||1);
  if(!hasChanges)return;
  for(const table of deleteOrder){const removed=removedByTable.get(table)||[];if(removed.length)await client.query(`DELETE FROM ${table} WHERE id=ANY($1::text[])`,[removed]);}
  for(const [table,key,list,build] of maps){const changed=changedByTable.get(table);if(!changed.length)continue;const names=[...columns[table],'payload','position'];const rows=changed.map(item=>{const index=list.indexOf(item);return [...build(item,index),JSON.stringify(item),index];});await upsertMany(client,table,names,rows);}

  const changedRentalIds=changedByTable.get('rentals').map(item=>item.id).concat(removedByTable.get('rentals'));
  for(const id of changedRentalIds){await client.query('DELETE FROM agreements WHERE rental_id=$1',[id]);await client.query('DELETE FROM handovers WHERE rental_id=$1',[id]);}
  for(const rental of changedByTable.get('rentals')){const agreement=rental.agreementConfirmedAt||{};await client.query('INSERT INTO agreements(rental_id,renter_confirmed_at,owner_confirmed_at) VALUES($1,$2,$3)',[rental.id,dateValue(agreement.renter),dateValue(agreement.owner)]);const handover=rental.handoverConfirmedAt||{};await client.query('INSERT INTO handovers(rental_id,renter_confirmed_at,owner_confirmed_at) VALUES($1,$2,$3)',[rental.id,dateValue(handover.renter),dateValue(handover.owner)]);}

  const changedEquipmentIds=changedByTable.get('equipment').map(item=>item.id).concat(removedByTable.get('equipment'));
  for(const id of changedEquipmentIds)await client.query('DELETE FROM equipment_photos WHERE equipment_id=$1',[id]);
  const equipmentPhotos=[];for(const equipment of changedByTable.get('equipment'))for(const [index,photo] of (equipment.photos||[]).entries())equipmentPhotos.push([photo.id||`${equipment.id}:photo:${index}`,equipment.id,typeof photo==='string'?photo:photo.url]);
  await insertMany(client,'equipment_photos',['id','equipment_id','url'],equipmentPhotos);

  const changedJobIds=changedByTable.get('inspection_jobs').map(item=>item.id).concat(removedByTable.get('inspection_jobs'));
  for(const id of changedJobIds){await client.query('DELETE FROM inspection_items WHERE job_id=$1',[id]);await client.query('DELETE FROM inspection_photos WHERE job_id=$1',[id]);await client.query('DELETE FROM inspection_findings WHERE job_id=$1',[id]);}
  const inspectionItems=[],inspectionPhotos=[],inspectionFindings=[];
  for(const job of changedByTable.get('inspection_jobs')){for(const item of job.items||[])inspectionItems.push([job.id,item.key,item.result]);for(const [index,photo] of (job.photos||[]).entries())inspectionPhotos.push([photo.id||`${job.id}:photo:${index}`,job.id,typeof photo==='string'?'inspection':photo.angle||'inspection',typeof photo==='string'?photo:photo.url]);for(const [index,finding] of (job.findings||[]).entries())inspectionFindings.push([finding.id||`${job.id}:finding:${index}`,job.id,finding.classification,finding.description||'',finding.estimatedCost||0]);}
  await insertMany(client,'inspection_items',['job_id','checklist_key','result'],inspectionItems,'ON CONFLICT (job_id,checklist_key) DO UPDATE SET result=EXCLUDED.result');
  await insertMany(client,'inspection_photos',['id','job_id','angle','url'],inspectionPhotos);
  await insertMany(client,'inspection_findings',['id','job_id','classification','description','estimated_cost'],inspectionFindings);

  const changedLedgerIds=changedByTable.get('ledger_transactions').map(item=>item.id).concat(removedByTable.get('ledger_transactions'));
  for(const id of changedLedgerIds)await client.query('DELETE FROM ledger_entries WHERE transaction_id=$1',[id]);
  const ledgerAccounts=new Map(),ledgerEntries=[];for(const transaction of changedByTable.get('ledger_transactions'))for(const [index,entry] of (transaction.entries||[]).entries()){ledgerAccounts.set(entry.account,`account:${entry.account}`);ledgerEntries.push([`${transaction.id}:${index}`,transaction.id,`account:${entry.account}`,entry.direction,entry.amount]);}
  await insertMany(client,'ledger_accounts',['id','code'],[...ledgerAccounts].map(([code,id])=>[id,code]),'ON CONFLICT (code) DO NOTHING');
  await insertMany(client,'ledger_entries',['id','transaction_id','account_id','direction','amount'],ledgerEntries);
  await client.query('INSERT INTO equiplink_store_meta(id,offset_ms,next_id) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET offset_ms=EXCLUDED.offset_ms,next_id=EXCLUDED.next_id,updated_at=now()',[stateId,current.offsetMs||0,current.nextId||1]);
}

async function upsertMany(client,table,names,rows){if(!rows.length)return;const updates=names.slice(1).map(name=>`${name}=EXCLUDED.${name}`).join(',');await insertMany(client,table,names,rows,`ON CONFLICT (id) DO UPDATE SET ${updates}`);}
async function insertMany(client,table,names,rows,conflict=''){const chunkSize=Math.max(1,Math.min(200,Math.floor(60000/names.length)));for(let start=0;start<rows.length;start+=chunkSize){const batch=rows.slice(start,start+chunkSize);const values=[];const tuples=batch.map(row=>`(${row.map(value=>{values.push(value);return `$${values.length}`;}).join(',')})`).join(',');await client.query(`INSERT INTO ${table} (${names.join(',')}) VALUES ${tuples} ${conflict}`,values);}}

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
