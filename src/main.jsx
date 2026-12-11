import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/playfair-display';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import { usePath } from './lib.js';
import { ToastProvider } from './ui.jsx';
import { SiteApp } from './site/Site.jsx';
import { AdminApp } from './admin/AdminApp.jsx';

function App() {
  const path = usePath();
  return (
    <ToastProvider>
      {path.startsWith('/admin') ? <AdminApp path={path} /> : <SiteApp path={path} />}
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')).render(<App />);
