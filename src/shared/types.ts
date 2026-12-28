
/** Who interprets and writes the prompt. */
export const AIS = { claude: 'Claude', chatgpt: 'ChatGPT' } as const;
export type Ai = keyof typeof AIS;
export const DEFAULT_AI: Ai = 'claude';
export type AccountStatus = 'connected' | 'signed_out' | 'no_program' | 'outdated' | 'unusable';
export const isAi = (v: unknown): v is Ai => typeof v === 'string' && Object.hasOwn(AIS, v);

export interface Analysis {
  name: string;
  summary: string;
  stack: string[];
  entry_points: string[];
  commands: { run: string | null; test: string | null; build: string | null };
  structure: { filePath: string; purpose: string }[];
  conventions: string[];
  business_rules: { rule: string; evidence: string }[];
  sensitive_areas: string[];
  open_questions: string[];
}

export interface Question {
  id: string;
  text: string;
  choices: string[];
  /** Position in options. -1 when the AI didn't recommend a valid one. */
  recommendedOption: number;
  reason: string;
}

export interface Suggestion {
  id: string;
  prompt_text: string;
  reason: string;
  recommended: boolean;
  /** What happens if it's refused. Only for safety or irreversible actions. */
  risk: string | null;
}

export interface Interpretation {
  understanding: string;
  questions: Question[];
  assumptions: { id: string; text: string }[];
  suggestions: Suggestion[];
  notices: string[];
  relevant_files: string[];
}

/** What will exist once the request is fulfilled. Decides which project details go into the prompt. */
export const DELIVERABLES = ['code', 'image', 'video', 'document', 'other'] as const;
export type Deliverable = (typeof DELIVERABLES)[number];

/** Types the person can select for the request, one or more. None selected is automatic: the AI works it out. */
export const CHOICES = ['code', 'image', 'video'] as const satisfies readonly Deliverable[];
export type Choice = (typeof CHOICES)[number];

/** Something the first step saw in a project file and the second carries into the prompt. */
export interface Fact {
  id: string;
  text: string;
  /** Relative to the project folder, with forward slashes. */
  file: string;
}

/** "external": text to paste into a tool that doesn't open the project, such as an image generator. */
export type Destination = 'agent' | 'external';

export interface Generation {
  destination: Destination;
  title: string;
  parts: { text: string; origins: string[] }[];
  terms_used: { term: string; reason: string }[];
  suggested_effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Paths of the project images that go with the prompt, in the order it mentions them. */
  images: string[];
  new_question?: Question | null;
}

export interface ItemAnswer {
  /** Question: position of the option. Assumption and suggestion: "yes" or "no". "free" uses the text. */
  value: string;
  text?: string;
}

/** Language the prompt comes out in. The app's own screens are always in English, and the questions follow the language of the request. */
export const PROMPT_LANGUAGES = {
  en: 'English',
  'pt-BR': 'Portuguese (Brazil)',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
} as const;
export type PromptLanguage = keyof typeof PROMPT_LANGUAGES;
export const DEFAULT_PROMPT_LANGUAGE: PromptLanguage = 'en';
/** "other": the person wrote in a language outside the list. */
export type RequestLanguage = PromptLanguage | 'other';
export const isPromptLanguage = (v: unknown): v is PromptLanguage => typeof v === 'string' && Object.hasOwn(PROMPT_LANGUAGES, v);

export interface PromptVersion {
  createdAt: string;
  /** Missing in versions generated before the language choice, all in Portuguese. */
  promptLanguage?: PromptLanguage;
  /** Missing in old versions, all written for an agent. */
  destination?: Destination;
  title: string;
  /** As it was generated. */
  prompt: string;
  /** With the edits made by hand. */
  text: string;
  terms_used: Generation['terms_used'];
  suggested_effort: Generation['suggested_effort'];
  /** As the AI listed them. Missing in old versions, where only the ones mentioned in the text count. */
  images?: string[];
  answers: Record<string, ItemAnswer>;
}

/** A project's request in progress. Survives errors, cancellation and closing the app. */
export interface Draft {
  id: string;
  request: string;
  /** What the person selected. It overrides the AI. */
  choice?: Choice[];
  /** Language of the request, which is also that of the questions, assumptions and suggestions. Missing in old requests, all in Portuguese. */
  language?: RequestLanguage;
  interpretation: Interpretation | null;
  /** Missing in requests interpreted before 0.13.0. */
  deliverables?: Deliverable[];
  facts?: Fact[];
  /** Question of the single extra round. */
  extra: Question | null;
  answers: Record<string, ItemAnswer>;
  versions: PromptVersion[];
}

/** Image to attach along with the prompt. */
export interface ProjectImage {
  number: number;
  filePath: string;
  /** Small image as a data URL. Null when Windows couldn't generate one. */
  thumbnail: string | null;
}

export interface Context {
  name: string;
  summary: string;
  analyzedAt: string;
  /** Current content of CONTEXT.md, with the person's corrections. */
  markdown: string;
  edited: boolean;
}

/** Takes the place of the folder in Just Prompt, which starts without a project. An asterisk can't exist in a Windows path. */
export const NO_PROJECT = '*no project*';

export interface Project {
  /** NO_PROJECT in Just Prompt. */
  folder: string;
  name: string;
  /** The person gave this name: a new analysis does not replace it. */
  renamed: boolean;
  /** Reason for the warning when the folder is too broad to analyze without confirming. */
  broadFolderNotice: string | null;
  context: Context | null;
  draft: Draft;
  /** The project's CLAUDE.md already points to the context. */
  shared: boolean;
}

export interface Change {
  kind: 'folder' | 'dependency' | 'command' | 'entry' | 'buildConfig' | 'mentioned' | 'fileCount';
  text: string;
  details?: string[];
}

/** Whether the saved analysis is still valid. "no_baseline" is an analysis made before this feature. */
export type AnalysisState =
  | { state: 'no_baseline' }
  | {
      state: 'up_to_date' | 'changed';
      changes: Change[];
      /** Files with edited content, which don't count as a change. */
      edited: number;
      /** Created, removed or moved. */
      others: number;
    };

export interface RecentProject {
  folder: string;
  name: string;
  analyzedAt: string | null;
}

/** A request that left the screen. */
export interface Archived extends Draft {
  archivedAt: string;
}

/** Folder the app creates in each project, with the context. */
export const CONTEXT_FOLDER = '.wish-prompt';

/** Line added to the project's CLAUDE.md. */
export const SHARE_LINE = `@${CONTEXT_FOLDER}/CONTEXT.md`;

export interface UpdateInfo {
  /** Version ready to go in. Null when the app is up to date. */
  next: string | null;
  /** How much is left to download. Null when it's already on this computer. */
  mb: number | null;
  /** Why the last attempt didn't go in. */
  failure: string | null;
  /** Version that has just gone in, reported once. */
  justUpdated: string | null;
}

export type AnalysisResult =
  | { kind: 'saved'; context: Context; askGitignore: boolean }
  | { kind: 'conflict'; current: string; fresh: string };

export type ErrorKind =
  | 'not_installed'
  | 'outdated'
  | 'signed_out'
  | 'api_key'
  | 'login'
  | 'limit'
  | 'model'
  | 'timeout'
  | 'network'
  | 'canceled'
  | 'busy'
  | 'invalid_answer'
  | 'folder'
  | 'folder_missing'
  | 'context'
  | 'unanswered'
  | 'no_origin'
  | 'saving'
  | 'update'
  | 'no_speech'
  | 'microphone'
  | 'dictation'
  | 'images'
  /** Claude Code or Codex is there, but it can't be used. */
  | 'unusable'
  /** Claude Code or Codex stopped in the middle of a request. */
  | 'program'
  | 'other';

export interface AppError {
  kind: ErrorKind;
  title: string;
  message: string;
  /** Command the person can copy and run in a terminal. */
  command?: string;
  /** Technical lines, for whoever is helping: program, version, exit code. No Windows user name. */
  details?: string;
}

/** Languages Claude dictation understands, according to the Claude Code documentation. ChatGPT's recognizes the language by itself. */
export const SPEECH_LANGUAGES = ['en', 'pt', 'es', 'fr', 'de', 'it', 'cs', 'da', 'nl', 'el', 'hi', 'id', 'ja', 'ko', 'no', 'pl', 'ru', 'sv', 'tr', 'uk'] as const;
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number];
export const isSpeechLanguage = (v: unknown): v is SpeechLanguage => SPEECH_LANGUAGES.includes(v as SpeechLanguage);

/** Adds the speech to the end of the request, without touching what was already written. */
export const joinSpeech = (request: string, speech: string) => (request === '' || /\s$/.test(request) ? request + speech : `${request} ${speech}`);

export type Reply<T> = { ok: true; data: T } | { ok: false; error: AppError };

export interface DictationState {
  phase: 'off' | 'starting' | 'ready' | 'failed';
  reason: string | null;
}

export type DictationEvent =
  | { kind: 'state'; state: DictationState }
  /** Everything understood so far in this recording. */
  | { kind: 'text'; text: string }
  /** Dictation stopped by itself. */
  | { kind: 'stopped'; reason: string };

export type Theme = 'light' | 'dark';

/** "subscription": Claude plan limit. "usage": API key or another provider, paid separately. */
export type Billing = 'subscription' | 'usage';

export interface Account {
  /** Missing: Claude. */
  ai?: Ai;
  billing: Billing;
  /** Plan name, such as "pro". Null when Claude Code doesn't report it. */
  plan: string | null;
  /** Name of the model in use. Null when the account's default applies. */
  model: string | null;
}

export const describeAccount = ({ ai, billing, plan }: Account) =>
  ai === 'chatgpt' ? 'your ChatGPT account' : billing === 'usage' ? 'pay-as-you-go billing' : plan ? `the ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan` : 'a Claude subscription';

export interface Api {
  ai(): Promise<Reply<Ai>>;
  changeAi(ai: Ai): Promise<Reply<null>>;
  /** Without switching AI or using the plan. */
  accountStatus(ai: Ai): Promise<Reply<AccountStatus>>;
  /** Account of the chosen AI. */
  verifyAccount(): Promise<Reply<Account>>;
  /** Opens the official sign-in in the browser and answers when it finishes. */
  signIn(billing: Billing): Promise<Reply<Account>>;
  cancelLogin(): Promise<Reply<null>>;
  /** In Claude, it applies to Claude Code on the whole computer. In ChatGPT, only to this app. */
  signOut(): Promise<Reply<null>>;
  /** Continues with the API key already set in Claude Code. */
  acceptUsage(): Promise<Reply<Account>>;
  lastProject(): Promise<Reply<Project | null>>;
  chooseFolder(): Promise<Reply<string | null>>;
  openProject(filePath: string): Promise<Reply<Project>>;
  analyze(folder: string, confirmedBroad: boolean): Promise<Reply<AnalysisResult>>;
  resolveConflict(folder: string, useNew: boolean): Promise<Reply<Context>>;
  saveContext(folder: string, text: string, original: string): Promise<Reply<Context>>;
  ignoreInGit(folder: string): Promise<Reply<null>>;
  writeRequest(folder: string, request: string): Promise<Reply<null>>;
  /** An empty list goes back to automatic. */
  chooseTypes(folder: string, kinds: Choice[]): Promise<Reply<null>>;
  interpret(folder: string): Promise<Reply<Draft>>;
  submitAnswers(folder: string, answers: Record<string, ItemAnswer>): Promise<Reply<null>>;
  generate(folder: string): Promise<Reply<Draft>>;
  editPrompt(folder: string, text: string): Promise<Reply<null>>;
  /** Starts over with the same text or blank. The previous one goes to the history. */
  changeRequest(folder: string, keepText: boolean): Promise<Reply<Draft>>;
  history(folder: string): Promise<Reply<Archived[]>>;
  reopenRequest(folder: string, id: string): Promise<Reply<Draft>>;
  deleteRequest(folder: string, id: string): Promise<Reply<Archived[]>>;
  recents(): Promise<Reply<RecentProject[]>>;
  forgetProject(folder: string): Promise<Reply<RecentProject[]>>;
  /** Only the name shown in the app. Empty goes back to the automatic one. */
  renameProject(folder: string, name: string): Promise<Reply<RecentProject[]>>;
  checkAnalysis(folder: string): Promise<Reply<AnalysisState>>;
  share(folder: string): Promise<Reply<null>>;
  cancel(): Promise<Reply<null>>;
  copyText(text: string): Promise<Reply<null>>;
  /** Images of the prompt's last version. */
  images(folder: string): Promise<Reply<ProjectImage[]>>;
  /** Puts copies of the images on the clipboard, to paste them all at once. */
  copyImages(folder: string, numbers: number[]): Promise<Reply<null>>;
  /** Starts dragging copies of the images out of the app. */
  dragImages(folder: string, numbers: number[]): Promise<Reply<null>>;
  /** Copies the images to an app folder and opens that folder. */
  openImages(folder: string, numbers: number[]): Promise<Reply<null>>;
  changeTheme(theme: Theme): Promise<Reply<null>>;
  /** Opens the donation page in the browser. */
  donate(): Promise<Reply<null>>;
  promptLanguage(): Promise<Reply<PromptLanguage>>;
  changePromptLanguage(promptLanguage: PromptLanguage): Promise<Reply<null>>;
  voiceState(): Promise<Reply<{ accepted: boolean; speech: SpeechLanguage; dictation: DictationState }>>;
  /** Without this yes, the microphone stays off and no audio leaves the computer. */
  acceptVoice(yes: boolean): Promise<Reply<null>>;
  changeSpeechLanguage(speech: SpeechLanguage): Promise<Reply<null>>;
  /** ChatGPT takes the call offer from the screen and returns the answer. Claude listens by itself. */
  beginDictation(ai: Ai, offer?: string): Promise<Reply<string | null>>;
  stopDictation(): Promise<Reply<string>>;
  cancelDictation(): Promise<Reply<null>>;
  update(): Promise<Reply<UpdateInfo>>;
  /** Downloads it and checks the signature. The app stays in use. */
  downloadUpdate(): Promise<Reply<null>>;
  /** Closes the app, replaces the files and opens the new version. */
  installUpdate(): Promise<Reply<null>>;
}

export interface Events {
  /** Returns the function that stops listening. */
  onDictation(notify: (event: DictationEvent) => void): () => void;
  /** Percentage of the new version already downloaded. */
  onDownload(notify: (percent: number) => void): () => void;
}
