import { createRoot } from 'react-dom/client';
import '@fontsource-variable/onest';
import '@fontsource-variable/manrope';
import { App } from './app';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
