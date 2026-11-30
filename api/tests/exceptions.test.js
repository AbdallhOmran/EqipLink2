// Exception checks cover request expiry, payment expiry, rework, and failed certification.
// These calls use the same Express routes as the local browser demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

test('demo timers and inspection rework update the expected states',async()=>{
  const server=createApp().listen(0);
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  async function call(path,{token,method='GET',body}={}){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert.equal(response.ok,true,`${method} ${path}: ${data.error}`);return data;}
  async function signIn(id){return (await call(`/auth/demo/${id}`,{method:'POST'})).token;}
  async function act(id,token,action,data={}){if(action==='confirm_agreement'&&!data.otp)data.otp='123456';return call(`/rentals/${id}/actions`,{token,method:'POST',body:{action,...data}});}
  try{
    const owner=await signIn('u-owner');const inspectionAdmin=await signIn('u-inspection');const inspector=await signIn('u-inspector1');const renter=await signIn('u-renter');const admin=await signIn('u-admin');
    const created=await call('/equipment',{token:owner,method:'POST',body:{name:'Rework Demo Machine',category:'industrial',serialNumber:'REWORK-ONLY-1',declaredValue:60000000,dailyRate:200000}});
    await call(`/inspection/jobs/${created.job.id}/accept`,{token:inspectionAdmin,method:'POST',body:{inspectorId:'u-inspector1'}});
    const report={photos:['Front','Rear','Left','Right'],items:config.inspectionChecklist.map(key=>({key,result:'pass'})),meterReading:100,notes:'First draft.'};
    await call(`/inspection/jobs/${created.job.id}/start`,{token:inspector,method:'POST'});
    await call(`/inspection/jobs/${created.job.id}/submit`,{token:inspector,method:'POST',body:report});
    await call(`/inspection/jobs/${created.job.id}/rework`,{token:inspectionAdmin,method:'POST',body:{note:'Please review the checklist again.'}});
    await call(`/inspection/jobs/${created.job.id}/start`,{token:inspector,method:'POST'});
    const failedReport={...report,items:config.inspectionChecklist.map(key=>({key,result:'fail'}))};
    await call(`/inspection/jobs/${created.job.id}/submit`,{token:inspector,method:'POST',body:failedReport});
    const failed=await call(`/inspection/jobs/${created.job.id}/approve`,{token:inspectionAdmin,method:'POST',body:{}});
    assert.equal(failed.job.result,'failed');assert.equal(failed.equipment.unitStatus,'needs_recertification');
    const recertified=await call(`/equipment/${created.equipment.id}/recertify`,{token:owner,method:'POST',body:{}});
    assert.equal(recertified.paidCertificationPiasters,230000);
    const future=(hours)=>new Date(Date.now()+hours*3600000).toISOString();
    const request=await call('/rentals',{token:renter,method:'POST',body:{equipmentId:'eq-generator',startDate:future(96),endDate:future(120),protectionPlan:true}});
    await call('/dev/advance-time',{token:admin,method:'POST',body:{hours:49}});
    const expiredRequest=(await call(`/rentals/${request.rental.id}`,{token:renter})).rental;
    assert.equal(expiredRequest.status,'expired');
    const nextRequest=await call('/rentals',{token:renter,method:'POST',body:{equipmentId:'eq-forklift',startDate:future(96),endDate:future(120),protectionPlan:true}});
    const rentalId=nextRequest.rental.id;
    await act(rentalId,owner,'accept');await act(rentalId,owner,'confirm_agreement');await act(rentalId,renter,'confirm_agreement');
    await call('/dev/advance-time',{token:admin,method:'POST',body:{hours:25}});
    const expiredPayment=(await call(`/rentals/${rentalId}`,{token:renter})).rental;
    assert.equal(expiredPayment.status,'expired');
  }finally{await new Promise(resolve=>server.close(resolve));}
});
