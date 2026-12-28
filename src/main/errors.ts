import os from 'node:os';
import { withoutPersonal } from '../shared/text';
import type { AppError, Ai, ErrorKind } from '../shared/types';

interface ErrorTexts { title: string; message: string; command?: string }

const TEXTS: Record<ErrorKind, ErrorTexts> = {
  not_installed: {
    title: 'Claude Code not found',
    message: 'The app uses Claude Code to talk to Claude. Install it from PowerShell with the command below and click "Check again".',
    command: 'irm https://claude.ai/install.ps1 | iex',
  },
  outdated: {
    title: 'This Claude Code is too old',
    message: 'It doesn\'t know the model chosen in it yet. Update it with the command below and click "Check again".',
    command: 'claude update',
  },
  signed_out: {
    title: 'Sign in to your Claude account',
    message: "You haven't signed in on this computer yet, or your sign-in expired.",
  },
  api_key: {
    title: 'Claude Code is set to pay-as-you-go billing',
    message: 'The current sign-in uses an API key or another provider, not a Claude subscription. Every analysis and prompt would be billed separately. Choose how to continue.',
  },
  login: {
    title: "Sign-in didn't finish",
    message: 'Try again. If the browser doesn\'t open, run the command below in a terminal and click "Check again".',
    command: 'claude auth login',
  },
  limit: { title: 'Usage limit reached', message: 'Try again when your limit resets.' },
  model: {
    title: "The chosen model didn't respond",
    message: "The model is unavailable or overloaded right now. The app doesn't switch models; try again in a few minutes.",
  },
  timeout: { title: 'Time ran out', message: 'It went over the time limit and was stopped. Try again.' },
  network: { title: "Can't reach Claude", message: 'Check your internet connection and try again.' },
  canceled: { title: 'Canceled', message: 'Nothing was changed.' },
  busy: { title: 'Something is already running', message: 'Wait for it to finish, or cancel it before starting another.' },
  invalid_answer: { title: 'The reply was incomplete', message: "The AI didn't return the expected format. Try again." },
  folder: { title: "Couldn't open the folder", message: 'Check the path.' },
  folder_missing: {
    title: 'Project folder not found',
    message: 'It was moved, renamed or deleted, or the drive is disconnected.',
  },
  context: { title: "Couldn't save the context", message: "Check the project's .wish-prompt folder." },
  unanswered: { title: 'Some answers are missing', message: 'The prompt can only be generated once everything is answered.' },
  no_origin: {
    title: 'The prompt was rejected',
    message: "The AI wrote something that doesn't come from your request, the context or your answers. Your answers are still here; generate again.",
  },
  saving: { title: "Couldn't save", message: "The app couldn't save your request to disk. Copy what you wrote before closing." },
  update: { title: "Couldn't update", message: 'The current version still works. Try again.' },
  dictation: { title: 'Claude dictation failed', message: 'Click "Speak" to try again.' },
  no_speech: { title: 'No speech detected', message: 'Check that the right microphone is selected in the Windows sound settings and try again.' },
  microphone: { title: "Couldn't use the microphone", message: 'Check the microphone and try again.' },
  images: { title: "Couldn't prepare the images", message: "The app couldn't copy the project images. The originals weren't changed. Try again." },
  unusable: {
    title: "Claude Code can't be used right now",
    message: 'Install it again with the command below and click "Check again".',
    command: 'irm https://claude.ai/install.ps1 | iex',
  },
  program: { title: 'Claude Code stopped before finishing', message: 'It gave no reason. Your request is still here.' },
  other: { title: 'Something went wrong', message: 'The app gave no reason for this error.' },
};

/** What changes when the AI is ChatGPT. */
const CHATGPT_TEXTS: Partial<Record<ErrorKind, ErrorTexts>> = {
  not_installed: {
    title: 'Codex not found',
    message: 'The app uses Codex, by OpenAI, to talk to ChatGPT. Install it from PowerShell with the command below and click "Check again".',
    command: 'irm https://chatgpt.com/codex/install.ps1 | iex',
  },
  outdated: {
    title: 'This Codex is too old',
    message: 'Update it with the command below and click "Check again".',
    command: 'irm https://chatgpt.com/codex/install.ps1 | iex',
  },
  unusable: {
    title: "Codex can't be used right now",
    message: 'Install it again with the command below and click "Check again".',
    command: 'irm https://chatgpt.com/codex/install.ps1 | iex',
  },
  program: { title: 'Codex stopped before finishing', message: 'It gave no reason. Your request is still here.' },
  signed_out: { title: 'Sign in to your ChatGPT account', message: "You haven't signed in to ChatGPT in this app yet, or your sign-in expired." },
  login: { title: "Sign-in didn't finish", message: "Try again. You sign in through your browser, on OpenAI's website." },
  model: {
    title: "The chosen model didn't respond",
    message: "The model is unavailable right now, or your plan doesn't include it. The app doesn't switch models; try again in a few minutes.",
  },
  network: { title: "Can't reach ChatGPT", message: 'Check your internet connection and try again.' },
  dictation: { title: 'ChatGPT dictation failed', message: 'Click "Speak" to try again.' },
};

export class Failure extends Error {
  readonly error: AppError;

  constructor(kind: ErrorKind, message?: string, ai: Ai = 'claude', otherCommand?: string) {
    const { title, message: common, command: usual } = (ai === 'chatgpt' && CHATGPT_TEXTS[kind]) || TEXTS[kind];
    const command = otherCommand ?? usual;
    const text = message ?? common;
    super(text);
    this.error = { kind, title, message: text, ...(command && { command }) };
  }

  /** Adds technical lines, which the person can copy to ask for help. */
  note(...lines: (string | null | undefined)[]): this {
    const details = [this.error.details, ...lines].filter(Boolean).join('\n');
    if (details) this.error.details = withoutPersonal(details);
    return this;
  }
}

/** Why Windows refused something, in words. Null: it isn't a Windows error. */
export function reasonOf(e: unknown): string | null {
  const { code, path: target } = (e ?? {}) as NodeJS.ErrnoException;
  if (typeof code !== 'string') return null;
  const where = target ? `: ${target}` : '';
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return `Windows denied access${where || ' to a file'}. Check the permissions of that folder and whether an antivirus is blocking the app.`;
  if (code === 'EBUSY') return `A file is open in another program${where}. Close that program.`;
  if (code === 'ENOSPC') return 'The disk is full. Free up some space.';
  if (code === 'ENOENT') return `A file or folder no longer exists${where}.`;
  return `Windows returned the error ${code}${where}.`;
}

export function toAppError(e: unknown, appVersion?: string): AppError {
  const known = e instanceof Failure;
  const failure = known ? e : new Failure('other', reasonOf(e) ?? `The app hit an unexpected error: ${e instanceof Error && e.message ? e.message : String(e)}`).note(e instanceof Error ? e.stack?.split('\n').slice(0, 4).join('\n') : null);
  const { details, ...error } = failure.error;
  return { ...error, ...(details && { details: `${details}\nWish Prompt ${appVersion ?? '?'}, Windows ${os.release()}` }) };
}
