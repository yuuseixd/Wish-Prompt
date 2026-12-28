import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import type { AnalysisState, Change } from '../shared/types';
import { Modal } from './Modal';
import type { AppUI } from './useApp';

/** "absent": the folder is gone. "failure": it couldn't be read right now. Neither is a change. */
export type AnalysisCheck = AnalysisState | { state: 'absent' } | { state: 'failure' };

const CHECK = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM7.5 12.5l3 3 6-6.5';
const ALERT = 'M12 3 1.8 20.5h20.4L12 3ZM12 10v4.5M12 17.4v.1';
const QUESTION = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM9.2 9.3a2.9 2.9 0 1 1 4.3 2.6c-1 .6-1.5 1.1-1.5 2.1M12 17v.1';

const VISUAL: Record<AnalysisCheck['state'], { color: string; short: string; text: string; drawing: string }> = {
  up_to_date: { color: 'success.main', short: 'Up to date', text: 'Analysis up to date.', drawing: CHECK },
  changed: { color: 'error.main', short: 'Project changed', text: 'The project structure has changed. We recommend a new analysis.', drawing: ALERT },
  no_baseline: { color: 'text.secondary', short: 'Nothing to compare', text: 'Nothing to compare with. Analyze again to turn on change alerts.', drawing: QUESTION },
  absent: { color: 'text.secondary', short: 'Folder not found', text: 'Project folder not found.', drawing: QUESTION },
  failure: { color: 'text.secondary', short: 'Not checked', text: "Couldn't check the project right now.", drawing: QUESTION },
};

/** Only a changed project gets a frame. When up to date, the icon and the text are enough. */
export const outlineColorOf = (c: AnalysisCheck | null) => (c?.state === 'changed' ? VISUAL.changed.color : 'transparent');

function Icon({ analysisCheck, sidebar }: { analysisCheck: AnalysisCheck; sidebar: number }) {
  return (
    <Box component="svg" aria-hidden="true" viewBox="0 0 24 24" sx={{ width: sidebar, height: sidebar, flexShrink: 0, color: VISUAL[analysisCheck.state].color, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <path d={VISUAL[analysisCheck.state].drawing} />
    </Box>
  );
}

export function ShortState({ analysisCheck }: { analysisCheck: AnalysisCheck }) {
  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 12, whiteSpace: 'nowrap', color: VISUAL[analysisCheck.state].color }}>
      <Icon analysisCheck={analysisCheck} sidebar={14} />
      {VISUAL[analysisCheck.state].short}
    </Box>
  );
}

const edited = (n: number) => n === 1 ? '1 file edited' : `${n} files edited`;

/** Ordinary edits: they inform without changing the state. */
function edits(c: AnalysisCheck): string {
  if (!('edited' in c)) return '';
  const parts = [
    c.edited ? edited(c.edited) : '',
    c.others ? (c.others === 1 ? '1 created, removed or moved' : `${c.others} created, removed or moved`) : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(' and ')} since the analysis.` : '';
}

const NOTICE_MS = 5_000;

/** An up-to-date analysis asks for nothing: the notice leaves by itself, and the state stays in the sidebar. It returns if the text changes or there is a new analysis. */
function useSeen(key: string | null): boolean {
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setSeen(key), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return !!key && seen === key;
}

export function AnalysisNotice({ t }: { t: AppUI }) {
  const { project, analysisCheck: c } = t;
  const upToDate = c?.state === 'up_to_date' ? edits(c) : null;
  const seen = useSeen(upToDate === null ? null : [project?.folder, project?.context?.analyzedAt, upToDate].join('|'));
  if (!project?.context) return null;
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      <Box role="status" sx={{ flex: '1 1 260px', minWidth: 0, minHeight: 24, display: 'flex', alignItems: 'center', gap: 1, transition: 'opacity .3s, visibility .3s', ...(seen && { opacity: 0, visibility: 'hidden' }) }}>
        {c && <Icon analysisCheck={c} sidebar={20} />}
        <Typography sx={{ fontSize: 14 }}>
          {c ? VISUAL[c.state].text : 'Checking whether the analysis is still valid'}
          <Box component="span" sx={{ color: 'text.secondary' }}>
            {upToDate && ` ${upToDate}`}
            {project.context.edited && ` Context includes your corrections.`}
          </Box>
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>
        {c?.state === 'changed' && <Button size="small" sx={{ minHeight: 34 }} onClick={() => t.setDialogState({ kind: 'changes' })}>See what changed</Button>}
        {(c?.state === 'changed' || c?.state === 'no_baseline') && <Button size="small" sx={{ minHeight: 34 }} disabled={!!t.task} onClick={() => void t.analyze(project)}>Analyze again</Button>}
      </Box>
    </Box>
  );
}

const GROUPS: [Change['kind'], string][] = [
  ['folder', 'Folders'],
  ['dependency', 'Dependencies'],
  ['entry', 'Entry points'],
  ['buildConfig', 'Build settings'],
  ['command', 'Commands'],
  ['mentioned', 'Mentioned in the context'],
  ['fileCount', 'Number of files'],
];
const MAXIMUM = 100;

export function ChangesModal({ t }: { t: AppUI }) {
  const c = t.analysisCheck;
  const close = () => t.setDialogState(null);
  if (c?.state !== 'changed' || !t.project) return null;
  const list = (items: string[]) => (
    <Box component="ul" sx={{ m: 0, pl: 2.5, overflowWrap: 'anywhere' }}>
      {items.slice(0, MAXIMUM).map((i) => <li key={i}>{i}</li>)}
      {items.length > MAXIMUM && <li>{`and ${items.length - MAXIMUM} more`}</li>}
    </Box>
  );
  return (
    <Modal
      wide
      title="What changed since the last analysis"
      onDismiss={close}
      actions={<><Button variant="text" onClick={close}>Close</Button><Button disabled={!!t.task} onClick={() => void t.analyze(t.project!)}>Analyze again</Button></>}
    >
      {GROUPS.map(([kind, title]) => {
        const items = c.changes.filter((m) => m.kind === kind);
        if (!items.length) return null;
        return (
          <Box component="section" key={kind} sx={{ mb: 2 }}>
            <Typography variant="h3" sx={{ mb: 0.5 }}>{title}</Typography>
            {list(items.map((m) => m.text))}
            {items.map((m) => m.details && <Box key={m.text} component="details" sx={{ mt: 1 }}><summary>See the files</summary>{list(m.details)}</Box>)}
          </Box>
        );
      })}
      {c.edited > 0 && <Typography color="textSecondary">{`${edited(c.edited)} since the analysis.`} Content edits alone don't call for a new analysis.</Typography>}
    </Modal>
  );
}
