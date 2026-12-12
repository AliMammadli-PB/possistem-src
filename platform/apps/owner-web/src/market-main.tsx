import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/oswald';
import '@fontsource-variable/source-sans-3';
import App from './App';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ThemeProvider } from './theme';
import { ToastProvider } from './ui/overlays';
import './styles.css';

import './workspace.css';
import './corek-mobile.css';

document.documentElement.dataset.portal = 'market';
const bakery = import.meta.env.BASE_URL === '/corekpos/mobil/';

function BakeryAccess({ children }: {children: React.ReactNode}) {
  const auth = useAuth();
  if (auth.status !== 'authenticated' || auth.selectedProduct === 'corek') return children;
  return <main style={{maxWidth:460, margin:'10vh auto', padding:'0 18px'}}>
    <h1>Çörək POS</h1>
    <p>Bu hesab üçün Çörək POS lisenziyası ayrılmalıdır. Lisenziya təyin edildikdən sonra yenidən daxil olun.</p>
    <button className="button button-primary" onClick={()=>void auth.signOut()}>Başqa hesabla daxil ol</button>
  </main>;
}
if (bakery && 'serviceWorker' in navigator) {
  window.addEventListener('load', ()=>void navigator.serviceWorker.register(import.meta.env.BASE_URL+'corek-sw.js').catch(()=>{}));
}

// Same shell as the restaurant portal; only the mount path differs. BASE_URL is
// "/marketpos/" for this build, and BrowserRouter wants it without the trailing
// slash.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter
      basename={basename}
    >
      <ThemeProvider>
        <AuthProvider requiredProduct={bakery?'corek':undefined}>
          <ToastProvider>
            {bakery ? <BakeryAccess><App /></BakeryAccess> : <App />}
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
