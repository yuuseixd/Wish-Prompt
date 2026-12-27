import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { createRoot } from 'react-dom/client';
import { definirLingua, LINGUA_PADRAO } from '../shared/lingua';
import { App } from './App';
import './fontes/fontes.css';
import { tema } from './temas';

function Raiz() {
  return (
    <ThemeProvider theme={tema}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  );
}

void window.wishPrompt.lingua().then((l) => {
  const lingua = l.ok ? l.dados : LINGUA_PADRAO;
  definirLingua(lingua);
  document.documentElement.lang = lingua;
  createRoot(document.getElementById('root')!).render(<Raiz />);
});
