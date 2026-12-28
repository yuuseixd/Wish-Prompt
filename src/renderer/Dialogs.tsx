import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type ReactNode } from 'react';
import { differences } from '../shared/differences';
import { SHARE_LINE, type RecentProject } from '../shared/types';
import { ChangesModal } from './AnalysisNotice';
import { VoiceModal } from './VoiceButton';
import { AccountModal } from './Account';
import { HistoryModal } from './History';
import { Modal } from './Modal';
import { Field } from './parts';
import { fonts } from './themes';
import type { AppUI } from './useApp';

/** Long editable text, with a notice when saving fails. */
function Editor(p: {
  title: string;
  helpText: string;
  label: string;
  initial: string;
  onDismiss: () => void;
  save: (text: string) => Promise<string | null>;
  extraItems: (text: string, swap: (text: string) => void) => ReactNode;
}) {
  const [text, setText] = useState(p.initial);
  const [failure, setFailure] = useState<string | null>(null);
  const changed = text !== p.initial;
  return (
    <Modal
      wide
      title={p.title}
      // With an unsaved correction, only the buttons close it.
      onDismiss={() => { if (!changed) p.onDismiss(); }}
      actions={
        <>
          <Box sx={{ mr: 'auto', display: 'flex', flexWrap: 'wrap', gap: 1 }}>{p.extraItems(text, setText)}</Box>
          <Button variant="text" onClick={p.onDismiss}>{changed ? 'Discard' : 'Close'}</Button>
          {changed && <Button onClick={async () => setFailure(await p.save(text))}>Save corrections</Button>}
        </>
      }
    >
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>{p.helpText}</Typography>
      {failure && <Alert severity="error" variant="outlined" sx={{ mb: 1.5, color: 'text.primary' }}>{failure}</Alert>}
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Field aria-label={p.label} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} sx={{ fontFamily: fonts.code, fontSize: 13.5, height: '50vh', fieldSizing: 'fixed' }} />
      </Box>
    </Modal>
  );
}

function ConflictModal({ t, folder, current, fresh }: { t: AppUI; folder: string; current: string; fresh: string }) {
  const lines = useMemo(() => differences(current, fresh), [current, fresh]);
  const keep = () => void t.resolveConflict(folder, false);
  const styles = {
    same: { sign: ' ', color: 'text.secondary' },
    removed: { sign: '-', color: 'error.main' },
    added: { sign: '+', color: 'success.main' },
  };
  return (
    <Modal
      wide
      title="The new analysis differs from the context you corrected"
      onDismiss={keep}
      actions={
        <>
          <Button onClick={() => void t.resolveConflict(folder, true)}>Use the new analysis</Button>
          <Button variant="contained" color="primary" onClick={keep}>Keep my text</Button>
        </>
      }
    >
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>Lines with - are yours and would be removed. Lines with + would come from the new analysis.</Typography>
      <Box tabIndex={0} role="region" aria-label="Differences" sx={{ maxHeight: '50vh', overflow: 'auto', p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: fonts.code, fontSize: 13.5 }}>
        {lines.map((l, i) => (
          <Box key={i} sx={{ color: styles[l.kind].color, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: '1.5em' }}>{`${styles[l.kind].sign} ${l.text}`}</Box>
        ))}
      </Box>
    </Modal>
  );
}

function RenameModal({ t, project }: { t: AppUI; project: RecentProject }) {
  const [name, setName] = useState(project.name);
  const [failure, setFailure] = useState<string | null>(null);
  const close = () => t.setDialogState(null);
  return (
    <Modal
      title="Rename project"
      onDismiss={close}
      actions={<><Button variant="text" onClick={close}>Cancel</Button><Button type="submit" form="rename">Save name</Button></>}
    >
      <form id="rename" onSubmit={async (e) => { e.preventDefault(); setFailure(await t.rename(project.folder, name)); }}>
        <TextField autoFocus fullWidth size="small" error={!!failure} helperText={failure} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} slotProps={{ htmlInput: { 'aria-label': 'Project name', maxLength: 80 } }} />
      </form>
      <Typography color="textSecondary" sx={{ mt: 1.5 }}>This only changes what the app shows. The folder keeps its name. Leave it empty to go back to the original name.</Typography>
    </Modal>
  );
}

export function Dialogs({ t }: { t: AppUI }) {
  const d = t.dialogState;
  const close = () => t.setDialogState(null);
  if (!d) return null;
  switch (d.kind) {
    case 'context':
      return (
        <Editor
          title="What the app knows about this project"
          helpText="Correct anything that's wrong. Your text takes priority in every prompt and is saved in .wish-prompt/CONTEXT.md."
          label="Project context"
          initial={d.context.markdown}
          onDismiss={close}
          save={(text) => t.saveContext(text, d.context.markdown)}
          extraItems={(text) => text === d.context.markdown && t.project && (
            <>
              <Button disabled={!!t.task} onClick={() => void t.analyze(t.project!)}>Analyze again</Button>
              {!t.project.shared && <Button variant="text" onClick={() => t.setDialogState({ kind: 'share' })}>Share with other agents</Button>}
            </>
          )}
        />
      );
    case 'history':
      return <HistoryModal t={t} items={d.items} />;
    case 'changes':
      return <ChangesModal t={t} />;
    case 'account':
      return <AccountModal t={t} />;
    case 'rename':
      return <RenameModal t={t} project={d.project} />;
    case 'voice':
      return <VoiceModal t={t} />;
    case 'share':
      return (
        <Modal
          title="Share the context with other agents?"
          onDismiss={close}
          actions={<><Button variant="text" onClick={close}>Don't share</Button><Button onClick={() => void t.share()}>Add the line</Button></>}
        >
          <Typography>The app adds this line to the end of the project's CLAUDE.md, creating the file if it doesn't exist. That way, Claude Code reads the context too.</Typography>
          <Box sx={{ mt: 1.5, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: fonts.code, fontSize: 13.5, color: 'success.main' }}>+ {SHARE_LINE}</Box>
        </Modal>
      );
    case 'conflict':
      return <ConflictModal t={t} folder={d.folder} current={d.current} fresh={d.fresh} />;
    case 'broad':
      return (
        <Modal
          title="Analyze this whole folder?"
          onDismiss={close}
          actions={<><Button onClick={() => void t.analyze(d.project, true)}>Analyze anyway</Button><Button variant="contained" color="primary" onClick={() => { close(); t.switchProject(); }}>Choose another</Button></>}
        >
          <Typography sx={{ overflowWrap: 'anywhere' }}>{d.project.folder}</Typography>
          <Typography sx={{ mt: 1 }}>{d.project.broadFolderNotice} The analysis may take a while, use more of your limit and read files that aren't part of the project.</Typography>
        </Modal>
      );
    case 'gitignore':
      return (
        <Modal
          title="Keep the context out of Git?"
          onDismiss={close}
          actions={<><Button variant="text" onClick={close}>Leave out</Button><Button onClick={() => void t.ignoreInGit(d.folder)}>Add to .gitignore</Button></>}
        >
          <Typography>The app created a .wish-prompt folder in this project. Adding it to .gitignore keeps the context out of your commits.</Typography>
        </Modal>
      );
    case 'replace':
      return (
        <Modal
          title="Generate a new version?"
          onDismiss={close}
          actions={<><Button variant="text" onClick={t.generateNow}>Generate new version</Button><Button onClick={close}>Keep my text</Button></>}
        >
          <Typography>You edited this prompt by hand, and the new version won't include those changes. Your text stays in the history as the previous version.</Typography>
        </Modal>
      );
  }
}
