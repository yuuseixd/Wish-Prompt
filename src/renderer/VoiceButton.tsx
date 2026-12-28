import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { LOCALE } from '../shared/text';
import { SPEECH_LANGUAGES, AIS, type SpeechLanguage } from '../shared/types';
import { Modal } from './Modal';
import { ElapsedTime } from './parts';
import type { AppUI } from './useApp';

const Microphone = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v4" />
  </svg>
);
const Square = () => <Box component="span" aria-hidden="true" sx={{ width: 12, height: 12, borderRadius: 0.25, bgcolor: 'error.main' }} />;

const speechLanguageName = (speech: SpeechLanguage) => {
  const name = new Intl.DisplayNames([LOCALE], { type: 'language' }).of(speech) ?? speech;
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Who will listen on the next click, and the reason when that's not possible. */
function ItemStatus({ t: { ai, dictation } }: { t: AppUI }) {
  const name = AIS[ai];
  const ready = dictation.phase === 'ready';
  const text = dictation.phase === 'failed'
    ? `${name} dictation unavailable. ${dictation.reason ?? ''}`
    : ready ? `${name} dictation ready` : `Starting ${name} dictation`;
  return (
    <Typography role="status" component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1, fontSize: 13, color: 'text.secondary' }}>
      <Box component="span" aria-hidden="true" sx={{ flexShrink: 0, width: 8, height: 8, borderRadius: '50%', border: 1, borderColor: ready ? 'success.main' : 'text.secondary', bgcolor: ready ? 'success.main' : 'transparent' }} />
      {text}
    </Typography>
  );
}

/** The box and the list are the browser's own, with keyboard and type-to-search, just in the app's colors. */
const SelectBox = styled('select')(({ theme }) => ({
  '&, &::picker(select)': { appearance: 'base-select' as 'none' },
  display: 'inline-flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 40,
  padding: '0 14px',
  border: 0,
  borderRadius: 10,
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  color: (theme.vars ?? theme).palette.text.primary,
  backgroundColor: 'var(--highlight)',
  cursor: 'pointer',
  '&:hover:enabled': { backgroundColor: (theme.vars ?? theme).palette.divider },
  '&:focus-visible': { outline: `2px solid ${(theme.vars ?? theme).palette.text.primary}`, outlineOffset: 2 },
  '&:disabled': { cursor: 'default', opacity: 0.6 },
  '&::picker-icon': { content: '""', width: 7, height: 7, marginTop: -4, borderRight: '2px solid', borderBottom: '2px solid', transform: 'rotate(45deg)' },
  '&::picker(select)': {
    minWidth: 'max(anchor-size(width), 190px)',
    // The browser would open toward the side with more room. Here it opens downward, and only goes up if it doesn't fit.
    positionTryOrder: 'normal',
    maxHeight: 290,
    margin: '6px 0',
    padding: 4,
    border: 0,
    borderRadius: 10,
    color: (theme.vars ?? theme).palette.text.primary,
    backgroundColor: 'var(--box)',
    boxShadow: `0 0 0 1px ${(theme.vars ?? theme).palette.divider}, 0 18px 40px -8px rgb(0 0 0 / .55)`,
  },
  '& option': { minHeight: 36, padding: '0 10px', borderRadius: 7, fontWeight: 500, justifyContent: 'space-between' },
  '& option:hover, & option:focus-visible': { outline: 0, backgroundColor: (theme.vars ?? theme).palette.divider },
  '& option::checkmark': { order: 1, color: 'var(--mark)' },
  '& hr': { margin: '4px 0', border: 0, borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}` },
}));

const TURN_OFF = 'turnOff';

/** Only Claude needs to know the language. With ChatGPT, the same box says it's automatic. */
function SpeechLanguagePicker({ t }: { t: AppUI }) {
  const claude = t.ai === 'claude';
  return (
    <Box component="label" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, fontSize: 13, color: 'text.secondary', whiteSpace: 'nowrap' }}>
      Speak language
      <SelectBox name="speech-language" disabled={!!t.task} value={claude ? t.spokenLanguage : 'automatic'} onChange={({ target: { value } }) => void (value === TURN_OFF ? t.acceptVoice(false) : t.changeSpeechLanguage(value as SpeechLanguage))}>
        {claude ? SPEECH_LANGUAGES.map((f) => <option key={f} value={f}>{speechLanguageName(f)}</option>) : <option value="automatic">Automatic</option>}
        <hr />
        <option value={TURN_OFF}>Turn off dictation</option>
      </SelectBox>
    </Box>
  );
}

/** Click to start listening, click again to stop and set the text. */
export function VoiceButton({ t }: { t: AppUI }) {
  const { voice } = t;
  if (!voice) {
    return (
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, minWidth: 0 }}>
        <Button startIcon={<Microphone />} disabled={!!t.task} onClick={t.speak}>Speak</Button>
        {t.acceptsVoice && (
          <>
            <ItemStatus t={t} />
            <SpeechLanguagePicker t={t} />
          </>
        )}
      </Box>
    );
  }
  const listening = voice.phase === 'listening';
  const text = voice.phase === 'turningOn' ? 'Turning on the microphone. Wait to speak' : listening ? `Listening with ${AIS[voice.ai]} dictation` : 'Finishing the text';
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      {listening && <Button autoFocus startIcon={<Square />} onClick={t.stopSpeaking}>Stop</Button>}
      <Button variant="text" onClick={t.cancelVoice}>Cancel</Button>
      {/* Claude listens outside the screen, so there's no volume to show. */}
      {listening && voice.ai === 'chatgpt' && (
        <Box aria-hidden="true" sx={{ width: 64, height: 6, borderRadius: 1, bgcolor: 'divider', overflow: 'hidden' }}>
          <Box sx={{ width: 1, height: 1, bgcolor: 'success.main', transformOrigin: 'left', transition: 'transform 100ms linear' }} style={{ transform: `scaleX(${t.volume})` }} />
        </Box>
      )}
      {voice.phase !== 'turningOn' && <ElapsedTime startedAt={voice.startedAt} />}
      <Typography role="status" noWrap sx={{ fontSize: 13, color: 'text.secondary', maxWidth: 260 }} title={text}>{text}</Typography>
    </Box>
  );
}

const LanguageSelect = styled('select')(({ theme }) => ({
  width: '100%',
  minHeight: 44,
  marginTop: 6,
  padding: '0 12px',
  font: 'inherit',
  color: 'inherit',
  background: (theme.vars ?? theme).palette.background.default,
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
}));

/** The first time, asks for a yes before turning anything on. */
export function VoiceModal({ t }: { t: AppUI }) {
  const ai = AIS[t.ai];
  const close = () => t.setDialogState(null);
  return (
    <Modal
      title={`${ai} dictation`}
      onDismiss={close}
      actions={
        <>
          <Button variant="text" onClick={close}>Not now</Button>
          <Button onClick={() => { close(); void t.acceptVoice(true); }}>{`Use ${ai} dictation`}</Button>
        </>
      }
    >
      <Typography>
        {t.ai === 'claude'
          ? 'Words appear as you speak. The audio goes to Anthropic through your Claude account and needs an internet connection. To respond right away, the app keeps a Claude Code running in the background, in its own folder, which is marked as trusted.'
          : "Words appear as you speak. The audio goes to OpenAI through your ChatGPT account and needs an internet connection. The app uses the Codex voice conversation channel, which is experimental and may change. ChatGPT's spoken reply is discarded, and nothing you say becomes a task."}
      </Typography>
      <Typography sx={{ mt: 1 }}>If you switch AI in the sidebar, dictation switches with it, and the audio goes to the company behind the AI you chose.</Typography>
      {t.ai === 'claude' ? (
        <Box component="label" sx={{ display: 'block', mt: 2, fontWeight: 600 }}>
          Language you will speak
          <LanguageSelect name="speech" value={t.spokenLanguage} onChange={(e) => void t.changeSpeechLanguage(e.target.value as SpeechLanguage)}>
            {SPEECH_LANGUAGES.map((f) => <option key={f} value={f}>{speechLanguageName(f)}</option>)}
          </LanguageSelect>
        </Box>
      ) : <Typography sx={{ mt: 2 }}>No need to choose a language: ChatGPT recognizes the one you speak.</Typography>}
    </Modal>
  );
}
