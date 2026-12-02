# Demo data location

The in-memory model and seed state now live in `../models/store.js`. The app changes the lists while it is running. Memory mode resets them after restart; PostgreSQL mode saves the full store as a JSON snapshot.
