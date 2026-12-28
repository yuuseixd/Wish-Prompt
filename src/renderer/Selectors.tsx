import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AIS, PROMPT_LANGUAGES, type Ai, type PromptLanguage, type AccountStatus } from '../shared/types';
import type { AppUI } from './useApp';

const Group = styled('fieldset')({ minWidth: 0, margin: 0, padding: 0, border: 0 });

/** Covers the whole option: the click and the focus are the browser's own. */
const Radio = styled('input')({ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'pointer', '&:disabled': { cursor: 'default' } });

const OptionCard = styled('label')(({ theme }) => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  minHeight: 40,
  padding: '0 10px',
  borderRadius: 10,
  fontSize: 14,
  fontWeight: 600,
  color: (theme.vars ?? theme).palette.text.secondary,
  '&:hover, &:has(:checked)': { color: (theme.vars ?? theme).palette.text.primary },
  '&:has(:focus-visible)': { outline: `2px solid ${(theme.vars ?? theme).palette.text.primary}`, outlineOffset: -2 },
}));

const Label = ({ children, id }: { children: ReactNode; id: string }) => (
  <Box component="span" id={id} sx={{ display: 'block', fontSize: 13, color: 'text.secondary', px: 1.25, pt: 1.25, pb: 0.5 }}>{children}</Box>
);

const STATUSES: Record<AccountStatus, string> = { connected: 'Connected', signed_out: 'Not connected', no_program: 'Not installed', outdated: 'Needs an update', unusable: 'Not working' };

/** The two AIs, each with its account status and the button that opens the account. */
function AiWithAccount({ t }: { t: AppUI }) {
  const id = useId();
  const other: Ai = t.ai === 'claude' ? 'chatgpt' : 'claude';
  const [fromOther, setFromOther] = useState<{ ai: Ai; status: AccountStatus } | null>(null);
  useEffect(() => {
    let counts = true;
    void window.wishPrompt.accountStatus(other).then((r) => { if (counts && r.ok) setFromOther({ ai: other, status: r.data }); });
    return () => { counts = false; };
  }, [other, t.dialogState]);
  const status = (ai: Ai): AccountStatus | null => {
    if (ai !== t.ai) return fromOther?.ai === ai ? fromOther.status : null;
    if (t.blocker) return t.blocker.kind === 'not_installed' ? 'no_program' : t.blocker.kind === 'outdated' || t.blocker.kind === 'unusable' ? t.blocker.kind : 'signed_out';
    return t.account ? 'connected' : null;
  };
  const openAccount = async (ai: Ai) => {
    if (ai !== t.ai) await t.changeAi(ai);
    // The model may have been changed in Claude Code or Codex while the app was open.
    else if (!t.blocker) void t.refreshAccount();
    t.setDialogState({ kind: 'account' });
  };
  return (
    <Group role="radiogroup" aria-labelledby={id} disabled={!!t.task || t.signingIn}>
      <Label id={id}>AI</Label>
      <Box sx={{ borderRadius: '10px', bgcolor: 'var(--box)' }}>
        {(Object.keys(AIS) as Ai[]).map((ai, i) => {
          const state = status(ai);
          const hasAccount = state === 'connected' || !state;
          const program = state === 'no_program' || state === 'outdated' || state === 'unusable';
          return (
            <Box key={ai} sx={{ display: 'flex', alignItems: 'center', pr: 0.5, ...(i > 0 && { borderTop: 1, borderColor: 'divider' }) }}>
              <OptionCard sx={{ flex: 1, minWidth: 0, gap: 1.25, minHeight: 52 }}>
                <Radio type="radio" name="ai" value={ai} aria-label={AIS[ai]} checked={t.ai === ai} onChange={() => void t.changeAi(ai)} />
                <Box component="span" aria-hidden="true" sx={{ flex: 'none', width: 16, height: 16, borderRadius: '50%', boxShadow: 'inset 0 0 0 2px var(--mui-palette-text-secondary)', 'input:checked + &': { boxShadow: 'inset 0 0 0 5px var(--mark)' } }} />
                <Box component="span" sx={{ minWidth: 0, lineHeight: 1.3 }}>
                  {AIS[ai]}
                  <Box component="span" sx={{ display: 'block', fontSize: 12, fontWeight: 400, color: 'text.secondary', whiteSpace: 'nowrap' }}>{state ? STATUSES[state] : '…'}</Box>
                </Box>
              </OptionCard>
              <Button variant="text" size="small" aria-label={hasAccount ? `${AIS[ai]} account` : program ? `How to fix ${AIS[ai]}` : `Sign in with ${AIS[ai]}`} onClick={() => void openAccount(ai)} sx={{ minWidth: 0, px: 1, fontSize: 13, color: 'text.secondary', '&:hover': { color: 'text.primary', bgcolor: 'divider' } }}>
                {hasAccount ? 'Account' : program ? 'See how' : 'Sign in'}
              </Button>
            </Box>
          );
        })}
      </Box>
    </Group>
  );
}

const CheckIcon = () => <svg aria-hidden="true" width="14" height="11" viewBox="0 0 14 11" fill="none" stroke="var(--mark)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 6l4 4 8-9" /></svg>;
const uppercase = { display: 'inline-block', '&::first-letter': { textTransform: 'uppercase' } };

/** The list floats below the field, over the screen. The browser closes it with Esc or a click outside. */
function PromptLanguagePicker({ t }: { t: AppUI }) {
  const id = useId();
  const [opened, setOpened] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  return (
    <Group disabled={!!t.task}>
      <Label id={`${id}r`}>Prompt result in</Label>
      <Button variant="text" fullWidth popoverTarget={`${id}l`} aria-expanded={opened} aria-labelledby={`${id}r ${id}v`} sx={{ justifyContent: 'space-between', px: 1.25, bgcolor: 'var(--box)', color: 'text.primary', '&:hover': { bgcolor: 'divider' } }}>
        <Box component="span" id={`${id}v`} sx={uppercase}>{PROMPT_LANGUAGES[t.promptLanguage]}</Box>
        <Box component="svg" aria-hidden="true" viewBox="0 0 10 6" sx={{ width: 10, height: 6, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', transform: opened ? 'rotate(180deg)' : 'none' }}><path d="M1 1l4 4 4-4" /></Box>
      </Button>
      <Box
        ref={list}
        role="radiogroup"
        id={`${id}l`}
        aria-labelledby={`${id}r`}
        popover="auto"
        onToggle={(e) => setOpened(e.newState === 'open')}
        sx={{
          // Anchored to the button that opened it. It only goes up if it doesn't fit below.
          inset: 'auto', positionArea: 'bottom', positionTryFallbacks: 'flip-block', width: 'anchor-size(width)', m: 0, my: 0.5, p: 0, border: 0, overflow: 'hidden',
          borderRadius: '10px', bgcolor: 'var(--box)', color: 'text.primary', boxShadow: '0 0 0 1px var(--mui-palette-divider), 0 18px 40px -8px rgb(0 0 0 / .55)',
        }}
      >
        {(Object.entries(PROMPT_LANGUAGES) as [PromptLanguage, string][]).map(([value, name]) => (
          <OptionCard key={value} sx={{ justifyContent: 'space-between', borderRadius: 0, '& + &': { borderTop: 1, borderColor: 'divider' }, '&:hover': { bgcolor: 'divider' } }}>
            {/* With the arrow keys the list stays open; a mouse click is already the decision. */}
            <Radio type="radio" name="promptLanguage" value={value} aria-label={name} checked={t.promptLanguage === value} onChange={() => void t.changePromptLanguage(value)} onPointerUp={() => setTimeout(() => list.current?.hidePopover())} />
            <Box component="span" sx={uppercase}>{name}</Box>
            {t.promptLanguage === value && <CheckIcon />}
          </OptionCard>
        ))}
      </Box>
    </Group>
  );
}

/** Prompt language and AI. The language comes first so the list has room below. */
export function Selectors({ t }: { t: AppUI }) {
  return (
    <Box sx={{ my: 1, pb: 1.5, borderTop: 1, borderBottom: 1, borderColor: 'divider' }}>
      {t.project && <PromptLanguagePicker t={t} />}
      <AiWithAccount t={t} />
    </Box>
  );
}
