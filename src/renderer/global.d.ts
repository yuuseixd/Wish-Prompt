import type { Api, Avisos } from '../shared/tipos';

declare global {
  interface Window {
    wishPrompt: Api & Avisos;
  }
}
