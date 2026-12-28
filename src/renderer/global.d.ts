import type { Api, Events } from '../shared/types';

declare global {
  interface Window {
    wishPrompt: Api & Events;
  }
}
