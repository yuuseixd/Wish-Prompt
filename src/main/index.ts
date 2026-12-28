import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, session, shell, type IpcMainInvokeEvent } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { isSpeechLanguage, isAi, isPromptLanguage, CHOICES, DEFAULT_AI, DEFAULT_PROMPT_LANGUAGE, NO_PROJECT, type Api, type Account, type Choice, type DictationEvent, type SpeechLanguage, type Ai, type PromptLanguage, type Project, type Reply, type ItemAnswer, type Theme } from '../shared/types';
import { applyReady, available, EXE, readyFolder } from './update';
import { locateClaude, verifyLogin, type Executable } from './claude';
import { locateCodex, verifyCodex } from './codex';
import { readConfig } from './config';
import { writeAtomic } from './file';
import { adoptOldContext, loadContext, share, checkAnalysis, ignoreInGit, alreadyShared, resolveConflict, saveEdit } from './context';
import { dictionary } from './dictionary';
import { Dictation } from './dictation';
import { ChatgptDictation } from './chatgptDictation';
import { Failure, reasonOf, toAppError } from './errors';
import { copyImages, promptImages, putOnClipboard } from './images';
import { cancelLogin, endLogin, signIn, signOut } from './login';
import { convertUserData } from './legacy';
import { claudeModel, codexModel } from './model';
import { Tampered, download, cleanDownloads, OFFICIAL, findRelease, Offline, type Source, type Release } from './newVersion';
import { broadFolderWarning, normalizeFolder } from './folder';
import { shutDownOnQuit } from './process';
import { Projects } from './projects';
import { Drafts } from './drafts';
import { PromptBuilder } from './promptBuilder';

const inUserData = (name: string) => path.join(app.getPath('userData'), name);
const drafts = new Drafts(inUserData('requests'));
const projects = new Projects(app.getPath('userData'));
/** The screen test replaces Claude Code with a simulator. The installed app ignores the variable. */
function locate(): Executable {
  const simulator = process.env.WISH_PROMPT_SIMULATOR;
  const { acceptsUsage } = preferences();
  const model = claudeModel();
  if (app.isPackaged || !simulator) return { ...locateClaude(), model, acceptsUsage };
  const [command, ...before] = JSON.parse(simulator) as [string, ...string[]];
  return { command, before, model, acceptsUsage };
}

/** Codex keeps its state here. The sign-in goes to Windows Credential Manager. */
const CODEX_HOME_DIR = inUserData('codex');
function locateChatgpt(): Executable {
  const simulator = process.env.WISH_PROMPT_CODEX_SIMULATOR;
  const model = codexModel();
  if (app.isPackaged || !simulator) return { ...locateCodex(CODEX_HOME_DIR), model };
  const [command, ...before] = JSON.parse(simulator) as [string, ...string[]];
  return { command, before, model, home: CODEX_HOME_DIR };
}

const chosenAi = () => preferences().ai ?? DEFAULT_AI;
const locateAi = () => (chosenAi() === 'chatgpt' ? locateChatgpt() : locate());

const promptBuilder = new PromptBuilder(locateAi, () => readConfig(inUserData('config.json')), drafts, dictionary, () => preferences().promptLanguage ?? DEFAULT_PROMPT_LANGUAGE);
let mainWindow: BrowserWindow | null = null;
const notifyDictation = (event: DictationEvent) => mainWindow?.webContents.send('dictation', event);
const claudeDictation = new Dictation(() => {
  if (app.isPackaged || !process.env.WISH_PROMPT_DICTATION) return locate();
  const [command, ...before] = JSON.parse(process.env.WISH_PROMPT_DICTATION) as [string, ...string[]];
  return { command, before };
}, inUserData('dictation'), notifyDictation, () => chosenSpeechLanguage());
const chatgptDictation = new ChatgptDictation(locateChatgpt, inUserData('chatgpt-dictation'), notifyDictation);
/** Dictation follows the chosen AI. Only one stays on. */
const dictation = () => (chosenAi() === 'chatgpt' ? chatgptDictation : claudeDictation);

/** Only the installed app updates itself. The screen test points to a fake folder. */
const APP_FOLDER = app.isPackaged ? path.dirname(process.execPath) : (process.env.WISH_PROMPT_APP_FOLDER ?? '');
/** Versions already installed use these two options, so their names can't change. */
const APPLY = '--aplicar-atualizacao';
const JUST_UPDATED = '--atualizado';
/** The installer passes this option to the app it opens after updating. */
const INSTALLED = '--updated';
let justUpdated = process.argv.includes(JUST_UPDATED) || process.argv.includes(INSTALLED) ? app.getVersion() : null;

/** Where new versions come from. Running from source, only the screen test points to a fake server. */
const SOURCE: Source | null = app.isPackaged ? OFFICIAL : (JSON.parse(process.env.WISH_PROMPT_RELEASES ?? 'null') as Source | null);
const DOWNLOADS = inUserData('update');
const fetcher = (address: string, options: RequestInit) => net.fetch(address, { ...options, credentials: 'omit' });
let release: Release | null = null;
let nextQuery = 0;
/** Installer already checked, with its version. */
let downloaded: { version: string; file: string } | null = null;
let downloading = false;

/** Asks GitHub at most once an hour. Without internet, it tries again in five minutes and bothers nobody. */
async function findOnline(): Promise<Release | null> {
  if (!SOURCE || downloading || Date.now() < nextQuery) return release;
  nextQuery = Date.now() + 60 * 60_000;
  try {
    release = await findRelease(SOURCE, app.getVersion(), fetcher);
  } catch {
    nextQuery = Date.now() + 5 * 60_000;
  }
  return release;
}

/** Closes the app and lets the installer replace everything and open the new version. */
async function runInstaller(file: string): Promise<void> {
  // Dictation has to finish first: the installer force-closes whatever takes too long.
  await claudeDictation.shutDownOnQuit();
  // The screen test records what would be run.
  const recordFile = process.env.WISH_PROMPT_INSTALLER;
  const options = [INSTALLED, '/S', '--force-run'];
  if (!app.isPackaged && recordFile) return fs.writeFileSync(recordFile, JSON.stringify([file, ...options]));
  try {
    const installer = launch(file, path.dirname(file), options);
    await once(installer, 'spawn');
    installer.unref();
  } catch (e) {
    startDictation();
    throw e;
  }
}

function launch(exe: string, folder: string, args: string[]) {
  return spawn(exe, args, { cwd: folder, detached: true, stdio: 'ignore', shell: false });
}

/** This process is the new version, opened by the old one only to replace the files. It doesn't open a window. */
function swapVersion(): void {
  // Without this, Electron treats app.asar as a folder and doesn't allow copying it.
  process.noAsar = true;
  const destination = path.dirname(path.dirname(process.execPath));
  const ok = applyReady(destination);
  const args = process.argv.slice(process.argv.indexOf('--') + 1);
  launch(path.join(destination, EXE), destination, ok ? [...args, JUST_UPDATED] : args).unref();
}

/** Deletes the ready version that has already been installed. */
async function cleanReady(): Promise<void> {
  const readyVersion = readyFolder(APP_FOLDER);
  if (!APP_FOLDER || !fs.existsSync(readyVersion) || available(APP_FOLDER, app.getVersion())) return;
  process.noAsar = true;
  try {
    // Whoever replaced the files may still be closing.
    await fs.promises.rm(readyVersion, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Tries again the next time the app opens.
  } finally {
    process.noAsar = false;
  }
}

interface Preferences {
  theme?: Theme;
  /** Agreed to send the audio to the chosen AI. */
  voice?: 'ai';
  /** Language Claude dictation listens in. */
  speech?: SpeechLanguage;
  promptLanguage?: PromptLanguage;
  ai?: Ai;
  /** Accepted pay-as-you-go billing. Goes back to false when signing in with the subscription. */
  acceptsUsage?: boolean;
}

/** Until the person chooses, the theme follows Windows and no audio leaves the computer. */
function preferences(): Preferences {
  try {
    const { theme, voice, speech, promptLanguage, ai, acceptsUsage } = JSON.parse(fs.readFileSync(inUserData('preferences.json'), 'utf8')) as Record<string, unknown>;
    return { ...((theme === 'light' || theme === 'dark') && { theme }), ...(voice === 'ai' && { voice: 'ai' as const }), ...(isSpeechLanguage(speech) && { speech }), ...(isPromptLanguage(promptLanguage) && { promptLanguage }), ...(isAi(ai) && { ai }), ...(acceptsUsage === true && { acceptsUsage }) };
  } catch {
    return {};
  }
}
const changePreferences = (added: Preferences) => writeAtomic(inUserData('preferences.json'), JSON.stringify({ ...preferences(), ...added }));

/** Until the person chooses, the Windows language applies, if dictation understands it. */
function chosenSpeechLanguage(): SpeechLanguage {
  const fromWindows = app.getPreferredSystemLanguages()[0]?.split('-')[0]?.toLowerCase();
  const fallback = fromWindows === 'nb' || fromWindows === 'nn' ? 'no' : fromWindows;
  return preferences().speech ?? (isSpeechLanguage(fallback) ? fallback : 'en');
}

/** In the background. The screen follows along through events. */
const startDictation = () => {
  if (preferences().voice === 'ai') void dictation().start().catch(() => undefined);
};

async function currentAccount(): Promise<Account> {
  if (chosenAi() === 'chatgpt') return verifyCodex(locateChatgpt());
  const account = await verifyLogin(locate());
  if (account.billing === 'subscription' && preferences().acceptsUsage) changePreferences({ acceptsUsage: false });
  return account;
}

function openProject(filePath: string): Project {
  if (filePath === NO_PROJECT) {
    const justPrompt = { folder: NO_PROJECT, name: 'Just Prompt', renamed: false, broadFolderNotice: null, context: null, draft: drafts.read(NO_PROJECT), shared: false };
    projects.register(justPrompt);
    return justPrompt;
  }
  const folder = normalizeFolder(filePath);
  const context = loadContext(folder);
  const automaticName = context?.name ?? (path.basename(folder) || folder);
  const givenName = projects.givenNameOf(folder);
  const project = {
    folder,
    name: givenName ?? automaticName,
    renamed: givenName !== undefined,
    broadFolderNotice: broadFolderWarning(folder),
    context,
    draft: drafts.read(folder),
    shared: alreadyShared(folder),
  };
  projects.register({ ...project, name: automaticName });
  return project;
}

/** When opened from the screen, a context folder in an older format is converted to the current one. */
async function openMigrated(filePath: string): Promise<Project> {
  if (filePath !== NO_PROJECT) await adoptOldContext(normalizeFolder(filePath));
  return openProject(filePath);
}

const text = (v: unknown): string => {
  if (typeof v !== 'string') throw new TypeError('invalid argument');
  return v;
};
const asBoolean = (v: unknown): boolean => {
  if (typeof v !== 'boolean') throw new TypeError('invalid argument');
  return v;
};

const validKinds = (v: unknown): Choice[] => {
  if (!Array.isArray(v) || v.some((e) => !CHOICES.includes(e))) throw new TypeError('invalid argument');
  return CHOICES.filter((e) => v.includes(e));
};

const answers = (v: unknown): Record<string, ItemAnswer> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new TypeError('invalid argument');
  return Object.fromEntries(
    Object.entries(v as Record<string, { value?: unknown; text?: unknown } | null>).map(([id, r]) => [
      id,
      r?.text === undefined ? { value: text(r?.value) } : { value: text(r.value), text: text(r.text) },
    ]),
  );
};

/** Folder of a project the app already knows. If it's gone, that is an error of its own. */
function openFolder(v: unknown): string {
  const folder = text(v);
  if (!fs.existsSync(folder)) throw new Failure('folder_missing', `It was moved, renamed or deleted, or the drive is disconnected: ${folder}. Your request and history are still saved.`);
  return normalizeFolder(folder);
}

/** Where the request and the history live: a project folder or Just Prompt. */
const place = (v: unknown) => (v === NO_PROJECT ? NO_PROJECT : openFolder(v));

/** Copies of the images that go with the prompt. Deleted every time the app opens. */
const ATTACHMENTS = inUserData('attachments');

async function thumbnail(file: string) {
  try {
    return await nativeImage.createThumbnailFromPath(file, { width: 256, height: 256 });
  } catch {
    // Empty when Electron can't read the format either.
    const image = nativeImage.createFromPath(file);
    return image.isEmpty() ? image : image.resize({ width: 256 });
  }
}

/** The screen only sends the numbers: the paths come from the draft and are checked again. */
function stageImages(filePath: unknown, numbers: unknown) {
  if (!Array.isArray(numbers)) throw new TypeError('invalid argument');
  const folder = openFolder(filePath);
  const chosen = promptImages(folder, drafts.read(folder)).filter((i) => numbers.includes(i.number));
  return { chosen, copies: copyImages(ATTACHMENTS, chosen) };
}

/** Fixed here: the screen asks to open it, but doesn't choose the address. */
const DONATION_URL = 'https://buymeacoffee.com/yuuseixd';

type Payload<K extends keyof Api> = Awaited<ReturnType<Api[K]>> extends Reply<infer T> ? T : never;
type Handlers = { [K in keyof Api]: (...args: unknown[]) => Payload<K> | Promise<Payload<K>> };

// Every argument is checked here: the screen is not a trusted source.
const handlers: Handlers = {
  ai: () => chosenAi(),
  changeAi(ai) {
    if (!isAi(ai)) throw new TypeError('invalid argument');
    promptBuilder.requireIdle();
    // An open sign-in belongs to the previous AI.
    cancelLogin();
    if (ai === chosenAi()) return null;
    dictation().turnOff();
    changePreferences({ ai });
    startDictation();
    return null;
  },
  verifyAccount: () => currentAccount(),
  async accountStatus(ai) {
    if (!isAi(ai)) throw new TypeError('invalid argument');
    try {
      await (ai === 'chatgpt' ? verifyCodex(locateChatgpt()) : verifyLogin(locate()));
      return 'connected';
    } catch (e) {
      const kind = e instanceof Failure && e.error.kind;
      return kind === 'not_installed' ? 'no_program' : kind === 'outdated' || kind === 'unusable' ? kind : 'signed_out';
    }
  },
  async signIn(billing) {
    if (billing !== 'subscription' && billing !== 'usage') throw new TypeError('invalid argument');
    promptBuilder.requireIdle();
    if (chosenAi() === 'chatgpt') await signIn(locateChatgpt(), 'subscription');
    else {
      await signIn(locate(), billing);
      changePreferences({ acceptsUsage: billing === 'usage' });
    }
    const account = await currentAccount();
    // The dictation program is still on the previous account.
    dictation().turnOff();
    startDictation();
    return account;
  },
  cancelLogin() {
    cancelLogin();
    return null;
  },
  async signOut() {
    promptBuilder.requireIdle();
    dictation().turnOff();
    if (chosenAi() === 'chatgpt') {
      await signOut(locateChatgpt());
      return null;
    }
    await signOut(locate());
    changePreferences({ acceptsUsage: false });
    return null;
  },
  acceptUsage() {
    changePreferences({ acceptsUsage: true });
    return currentAccount();
  },
  async lastProject() {
    const last = projects.list()[0];
    return last ? openMigrated(place(last.folder)) : null;
  },
  async chooseFolder() {
    const { filePaths } = await dialog.showOpenDialog(mainWindow!, { title: 'Choose the project folder', properties: ['openDirectory'] });
    return filePaths[0] ?? null;
  },
  openProject: (filePath) => openMigrated(projects.list().some((p) => p.folder === filePath) ? place(filePath) : text(filePath)),
  recents: () => projects.list(),
  forgetProject(folder) {
    // Doesn't check whether the folder exists: this is how a deleted project leaves the list.
    projects.forget(text(folder));
    return projects.list();
  },
  renameProject(target, name) {
    const folder = text(target);
    if (folder === NO_PROJECT || !projects.list().some((p) => p.folder === folder)) throw new TypeError('invalid argument');
    projects.rename(folder, text(name));
    return projects.list();
  },
  checkAnalysis: (folder) => checkAnalysis(openFolder(folder)),
  async analyze(filePath, confirmed) {
    const folder = openFolder(filePath);
    const outcome = await promptBuilder.analyze(folder, asBoolean(confirmed));
    if (outcome.kind === 'saved') openProject(folder);
    return outcome;
  },
  resolveConflict(filePath, useNew) {
    const folder = openFolder(filePath);
    const context = resolveConflict(folder, asBoolean(useNew));
    openProject(folder);
    return context;
  },
  saveContext: (folder, fresh, original) => saveEdit(openFolder(folder), text(fresh), text(original)),
  async share(folder) {
    await share(openFolder(folder));
    return null;
  },
  async ignoreInGit(folder) {
    await ignoreInGit(openFolder(folder));
    return null;
  },
  // During a call, the request and the answers are frozen.
  writeRequest(folder, request) {
    promptBuilder.requireIdle();
    drafts.writeRequest(place(folder), text(request));
    return null;
  },
  chooseTypes(folder, kinds) {
    promptBuilder.requireIdle();
    drafts.chooseTypes(place(folder), validKinds(kinds));
    return null;
  },
  interpret: (folder) => promptBuilder.interpret(place(folder)),
  submitAnswers(folder, added) {
    promptBuilder.requireIdle();
    drafts.submitAnswers(place(folder), answers(added));
    return null;
  },
  generate: (folder) => promptBuilder.generate(place(folder)),
  editPrompt(folder, fresh) {
    promptBuilder.requireIdle();
    drafts.editPrompt(place(folder), text(fresh));
    return null;
  },
  changeRequest(folder, keepText) {
    promptBuilder.requireIdle();
    return drafts.changeRequest(place(folder), asBoolean(keepText));
  },
  history: (folder) => drafts.history(place(folder)),
  reopenRequest(folder, id) {
    promptBuilder.requireIdle();
    return drafts.reopen(place(folder), text(id));
  },
  deleteRequest(filePath, id) {
    const folder = place(filePath);
    drafts.remove(folder, text(id));
    return drafts.history(folder);
  },
  cancel() {
    promptBuilder.cancel();
    return null;
  },
  copyText(content) {
    clipboard.writeText(text(content));
    return null;
  },
  async images(filePath) {
    const folder = place(filePath);
    return Promise.all(promptImages(folder, drafts.read(folder)).map(async ({ number, filePath: relativePath, file }) => {
      const small = await thumbnail(file);
      return { number, filePath: relativePath, thumbnail: small.isEmpty() ? null : small.toDataURL() };
    }));
  },
  async copyImages(folder, numbers) {
    await putOnClipboard(stageImages(folder, numbers).copies);
    return null;
  },
  async dragImages(folder, numbers) {
    const { chosen, copies } = stageImages(folder, numbers);
    const iconImage = await thumbnail(chosen[0]!.file);
    mainWindow?.webContents.startDrag({ file: copies[0]!, files: copies, icon: iconImage.isEmpty() ? iconImage : iconImage.resize({ width: 96 }) });
    return null;
  },
  async openImages(folder, numbers) {
    stageImages(folder, numbers);
    if (await shell.openPath(ATTACHMENTS)) throw new Failure('images', `Windows didn't open the folder with the copies: ${ATTACHMENTS}`);
    return null;
  },
  async donate() {
    // The screen test records the address instead of opening the browser.
    const recordFile = process.env.WISH_PROMPT_BROWSER;
    if (app.isPackaged || !recordFile) await shell.openExternal(DONATION_URL);
    else fs.writeFileSync(recordFile, DONATION_URL);
    return null;
  },
  changeTheme(theme) {
    if (theme !== 'light' && theme !== 'dark') throw new TypeError('invalid argument');
    // Also changes the window bar and the prefers-color-scheme the screen uses.
    nativeTheme.themeSource = theme;
    mainWindow?.setBackgroundColor(backgroundOf());
    changePreferences({ theme });
    return null;
  },
  promptLanguage: () => preferences().promptLanguage ?? DEFAULT_PROMPT_LANGUAGE,
  changePromptLanguage(promptLanguage) {
    if (!isPromptLanguage(promptLanguage)) throw new TypeError('invalid argument');
    promptBuilder.requireIdle();
    changePreferences({ promptLanguage });
    return null;
  },
  voiceState: () => ({ accepted: preferences().voice === 'ai', speech: chosenSpeechLanguage(), dictation: dictation().state }),
  acceptVoice(yes) {
    changePreferences({ voice: asBoolean(yes) ? 'ai' : undefined });
    if (!yes) dictation().turnOff();
    startDictation();
    return null;
  },
  changeSpeechLanguage(speech) {
    if (!isSpeechLanguage(speech)) throw new TypeError('invalid argument');
    if (speech === chosenSpeechLanguage()) return null;
    changePreferences({ speech });
    // Claude Code only reads the language when it opens.
    claudeDictation.turnOff();
    startDictation();
    return null;
  },
  async beginDictation(ai, offer) {
    // Without the user's choice, the microphone stays off and no audio leaves this computer.
    if (preferences().voice !== 'ai' || ai !== chosenAi()) throw new Failure('dictation', 'Dictation is off.');
    if (ai === 'chatgpt') return chatgptDictation.begin(text(offer));
    await claudeDictation.begin();
    return null;
  },
  stopDictation: () => dictation().stop(),
  async cancelDictation() {
    await dictation().cancel();
    return null;
  },
  async update() {
    const readyVersion = APP_FOLDER ? available(APP_FOLDER, app.getVersion()) : null;
    const failure = readyVersion?.failure ? "The files couldn't be replaced. The current version still works." : null;
    const fromInternet = readyVersion ? null : await findOnline();
    const mb = fromInternet && downloaded?.version !== fromInternet.version ? Math.max(1, Math.round(fromInternet.size / 1024 / 1024)) : null;
    const answer = { next: readyVersion?.version ?? fromInternet?.version ?? null, mb, failure, justUpdated };
    justUpdated = null;
    return answer;
  },
  async downloadUpdate() {
    if (!SOURCE || !release || downloading) throw new Failure('update', 'The new version is no longer available.');
    const { version } = release;
    downloading = true;
    try {
      downloaded = { version, file: await download(release, SOURCE, DOWNLOADS, fetcher, (percent) => mainWindow?.webContents.send('downloading', percent)) };
    } catch (e) {
      if (e instanceof Tampered) throw new Failure('update', 'The downloaded file failed the security check and was deleted. Nothing was installed.');
      if (e instanceof Offline) throw new Failure('update', 'The download stopped. Check your internet connection and try again.');
      throw new Failure('update', `Couldn't save the file. ${reasonOf(e) ?? 'Check your disk space.'} The current version still works.`);
    } finally {
      downloading = false;
    }
    return null;
  },
  async installUpdate() {
    promptBuilder.requireIdle();
    if (downloaded && !(APP_FOLDER && available(APP_FOLDER, app.getVersion()))) {
      try {
        await runInstaller(downloaded.file);
      } catch (e) {
        downloaded = null;
        throw new Failure('update', `Windows didn't allow the new version to open. ${reasonOf(e) ?? ''} The current version still works.`.replace('  ', ' '));
      }
      setTimeout(() => app.quit(), 100);
      return null;
    }
    if (!APP_FOLDER || !available(APP_FOLDER, app.getVersion())) throw new Failure('update', 'The new version is no longer available.');
    const args = process.argv.slice(1).filter((a) => a !== JUST_UPDATED && a !== INSTALLED);
    try {
      const fresh = launch(path.join(readyFolder(APP_FOLDER), EXE), APP_FOLDER, [APPLY, '--', ...args]);
      await once(fresh, 'spawn');
      fresh.unref();
    } catch (e) {
      throw new Failure('update', `Windows didn't allow the new version to open. ${reasonOf(e) ?? ''} The current version still works.`.replace('  ', ' '));
    }
    // Lets the answer reach the screen before closing.
    setTimeout(() => app.quit(), 300);
    return null;
  },
};

function registerChannels(): void {
  for (const [name, handle] of Object.entries(handlers)) {
    ipcMain.handle(name, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<Reply<unknown>> => {
      if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('origin not allowed');
      try {
        return { ok: true, data: await handle(...args) };
      } catch (e) {
        return { ok: false, error: toAppError(e, app.getVersion()) };
      }
    });
  }
}

/** Window color before the screen loads: the same as in themes.ts. */
const backgroundOf = () => (nativeTheme.shouldUseDarkColors ? '#11171d' : '#e9eef2');

function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: `Wish Prompt ${app.getVersion()}`,
    width: 1360,
    height: 860,
    minWidth: 720,
    minHeight: 560,
    show: false,
    backgroundColor: backgroundOf(),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  // Keeps the version in the title: that's how to check whether an update went in.
  mainWindow.on('page-title-updated', (e) => e.preventDefault());
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    void cleanReady();
    try {
      cleanDownloads(DOWNLOADS, app.getVersion());
    } catch {
      // The installer may still be closing. Tries again the next time the app opens.
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.on('render-process-gone', () => void dictation().cancel());
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());
  mainWindow.webContents.on('will-redirect', (e) => e.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

if (process.argv.includes(APPLY)) {
  swapVersion();
  app.exit();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  let quitting = false;
  app.on('will-quit', (e) => {
    // The window is already gone. Only the app.exit() below really quits.
    e.preventDefault();
    if (quitting) return;
    quitting = true;
    const dictationClosed = claudeDictation.shutDownOnQuit();
    chatgptDictation.shutDown();
    endLogin();
    shutDownOnQuit();
    void dictationClosed.finally(() => app.exit());
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    // The only permission is the microphone, and only for the app's screen. The camera and the rest stay denied.
    session.defaultSession.setPermissionRequestHandler((wc, permission, submitAnswers, request) => {
      const kinds = 'mediaTypes' in request ? request.mediaTypes : undefined;
      submitAnswers(permission === 'media' && wc === mainWindow?.webContents && request.isMainFrame && kinds?.length === 1 && kinds[0] === 'audio');
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, request) => permission === 'media' && wc === mainWindow?.webContents && request.isMainFrame && request.mediaType === 'audio');
    convertUserData(app.getPath('userData'));
    const { theme } = preferences();
    if (theme) nativeTheme.themeSource = theme;
    // A copy open in another program is left for next time.
    void fs.promises.rm(ATTACHMENTS, { recursive: true, force: true }).catch(() => undefined);
    registerChannels();
    createWindow();
    startDictation();
  });
}
