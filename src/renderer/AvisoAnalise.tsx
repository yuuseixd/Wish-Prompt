import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { tr, type Texto } from '../shared/lingua';
import type { EstadoAnalise, Mudanca } from '../shared/tipos';
import { Janela } from './Janela';
import type { AppUI } from './usarApp';

/** "ausente": a pasta sumiu. "falha": não deu para ler agora. Nenhum dos dois é alteração. */
export type Conferencia = EstadoAnalise | { estado: 'ausente' } | { estado: 'falha' };

const CERTO = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM7.5 12.5l3 3 6-6.5';
const ALERTA = 'M12 3 1.8 20.5h20.4L12 3ZM12 10v4.5M12 17.4v.1';
const DUVIDA = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM9.2 9.3a2.9 2.9 0 1 1 4.3 2.6c-1 .6-1.5 1.1-1.5 2.1M12 17v.1';

const VISUAL: Record<Conferencia['estado'], { cor: string; curto: Texto; texto: Texto; desenho: string }> = {
  em_dia: { cor: 'success.main', curto: 'Análise em dia', texto: 'Análise em dia.', desenho: CERTO },
  alterado: { cor: 'error.main', curto: 'Projeto alterado', texto: 'O projeto sofreu alterações na estrutura. Recomendamos uma nova análise.', desenho: ALERTA },
  sem_base: { cor: 'text.secondary', curto: 'Sem comparação', texto: 'Sem base de comparação. Analise de novo para ativar o aviso.', desenho: DUVIDA },
  ausente: { cor: 'text.secondary', curto: 'Pasta não encontrada', texto: 'Pasta do projeto não encontrada.', desenho: DUVIDA },
  falha: { cor: 'text.secondary', curto: 'Não conferido', texto: 'Não foi possível conferir o projeto agora.', desenho: DUVIDA },
};

/** Só o projeto alterado ganha moldura. Em dia, bastam o ícone e o texto. */
export const corDoContorno = (c: Conferencia | null) => (c?.estado === 'alterado' ? VISUAL.alterado.cor : 'transparent');

function Icone({ conferencia, lado }: { conferencia: Conferencia; lado: number }) {
  return (
    <Box component="svg" aria-hidden="true" viewBox="0 0 24 24" sx={{ width: lado, height: lado, flexShrink: 0, color: VISUAL[conferencia.estado].cor, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <path d={VISUAL[conferencia.estado].desenho} />
    </Box>
  );
}

export function EstadoCurto({ conferencia }: { conferencia: Conferencia }) {
  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 12, whiteSpace: 'nowrap', color: VISUAL[conferencia.estado].cor }}>
      <Icone conferencia={conferencia} lado={14} />
      {tr(VISUAL[conferencia.estado].curto)}
    </Box>
  );
}

const editados = (n: number) => tr(n === 1 ? '1 arquivo editado' : '{n} arquivos editados', { n });

/** Edições comuns: informam, sem mudar o estado. */
function edicoes(c: Conferencia): string {
  if (!('editados' in c)) return '';
  const partes = [
    c.editados ? editados(c.editados) : '',
    c.outros ? tr(c.outros === 1 ? '1 criado, removido ou movido' : '{n} criados, removidos ou movidos', { n: c.outros }) : '',
  ].filter(Boolean);
  return partes.length ? tr('{arquivos} desde a análise.', { arquivos: partes.join(tr(' e ')) }) : '';
}

export function AvisoAnalise({ t }: { t: AppUI }) {
  const { projeto, conferencia: c } = t;
  if (!projeto?.contexto) return null;
  const detalhe = c?.estado === 'em_dia' ? edicoes(c) : '';
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      <Box role="status" sx={{ flex: '1 1 260px', minWidth: 0, minHeight: 24, display: 'flex', alignItems: 'center', gap: 1 }}>
        {c && <Icone conferencia={c} lado={20} />}
        <Typography sx={{ fontSize: 14 }}>
          {c ? tr(VISUAL[c.estado].texto) : tr('Conferindo se a análise ainda vale')}
          <Box component="span" sx={{ color: 'text.secondary' }}>
            {detalhe && ` ${detalhe}`}
            {projeto.contexto.editado && ` ${tr('Contexto com suas correções.')}`}
          </Box>
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>
        {c?.estado === 'alterado' && <Button size="small" sx={{ minHeight: 34 }} onClick={() => t.setDialogo({ tipo: 'mudancas' })}>{tr('Ver o que mudou')}</Button>}
        {(c?.estado === 'alterado' || c?.estado === 'sem_base') && <Button size="small" sx={{ minHeight: 34 }} disabled={!!t.tarefa} onClick={() => void t.analisar(projeto)}>{tr('Analisar de novo')}</Button>}
      </Box>
    </Box>
  );
}

const GRUPOS: [Mudanca['tipo'], Texto][] = [
  ['pasta', 'Pastas'],
  ['dependencia', 'Dependências'],
  ['entrada', 'Pontos de entrada'],
  ['configuracao', 'Configuração de build'],
  ['comando', 'Comandos'],
  ['citado', 'Citados no contexto'],
  ['volume', 'Quantidade de arquivos'],
];
const MAXIMO = 100;

export function JanelaMudancas({ t }: { t: AppUI }) {
  const c = t.conferencia;
  const fechar = () => t.setDialogo(null);
  if (c?.estado !== 'alterado' || !t.projeto) return null;
  const lista = (itens: string[]) => (
    <Box component="ul" sx={{ m: 0, pl: 2.5, overflowWrap: 'anywhere' }}>
      {itens.slice(0, MAXIMO).map((i) => <li key={i}>{i}</li>)}
      {itens.length > MAXIMO && <li>{tr('e mais {n}', { n: itens.length - MAXIMO })}</li>}
    </Box>
  );
  return (
    <Janela
      larga
      titulo={tr('O que mudou desde a última análise')}
      aoFechar={fechar}
      acoes={<><Button variant="text" onClick={fechar}>{tr('Fechar')}</Button><Button disabled={!!t.tarefa} onClick={() => void t.analisar(t.projeto!)}>{tr('Analisar de novo')}</Button></>}
    >
      {GRUPOS.map(([tipo, titulo]) => {
        const itens = c.mudancas.filter((m) => m.tipo === tipo);
        if (!itens.length) return null;
        return (
          <Box component="section" key={tipo} sx={{ mb: 2 }}>
            <Typography variant="h3" sx={{ mb: 0.5 }}>{tr(titulo)}</Typography>
            {lista(itens.map((m) => m.texto))}
            {itens.map((m) => m.detalhes && <Box key={m.texto} component="details" sx={{ mt: 1 }}><summary>{tr('Ver os arquivos')}</summary>{lista(m.detalhes)}</Box>)}
          </Box>
        );
      })}
      {c.editados > 0 && <Typography color="textSecondary">{tr('{arquivos} desde a análise.', { arquivos: editados(c.editados) })} {tr('Edição de conteúdo, sozinha, não pede nova análise.')}</Typography>}
    </Janela>
  );
}
