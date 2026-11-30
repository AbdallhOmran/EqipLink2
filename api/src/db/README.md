# Database helpers

`pool.js` opens PostgreSQL and exposes the plain SQL `query()` helper.  
`stateStore.js` saves and loads one JSON snapshot for this demo.  
`schema.sql` also describes relational tables for a later migration.  
The rental routes do not yet use those relational tables or SQL transactions.
