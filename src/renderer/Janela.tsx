import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import type { ReactNode } from 'react';

export function Janela(p: { titulo: string; aoFechar: () => void; acoes: ReactNode; children: ReactNode; larga?: boolean }) {
  return (
    <Dialog open onClose={p.aoFechar} fullWidth maxWidth={p.larga ? 'md' : 'xs'} aria-labelledby="titulo-dialogo">
      <DialogTitle id="titulo-dialogo" sx={{ fontSize: 18, fontWeight: 600 }}>{p.titulo}</DialogTitle>
      <DialogContent>{p.children}</DialogContent>
      <DialogActions sx={{ p: 2, flexWrap: 'wrap', gap: 1 }}>{p.acoes}</DialogActions>
    </Dialog>
  );
}
