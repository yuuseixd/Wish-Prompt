import Box from '@mui/material/Box';
import Snackbar from '@mui/material/Snackbar';
import { UpdateNotice } from './UpdateNotice';
import { Sidebar } from './Sidebar';
import { InputParts } from './Account';
import { Dialogs } from './Dialogs';
import { ThemeButton, FirstRun } from './parts';
import { MainView } from './MainView';
import { useApp } from './useApp';

export function App() {
  const t = useApp();
  const hasList = t.recents.length > 0;
  // The first time, the right screen depends on the sign-in. With projects in the list, the app opens without waiting.
  if (!t.ready || (t.account === undefined && !hasList && !t.project)) return null;
  const intro = t.blocker && !hasList && !t.project ? <InputParts t={t} /> : <FirstRun t={t} />;
  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <UpdateNotice t={t} />
      <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: hasList ? '236px minmax(0, 1fr)' : 'minmax(0, 1fr)', gridTemplateRows: 'minmax(0, 1fr)' }}>
        {hasList ? <Sidebar t={t} /> : <Box sx={{ position: 'absolute', top: 16, right: 24 }}><ThemeButton /></Box>}
        {t.project && !t.switching ? <MainView t={t} /> : <Box sx={{ minHeight: 0, display: 'flex', overflow: 'auto' }}>{intro}</Box>}
      </Box>
      <Dialogs t={t} />
      <Snackbar anchorOrigin={{ vertical: 'top', horizontal: 'center' }} open={t.notice !== ''} message={t.notice} autoHideDuration={4000} onClose={() => t.setNotice('')} />
    </Box>
  );
}
