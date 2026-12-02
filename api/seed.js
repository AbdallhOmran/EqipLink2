// This script creates the database tables and reloads the demo accounts.
// Run it from the api folder after DATABASE_URL is set in .env.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { createStore } from './src/models/store.js';
import { pool, query } from './src/db/pool.js';

if(process.env.NODE_ENV==='production')throw new Error('The demo reset script cannot run in production.');

// Rebuilds the demo snapshot while preserving the database schema.
async function resetDemo(){
  try{
    const schema=await readFile(new URL('./schema.sql',import.meta.url),'utf8');
    await query(schema);
    await query('DELETE FROM demo_state WHERE id=$1',['equiplink-demo']);
    const initialStore=createStore();
    const state={};
    for(const key of Object.keys(initialStore)){if(key!=='inspectionCompany'&&key!=='createId')state[key]=initialStore[key];}
    await query('INSERT INTO demo_state (id,data) VALUES ($1,$2::jsonb)',['equiplink-demo',JSON.stringify(state)]);
    console.log('EquipLink demo data has been reset.');
  }catch(error){
    console.error(`Could not reset the database: ${error.message}`);
    process.exitCode=1;
  }finally{
    if(pool)await pool.end();
  }
}

await resetDemo();
