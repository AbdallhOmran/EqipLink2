# API

The API is a Node.js and Express server for the EquipLink demo.  
Run `npm install`, then `npm start` from this folder.  
Use a blank `DATABASE_URL` for memory mode, or configure PostgreSQL in `.env`.  
The PostgreSQL mode currently saves one JSON snapshot; relational schema tables are not yet used by routes.  
Run `npm test`, `npm run check:ledger`, or `npm run db:reset` from this folder.

