import { createTheme } from '@mui/material/styles';

const RESERVA = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const LETRA = `"Schibsted Grotesk", ${RESERVA}`;
export const fontes = { codigo: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace' };
export const letraDoTitulo = { fontFamily: LETRA, fontWeight: 700, letterSpacing: '-.022em', lineHeight: 1.15 };

interface Cores {
  fundo: string;
  papel: string;
  /** Botões e itens em cima do papel. */
  realce: string;
  /** Caixas da lateral: no claro, o realce sumiria. */
  caixa: string;
  nav: string;
  tinta: string;
  apoio: string;
  traco: string;
  verde: string;
  erro: string;
  /** Contorno do que foi escolhido. */
  marca: string;
  /** Luz da caixa onde se escreve. */
  brilho: string;
  /** A mesma luz, sem alcançar o título que vem logo acima. */
  brilhoCurto: string;
  /** "Novo" e "Editar meu prompt". */
  novo: string;
  editar: string;
}

// Ardósia acesa: a luz âmbar marca onde agir.
const claro: Cores = {
  fundo: '#e9eef2', papel: '#ffffff', realce: '#e3eaef', caixa: '#ffffff', nav: '#dbe3e9', tinta: '#16202a', apoio: '#4c5a67', traco: '#c3ced7', verde: '#14693a', erro: '#b3261e', marca: '#a86a00',
  brilho: '0 0 0 1px #c3ced7, 0 -3px 0 0 #f5b031, 0 24px 50px -30px rgb(22 32 42 / .45)', brilhoCurto: '0 0 0 1px #c3ced7, 0 -3px 0 0 #f5b031', novo: '#0a5f55', editar: '#1d4b9e',
};
const escuro: Cores = {
  fundo: '#11171d', papel: '#1a222a', realce: '#26313b', caixa: '#26313b', nav: '#0c1116', tinta: '#f0f4f7', apoio: '#a3b1bd', traco: '#33404c', verde: '#62d394', erro: '#ff9a90', marca: '#f5b031',
  brilho: '0 0 0 1px #33404c, 0 -1px 0 0 #f5b031, 0 -26px 70px -22px rgb(245 176 49 / .5)', brilhoCurto: '0 0 0 1px #33404c, 0 -1px 0 0 #f5b031, 0 -4px 14px -4px rgb(245 176 49 / .35)', novo: '#8ff0d6', editar: '#a9c8ff',
};

const variaveis = (c: Cores) => ({ '--realce': c.realce, '--caixa': c.caixa, '--nav': c.nav, '--marca': c.marca, '--brilho': c.brilho, '--brilho-curto': c.brilhoCurto, '--novo': c.novo, '--editar': c.editar });
const paleta = (c: Cores) => ({
  palette: {
    background: { default: c.fundo, paper: c.papel },
    text: { primary: c.tinta, secondary: c.apoio },
    divider: c.traco,
    primary: { main: '#f5b031', dark: '#ffc354', contrastText: '#1b1405' },
    success: { main: c.verde },
    error: { main: c.erro },
  },
});

export const tema = createTheme({
  cssVariables: { colorSchemeSelector: 'media' },
  colorSchemes: { light: paleta(claro), dark: paleta(escuro) },
  shape: { borderRadius: 12 },
  typography: { fontFamily: LETRA, fontSize: 14, h1: { fontSize: 16, fontWeight: 700, lineHeight: 1.4 }, h2: { fontSize: 18, fontWeight: 700 }, h3: { fontSize: 17, fontWeight: 700 } },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ':root': variaveis(claro),
        '@media (prefers-color-scheme: dark)': { ':root': variaveis(escuro) },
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
        outlined: { borderColor: 'transparent', backgroundColor: 'var(--realce)', '&:hover': { backgroundColor: 'var(--mui-palette-divider)' }, '&.Mui-disabled': { borderColor: 'transparent' } },
        contained: { fontWeight: 700, '&.Mui-disabled': { backgroundColor: 'var(--realce)', color: 'var(--mui-palette-text-secondary)' } },
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  },
});
