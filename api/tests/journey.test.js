// This test follows a complete rental through the real HTTP API.
// It checks inspection, agreement, mock payment, damage claim, and statement totals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

test('full demo rental journey returns the golden amounts', async () => {
  const server=createApp().listen(0);
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  async function call(path,{token,method='GET',body}={}){
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json(); assert.equal(response.ok,true,`${method} ${path} failed: ${data.error}`); return data;
  }
  async function signIn(userId){return (await call(`/auth/demo/${userId}`,{method:'POST'})).token;}
  async function act(rentalId,token,action,data={}){if(action==='confirm_agreement'&&!data.otp)data.otp='123456';if(action==='confirm_handover'&&!data.otp){const detail=await call(`/rentals/${rentalId}`,{token});data.otp=detail.rental.handoverCode;}return call(`/rentals/${rentalId}/actions`,{token,method:'POST',body:{action,...data}});}
  try{
    const owner=await signIn('u-owner'); const inspectionAdmin=await signIn('u-inspection'); const otherCompany=await signIn('u-both');
    const inspector=await signIn('u-inspector1'); const renter=await signIn('u-renter'); const admin=await signIn('u-admin');
    const registration=await call('/auth/register',{method:'POST',body:{companyName:'Journey Practice Co.',type:'owner',city:'Cairo',name:'Practice User',email:'practice@journey.demo',password:'practice123'}});
    assert.equal(registration.company.status,'pending');
    const passwordLogin=await call('/auth/login',{method:'POST',body:{email:'practice@journey.demo',password:'practice123'}});
    assert.equal(passwordLogin.user.passwordHash,undefined);
    await call(`/companies/${registration.company.id}/approve`,{token:admin,method:'POST',body:{}});
    const created=await call('/equipment',{token:owner,method:'POST',body:{name:'Golden Test Excavator',category:'construction',city:'Cairo',year:2024,hours:400,serialNumber:'GOLDEN-JOURNEY-1',declaredValue:60000000,dailyRate:310000,description:'Journey test machine.'}});
    assert.equal(created.paidCertificationPiasters,230000);
    await call(`/inspection/jobs/${created.job.id}/accept`,{token:inspectionAdmin,method:'POST',body:{inspectorId:'u-inspector1'}});
    await call(`/inspection/jobs/${created.job.id}/start`,{token:inspector,method:'POST'});
    const checklist=config.inspectionChecklist.map(key=>({key,result:'pass'}));
    await call(`/inspection/jobs/${created.job.id}/submit`,{token:inspector,method:'POST',body:{photos:['Front','Rear','Left','Right'],items:checklist,meterReading:400,notes:'Passed.'}});
    await call(`/inspection/jobs/${created.job.id}/approve`,{token:inspectionAdmin,method:'POST',body:{}});
    const day=(offset)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
    const requested=await call('/rentals',{token:renter,method:'POST',body:{equipmentId:created.equipment.id,startDate:day(3),endDate:day(16),dailyRate:300000,protectionPlan:true}});
    const rentalId=requested.rental.id;
    const unauthorized=await fetch(`${base}/rentals/${rentalId}/actions`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${otherCompany}`},body:JSON.stringify({action:'accept'})});
    assert.equal(unauthorized.status,400); assert.equal((await unauthorized.json()).error,'This action is not available now.');
    await act(rentalId,owner,'counter',{amount:310000}); await act(rentalId,renter,'accept');
    const badAgreement=await fetch(`${base}/rentals/${rentalId}/actions`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${owner}`},body:JSON.stringify({action:'confirm_agreement',otp:'123'})});
    assert.equal(badAgreement.status,400); assert.equal((await badAgreement.json()).error,'Enter the 6-digit code.');
    await act(rentalId,owner,'confirm_agreement'); await act(rentalId,renter,'confirm_agreement');
    await act(rentalId,renter,'pay'); await act(rentalId,owner,'confirm_handover'); await act(rentalId,renter,'confirm_handover');
    await act(rentalId,renter,'start_return'); await act(rentalId,owner,'confirm_receipt');
    const returnJobs=(await call('/inspection/jobs',{token:inspectionAdmin})).jobs;
    const returnJob=returnJobs.find(job=>job.rentalId===rentalId); assert.ok(returnJob);
    await call(`/inspection/jobs/${returnJob.id}/accept`,{token:inspectionAdmin,method:'POST',body:{inspectorId:'u-inspector1'}});
    await call(`/inspection/jobs/${returnJob.id}/start`,{token:inspector,method:'POST'});
    await call(`/inspection/jobs/${returnJob.id}/submit`,{token:inspector,method:'POST',body:{photos:['Front','Rear','Left','Right'],items:checklist,findings:[{classification:'new_damage',description:'Hydraulic repair',estimatedCost:1200000}],meterReading:410,notes:'New damage recorded.'}});
    await call(`/inspection/jobs/${returnJob.id}/approve`,{token:inspectionAdmin,method:'POST',body:{}});
    await act(rentalId,owner,'raise_claim',{repairCost:1200000,reason:'New hydraulic damage.'});
    const result=(await act(rentalId,renter,'accept_claim')).rental;
    assert.equal(result.status,'completed'); assert.equal(result.quote.rent,4340000);
    assert.equal(result.quote.serviceFee,173600); assert.equal(result.quote.protectionFee,651000);
    assert.equal(result.quote.dueNow,5233600); assert.equal(result.quote.deposit,620000);
    assert.equal(result.deduction,120000); assert.equal(result.depositRefund,500000);
    assert.equal(result.ownerPayout,4642720); assert.equal(result.platformRevenue,590880);
    const generated=await call('/admin/statements/generate',{token:admin,method:'POST',body:{}});
    assert.equal(generated.statement.gross,320000); assert.equal(generated.statement.holdback,16000); assert.equal(generated.statement.net,304000);
    const paid=await call(`/admin/statements/${generated.statement.id}/pay`,{token:admin,method:'POST',body:{}});
    assert.equal(paid.statement.status,'paid');
    async function cancelCase(equipmentId,hoursUntilStart,cancellingSide){
      const start=new Date(Date.now()+hoursUntilStart*3600000).toISOString();
      const end=new Date(new Date(start).getTime()+3600000).toISOString();
      const createdRental=await call('/rentals',{token:renter,method:'POST',body:{equipmentId,startDate:start,endDate:end,protectionPlan:true}});
      const id=createdRental.rental.id;
      await act(id,owner,'accept'); await act(id,owner,'confirm_agreement'); await act(id,renter,'confirm_agreement');
      await act(id,renter,'pay'); const result=(await act(id,cancellingSide==='owner'?owner:renter,'cancel')).rental;
      return result;
    }
    const sevenDayCancel=await cancelCase('eq-forklift',200,'renter');
    assert.equal(sevenDayCancel.refund,sevenDayCancel.quote.totalPaidByRenter-sevenDayCancel.quote.serviceFee);
    const middleCancel=await cancelCase('eq-generator',72,'renter');
    assert.equal(middleCancel.refund,middleCancel.quote.deposit+middleCancel.quote.renterInspectionShare+Math.round(middleCancel.quote.rent/2)+Math.round(middleCancel.quote.protectionFee/2));
    const shortCancel=await cancelCase('eq-harvester',36,'renter');
    assert.equal(shortCancel.refund,shortCancel.quote.deposit+shortCancel.quote.renterInspectionShare);
    const ownerCancel=await cancelCase('eq-compressor',36,'owner');
    assert.equal(ownerCancel.refund,ownerCancel.quote.totalPaidByRenter);
    await call('/dev/advance-time',{token:admin,method:'POST',body:{hours:1464}});
    const releasedStatements=(await call('/admin/statements',{token:admin})).statements;
    assert.equal(releasedStatements[0].holdbackReleased,true);
    const ledger=await call('/admin/ledger',{token:admin});
    assert.equal(ledger.balanced,true); assert.equal(ledger.balances.ESCROW,0);
    assert.equal(ledger.balances[`RECEIVABLE_OWNER:co-owner`],0);
    assert.equal(ledger.balances[`PAYABLE_INSPECTION_CO:inspect-co`],0);
    assert.equal(ledger.balances.INSPECTION_POOL,0);
    assert.equal(ledger.balances[`HOLDBACK:inspect-co`],0);
    assert.equal(Object.values(ledger.balances).reduce((total,balance)=>total+balance,0),0);
    console.log('Verified ledger account balances:',JSON.stringify(ledger.balances));
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
