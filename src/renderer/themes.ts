import { createTheme } from '@mui/material/styles';

const FALLBACK = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const FONT = `"Schibsted Grotesk", ${FALLBACK}`;
export const fonts = { code: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace' };
export const titleFont = { fontFamily: FONT, fontWeight: 700, letterSpacing: '-.022em', lineHeight: 1.15 };

interface Palette {
  background: string;
  paper: string;
  /** Buttons and items on top of the paper. */
  highlight: string;
  /** Sidebar boxes: in the light theme, the highlight would vanish. */
  box: string;
  nav: string;
  ink: string;
  secondary: string;
  strokeOf: string;
  green: string;
  error: string;
  /** Outline of whatever was chosen. */
  marker: string;
  /** Glow of the box where you write. */
  glow: string;
  /** The same glow, without reaching the title right above it. */
  shortGlow: string;
  /** "New" and "Edit my prompt". */
  fresh: string;
  editText: string;
}

// Lit slate: the amber light marks where to act.
const light: Palette = {
  background: '#e9eef2', paper: '#ffffff', highlight: '#e3eaef', box: '#ffffff', nav: '#dbe3e9', ink: '#16202a', secondary: '#4c5a67', strokeOf: '#c3ced7', green: '#14693a', error: '#b3261e', marker: '#a86a00',
  glow: '0 0 0 1px #c3ced7, 0 -3px 0 0 #f5b031, 0 24px 50px -30px rgb(22 32 42 / .45)', shortGlow: '0 0 0 1px #c3ced7, 0 -3px 0 0 #f5b031', fresh: '#0a5f55', editText: '#1d4b9e',
};
const dark: Palette = {
  background: '#11171d', paper: '#1a222a', highlight: '#26313b', box: '#26313b', nav: '#0c1116', ink: '#f0f4f7', secondary: '#a3b1bd', strokeOf: '#33404c', green: '#62d394', error: '#ff9a90', marker: '#f5b031',
  glow: '0 0 0 1px #33404c, 0 -1px 0 0 #f5b031, 0 -26px 70px -22px rgb(245 176 49 / .5)', shortGlow: '0 0 0 1px #33404c, 0 -1px 0 0 #f5b031, 0 -4px 14px -4px rgb(245 176 49 / .35)', fresh: '#8ff0d6', editText: '#a9c8ff',
};

const variables = (c: Palette) => ({ '--highlight': c.highlight, '--box': c.box, '--nav': c.nav, '--mark': c.marker, '--glow': c.glow, '--short-glow': c.shortGlow, '--new-button': c.fresh, '--edit-button': c.editText });
const palette = (c: Palette) => ({
  palette: {
    background: { default: c.background, paper: c.paper },
    text: { primary: c.ink, secondary: c.secondary },
    divider: c.strokeOf,
    primary: { main: '#f5b031', dark: '#ffc354', contrastText: '#1b1405' },
    success: { main: c.green },
    error: { main: c.error },
  },
});

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'media' },
  colorSchemes: { light: palette(light), dark: palette(dark) },
  shape: { borderRadius: 12 },
  typography: { fontFamily: FONT, fontSize: 14, h1: { fontSize: 16, fontWeight: 700, lineHeight: 1.4 }, h2: { fontSize: 18, fontWeight: 700 }, h3: { fontSize: 17, fontWeight: 700 } },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ':root': variables(light),
        '@media (prefers-color-scheme: dark)': { ':root': variables(dark) },
        'html, body, #root': { height: '100%' },
        body: { fontVariantLigatures: 'none' },
        '*': { scrollbarWidth: 'thin', scrollbarColor: 'var(--mui-palette-text-secondary) transparent' },
        ':focus-visible': { outline: '2px solid var(--mui-palette-text-primary)', outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': {
          '*, *::before, *::after': { animation: 'none !important', transition: 'none !important' },
        },
      },
    },
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true, color: 'inherit', variant: 'outlined' },
      styleOverrides: {
        root: { textTransform: 'none', fontWeight: 600, minHeight: 40, paddingInline: 16, whiteSpace: 'nowrap', borderRadius: 10 },
        outlined: { borderColor: 'transparent', backgroundColor: 'var(--highlight)', '&:hover': { backgroundColor: 'var(--mui-palette-divider)' }, '&.Mui-disabled': { borderColor: 'transparent' } },
        contained: { fontWeight: 700, '&.Mui-disabled': { backgroundColor: 'var(--highlight)', color: 'var(--mui-palette-text-secondary)' } },
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
});
