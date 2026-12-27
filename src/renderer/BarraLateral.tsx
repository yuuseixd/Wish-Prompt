import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { dataCurta, dataDia, tr } from '../shared/lingua';
import { SEM_PROJETO, type ProjetoRecente } from '../shared/tipos';
import { EstadoCurto } from './AvisoAnalise';
import { BotaoTema } from './pecas';
import { Seletores } from './Seletores';
import type { AppUI } from './usarApp';

const Abrir = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  width: '100%',
  minHeight: 48,
  border: 0,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  padding: '8px 36px 8px 8px',
  borderRadius: theme.shape.borderRadius,
  '&:hover:enabled': { backgroundColor: 'var(--realce)' },
  '&:disabled': { cursor: 'default' },
  '&[aria-current]': { backgroundColor: 'var(--realce)' },
}));

const Remover = styled('button')(({ theme }) => ({
  width: 32,
  height: 32,
  border: 0,
  borderRadius: 8,
  background: 'none',
  color: (theme.vars ?? theme).palette.text.secondary,
  font: 'inherit',
  fontSize: 18,
  cursor: 'pointer',
  '&:hover': { backgroundColor: 'var(--realce)', color: (theme.vars ?? theme).palette.text.primary },
}));

const CORES = ['#f5b031', '#7fc4e8', '#ef8f7a', '#8fd6a8', '#c9a7f0', '#e8d36b'];
/** A cor sai da pasta, então cada projeto mantém a sua. */
const corDe = (pasta: string) => CORES[[...pasta.toLowerCase()].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7) % CORES.length];
const siglaDe = (nome: string) => {
  const palavras = nome.split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 2 || /\d/.test(p));
  return ((palavras.length > 1 ? palavras[0]![0]! + palavras.at(-1)![0]! : (palavras[0] ?? nome).slice(0, 2)) || '?').toUpperCase();
};

function Item({ t, p }: { t: AppUI; p: ProjetoRecente }) {
  const atual = !t.trocando && p.pasta === t.projeto?.pasta;
  const repetido = t.recentes.some((x) => x !== p && x.nome === p.nome);
  const livre = p.pasta === SEM_PROJETO;
  const analise = livre ? tr('Sem projeto') : p.analisadoEm ? tr('Analisado em {data}', { data: dataCurta(p.analisadoEm) }) : tr('Sem análise');
  return (
    <Box component="li" sx={{ position: 'relative', minWidth: 0, ...REMOVER_AO_PASSAR }}>
      <Abrir type="button" disabled={!!t.tarefa} aria-current={atual || undefined} title={livre ? analise : `${p.pasta}\n${analise}`} onClick={() => void t.abrir(p.pasta)}>
        <Box component="span" aria-hidden="true" sx={{ flex: 'none', width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: '9px', bgcolor: corDe(p.pasta), color: '#0d1216', fontSize: 15, fontWeight: 700 }}>{siglaDe(p.nome)}</Box>
        <Box component="span" sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="span" noWrap sx={{ display: 'block', fontWeight: 600, lineHeight: 1.35 }}>{p.nome}</Typography>
          {/* Corta o começo: o fim do caminho é o que diferencia projetos de mesmo nome. */}
          {repetido && <Typography component="span" noWrap color="textSecondary" sx={{ display: 'block', fontSize: 12, direction: 'rtl', textAlign: 'left' }}><bdi>{p.pasta}</bdi></Typography>}
          {atual && t.conferencia ? <EstadoCurto conferencia={t.conferencia} /> : <Typography component="span" noWrap color="textSecondary" sx={{ display: 'block', fontSize: 12 }}>{p.analisadoEm ? dataDia(p.analisadoEm) : analise}</Typography>}
        </Box>
      </Abrir>
      {p.pasta !== t.projeto?.pasta && (
        <Remover type="button" aria-label={tr('Tirar {nome} da lista', { nome: p.nome })} title={tr('Tirar da lista. Nada é apagado.')} onClick={() => void t.esquecer(p.pasta)} sx={{ position: 'absolute', top: 11, right: 4 }}>×</Remover>
      )}
    </Box>
  );
}

const acao = { justifyContent: 'flex-start', px: 1.25, color: 'text.secondary', '&:hover': { color: 'text.primary', bgcolor: 'var(--realce)' } };

const Xicara = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5ZM17 10h1.500a2.500 2.500 0 0 1 0 5H17M8 2v3M13 2v3" /></svg>
);

/** O × só aparece com o mouse em cima ou com o foco do teclado, para o nome ter mais espaço. Em tela de toque, aparece sempre. */
const REMOVER_AO_PASSAR = {
  '@media (hover: hover)': {
    '&:not(:hover, :focus-within) > button:first-of-type': { pr: 1 },
    '&:not(:hover, :focus-within) > button + button': { opacity: 0 },
  },
};

/** Lista de projetos e ações gerais. */
export function BarraLateral({ t }: { t: AppUI }) {
  return (
    <Box component="nav" aria-label={tr('Projetos')} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto', bgcolor: 'var(--nav)' }}>
      <Typography component="h2" color="textSecondary" sx={{ px: 2.75, pt: 2.5, pb: 1, fontSize: 14 }}>{tr('Projetos')}</Typography>
      <Box component="ul" sx={{ flex: '1 1 0', minHeight: 64, overflow: 'auto', listStyle: 'none', m: 0, px: 1.75, py: 0.5, display: 'grid', gap: 0.5, alignContent: 'start' }}>
        {t.recentes.map((p) => <Item key={p.pasta} t={t} p={p} />)}
      </Box>
      <Box sx={{ flex: 'none', px: 1.75, py: 1.5, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <Button variant="text" sx={acao} disabled={!!t.tarefa} onClick={t.trocarProjeto}>{tr('Novo projeto')}</Button>
        <Seletores t={t} />
        <BotaoTema variant="text" sx={acao} />
        <Button variant="text" startIcon={<Xicara />} title={tr('Abre a página de doação no navegador')} sx={acao} onClick={() => void t.apoiar()}>{tr('Pague um café')}</Button>
      </Box>
    </Box>
  );
}
