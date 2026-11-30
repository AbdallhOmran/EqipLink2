// Browser entry point for the EquipLink React website.
// Global design tokens load before the page component.
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './workspace.css';

// Mounts the application into the single HTML root element.
createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
