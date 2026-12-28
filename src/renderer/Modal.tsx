import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import type { ReactNode } from 'react';

export function Modal(p: { title: string; onDismiss: () => void; actions: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog open onClose={p.onDismiss} fullWidth maxWidth={p.wide ? 'md' : 'xs'} aria-labelledby="dialog-title">
      <DialogTitle id="dialog-title" sx={{ fontSize: 18, fontWeight: 600 }}>{p.title}</DialogTitle>
      <DialogContent>{p.children}</DialogContent>
      <DialogActions sx={{ p: 2, flexWrap: 'wrap', gap: 1 }}>{p.actions}</DialogActions>
    </Dialog>
  );
}
