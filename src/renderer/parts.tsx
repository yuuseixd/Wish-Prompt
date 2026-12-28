import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button, { type ButtonProps } from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { joinSpeech, NO_PROJECT, type AppError } from '../shared/types';
import { withoutPersonal } from '../shared/text';
import { fonts } from './themes';
import { ENVIRONMENT_ERRORS, type AppUI } from './useApp';
import { Heading } from './visual';

/** Text field that grows with its content. */
export const Field = styled('textarea')(({ theme }) => ({
  display: 'block',
  width: '100%',
  fieldSizing: 'content',
  resize: 'none',
  border: 0,
  padding: 16,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  fontSize: 15,
  lineHeight: 1.6,
  '&::placeholder': { color: (theme.vars ?? theme).palette.text.secondary, opacity: 1 },
  '&:focus-visible': { outlineOffset: -2, borderRadius: theme.shape.borderRadius },
}));

const PathField = styled('input')(({ theme }) => ({
  width: '100%',
  minHeight: 44,
  padding: '0 12px',
  font: 'inherit',
  color: 'inherit',
  background: (theme.vars ?? theme).palette.background.default,
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
  '&::placeholder': { color: (theme.vars ?? theme).palette.text.secondary, opacity: 1 },
}));

export function ElapsedTime({ startedAt }: { startedAt: number }) {
  const [now, setCurrentTime] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setCurrentTime(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  return <Typography aria-label="Elapsed time" sx={{ fontVariantNumeric: 'tabular-nums' }}>{`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`}</Typography>;
}

export function RequestField({ t, sx }: { t: AppUI; sx?: object }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const folder = t.project?.folder;
  // After dictation, the cursor goes to the end of the text that came in.
  useEffect(() => {
    const field = ref.current;
    field?.focus();
    if (t.speechLanguages) field?.setSelectionRange(field.value.length, field.value.length);
  }, [folder, t.speechLanguages]);
  const request = t.draft?.request ?? '';
  // Follows the words as they come in.
  useEffect(() => {
    if (t.alive) ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [t.alive]);
  return (
    <Field
      ref={ref}
      aria-label="Your request"
      placeholder={t.justPrompt ? 'Write it however it comes to mind. E.g. a website for my bakery, with a menu and online orders' : 'Write it however it comes to mind. E.g. the save button sometimes saves twice'}
      value={t.alive ? joinSpeech(request, t.alive) : request}
      readOnly={!!t.task || !!t.voice}
      onChange={(e) => t.writeRequest(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          t.refine();
        }
      }}
      sx={sx}
    />
  );
}

export function CopyButton({ t, text, reminder = '', large }: { t: AppUI; text: string; reminder?: string; large?: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [text]);
  return (
    <Button
      variant="contained"
      color="primary"
      sx={large ? { minWidth: 200, minHeight: 48, fontSize: 16 } : { minWidth: 104 }}
      onClick={async () => {
        const ok = await t.copyText(text);
        setCopied(ok);
        t.setNotice(ok ? `Prompt copied. ${reminder}`.trim() : "Couldn't copy. Select the text and press Ctrl+C.");
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

const WAIT_MS: Record<'analyzing' | 'interpreting' | 'generating', string> = {
  analyzing: 'Reading the project to learn its structure and rules',
  interpreting: 'Reading your request to find what still needs deciding',
  generating: 'Writing the prompt from your answers',
};

export function Waiting({ t }: { t: AppUI }) {
  if (!t.task) return null;
  return (
    <Box sx={{ p: 2 }}>
      <Typography role="status" sx={{ fontSize: 17, fontWeight: 600 }}>{WAIT_MS[t.task.kind]}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, my: 1.5 }}>
        <LinearProgress color="primary" aria-label="In progress" sx={{ flex: 1, height: 6, borderRadius: 1, bgcolor: 'var(--highlight)' }} />
        <ElapsedTime startedAt={t.task.startedAt} />
      </Box>
      <Button onClick={t.cancel}>Cancel</Button>
    </Box>
  );
}

/** `fixed`: a notice that stays on screen until its cause is gone. */
export function ErrorBox({ t, fixed }: { t: AppUI; fixed?: AppError }) {
  const error = fixed ?? t.error;
  if (!error) return null;
  return (
    <Alert
      severity={error.kind === 'canceled' || error.kind === 'no_speech' ? 'info' : 'error'}
      variant="outlined"
      onClose={fixed ? undefined : t.dismissError}
      slotProps={{ closeButton: { 'aria-label': 'Close message' } }}
      sx={{ color: 'text.primary', bgcolor: 'background.paper', overflowWrap: 'anywhere', '& .MuiAlert-message': { flex: 1 }, '& .MuiAlert-action button': { width: 36, height: 36 } }}
    >
      <AlertTitle sx={{ fontWeight: 600 }}>{error.title}</AlertTitle>
      {error.message}
      {error.command && (
        <Box component="code" sx={{ display: 'block', my: 1.5, p: 1.25, fontFamily: fonts.code, bgcolor: 'background.default', borderRadius: 1 }}>
          {error.command}
        </Box>
      )}
      {(error.command || ENVIRONMENT_ERRORS.includes(error.kind)) && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: error.command ? 0 : 1.5 }}>
          {['signed_out', 'api_key'].includes(error.kind) && <Button onClick={() => t.setDialogState({ kind: 'account' })}>{error.kind === 'signed_out' ? 'Sign in' : 'Choose how to continue'}</Button>}
          <Button onClick={() => void t.verifyAccount()}>Check again</Button>
          {error.command && (
            <Button variant="text" onClick={async () => { if (await t.copyText(error.command!)) t.setNotice('Command copied.'); }}>
              Copy command
            </Button>
          )}
        </Box>
      )}
      {error.details && (
        <Box component="details" sx={{ mt: 1.5 }}>
          <Box component="summary" sx={{ minHeight: 32, py: 0.5, cursor: 'pointer', color: 'text.secondary' }}>Technical details</Box>
          <Box component="pre" sx={{ my: 1, p: 1.25, maxHeight: 180, overflow: 'auto', whiteSpace: 'pre-wrap', fontFamily: fonts.code, fontSize: 12.5, bgcolor: 'background.default', borderRadius: 1 }}>{error.details}</Box>
          <Button size="small" onClick={async () => { if (await t.copyText(withoutPersonal([error.title, error.message, error.details].join('\n')))) t.setNotice('Error details copied.'); }}>
            Copy details
          </Button>
        </Box>
      )}
    </Alert>
  );
}

/** Entry screens: large title and a single column. */
export function Startup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={{ width: '100%', maxWidth: 680, m: 'auto', px: 3, pt: 9, pb: 4, display: 'grid', gap: 2 }}>
      <Heading h1 size={38}>{title}</Heading>
      {children}
    </Box>
  );
}

export function FirstRun({ t }: { t: AppUI }) {
  const [filePath, setFilePath] = useState('');
  return (
    <Startup title="Which project are we using?">
      <Typography color="textSecondary">
        The first time, the app reads the project and saves a summary in the .wish-prompt folder. After that, it already knows the project.
      </Typography>
      <Typography color="textSecondary">No project? "Just Prompt" works only with what you write or say.</Typography>
      <Box component="form" onSubmit={(e) => { e.preventDefault(); void t.open(filePath); }} sx={{ display: 'grid', gap: 2 }}>
      <PathField aria-label="Project folder" placeholder="Paste the project folder path" autoFocus value={filePath} onChange={(e) => setFilePath(e.target.value)} />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button sx={{ fontSize: 16 }} onClick={() => void t.open(NO_PROJECT)}>Just Prompt</Button>
        <MainButton type="submit">Open project</MainButton>
        <Button sx={{ fontSize: 16 }} onClick={() => void t.chooseFolder()}>Choose folder</Button>
        {t.project && <Button variant="text" onClick={t.goBack}>{`Back to ${t.project.name}`}</Button>}
      </Box>
      </Box>
      <ErrorBox t={t} />
    </Startup>
  );
}

export const card = { border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' };

/** The screen's next step. Only one at a time. */
export function MainButton(p: ButtonProps) {
  return <Button variant="contained" color="primary" {...p} sx={{ minHeight: 46, px: 3, fontSize: 16, ...p.sx }} />;
}

const preference = window.matchMedia('(prefers-color-scheme: dark)');
const onTheme = (notify: () => void) => {
  preference.addEventListener('change', notify);
  return () => preference.removeEventListener('change', notify);
};

export function ThemeButton(p: ButtonProps) {
  const dark = useSyncExternalStore(onTheme, () => preference.matches);
  const drawing = dark
    ? 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1'
    : 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z';
  return (
    <Button
      {...p}
      startIcon={<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={drawing} /></svg>}
      onClick={() => void window.wishPrompt.changeTheme(dark ? 'light' : 'dark')}
    >
      {dark ? 'Light theme' : 'Dark theme'}
    </Button>
  );
}

export function NoContext({ t }: { t: AppUI }) {
  if (!t.project || t.known || t.task) return null;
  const { project } = t;
  return (
    <Box sx={{ p: 2 }}>
      <Typography sx={{ mb: 1.5 }}>The app doesn't know this project yet. It needs an analysis before the first prompt.</Typography>
      <Button onClick={() => void t.analyze(project)}>Analyze project</Button>
    </Box>
  );
}
