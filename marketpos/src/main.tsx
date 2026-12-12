import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { isCorek, posLabel } from './edition';
import './styles.css';
import './market-visuals.css';

if (isCorek) document.title = posLabel;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if (
  'serviceWorker' in navigator &&
  import.meta.env.PROD &&
  ['http:', 'https:'].includes(window.location.protocol)
) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js'));
}
