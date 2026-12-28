import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
// Development only: Vite's reload uses an inline script and a local WebSocket.
const CSP_DEV = CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://localhost:*");

export default defineConfig({
  main: {},
  preload: {
    // A sandboxed preload must be CommonJS.
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    plugins: [
      react(),
      {
        name: 'csp',
        transformIndexHtml: (html, context) => html.replace('%CSP%', context.server ? CSP_DEV : CSP),
      },
    ],
  },
});
