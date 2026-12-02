// Opens PostgreSQL with the optional provider CA certificate when configured.
import pg from 'pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { Pool }=pg;
const databaseUrl=process.env.DATABASE_URL;
const certificatePath=process.env.PG_CA_CERT_PATH;
const ssl=process.env.PGSSL==='true'
  ?certificatePath
    ?{ca:readFileSync(resolve(certificatePath),'utf8'),rejectUnauthorized:true}
    :true
  :undefined;
export const pool=databaseUrl?new Pool({connectionString:databaseUrl,ssl,max:Number(process.env.PG_POOL_MAX)||(process.env.VERCEL==='1'?1:10),idleTimeoutMillis:10000,connectionTimeoutMillis:10000}):null;

// Keeps database access in one small helper and gives a clear setup error.
export async function query(sql,parameters=[]){
  if(!pool)throw new Error('Set DATABASE_URL before running a database command.');
  return pool.query(sql,parameters);
}
