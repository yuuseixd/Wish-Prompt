import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, type ReactNode } from 'react';
import { tr } from '../shared/lingua';
import { extraPendente, itensDe, linguaDe, perguntasDe, restantes, situacao, type Item } from '../shared/confirmacao';
import { IDIOMAS, type Ajuste, type Pergunta } from '../shared/tipos';
import { BotaoPrincipal } from './pecas';
import type { AppUI } from './usarApp';
import { letraDoTitulo } from './temas';

/** A partir daqui, a contagem e os avisos vão para uma coluna ao lado. */
const LARGO = '@media (min-width: 1080px)';

const Linha = styled('fieldset')(({ theme }) => ({
  border: 0,
  margin: 0,
  minWidth: 0,
  padding: '14px 0',
  '& + &': { borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}` },
  // Sem o float, o navegador desenha a legenda em cima da linha divisória.
  '& legend': { float: 'left', width: '100%', padding: 0 },
  '& legend + *': { clear: 'both' },
}));

/** Texto de um lado e três botões do outro, como em premissas e ajustes. */
const LinhaDupla = styled(Linha)({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '4px 20px',
  alignItems: 'center',
  '& legend': { display: 'contents' },
  '& .largo': { gridColumn: '1 / -1' },
  // Mede o espaço do cartão, e não o da janela.
  '@container (min-width: 700px)': {
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    '& .opcoes': { gridColumn: 2, gridRow: 1, flexWrap: 'nowrap' },
  },
});

/** Uma opção. O desenho depende de onde ela está: cartões nas perguntas, tira de três botões nas decisões. */
const Rotulo = styled('label')(({ theme }) => {
  const { text, background } = (theme.vars ?? theme).palette;
  return {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    padding: '8px 14px',
    fontWeight: 600,
    lineHeight: 1.35,
    cursor: 'pointer',
    borderRadius: theme.shape.borderRadius,
    '& input': { position: 'absolute', inset: 0, margin: 0, opacity: 0, cursor: 'pointer' },
    '& .letra': { minWidth: 18, textAlign: 'center', color: text.secondary },
    '&:has(:focus-visible)': { outline: `2px solid ${text.primary}`, outlineOffset: 2 },
    // Marcada: sinal ✓ e contorno, além da cor.
    '.cartoes &': { minHeight: 58, backgroundColor: background.paper, boxShadow: 'inset 0 0 0 1px var(--mui-palette-divider)', '&:hover': { backgroundColor: 'var(--realce)' } },
    '.cartoes &:has(:checked)': { color: text.primary, backgroundColor: `color-mix(in srgb, var(--marca) 13%, ${background.paper})`, boxShadow: 'inset 0 0 0 2px var(--marca)' },
    '.opcoes &': { minHeight: 40, padding: '6px 14px', justifyContent: 'center', fontSize: 14, color: text.secondary, '&:hover': { color: text.primary } },
    '.opcoes &:has(:checked)': { backgroundColor: text.primary, color: background.default },
    '&:has(:checked) .letra': { color: 'inherit' },
  };
});

const CampoLivre = styled('textarea')(({ theme }) => ({
  display: 'block',
  width: '100%',
  marginTop: 4,
  padding: '10px 12px',
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
  background: (theme.vars ?? theme).palette.background.paper,
  color: 'inherit',
  font: 'inherit',
  fontSize: 15,
  resize: 'none',
  fieldSizing: 'content',
}));

const Selo = styled('span')(({ theme }) => ({
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: 4,
  padding: '0 6px',
  fontSize: 12,
  fontWeight: 400,
  whiteSpace: 'nowrap',
}));

const apoio = { color: 'text.secondary', fontSize: 14 };

function Opcao(p: { nome: string; marcada: boolean; aoMarcar: () => void; letra?: string; largura?: number; children: ReactNode }) {
  return (
    <Rotulo sx={{ minWidth: p.largura }}>
      <input type="radio" name={p.nome} checked={p.marcada} onChange={p.aoMarcar} />
      {(p.letra || p.marcada) && <span className="letra" aria-hidden="true">{p.marcada ? '✓' : p.letra}</span>}
      {p.children}
    </Rotulo>
  );
}

function Livre({ t, id, rotulo }: { t: AppUI; id: string; rotulo: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resposta = t.rascunho!.respostas[id];
  return (
    <Box component="label" className="largo" sx={{ display: 'block', mt: 1.25 }}>
      <Box component="span" sx={apoio}>{rotulo}</Box>
      <CampoLivre ref={ref} id={`livre-${id}`} rows={1} value={resposta?.texto ?? ''} onChange={(e) => t.responder({ [id]: { valor: 'livre', texto: e.target.value } })} />
    </Box>
  );
}

/** Marca uma resposta sem perder o texto que já foi digitado no item. */
function marcar(t: AppUI, id: string, valor: string, textoInicial = '') {
  const anterior = t.rascunho!.respostas[id]?.texto;
  const texto = anterior ?? (valor === 'livre' ? textoInicial : undefined);
  t.responder({ [id]: texto === undefined ? { valor } : { valor, texto } });
  if (valor === 'livre') requestAnimationFrame(() => document.getElementById(`livre-${id}`)?.focus());
}

function LinhaPergunta({ t, item, pergunta }: { t: AppUI; item: Item; pergunta: Pergunta }) {
  const valor = t.rascunho!.respostas[item.id]?.valor;
  const letras = 'ABCD';
  return (
    <Linha>
      <Typography component="legend" sx={{ mb: 1.25, fontSize: 16, fontWeight: 600 }}>{item.n}. {pergunta.texto}</Typography>
      <Box className="cartoes" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 1 }}>
        {pergunta.opcoes.map((o, i) => (
          <Opcao key={i} nome={item.id} letra={letras[i]} marcada={valor === String(i)} aoMarcar={() => marcar(t, item.id, String(i))}>
            {o}
            {i === pergunta.recomendada && <Selo>{tr('Recomendada')}</Selo>}
          </Opcao>
        ))}
        <Opcao nome={item.id} letra={letras[pergunta.opcoes.length]} marcada={valor === 'livre'} aoMarcar={() => marcar(t, item.id, 'livre')}>{tr('Outra')}</Opcao>
      </Box>
      {pergunta.recomendada >= 0 && <Typography sx={{ ...apoio, mt: 1 }}>{tr('Recomendo a {letra}: {motivo}', { letra: letras[pergunta.recomendada]!, motivo: pergunta.motivo })}</Typography>}
      {valor === 'livre' && <Livre t={t} id={item.id} rotulo={tr('Sua resposta')} />}
    </Linha>
  );
}

const BOTOES = {
  premissa: [['sim', 'Sim', 86], ['nao', 'Não', 86], ['livre', 'Corrigir', 116]],
  ajuste: [['sim', 'Incluir', 112], ['nao', 'Não incluir', 140], ['livre', 'Editar', 106]],
} as const;

function LinhaDecisao({ t, item, texto, ajuste }: { t: AppUI; item: Item & { tipo: 'premissa' | 'ajuste' }; texto: string; ajuste?: Ajuste }) {
  const valor = t.rascunho!.respostas[item.id]?.valor;
  const recusado = valor === 'nao';
  return (
    <LinhaDupla>
      <legend>
        <Typography component="span" sx={recusado ? { textDecoration: 'line-through', color: 'text.secondary' } : undefined}>
          {item.n}. {texto} {ajuste?.recomendado && !recusado && <Selo>{tr('Recomendado')}</Selo>}
        </Typography>
      </legend>
      <Box className="opcoes" sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, p: 0.5, borderRadius: 1, bgcolor: 'background.paper', justifySelf: 'start' }}>
        {BOTOES[item.tipo].map(([v, rotulo, largura]) => (
          <Opcao key={v} nome={item.id} largura={largura} marcada={valor === v} aoMarcar={() => marcar(t, item.id, v, texto)}>{tr(rotulo)}</Opcao>
        ))}
      </Box>
      {ajuste && <Typography sx={apoio}>{tr('Motivo: {motivo}', { motivo: ajuste.motivo })}</Typography>}
      {recusado && (
        <Typography className="largo" sx={ajuste?.risco ? { fontSize: 14, fontWeight: 600 } : apoio}>
          {ajuste?.risco ? tr('Atenção: {risco}', { risco: ajuste.risco }) : ajuste ? tr('Fica fora do prompt, inclusive com outras palavras.') : tr('Descartada. O prompt não vai usar esta premissa nem supor o contrário.')}
        </Typography>
      )}
      {valor === 'livre' && <Livre t={t} id={item.id} rotulo={!ajuste ? tr('Versão corrigida') : t.idioma === linguaDe(t.rascunho!) ? tr('Texto que entrará no prompt') : tr('Texto que entrará no prompt, traduzido para {idioma}', { idioma: tr(IDIOMAS[t.idioma]) })} />}
    </LinhaDupla>
  );
}

function Grupo({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <Box component="section" sx={{ containerType: 'inline-size', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 40 }}>
        <Typography variant="h3">{titulo}</Typography>
        {acao}
      </Box>
      {children}
    </Box>
  );
}

function BotaoRestantes({ t, tipo, rotulo }: { t: AppUI; tipo: 'premissa' | 'ajuste'; rotulo: string }) {
  const ids = restantes(t.rascunho!, tipo);
  return (
    <Button disabled={!ids.length} onClick={() => t.responder(Object.fromEntries(ids.map((id) => [id, { valor: 'sim' }])))}>
      {rotulo}{ids.length ? ` (${ids.length})` : ''}
    </Button>
  );
}

export function Confirmacao({ t }: { t: AppUI }) {
  const r = t.rascunho!;
  const interpretacao = r.interpretacao!;
  const { feitas, total, falta, riscos } = situacao(r);
  const soExtra = extraPendente(r);
  // Congela a pergunta extra na tela enquanto é respondida; senão ela sumiria no primeiro clique.
  const extraAberta = useRef(soExtra);
  if (soExtra) extraAberta.current = true;
  const mostrarSoExtra = extraAberta.current && !!r.extra;

  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);

  // O atalho passa pela mesma regra do botão.
  const { gerar } = t;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && e.ctrlKey && !e.isComposing && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        gerar();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [gerar]);

  const itens = itensDe(r);
  const perguntas = perguntasDe(r).map((p) => ({ pergunta: p, item: itens.find((i) => i.id === p.id)! })).filter(({ pergunta }) => !mostrarSoExtra || pergunta === r.extra);

  const contagem = (
    <Box
      sx={{
        position: 'sticky', bottom: 0, zIndex: 1, order: 3, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, py: 1.75,
        background: 'linear-gradient(transparent, var(--mui-palette-background-default) 16px)',
        [LARGO]: { position: 'static', order: 0, display: 'grid', p: 2.5, borderRadius: 1.25, background: 'var(--mui-palette-background-paper)' },
      }}
    >
      <Box role="status" sx={{ flex: 1, minWidth: 220, [LARGO]: { minWidth: 0 } }}>
        <Typography sx={{ fontWeight: 600, color: 'text.secondary' }}>
          <Box component="span" sx={{ ...letraDoTitulo, lineHeight: 1, fontSize: 26, color: 'text.primary', [LARGO]: { fontSize: 54 } }}>{feitas}</Box> {tr('de {total} respondidas', { total })}
        </Typography>
        <Typography id="falta" sx={{ ...apoio, mt: 0.5 }}>
          {falta ?? (riscos ? tr(riscos > 1 ? 'Tudo respondido. Atenção: você recusou {n} ajustes de segurança.' : 'Tudo respondido. Atenção: você recusou um ajuste de segurança.', { n: riscos }) : tr('Tudo respondido. Você ainda pode mudar qualquer resposta.'))}
        </Typography>
      </Box>
      <LinearProgress variant="determinate" value={total ? (feitas / total) * 100 : 100} aria-label={tr('Respostas dadas')} sx={{ display: 'none', height: 8, borderRadius: 1, bgcolor: 'var(--realce)', [LARGO]: { display: 'block' } }} />
      {r.versoes.length > 0 && <Button variant="text" onClick={t.voltarAoPrompt}>{tr('Voltar ao prompt')}</Button>}
      <BotaoPrincipal disabled={!!falta} aria-describedby="falta" title={"Ctrl+Enter"} onClick={gerar}>{r.versoes.length ? tr('Gerar de novo') : tr('Gerar prompt')}</BotaoPrincipal>
    </Box>
  );

  return (
    <Box component="section" aria-labelledby="titulo-confirmacao" sx={{ display: 'flex', flexDirection: 'column', gap: 2, [LARGO]: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 290px', gap: 4, alignItems: 'start' } }}>
      <Box sx={{ order: 1, minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3 }}>
        <Box sx={{ display: 'grid', gap: 0.75 }}>
          <Typography variant="h2" id="titulo-confirmacao" ref={titulo} tabIndex={-1} sx={{ outline: 'none', fontSize: 15, fontWeight: 600, color: 'text.secondary' }}>
            {mostrarSoExtra ? tr('Suas respostas criaram mais uma dúvida') : tr('Confirme antes de gerar o prompt')}
          </Typography>
          <Typography component="p" sx={{ ...letraDoTitulo, fontWeight: 600, lineHeight: 1.35, fontSize: 24, textWrap: 'pretty', maxWidth: '62ch', overflowWrap: 'anywhere' }}>{mostrarSoExtra ? tr('É a última. As outras respostas estão guardadas.') : tr('Entendi assim: {texto}', { texto: interpretacao.entendimento })}</Typography>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3.5, alignItems: 'start' }}>
          {perguntas.length > 0 && (
            <Grupo titulo={mostrarSoExtra ? tr('Pergunta') : tr('Perguntas')}>
              {perguntas.map(({ pergunta, item }) => <LinhaPergunta key={item.id} t={t} item={item} pergunta={pergunta} />)}
            </Grupo>
          )}
          {!mostrarSoExtra && interpretacao.premissas.length > 0 && (
            <Grupo titulo={tr('Premissas')} acao={<BotaoRestantes t={t} tipo="premissa" rotulo={tr('Confirmar as restantes')} />}>
              {interpretacao.premissas.map((p, i) => <LinhaDecisao key={p.id} t={t} item={{ id: p.id, tipo: 'premissa', n: i + 1 }} texto={p.texto} />)}
            </Grupo>
          )}
          {!mostrarSoExtra && interpretacao.ajustes.length > 0 && (
            <Grupo titulo={tr('Ajustes propostos')} acao={<BotaoRestantes t={t} tipo="ajuste" rotulo={tr('Incluir os restantes')} />}>
              {t.idioma !== linguaDe(r) && <Typography sx={apoio}>{tr('Você decide na língua do seu pedido. O texto aprovado entra no prompt traduzido para {idioma}.', { idioma: tr(IDIOMAS[t.idioma]) })}</Typography>}
              {interpretacao.ajustes.map((a, i) => <LinhaDecisao key={a.id} t={t} item={{ id: a.id, tipo: 'ajuste', n: i + 1 }} texto={a.texto_no_prompt} ajuste={a} />)}
            </Grupo>
          )}
        </Box>
      </Box>
      {/* Estreito: a caixa some, os avisos fecham a lista e a contagem gruda no rodapé. */}
      <Box sx={{ display: 'contents', [LARGO]: { order: 2, display: 'grid', gap: 3, position: 'sticky', top: 16 } }}>
        {contagem}
        {interpretacao.avisos.length > 0 && (
          <Box component="aside" aria-label={tr('Notas')} sx={{ order: 2, minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography variant="h3" component="h2" sx={{ mb: 1 }}>{tr('Avisos')}</Typography>
            {interpretacao.avisos.map((a) => <Typography key={a} sx={{ mb: 1 }}>{a}</Typography>)}
          </Box>
        )}
      </Box>
    </Box>
  );
}
