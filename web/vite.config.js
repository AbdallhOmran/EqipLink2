// Vite serves the React website during development.
// This plain configuration keeps the beginner setup small.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Enables JSX support and forwards API calls to the local server.
export default defineConfig({ plugins: [react()], server: { proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' } } });
