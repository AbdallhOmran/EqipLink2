# API source

- `routes/` groups endpoints by feature and delegates registration to matching controllers.
- `controllers/` contains each feature's HTTP handlers.
- `services/` contains reusable feature workflows and integrations such as payments, email, storage, wallet ledger, rentals, and settlement.
- `models/store.js` contains the current in-memory demo model.
- `middleware/` contains authentication, role checks, rate limits, and HTTP errors.
- `domain/` contains pricing, rental rules, claims, and balanced ledger postings.
- `db/` contains database persistence and connection helpers.
- `config.js` contains business prices and timer lengths.

`app.js` creates the Express app and connects the feature modules. `server.js` starts the API and minute timer.
