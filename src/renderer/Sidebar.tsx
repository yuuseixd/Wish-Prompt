import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { shortDate, dayDate } from '../shared/text';
import { NO_PROJECT, type RecentProject } from '../shared/types';
import { ShortState } from './AnalysisNotice';
import { ThemeButton } from './parts';
import { Selectors } from './Selectors';
import type { AppUI } from './useApp';

const Open = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 48,
  border: 0,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  padding: '8px 36px 8px 8px',
  borderRadius: theme.shape.borderRadius,
  '&:hover:enabled': { backgroundColor: 'var(--highlight)' },
  '&:disabled': { cursor: 'default' },
  '&[aria-current]': { backgroundColor: 'var(--highlight)' },
}));

const RemoveButton = styled('button')(({ theme }) => ({
  width: 32,
  height: 32,
  border: 0,
  borderRadius: 8,
  background: 'none',
  color: (theme.vars ?? theme).palette.text.secondary,
  font: 'inherit',
  fontSize: 18,
  cursor: 'pointer',
  '&:hover': { backgroundColor: 'var(--highlight)', color: (theme.vars ?? theme).palette.text.primary },
}));

const COLORS = ['#f5b031', '#7fc4e8', '#ef8f7a', '#8fd6a8', '#c9a7f0', '#e8d36b'];
/** The color comes from the folder, so every project keeps its own. */
const colorOf = (folder: string) => COLORS[[...folder.toLowerCase()].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7) % COLORS.length];
const initialsOf = (name: string) => {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 2 || /\d/.test(p));
  return ((words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : (words[0] ?? name).slice(0, 2)) || '?').toUpperCase();
};

function Item({ t, p }: { t: AppUI; p: RecentProject }) {
  /** Where the person right-clicked. The keyboard's menu key also gets here. */
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const current = !t.switching && p.folder === t.project?.folder;
  const repeated = t.recents.some((x) => x !== p && x.name === p.name);
  const justPrompt = p.folder === NO_PROJECT;
  const analysis = justPrompt ? 'No project' : p.analyzedAt ? `Analyzed on ${shortDate(p.analyzedAt)}` : 'Not analyzed';
  return (
    <Box component="li" sx={{ position: 'relative', minWidth: 0, ...REMOVE_ON_HOVER }} onContextMenu={justPrompt || menu ? undefined : (e) => { e.preventDefault(); setMenu({ top: e.clientY, left: e.clientX }); }}>
      <Open type="button" disabled={!!t.task} aria-current={current || undefined} title={justPrompt ? analysis : `${p.folder}\n${analysis}\nRight-click to rename`} onClick={() => void t.open(p.folder)}>
        <Box component="span" aria-hidden="true" sx={{ flex: 'none', width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: '9px', bgcolor: colorOf(p.folder), color: '#0d1216', fontSize: 15, fontWeight: 700 }}>{initialsOf(p.name)}</Box>
        <Box component="span" sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="span" noWrap sx={{ display: 'block', fontWeight: 600, lineHeight: 1.35 }}>{p.name}</Typography>
          {/* Cuts the beginning: the end of the path is what tells apart projects with the same name. */}
          {repeated && <Typography component="span" noWrap color="textSecondary" sx={{ display: 'block', fontSize: 12, direction: 'rtl', textAlign: 'left' }}><bdi>{p.folder}</bdi></Typography>}
          {current && t.analysisCheck ? <ShortState analysisCheck={t.analysisCheck} /> : <Typography component="span" noWrap color="textSecondary" sx={{ display: 'block', fontSize: 12 }}>{p.analyzedAt ? dayDate(p.analyzedAt) : analysis}</Typography>}
        </Box>
      </Open>
      {p.folder !== t.project?.folder && (
        <RemoveButton type="button" aria-label={`Remove ${p.name} from the list`} title="Remove from the list. Nothing is deleted." onClick={() => void t.forget(p.folder)} sx={{ position: 'absolute', top: 11, right: 4 }}>×</RemoveButton>
      )}
      <Menu open={!!menu} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu ?? undefined}>
        <MenuItem onClick={() => { setMenu(null); t.setDialogState({ kind: 'rename', project: p }); }}>Rename</MenuItem>
      </Menu>
    </Box>
  );
}

const action = { justifyContent: 'flex-start', px: 1.25, color: 'text.secondary', '&:hover': { color: 'text.primary', bgcolor: 'var(--highlight)' } };

const CupIcon = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM17 10h1.500a2.500 2.500 0 0 1 0 5H17M8 2v3M13 2v3" /></svg>
);

/** The × only shows with the mouse over it or with keyboard focus, so the name gets more room. On touch screens it always shows. */
const REMOVE_ON_HOVER = {
  '@media (hover: hover)': {
    '&:not(:hover, :focus-within) > button:first-of-type': { pr: 1 },
    '&:not(:hover, :focus-within) > button + button': { opacity: 0 },
  },
};

/** Project list and general actions. */
export function Sidebar({ t }: { t: AppUI }) {
  return (
    <Box component="nav" aria-label="Projects" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto', bgcolor: 'var(--nav)' }}>
      <Typography component="h2" color="textSecondary" sx={{ px: 2.75, pt: 2.5, pb: 1, fontSize: 14 }}>Projects</Typography>
      <Box component="ul" sx={{ flex: '1 1 0', minHeight: 64, overflow: 'auto', listStyle: 'none', m: 0, px: 1.75, py: 0.5, display: 'grid', gap: 0.5, alignContent: 'start' }}>
        {t.recents.map((p) => <Item key={p.folder} t={t} p={p} />)}
      </Box>
      <Box sx={{ flex: 'none', px: 1.75, py: 1.5, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <Button variant="text" sx={action} disabled={!!t.task} onClick={t.switchProject}>New project</Button>
        <Selectors t={t} />
        <ThemeButton variant="text" sx={action} />
        <Button variant="text" startIcon={<CupIcon />} title="Opens the donation page in your browser" sx={action} onClick={() => void t.donate()}>Buy me a coffee</Button>
      </Box>
    </Box>
  );
}
