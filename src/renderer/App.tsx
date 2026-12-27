import Box from '@mui/material/Box';
import Snackbar from '@mui/material/Snackbar';
import { AvisoAtualizacao } from './AvisoAtualizacao';
import { BarraLateral } from './BarraLateral';
import { Entrada } from './Conta';
import { Dialogos } from './Dialogos';
import { BotaoTema, PrimeiroAcesso } from './pecas';
import { Principal } from './Principal';
import { usarApp } from './usarApp';

export function App() {
  const t = usarApp();
  const temLista = t.recentes.length > 0;
  // Na primeira vez, a tela certa depende do login. Com projetos na lista, o app abre sem esperar.
  if (!t.pronto || (t.conta === undefined && !temLista && !t.projeto)) return null;
  const inicio = t.bloqueio && !temLista && !t.projeto ? <Entrada t={t} /> : <PrimeiroAcesso t={t} />;
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <AvisoAtualizacao t={t} />
      <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: temLista ? '236px minmax(0, 1fr)' : 'minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)' }}>
        {temLista ? <BarraLateral t={t} /> : <Box sx={{ position: 'absolute', top: 16, right: 24 }}><BotaoTema /></Box>}
        {t.projeto && !t.trocando ? <Principal t={t} /> : <Box sx={{ minHeight: 0, display: 'flex', overflow: 'auto' }}>{inicio}</Box>}
      </Box>
      <Dialogos t={t} />
      <Snackbar anchorOrigin={{ vertical: 'top', horizontal: 'center' }} open={t.aviso !== ''} message={t.aviso} autoHideDuration={4000} onClose={() => t.setAviso('')} />
    </Box>
  );
}
