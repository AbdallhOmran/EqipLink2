// These HTTP checks cover inspection partner setup and saved photo files.
// They run against a temporary local server just like the website does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/createApp.js';

// Starts a fresh API for an end-to-end account and upload check.
test('admin creates an inspection partner, inspector, and photo upload', async () => {
  const server=createApp().listen(0);
  await new Promise(resolve=>server.once('listening',resolve));
  const origin=`http://127.0.0.1:${server.address().port}`;
  async function call(route,{token,method='GET',body}={}){
    const response=await fetch(`${origin}/api${route}`,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const result=await response.json();
    assert.equal(response.ok,true,`${method} ${route}: ${result.error}`);
    return result;
  }
  let uploadedFile;
  try{
    const admin=(await call('/auth/demo/u-admin',{method:'POST'})).token;
    const owner=(await call('/auth/demo/u-owner',{method:'POST'})).token;
    const paused=await call('/equipment/eq-generator/pause',{token:owner,method:'PATCH'});
    assert.equal(paused.equipment.listingStatus,'paused');
    const resumed=await call('/equipment/eq-generator/pause',{token:owner,method:'PATCH'});
    assert.equal(resumed.equipment.listingStatus,'published');
    const created=await call('/admin/inspection-companies',{token:admin,method:'POST',body:{name:'Test Inspection Partner',city:'Cairo',certificationPrice:2100,returnPrice:1300,adminName:'Test Manager',adminEmail:'manager@inspection.test',password:'manager123'}});
    assert.equal(created.inspectionCompany.certificationPrice,210000);
    const manager=(await call(`/auth/demo/${created.user.id}`,{method:'POST'})).token;
    const inspector=await call('/inspection/inspectors',{token:manager,method:'POST',body:{name:'Test Inspector',email:'field@inspection.test',password:'inspector123'}});
    const inspectors=await call('/inspection/inspectors',{token:manager});
    assert.equal(inspectors.inspectors.some(item=>item.id===inspector.inspector.id),true);
    const fieldAccount=(await call(`/auth/demo/${inspector.inspector.id}`,{method:'POST'})).token;
    const photo=Buffer.from('small png test file');
    const uploadForm=new FormData();
    uploadForm.append('photo',new Blob([photo],{type:'image/png'}),'test.png');
    const response=await fetch(`${origin}/api/uploads`,{method:'POST',headers:{Authorization:`Bearer ${fieldAccount}`},body:uploadForm});
    const result=await response.json();
    assert.equal(response.status,201);
    uploadedFile=path.join(path.dirname(fileURLToPath(import.meta.url)),'../uploads',path.basename(result.url));
    assert.deepEqual(await readFile(uploadedFile),photo);
    const image=await fetch(`${origin}${result.url}`);
    assert.equal(image.status,200);
  }finally{
    if(uploadedFile)await rm(uploadedFile,{force:true});
    await new Promise(resolve=>server.close(resolve));
  }
});
