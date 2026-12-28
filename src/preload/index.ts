import { contextBridge, ipcRenderer } from 'electron';
import type { Api, Events, DictationEvent } from '../shared/types';

const api: Api & Events = {
  ai: () => ipcRenderer.invoke('ai'),
  changeAi: (ai) => ipcRenderer.invoke('changeAi', ai),
  accountStatus: (ai) => ipcRenderer.invoke('accountStatus', ai),
  verifyAccount: () => ipcRenderer.invoke('verifyAccount'),
  signIn: (billing) => ipcRenderer.invoke('signIn', billing),
  cancelLogin: () => ipcRenderer.invoke('cancelLogin'),
  signOut: () => ipcRenderer.invoke('signOut'),
  acceptUsage: () => ipcRenderer.invoke('acceptUsage'),
  lastProject: () => ipcRenderer.invoke('lastProject'),
  chooseFolder: () => ipcRenderer.invoke('chooseFolder'),
  openProject: (filePath) => ipcRenderer.invoke('openProject', filePath),
  analyze: (folder, confirmedBroad) => ipcRenderer.invoke('analyze', folder, confirmedBroad),
  resolveConflict: (folder, useNew) => ipcRenderer.invoke('resolveConflict', folder, useNew),
  saveContext: (folder, text, original) => ipcRenderer.invoke('saveContext', folder, text, original),
  ignoreInGit: (folder) => ipcRenderer.invoke('ignoreInGit', folder),
  writeRequest: (folder, request) => ipcRenderer.invoke('writeRequest', folder, request),
  chooseTypes: (folder, kinds) => ipcRenderer.invoke('chooseTypes', folder, kinds),
  interpret: (folder) => ipcRenderer.invoke('interpret', folder),
  submitAnswers: (folder, answers) => ipcRenderer.invoke('submitAnswers', folder, answers),
  generate: (folder) => ipcRenderer.invoke('generate', folder),
  editPrompt: (folder, text) => ipcRenderer.invoke('editPrompt', folder, text),
  changeRequest: (folder, keepText) => ipcRenderer.invoke('changeRequest', folder, keepText),
  history: (folder) => ipcRenderer.invoke('history', folder),
  reopenRequest: (folder, id) => ipcRenderer.invoke('reopenRequest', folder, id),
  deleteRequest: (folder, id) => ipcRenderer.invoke('deleteRequest', folder, id),
  recents: () => ipcRenderer.invoke('recents'),
  forgetProject: (folder) => ipcRenderer.invoke('forgetProject', folder),
  renameProject: (folder, name) => ipcRenderer.invoke('renameProject', folder, name),
  checkAnalysis: (folder) => ipcRenderer.invoke('checkAnalysis', folder),
  share: (folder) => ipcRenderer.invoke('share', folder),
  cancel: () => ipcRenderer.invoke('cancel'),
  copyText: (text) => ipcRenderer.invoke('copyText', text),
  images: (folder) => ipcRenderer.invoke('images', folder),
  copyImages: (folder, numbers) => ipcRenderer.invoke('copyImages', folder, numbers),
  dragImages: (folder, numbers) => ipcRenderer.invoke('dragImages', folder, numbers),
  openImages: (folder, numbers) => ipcRenderer.invoke('openImages', folder, numbers),
  donate: () => ipcRenderer.invoke('donate'),
  changeTheme: (theme) => ipcRenderer.invoke('changeTheme', theme),
  promptLanguage: () => ipcRenderer.invoke('promptLanguage'),
  changePromptLanguage: (promptLanguage) => ipcRenderer.invoke('changePromptLanguage', promptLanguage),
  voiceState: () => ipcRenderer.invoke('voiceState'),
  acceptVoice: (yes) => ipcRenderer.invoke('acceptVoice', yes),
  changeSpeechLanguage: (speech) => ipcRenderer.invoke('changeSpeechLanguage', speech),
  beginDictation: (ai, offer) => ipcRenderer.invoke('beginDictation', ai, offer),
  stopDictation: () => ipcRenderer.invoke('stopDictation'),
  cancelDictation: () => ipcRenderer.invoke('cancelDictation'),
  onDictation(notify) {
    const receive = (_: unknown, event: DictationEvent) => notify(event);
    ipcRenderer.on('dictation', receive);
    return () => void ipcRenderer.removeListener('dictation', receive);
  },
  update: () => ipcRenderer.invoke('update'),
  downloadUpdate: () => ipcRenderer.invoke('downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('installUpdate'),
  onDownload(notify) {
    const receive = (_: unknown, percent: number) => notify(percent);
    ipcRenderer.on('downloading', receive);
    return () => void ipcRenderer.removeListener('downloading', receive);
  },
};

contextBridge.exposeInMainWorld('wishPrompt', api);
