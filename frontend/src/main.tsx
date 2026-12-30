import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { applyDisplaySettings, loadLanguage } from './lib/i18n';

async function start() {
  applyDisplaySettings();
  await loadLanguage();
  // Pages look up some texts while their file loads, so the language must be there first.
  const { default: App } = await import('./App');
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void start();
