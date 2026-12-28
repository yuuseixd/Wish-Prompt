import { useCallback, useEffect, useRef, useState } from 'react';
import { extraPending, itemsOf, status } from '../shared/confirmation';
import { describeAccount, CHOICES, DEFAULT_AI, DEFAULT_PROMPT_LANGUAGE, joinSpeech, NO_PROJECT } from '../shared/types';
import type { Archived, UpdateInfo, Billing, Account, Context, AppError, Choice, Ai, PromptLanguage, Project, RecentProject, Draft, Reply, ItemAnswer, AnalysisResult } from '../shared/types';
import type { AnalysisCheck } from './AnalysisNotice';
import { useVoice } from './useVoice';

const api = window.wishPrompt;

export interface Task {
  kind: 'analyzing' | 'interpreting' | 'generating';
  startedAt: number;
}

export type DialogState =
  | { kind: 'broad'; project: Project }
  | { kind: 'conflict'; folder: string; current: string; fresh: string }
  | { kind: 'gitignore'; folder: string }
  | { kind: 'context'; context: Context }
  | { kind: 'history'; items: Archived[] }
  | { kind: 'share' }
  | { kind: 'changes' }
  | { kind: 'voice' }
  | { kind: 'account' }
  | { kind: 'rename'; project: RecentProject }
  | { kind: 'replace' };

/** Claude Code or Codex needs to be installed, updated or fixed. */
export const PROGRAM_NEEDED = ['not_installed', 'outdated', 'unusable'];
export const ENVIRONMENT_ERRORS = [...PROGRAM_NEEDED, 'signed_out', 'api_key'];

export function useApp() {
  const [ready, setReady] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [recents, setRecents] = useState<RecentProject[]>([]);
  /** Null until the first check finishes. */
  const [analysisCheck, setAnalysisCheck] = useState<AnalysisCheck | null>(null);
  const checking = useRef(0);
  const [switching, setSwitching] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [notice, setNotice] = useState('');
  const [ai, setAi] = useState<Ai>(DEFAULT_AI);
  /** Undefined until the first answer about the account. Null when it can't be used. */
  const [account, setAccount] = useState<Account | null>();
  /** Why it can't be used. Still applies after the person closes the notice. */
  const [blocker, setBlocker] = useState<AppError | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [dialogState, setDialogState] = useState<DialogState | null>(null);
  const [update, setUpdateInfo] = useState<UpdateInfo>({ next: null, mb: null, failure: null, justUpdated: null });
  const [postponed, setPostponed] = useState(false);
  const [updating, setUpdating] = useState(false);
  /** Percentage of the download in progress. */
  const [downloaded, setDownloaded] = useState<number | null>(null);

  const [promptLanguage, setPromptLanguage] = useState<PromptLanguage>(DEFAULT_PROMPT_LANGUAGE);

  const draft = project?.draft ?? null;
  const folder = project?.folder ?? '';
  /** Just Prompt: no project, so there's nothing to analyze or check. */
  const justPrompt = folder === NO_PROJECT;
  const known = justPrompt || !!project?.context;
  const changeDraft = (mutate: (r: Draft) => Draft) => setProject((p) => p && { ...p, draft: mutate(p.draft) });
  /** The screen changes right away; the main process saves it and returns an error if it can't. */
  const write = (call: Promise<Reply<null>>) => void call.then((r) => { if (!r.ok) setError(r.error); });

  const connectAccount = (next: Account, notify: boolean) => {
    setAccount(next);
    setBlocker(null);
    setError((current) => (current && [...ENVIRONMENT_ERRORS, 'login'].includes(current.kind) ? null : current));
    if (notify) setNotice(`Signed in with ${describeAccount(next)}.`);
  };

  const accountTurn = useRef(0);
  const verifyAccount = useCallback(async (notify: boolean): Promise<void> => {
    const turn = ++accountTurn.current;
    const r = await api.verifyAccount();
    // The person switched AI while the answer was on its way.
    if (turn !== accountTurn.current) return;
    if (r.ok) return connectAccount(r.data, notify);
    setAccount(null);
    setError(r.error);
  }, []);

  // The sign-in can also expire midway, and the error arrives through any call.
  useEffect(() => {
    if (!error || !ENVIRONMENT_ERRORS.includes(error.kind)) return;
    setAccount(null);
    setBlocker(error);
  }, [error]);

  useEffect(() => {
    void verifyAccount(false);
    void api.ai().then((r) => { if (r.ok) setAi(r.data); });
    void api.promptLanguage().then((r) => { if (r.ok) setPromptLanguage(r.data); });
    void api.lastProject().then((r) => {
      if (r.ok) setProject(r.data);
      else setError(r.error);
      setReady(true);
    });
  }, [verifyAccount]);

  useEffect(() => {
    const findRelease = () => void api.update().then((r) => {
      if (!r.ok) return;
      // Coming back to the window can't erase why the last try failed.
      setUpdateInfo((a) => ({ ...r.data, failure: r.data.failure ?? (r.data.next === a.next ? a.failure : null) }));
      if (r.data.justUpdated) setNotice(`Updated to version ${r.data.justUpdated}.`);
    });
    findRelease();
    window.addEventListener('focus', findRelease);
    // For whoever leaves the app open all day.
    const timer = setInterval(findRelease, 10 * 60_000);
    const stopListening = api.onDownload(setDownloaded);
    return () => {
      window.removeEventListener('focus', findRelease);
      clearInterval(timer);
      stopListening();
    };
  }, []);

  const analyzedAt = project?.context?.analyzedAt;
  /** Only reads files, without calling Claude. A new analysis is always the person's decision. */
  const check = useCallback(async () => {
    const turn = ++checking.current;
    if (!folder || !analyzedAt) return;
    const r = await api.checkAnalysis(folder);
    // Another check, another project or a new analysis outranks this answer.
    if (turn !== checking.current) return;
    if (r.ok) {
      setAnalysisCheck(r.data);
      setError((current) => (current?.kind === 'folder_missing' ? null : current));
    } else if (r.error.kind === 'folder_missing') {
      setAnalysisCheck({ state: 'absent' });
      setError(r.error);
    } else setAnalysisCheck({ state: 'failure' });
  }, [folder, analyzedAt]);

  useEffect(() => setAnalysisCheck(null), [folder]);
  useEffect(() => {
    void api.recents().then((r) => { if (r.ok) setRecents(r.data); });
    void check();
    const onReturn = () => void check();
    window.addEventListener('focus', onReturn);
    return () => window.removeEventListener('focus', onReturn);
  }, [check]);

  const storeContext = (context: Context) => setProject((p) => p && { ...p, name: p.renamed ? p.name : context.name, context });

  const applyAnalysis = (target: string, r: AnalysisResult) => {
    if (r.kind === 'conflict') return setDialogState({ kind: 'conflict', folder: target, current: r.current, fresh: r.fresh });
    storeContext(r.context);
    if (r.askGitignore) setDialogState({ kind: 'gitignore', folder: target });
  };

  const analyze = async (target: Project, confirmedBroad = false) => {
    if (target.broadFolderNotice && !confirmedBroad) return setDialogState({ kind: 'broad', project: target });
    setDialogState(null);
    setError(null);
    setTask({ kind: 'analyzing', startedAt: Date.now() });
    const r = await api.analyze(target.folder, confirmedBroad);
    setTask(null);
    if (r.ok) applyAnalysis(target.folder, r.data);
    else setError(r.error);
  };

  const open = async (filePath: string) => {
    setError(null);
    const r = await api.openProject(filePath);
    if (!r.ok) return setError(r.error);
    setProject(r.data);
    setReviewing(false);
    setSwitching(false);
    if (!r.data.context && r.data.folder !== NO_PROJECT) await analyze(r.data);
  };

  const chooseFolder = async () => {
    const r = await api.chooseFolder();
    if (!r.ok) setError(r.error);
    else if (r.data) await open(r.data);
  };

  const runWith = async (kind: Task['kind'], call: () => Promise<Reply<Draft>>): Promise<Draft | null> => {
    setDialogState(null);
    setError(null);
    setTask({ kind, startedAt: Date.now() });
    const r = await call();
    setTask(null);
    if (r.ok) {
      changeDraft(() => r.data);
      return r.data;
    }
    setError(r.error);
    if (r.error.kind === 'saving') {
      // The result exists in the app's memory even if it didn't reach the disk.
      const current = await api.openProject(folder);
      if (current.ok) changeDraft(() => current.data.draft);
    }
    return null;
  };

  const generateNow = async () => {
    const fresh = await runWith('generating', () => api.generate(folder));
    if (!fresh) return;
    const missing = extraPending(fresh);
    setReviewing(missing && fresh.versions.length > 0);
    setNotice(missing ? 'One last answer needed.' : 'Prompt generated.');
  };

  const canGenerate = !task && known && !!draft?.interpretation && status(draft).missing === null;
  const generate = () => {
    if (!canGenerate) return;
    const last = draft?.versions.at(-1);
    if (last && last.text !== last.prompt) setDialogState({ kind: 'replace' });
    else void generateNow();
  };

  const writeRequest = (request: string) => {
    changeDraft((r) => ({ ...r, request }));
    write(api.writeRequest(folder, request));
  };
  /** How many recordings have come in: tells the field to move the cursor to the end. */
  const [speechLanguages, setSpeechLanguages] = useState(0);
  const speech = useVoice({
    ai,
    key: [ai, folder, draft?.id, !!draft?.interpretation, switching, !!task].join('|'),
    onText: (text) => {
      writeRequest(joinSpeech(draft?.request ?? '', text));
      setSpeechLanguages((n) => n + 1);
    },
    onFault: setError,
    onNotice: setNotice,
    askQuestion: () => setDialogState({ kind: 'voice' }),
  });

  /** The current value, for whoever started before it changed. */
  const busy = useRef(false);
  busy.current = !!task || !!speech.voice;
  const canRefine = !speech.voice && !task && known && !!draft && !draft.interpretation && draft.request.trim() !== '';
  const refine = async () => {
    if (!canRefine) return;
    // Neither waits nor blocks: refining with a changed project is allowed.
    void check();
    const fresh = await runWith('interpreting', () => api.interpret(folder));
    // Nothing to decide: generate right away.
    if (fresh && !itemsOf(fresh).length) await generateNow();
  };

  return {
    ...speech, ai, justPrompt, known, account, blocker, signingIn, speechLanguages, promptLanguage, update, postponed, updating, downloaded, ready, project, recents, analysisCheck, draft, switching, reviewing, task, error, notice, dialogState, canRefine,
    setNotice, setDialogState,
    dismissError: () => setError(null),
    /** Lasts until the app closes. */
    postponeUpdate: () => setPostponed(true),
    async installUpdate() {
      setUpdating(true);
      let r: Reply<null> = { ok: true, data: null };
      if (update.mb) {
        setDownloaded(0);
        r = await api.downloadUpdate();
        setDownloaded(null);
        if (r.ok) setUpdateInfo((a) => ({ ...a, mb: null, failure: null }));
      }
      // A task started during the download: it stays ready for the next click, without closing the app midway.
      if (r.ok && busy.current) return setUpdating(false);
      if (r.ok) r = await api.installUpdate();
      if (r.ok) return; // the app is closing
      setUpdating(false);
      setUpdateInfo((a) => ({ ...a, failure: r.error.message }));
    },
    async changePromptLanguage(fresh: PromptLanguage) {
      const r = await api.changePromptLanguage(fresh);
      if (r.ok) setPromptLanguage(fresh);
      else setError(r.error);
    },
    async changeAi(next: Ai) {
      const r = await api.changeAi(next);
      if (!r.ok) return setError(r.error);
      setAi(next);
      setAccount(undefined);
      setBlocker(null);
      // What was on screen may belong to the other AI. Only the notices about the project files stay.
      setError((current) => (current && ['saving', 'folder_missing'].includes(current.kind) ? current : null));
      setNotice('');
      await verifyAccount(false);
    },
    verifyAccount: () => verifyAccount(true),
    refreshAccount: () => verifyAccount(false),
    async signIn(billing: Billing) {
      setError(null);
      setSigningIn(true);
      const r = await api.signIn(billing);
      setSigningIn(false);
      if (r.ok) {
        connectAccount(r.data, true);
        setDialogState((d) => (d?.kind === 'account' ? null : d));
      } else if (r.error.kind !== 'canceled') setError(r.error);
    },
    cancelLogin: () => void api.cancelLogin(),
    async acceptUsage() {
      const r = await api.acceptUsage();
      if (!r.ok) return setError(r.error);
      connectAccount(r.data, true);
      setDialogState((d) => (d?.kind === 'account' ? null : d));
    },
    async signOut() {
      setDialogState(null);
      const r = await api.signOut();
      if (r.ok) await verifyAccount(false);
      else setError(r.error);
    },
    async donate() {
      const r = await api.donate();
      if (!r.ok) setError(r.error);
    },
    switchProject: () => { setError(null); setSwitching(true); },
    goBack: () => { setError(null); setSwitching(false); },
    open,
    chooseFolder,
    analyze,
    refine: () => void refine(),
    generate,
    generateNow: () => void generateNow(),
    cancel: () => void api.cancel(),
    writeRequest,
    /** Selects or clears a type. Null goes back to automatic. */
    chooseType(kind: Choice | null) {
      const before = draft?.choice ?? [];
      const choice = kind === null ? [] : CHOICES.filter((e) => (e === kind) !== before.includes(e));
      changeDraft((r) => ({ ...r, choice }));
      write(api.chooseTypes(folder, choice));
    },
    submitAnswers(answers: Record<string, ItemAnswer>) {
      changeDraft((r) => ({ ...r, answers: { ...r.answers, ...answers } }));
      write(api.submitAnswers(folder, answers));
    },
    editText(text: string) {
      changeDraft((r) => ({ ...r, versions: r.versions.map((v, i) => (i === r.versions.length - 1 ? { ...v, text } : v)) }));
      write(api.editPrompt(folder, text));
    },
    /** What was on screen goes to the history, so no confirmation is needed. */
    async changeRequest(keepText: boolean) {
      const r = await api.changeRequest(folder, keepText);
      if (!r.ok) return setError(r.error);
      setError(null);
      setReviewing(false);
      changeDraft(() => r.data);
      setNotice('Your previous request is in the history.');
    },
    changeAnswers: () => { setError(null); setReviewing(true); },
    backToPrompt: () => { setError(null); setReviewing(false); },
    async forget(target: string) {
      const r = await api.forgetProject(target);
      if (r.ok) setRecents(r.data);
      else setError(r.error);
    },
    /** Returns the reason when it cannot be saved. */
    async rename(target: string, name: string): Promise<string | null> {
      const r = await api.renameProject(target, name);
      if (!r.ok) return r.error.message;
      setRecents(r.data);
      const fresh = r.data.find((p) => p.folder === target)!.name;
      setProject((p) => (p?.folder === target ? { ...p, name: fresh, renamed: name.trim() !== '' } : p));
      setDialogState(null);
      return null;
    },
    async openHistory() {
      const r = await api.history(folder);
      if (r.ok) setDialogState({ kind: 'history', items: r.data });
      else setError(r.error);
    },
    async reopenRequest(id: string) {
      setDialogState(null);
      setError(null);
      const r = await api.reopenRequest(folder, id);
      if (!r.ok) setError(r.error);
      // Rereads even on error: the failure may have come after the swap.
      const current = await api.openProject(folder);
      if (!current.ok) return;
      setReviewing(false);
      changeDraft(() => current.data.draft);
    },
    async deleteRequest(id: string) {
      const r = await api.deleteRequest(folder, id);
      if (r.ok) return setDialogState({ kind: 'history', items: r.data });
      setDialogState(null);
      setError(r.error);
    },
    async share() {
      setDialogState(null);
      const r = await api.share(folder);
      if (!r.ok) return setError(r.error);
      setProject((p) => p && { ...p, shared: true });
      setNotice('Line added to CLAUDE.md.');
    },
    /** Also an empty list when the folder is gone: that error already has its own notice. */
    images: useCallback(async () => {
      const r = await api.images(folder);
      return r.ok ? r.data : [];
    }, [folder]),
    async copyImages(numbers: number[]) {
      const r = await api.copyImages(folder, numbers);
      if (!r.ok) return setError(r.error);
      setNotice(numbers.length === 1 ? '1 image copied. Paste it into the chat with Ctrl+V.' : `${numbers.length} images copied. Paste them into the chat with Ctrl+V.`);
    },
    async dragImages(numbers: number[]) {
      const r = await api.dragImages(folder, numbers);
      if (!r.ok) setError(r.error);
    },
    async openImages(numbers: number[]) {
      const r = await api.openImages(folder, numbers);
      if (!r.ok) setError(r.error);
    },
    copyText: async (text: string) => (await api.copyText(text)).ok,
    async resolveConflict(target: string, useNew: boolean) {
      setDialogState(null);
      const r = await api.resolveConflict(target, useNew);
      if (r.ok) storeContext(r.data);
      else setError(r.error);
    },
    /** Returns the error message to the dialog, which stays open with the typed text. */
    async saveContext(text: string, original: string): Promise<string | null> {
      const r = await api.saveContext(folder, text, original);
      if (!r.ok) return r.error.message;
      storeContext(r.data);
      setDialogState(null);
      setNotice('Corrections saved. The next prompts will use your text.');
      return null;
    },
    async ignoreInGit(target: string) {
      setDialogState(null);
      const r = await api.ignoreInGit(target);
      if (r.ok) setNotice('.wish-prompt/ added to .gitignore.');
      else setError(r.error);
    },
    async openContext() {
      // Rereads from disk: CONTEXT.md may have been corrected in another editor.
      const r = await api.openProject(folder);
      if (!r.ok) return setError(r.error);
      setProject(r.data);
      if (r.data.context) setDialogState({ kind: 'context', context: r.data.context });
    },
  };
}

export type AppUI = ReturnType<typeof useApp>;
