// Stores inspection images in Supabase Storage in production and on disk during local development.
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mimeExtensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic'};
let bucketReady;
export function objectStorageIsConfigured(){return Boolean(process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY);}

export async function saveInspectionImage(file){
  const extension=mimeExtensions[file.mimetype];
  if(!extension)throw new Error('Choose a valid image to upload.');
  const filename=`${randomUUID()}.${extension}`;
  if(!objectStorageIsConfigured()){
    if(process.env.NODE_ENV==='production')throw new Error('Durable image storage is not configured.');
    const uploadDirectory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../uploads');
    await mkdir(uploadDirectory,{recursive:true});
    await writeFile(path.join(uploadDirectory,filename),file.buffer,{flag:'wx'});
    return `/uploads/${filename}`;
  }
  const base=String(process.env.SUPABASE_URL).replace(/\/$/,'');
  const bucket=process.env.SUPABASE_STORAGE_BUCKET||'equiplink-inspections';
  await ensureBucket(base,bucket);
  const objectPath=`inspection-reports/${filename}`;
  const response=await fetch(`${base}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`,{
    method:'POST',headers:{apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':file.mimetype,'x-upsert':'false','Cache-Control':'public, max-age=31536000'},body:file.buffer
  });
  if(!response.ok)throw new Error('The inspection image could not be saved to durable storage.');
  return `${base}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
}

async function ensureBucket(base,bucket){
  if(!bucketReady){bucketReady=(async()=>{
    const headers={apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'};
    const response=await fetch(`${base}/storage/v1/bucket`,{method:'POST',headers,body:JSON.stringify({id:bucket,name:bucket,public:true,file_size_limit:10*1024*1024,allowed_mime_types:Object.keys(mimeExtensions)})});
    if(response.ok||response.status===409)return;
    const error=new Error('The EquipLink image bucket could not be initialized.');bucketReady=null;throw error;
  })();}
  return bucketReady;
}
