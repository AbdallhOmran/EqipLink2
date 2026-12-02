
import express from 'express';
import { createApp } from './src/createApp.js';
import { initializeDatabase, updateCurrentState } from './src/db/stateStore.js';
import { sweepDemo } from './src/services/settlementService.js';

let databaseReady;

async function prepareRequest() {
  if (!process.env.DATABASE_URL) {
    throw new Error('The preview database is not configured.');
  }

  if (!databaseReady) {
    databaseReady = initializeDatabase().catch(error => {
      databaseReady = undefined;
      throw error;
    });
  }

  await databaseReady;
  await updateCurrentState(() => sweepDemo());
}

const app = express();

app.use(createApp({ beforeRequest: prepareRequest }));

export default app;
