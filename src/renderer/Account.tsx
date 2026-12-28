import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { describeAccount, AIS } from '../shared/types';
import { Modal } from './Modal';
import { Startup, MainButton, card, ErrorBox } from './parts';
import { PROGRAM_NEEDED, type AppUI } from './useApp';

function OptionCard(p: { title: string; text: string; action: string; runMain?: boolean; onChoose: () => void }) {
  const ActionButton = p.runMain ? MainButton : Button;
  return (
    <Box sx={{ ...card, p: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ flex: '1 1 220px' }}>
        <Typography sx={{ fontWeight: 600 }}>{p.title}</Typography>
        <Typography color="textSecondary">{p.text}</Typography>
      </Box>
      <ActionButton onClick={p.onChoose}>{p.action}</ActionButton>
    </Box>
  );
}

function GitOptions({ t }: { t: AppUI }) {
  if (t.signingIn) {
    return (
      <Box sx={{ display: 'grid', gap: 1.5, justifyItems: 'start' }}>
        <Typography role="status">Finish signing in in your browser. The app will notice by itself.</Typography>
        <LinearProgress color="inherit" aria-label="Waiting for sign-in" sx={{ width: '100%', borderRadius: 1, color: 'text.secondary' }} />
        <Button onClick={t.cancelLogin}>Cancel sign-in</Button>
      </Box>
    );
  }
  if (t.ai === 'chatgpt') {
    return (
      <>
        <OptionCard runMain title="ChatGPT plan" text="Uses your plan's Codex limit." action="Sign in with ChatGPT" onChoose={() => void t.signIn('subscription')} />
        <Typography color="textSecondary">
          You sign in on OpenAI's website, and Codex keeps the credential in Windows Credential Manager. The app never sees your password: it only asks whether you are signed in. Your requests and the project excerpts it reads go to OpenAI through your account.
        </Typography>
      </>
    );
  }
  return (
    <>
      <OptionCard runMain title="Claude subscription" text="Uses your plan's limits." action="Sign in with Claude" onChoose={() => void t.signIn('subscription')} />
      {t.blocker?.kind === 'api_key' ? (
        <OptionCard title="Continue as is" text="Every analysis and prompt is billed separately." action="Accept pay-as-you-go billing" onChoose={() => void t.acceptUsage()} />
      ) : (
        <OptionCard title="Anthropic Console" text="Pay-as-you-go billing, for API users." action="Sign in with Console" onChoose={() => void t.signIn('usage')} />
      )}
      <Typography color="textSecondary">
        You sign in on Anthropic's website, and Claude Code keeps the credential. The app never sees your password: it only asks whether you are signed in and which plan you have. Your requests and the project excerpts it reads go to Anthropic through your account.
      </Typography>
    </>
  );
}

/** First screen for whoever hasn't signed in yet. */
export function InputParts({ t }: { t: AppUI }) {
  const withoutProgram = !!t.blocker && PROGRAM_NEEDED.includes(t.blocker.kind);
  const program = t.ai === 'claude' ? 'Claude Code' : 'Codex';
  const withKey = t.blocker?.kind === 'api_key';
  const other = t.ai === 'claude' ? 'chatgpt' : 'claude';
  return (
    <Startup title={withoutProgram ? { outdated: `${program} needs an update`, unusable: `${program} isn't working` }[t.blocker!.kind as string] ?? `${program} needs to be installed` : withKey ? t.blocker!.title : `Sign in with your ${AIS[t.ai]} account`}>
      {withKey && <Typography>{t.blocker!.message}</Typography>}
      {!withoutProgram && t.error?.kind !== t.blocker?.kind && <ErrorBox t={t} />}
      {withoutProgram ? <ErrorBox t={t} fixed={t.blocker!} /> : <GitOptions t={t} />}
      {!t.signingIn && <Button variant="text" sx={{ justifySelf: 'start' }} onClick={() => void t.changeAi(other)}>{`Use ${AIS[other]}`}</Button>}
    </Startup>
  );
}

export function AccountModal({ t }: { t: AppUI }) {
  const [step, setStep] = useState<'start' | 'switch' | 'signOut'>('start');
  const close = () => {
    if (t.signingIn) t.cancelLogin();
    t.setDialogState(null);
  };
  const { account } = t;
  const ai = AIS[t.ai];
  const chatgpt = t.ai === 'chatgpt';
  const program = chatgpt ? 'Codex' : 'Claude Code';
  if (step === 'signOut') {
    return (
      <Modal
        title={`Sign out of ${ai}?`}
        onDismiss={close}
        actions={<><Button variant="text" onClick={() => void t.signOut()}>Sign out</Button><Button onClick={() => setStep('start')}>Stay signed in</Button></>}
      >
        <Typography>{chatgpt ? 'This only applies to this app. Codex in your terminal and code editor stays signed in.' : "This is Claude Code's sign-in and it applies to the whole computer. Your terminal and code editor will also ask you to sign in again."}</Typography>
      </Modal>
    );
  }
  if (account && step === 'start' && !t.signingIn) {
    return (
      <Modal
        title={`${ai} account`}
        onDismiss={close}
        actions={
          <>
            <Box sx={{ mr: 'auto', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              <Button onClick={() => setStep('switch')}>Switch account</Button>
              <Button variant="text" onClick={() => setStep('signOut')}>Sign out</Button>
            </Box>
            <Button variant="text" onClick={close}>Close</Button>
          </>
        }
      >
        <Typography>{`Signed in with ${describeAccount(account)}.`}</Typography>
        <Typography sx={{ mt: 1 }}>
          {account.model ? `Model: ${account.model}, the same as in your ${program}.` : "Model: your account's default."} {`To change it, use /model in ${program}.`}
        </Typography>
        <Typography color="textSecondary" sx={{ mt: 1 }}>
          {account.billing === 'usage' ? 'Every analysis and prompt is billed separately by the provider.' : "Every analysis and prompt uses your plan's limits."} The app doesn't store your password or credentials.
        </Typography>
        {!chatgpt && account.billing === 'subscription' && (
          <Box sx={{ mt: 2, display: 'grid', gap: 1, justifyItems: 'start' }}>
            {/* Claude Code only rereads the plan on sign-in, so a plan change doesn't show up by itself. */}
            <Typography color="textSecondary">Changed plans? Claude Code remembers the plan from your last sign-in. Sign in again with the same account to refresh it.</Typography>
            <Button onClick={() => void t.signIn('subscription')}>Refresh plan</Button>
          </Box>
        )}
      </Modal>
    );
  }
  return (
    <Modal title={t.signingIn ? `Sign in to ${ai}` : account ? 'Switch account' : (t.blocker?.title ?? `Sign in with your ${ai} account`)} onDismiss={close} actions={<Button variant="text" onClick={close}>Close</Button>}>
      <Box sx={{ display: 'grid', gap: 2 }}>
        {account && !t.signingIn && !chatgpt && <Typography>Switching applies to the whole computer, including Claude Code in your terminal and code editor.</Typography>}
        {!account && t.blocker && !PROGRAM_NEEDED.includes(t.blocker.kind) && <Typography>{t.blocker.message}</Typography>}
        {t.error?.kind === 'login' && <ErrorBox t={t} />}
        {t.blocker && PROGRAM_NEEDED.includes(t.blocker.kind) ? <ErrorBox t={t} fixed={t.blocker} /> : <GitOptions t={t} />}
      </Box>
    </Modal>
  );
}
