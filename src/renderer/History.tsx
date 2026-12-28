import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { dateTime } from '../shared/text';
import type { Archived, Draft, PromptVersion } from '../shared/types';
import { Modal } from './Modal';
import { CopyButton } from './parts';
import { fonts } from './themes';
import type { AppUI } from './useApp';

const RequestBox = styled('details')(({ theme }) => ({
  borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  '& summary': { padding: '12px 0', cursor: 'pointer', overflowWrap: 'anywhere' },
}));

const summarize = (text: string) => (text.length > 90 ? `${text.slice(0, 90).trimEnd()}…` : text);

function SavedVersion({ t, version, n }: { t: AppUI; version: PromptVersion; n: number }) {
  return (
    <Box sx={{ mb: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1, pl: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography sx={{ flex: 1, minWidth: 0 }}>
          <strong>{`Version ${n}`}</strong>, {dateTime(version.createdAt)}{version.text !== version.prompt && `, edited by hand`}
        </Typography>
        <CopyButton t={t} text={version.text} />
      </Box>
      <Box tabIndex={0} role="region" aria-label={`Text of version ${n}`} sx={{ p: 1.5, maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: fonts.code, fontSize: 13.5 }}>
        {version.text}
      </Box>
    </Box>
  );
}

function Item({ t, item, when, current }: { t: AppUI; item: Draft; when: string; current?: boolean }) {
  const [deleting, setDeleting] = useState(false);
  const total = item.versions.length;
  return (
    <RequestBox>
      <summary>
        <strong>{when}</strong> {summarize(item.request)}{' '}
        <Box component="span" sx={{ color: 'text.secondary' }}>({total === 0 ? 'no prompt' : total === 1 ? '1 version' : `${total} versions`})</Box>
      </summary>
      <Typography sx={{ mb: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.request}</Typography>
      {item.versions.map((v, i) => <SavedVersion key={v.createdAt} t={t} version={v} n={i + 1} />).reverse()}
      {!current && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 2 }}>
          {deleting ? (
            <>
              <Typography sx={{ flex: 1, minWidth: 200 }}>Delete permanently? This can't be undone.</Typography>
              <Button variant="text" onClick={() => void t.deleteRequest(item.id)}>Delete permanently</Button>
              <Button autoFocus onClick={() => setDeleting(false)}>Keep</Button>
            </>
          ) : (
            <>
              <Button disabled={!!t.task} onClick={() => void t.reopenRequest(item.id)}>Reopen</Button>
              <Button variant="text" onClick={() => setDeleting(true)}>Delete</Button>
            </>
          )}
        </Box>
      )}
    </RequestBox>
  );
}

export function HistoryModal({ t, items }: { t: AppUI; items: Archived[] }) {
  const current = t.draft?.versions.length ? t.draft : null;
  const close = () => t.setDialogState(null);
  return (
    <Modal wide title={`History of ${t.project?.name ?? ''}`} onDismiss={close} actions={<Button onClick={close}>Close</Button>}>
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>
        {current || items.length ? "Reopening brings a request back with its answers. What's on screen moves here." : 'No prompts generated in this project yet.'}
      </Typography>
      {current && <Item t={t} item={current} when="On screen now." current />}
      {items.map((i) => <Item key={i.id} t={t} item={i} when={`${dateTime(i.archivedAt)}.`} />)}
    </Modal>
  );
}
