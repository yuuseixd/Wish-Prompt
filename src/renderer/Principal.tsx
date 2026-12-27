import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dataCurta, tr, type Texto } from '../shared/lingua';
import { desatualizado, itensDe, outroIdioma, situacao, textoDe, valorDe, type TipoItem } from '../shared/confirmacao';
import { ESCOLHAS, IDIOMAS, type Arquivado, type Entrega, type Rascunho } from '../shared/tipos';
import { AvisoAnalise, corDoContorno } from './AvisoAnalise';
import { BotaoVoz } from './BotaoVoz';
import { Confirmacao } from './Confirmacao';
import { Imagens, quantas, usarImagens, type ListaDeImagens } from './Imagens';
import { BotaoCopiar, BotaoPrincipal, Campo, CampoPedido, cartao, Erro, Espera, SemContexto } from './pecas';
import type { AppUI } from './usarApp';
import { fontes } from './temas';
import { Titulo } from './visual';

// Com a barra de projetos, a coluna de notas só cabe a partir desta largura.
const LARGO = '@media (min-width: 1080px)';

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Typography variant="h3" component="h2" sx={{ mb: 1 }}>{titulo}</Typography>
      {children}
    </Box>
  );
}

const Recolhido = styled('details')({
  marginBottom: 16,
  '& summary': { fontSize: 15, fontWeight: 600, minHeight: 32, cursor: 'pointer' },
});

const Recente = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 16,
  width: '100%',
  minHeight: 44,
  padding: 0,
  border: 0,
  borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  '&:hover span:first-of-type': { textDecoration: 'underline', textUnderlineOffset: 4 },
}));

const ROTULOS: Record<TipoItem, { titulo: Texto; sim: Texto; nao: Texto; livre: Texto }> = {
  pergunta: { titulo: 'Perguntas', sim: 'Sim', nao: 'Não', livre: 'Outra' },
  premissa: { titulo: 'Premissas', sim: 'Sim', nao: 'Não', livre: 'Corrigida' },
  ajuste: { titulo: 'Ajustes propostos', sim: 'Incluído', nao: 'Não incluído', livre: 'Editado' },
};

/** Depois de gerar: cada item volta para a lateral com a resposta dada. */
function Respondidos({ r, tipo }: { r: Rascunho; tipo: TipoItem }) {
  const itens = itensDe(r).filter((i) => i.tipo === tipo);
  if (!itens.length) return null;
  const rotulo = ROTULOS[tipo];
  return (
    <Recolhido>
      <summary>{tr(rotulo.titulo)} ({itens.length})</summary>
      {itens.map((item) => {
        const valor = r.respostas[item.id]?.valor;
        const texto = valorDe(r, item);
        const resposta =
          texto === null ? tr('Falta responder')
          : tipo === 'pergunta' ? texto
          : valor === 'livre' ? `${tr(rotulo.livre)}: ${texto}`
          : tr(valor === 'nao' ? rotulo.nao : rotulo.sim);
        return (
          <Box key={item.id} sx={{ mt: 1, overflowWrap: 'anywhere' }}>
            <Typography color="textSecondary" sx={{ fontSize: 14 }}>{textoDe(r, item)}</Typography>
            <Typography sx={{ fontWeight: 600, fontSize: 14 }}>{resposta}</Typography>
          </Box>
        );
      })}
    </Recolhido>
  );
}

/** Os últimos pedidos deste projeto. O histórico completo abre na janela de sempre. */
function Recentes({ t }: { t: AppUI }) {
  const [itens, setItens] = useState<Arquivado[]>([]);
  const pasta = t.projeto!.pasta;
  useEffect(() => {
    let atual = true;
    void window.wishPrompt.historico(pasta).then((r) => { if (atual) setItens(r.ok ? r.dados.slice(0, 3) : []); });
    return () => { atual = false; };
  }, [pasta, t.rascunho?.id]);
  if (!itens.length) return null;
  return (
    <Box component="section" aria-label={tr('Pedidos recentes')}>
      <Typography component="h3" color="textSecondary" sx={{ fontSize: 14, mb: 0.5 }}>{tr('Pedidos recentes')}</Typography>
      {itens.map((i) => (
        <Recente key={i.id} type="button" title={tr('Abrir o histórico')} onClick={() => void t.abrirHistorico()}>
          <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0 }}>{i.pedido}</Typography>
          <Box component="span" sx={{ color: 'text.secondary', fontSize: 14 }}>{dataCurta(i.arquivadoEm)}</Box>
        </Recente>
      ))}
    </Box>
  );
}

const TIPOS: Record<Entrega, Texto> = { codigo: 'Código', imagem: 'Imagem', video: 'Vídeo', documento: 'Documento', outro: 'Outro' };

const Tipo = styled('button')(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 40,
  padding: '0 14px',
  border: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  borderRadius: 10,
  background: 'none',
  color: (theme.vars ?? theme).palette.text.secondary,
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  '&:hover:not(:disabled)': { background: 'var(--realce)' },
  '&:disabled': { cursor: 'default', opacity: 0.6 },
  '&[aria-pressed=true]': { borderColor: 'var(--marca)', boxShadow: 'inset 0 0 0 1px var(--marca)', color: (theme.vars ?? theme).palette.text.primary },
}));

const Marca = () => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--marca)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m4 12.5 5.500 5.500L20 7" /></svg>;

/** Um ou mais tipos. Sem nenhum marcado, vale o automático. */
function EscolherTipo({ t }: { t: AppUI }) {
  const escolha = t.rascunho?.escolha ?? [];
  const botao = (tipo: (typeof ESCOLHAS)[number] | null, marcado: boolean, nome: string, dica: string) => (
    <Tipo key={nome} type="button" aria-pressed={marcado} disabled={!!t.tarefa} title={dica} onClick={() => t.escolherTipo(tipo)}>{marcado && <Marca />}{nome}</Tipo>
  );
  return (
    <Box role="group" aria-label={tr('Tipo de resultado')} sx={{ flex: '1 0 100%', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
      {botao(null, !escolha.length, tr('Automático'), tr('A IA descobre o tipo lendo o seu pedido.'))}
      {ESCOLHAS.map((e) => botao(e, escolha.includes(e), tr(TIPOS[e]), tr('Pode marcar mais de um.')))}
    </Box>
  );
}

/** Depois de ler o pedido: o tipo que vale, para a pessoa notar se a IA errou. */
function TipoUsado({ r }: { r: Rascunho }) {
  if (!r.entregas?.length) return null;
  const tipos = r.entregas.map((e) => tr(TIPOS[e])).join(' + ');
  return <Typography color="textSecondary" sx={{ fontSize: 14 }}>{r.escolha?.length ? tr('Tipo: {tipos}', { tipos }) : tr('Tipo: {tipos} (automático)', { tipos })}</Typography>;
}

function Inicio({ t }: { t: AppUI }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 3, width: '100%', maxWidth: 880, mx: 'auto', pt: 'max(0px, 9vh - 24px)' }}>
      <Titulo>{t.livre ? tr('O que você quer criar?') : tr('O que você quer mudar?')}</Titulo>
      <Box component="section" aria-label={tr('Pedido')}>
        <Box sx={{ bgcolor: 'background.paper', borderRadius: 1.5, boxShadow: 'var(--brilho)' }}>
          <CampoPedido t={t} sx={{ fontSize: 21, lineHeight: 1.45, minHeight: 130, maxHeight: '38vh', p: '22px 26px 12px', '&:focus-visible': { outline: 'none' } }} />
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, p: '10px 14px 14px 18px', borderRadius: '0 0 18px 18px', ':focus-visible + &': { boxShadow: 'inset 0 -2px 0 0 var(--mui-palette-text-primary)' } }}>
            <EscolherTipo t={t} />
            <BotaoVoz t={t} />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, ml: 'auto' }}>
              <Typography color="textSecondary" sx={{ fontSize: 13, '@media (max-width: 900px)': { display: 'none' } }}>Ctrl+Enter</Typography>
              <BotaoPrincipal disabled={!t.podeTraduzir} onClick={t.traduzir} title="Ctrl+Enter">{tr('Traduzir')}</BotaoPrincipal>
            </Box>
          </Box>
        </Box>
      </Box>
      {!t.tarefa && t.conhecido && <Recentes t={t} />}
    </Box>
  );
}

/** Cada ação do pedido tem a sua cor, mais discreta que a do próximo passo. */
const tom = (cor: '--novo' | '--editar') => ({ '&:not(.Mui-disabled)': { color: `var(${cor})`, bgcolor: `color-mix(in srgb, var(${cor}) 18%, transparent)`, '&:hover': { bgcolor: `color-mix(in srgb, var(${cor}) 30%, transparent)` } } });

function PedidoFeito({ t }: { t: AppUI }) {
  const { pedido } = t.rascunho!;
  return (
    <Box component="section" aria-label={tr('Seu pedido')} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, pb: 2, borderBottom: 1, borderColor: 'divider' }}>
      {/* Nove linhas inteiras antes de rolar. */}
      <Box sx={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 1 }}>
      <Typography tabIndex={pedido.length > 300 ? 0 : undefined} sx={{ minWidth: 0, lineHeight: '24px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 216, overflow: 'auto', pr: 1 }}>
        {pedido}
      </Typography>
      <TipoUsado r={t.rascunho!} />
      </Box>
      <Box sx={{ display: 'grid', gap: 1, ml: 'auto', alignSelf: 'flex-start' }}>
        <Button disabled={!!t.tarefa} sx={tom('--novo')} title={tr('Começar um pedido em branco. Este vai para o histórico.')} onClick={() => void t.mudarPedido(false)}>{tr('Novo')}</Button>
        <Button disabled={!!t.tarefa} sx={tom('--editar')} title={tr('Editar o texto e refazer as perguntas. As respostas atuais vão para o histórico.')} onClick={() => void t.mudarPedido(true)}>{tr('Editar meu prompt')}</Button>
      </Box>
    </Box>
  );
}

function Resultado({ t, imagens }: { t: AppUI; imagens: ListaDeImagens }) {
  const r = t.rascunho!;
  const versao = r.versoes.at(-1)!;
  const antigo = desatualizado(r);
  const idioma = outroIdioma(r, t.idioma);
  const { falta, total } = situacao(r);
  const anexar = imagens.marcadas.length;
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  return (
    <Box component="section" aria-labelledby="titulo-resultado" sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
      <Titulo id="titulo-resultado" ref={titulo} tamanho={28}>{versao.titulo}</Titulo>
      {(antigo || idioma) && (
        <Box role="status" sx={{ ...cartao, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, p: 1.5, pl: 2 }}>
          <Typography sx={{ flex: 1, minWidth: 220 }}>{antigo
            ? <><strong>{tr('Prompt desatualizado.')}</strong> {falta ?? tr('Você mudou respostas depois de gerar.')}</>
            : tr('Este prompt está em {atual}, e você escolheu {escolhido}.', { atual: tr(IDIOMAS[idioma!]), escolhido: tr(IDIOMAS[t.idioma]) })}</Typography>
          <Button disabled={!!falta} onClick={t.gerar}>{antigo ? tr('Gerar de novo') : tr('Gerar em {idioma}', { idioma: tr(IDIOMAS[t.idioma]) })}</Button>
        </Box>
      )}
      {/* Luz curta: a da tela inicial mancharia o título logo acima. */}
      <Box sx={{ borderRadius: 1.5, boxShadow: 'var(--brilho-curto)', bgcolor: 'background.paper' }}>
        <Campo aria-label={tr('Prompt traduzido, editável')} value={versao.texto} onChange={(e) => t.editar(e.target.value)} spellCheck={false} sx={{ fontFamily: fontes.codigo, fontSize: 15, lineHeight: 1.7, minHeight: 200, p: '24px 28px' }} />
      </Box>
      <Box sx={{ position: 'sticky', bottom: 0, zIndex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, pt: 4, pb: 1.75, mt: -2, background: 'linear-gradient(transparent, var(--mui-palette-background-default) 28px)' }}>
        <BotaoCopiar grande t={t} texto={versao.texto} lembrete={anexar ? tr(anexar === 1 ? 'Anexe também a imagem.' : 'Anexe também as {n} imagens.', { n: anexar }) : ''} />
        {total > 0 && <Button onClick={t.mudarRespostas}>{tr('Mudar respostas')}</Button>}
        {/* O prompt pode ser longo: sem isto, o quadro das imagens ficaria fora da vista. */}
        {imagens.lista.length > 0 && <Button onClick={imagens.mostrar}>{tr('Ver {imagens}', { imagens: quantas(imagens.lista.length) })}</Button>}
        {/* Termina onde termina o texto do prompt, e não na borda da caixa. */}
        <Typography color="textSecondary" data-effort sx={{ ml: 'auto', pr: '28px', fontSize: 14 }}>{versao.destino === 'externo' ? tr('Para colar em outra ferramenta') : tr('Effort sugerido: {effort}', { effort: versao.effort_sugerido })}</Typography>
      </Box>
    </Box>
  );
}

function Gerado({ t }: { t: AppUI }) {
  const imagens = usarImagens(t);
  return (
    <>
      <Resultado t={t} imagens={imagens} />
      <Imagens t={t} imagens={imagens} />
    </>
  );
}

/** Depois de gerar: as respostas, os avisos e os termos ficam ao lado do prompt. */
function Lateral({ r }: { r: Rascunho }) {
  const avisos = r.interpretacao?.avisos ?? [];
  const versao = r.versoes.at(-1);
  return (
    <Box component="aside" aria-label={tr('Notas')} sx={{ p: 3, [LARGO]: { pl: 1 } }}>
      {(['pergunta', 'premissa', 'ajuste'] as const).map((tipo) => <Respondidos key={tipo} r={r} tipo={tipo} />)}
      {avisos.length > 0 && <Secao titulo={tr('Avisos')}>{avisos.map((a) => <Typography key={a} sx={{ mb: 1 }}>{a}</Typography>)}</Secao>}
      {versao && versao.termos_usados.length > 0 && (
        <Secao titulo={tr('Termos usados')}>
          {versao.termos_usados.map((v) => (
            <Box key={v.termo} sx={{ mb: 1.5 }}>
              <Chip label={v.termo} size="small" sx={{ borderRadius: '6px', bgcolor: 'var(--realce)', fontWeight: 600 }} />
              <Typography color="textSecondary" sx={{ mt: 0.5, fontSize: 13 }}>{v.motivo}</Typography>
            </Box>
          ))}
        </Secao>
      )}
    </Box>
  );
}

export function Principal({ t }: { t: AppUI }) {
  const projeto = t.projeto!;
  const r = t.rascunho!;
  const confirmando = !t.tarefa && !!r.interpretacao && (r.versoes.length === 0 || t.revisando);
  const gerado = !t.tarefa && r.versoes.length > 0 && !t.revisando;
  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)' }}>
      <Box component="header" data-estado={t.conferencia?.estado} sx={{ m: 1, mb: 0, px: 2, py: 0.75, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 0.5, border: 2, borderColor: corDoContorno(t.conferencia), borderRadius: 1 }}>
        <Typography variant="h1" noWrap title={t.livre ? undefined : (projeto.contexto?.resumo ?? projeto.pasta)} sx={{ maxWidth: '100%' }}>{projeto.nome}</Typography>
        <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>{t.livre ? <Typography color="textSecondary" sx={{ fontSize: 14 }}>{tr('Sem projeto. Vale só o que você escrever ou falar.')}</Typography> : <AvisoAnalise t={t} />}</Box>
        <Box sx={{ display: 'flex', gap: 1, ml: 'auto' }}>
          {projeto.contexto && <Button variant="text" disabled={!!t.tarefa} onClick={() => void t.abrirContexto()}>{tr('Ver contexto')}</Button>}
          <Button variant="text" disabled={!!t.tarefa} onClick={() => void t.abrirHistorico()}>{tr('Histórico')}</Button>
        </Box>
      </Box>

      {/* O recuo da rolagem evita que o rodapé fixo cubra o item com foco. */}
      <Box sx={{ minHeight: 0, overflow: 'auto', scrollPaddingBlock: '16px 104px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', [LARGO]: { alignContent: 'stretch', gridTemplateColumns: gerado ? 'minmax(0, 1fr) 300px' : 'minmax(0, 1fr)' } }}>
        <Box component="main" sx={{ containerType: 'inline-size', p: 3, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2.5, alignContent: 'start', width: '100%', maxWidth: 1240, mx: 'auto' }}>
          <Erro t={t} />
          {r.interpretacao ? <PedidoFeito t={t} /> : <Inicio t={t} />}
          {t.tarefa && <Box sx={{ ...cartao, width: '100%', maxWidth: 880, mx: 'auto' }}><Espera t={t} /></Box>}
          {!t.conhecido && !t.tarefa && <Box sx={{ ...cartao, width: '100%', maxWidth: 880, mx: 'auto' }}><SemContexto t={t} /></Box>}
          {confirmando && <Confirmacao t={t} />}
          {gerado && <Gerado key={`${r.id} ${r.versoes.length}`} t={t} />}
        </Box>
        {gerado && <Lateral r={r} />}
      </Box>
    </Box>
  );
}
