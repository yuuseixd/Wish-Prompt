import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { AppUI } from './useApp';

const buttonStyle = { minHeight: 34, borderColor: 'currentColor', bgcolor: 'transparent', '&:hover': { bgcolor: 'rgb(128 128 128 / .3)' }, '&.Mui-disabled': { color: 'inherit', borderColor: 'currentColor', opacity: 0.6 }, '&:focus-visible': { outlineColor: 'currentColor' } };

/** Strip in inverted colors: draws attention without competing with the color of the next step. */
export function UpdateNotice({ t }: { t: AppUI }) {
  const { next, mb, failure } = t.update;
  if (!next || t.postponed) return null;
  const detail = t.downloaded !== null
    ? `Downloading: ${String(t.downloaded)}%. You can keep using the app.`
    : t.updating
    ? 'The app will close and reopen by itself.'
    : t.task || t.voice
      ? 'You can update once the current task finishes.'
      : (failure ?? (mb ? `The app downloads ${String(mb)} MB, then closes and reopens. Your requests stay saved.` : 'The app closes and reopens in a few seconds. Your requests stay saved.'));
  return (
    <Box component="section" aria-label="App update" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, px: 2, py: 1, bgcolor: 'text.primary', color: 'background.default' }}>
      <Typography role="status" sx={{ flex: '1 1 320px', minWidth: 0, fontSize: 14, overflowWrap: 'anywhere' }}>
        <strong>{t.updating ? `Updating to version ${next}.` : failure ? `Version ${next} wasn't installed.` : `Version ${next} is available.`}</strong> {detail}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button size="small" variant="text" sx={buttonStyle} disabled={t.updating} onClick={t.postponeUpdate}>Later</Button>
        <Button size="small" sx={buttonStyle} disabled={t.updating || !!t.task || !!t.voice} onClick={() => void t.installUpdate()}>{failure ? 'Try again' : 'Update now'}</Button>
      </Box>
    </Box>
  );
}
