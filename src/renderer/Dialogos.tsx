import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type ReactNode } from 'react';
import { tr } from '../shared/lingua';
import { diferencas } from '../shared/diferencas';
import { LINHA_COMPARTILHAR } from '../shared/tipos';
import { JanelaMudancas } from './AvisoAnalise';
import { JanelaVoz } from './BotaoVoz';
import { JanelaConta } from './Conta';
import { JanelaHistorico } from './Historico';
import { Janela } from './Janela';
import { Campo } from './pecas';
import { fontes } from './temas';
import type { AppUI } from './usarApp';

/** Texto longo editável, com aviso quando a gravação falha. */
function Editor(p: {
  titulo: string;
  ajuda: string;
  rotulo: string;
  inicial: string;
  aoFechar: () => void;
  salvar: (texto: string) => Promise<string | null>;
  extras: (texto: string, trocar: (texto: string) => void) => ReactNode;
}) {
  const [texto, setTexto] = useState(p.inicial);
  const [falha, setFalha] = useState<string | null>(null);
  const mudou = texto !== p.inicial;
  return (
    <Janela
      larga
      titulo={p.titulo}
      // Com correção não salva, só os botões fecham.
      aoFechar={() => { if (!mudou) p.aoFechar(); }}
      acoes={
        <>
          <Box sx={{ mr: 'auto', display: 'flex', flexWrap: 'wrap', gap: 1 }}>{p.extras(texto, setTexto)}</Box>
          <Button variant="text" onClick={p.aoFechar}>{mudou ? tr('Descartar') : tr('Fechar')}</Button>
          {mudou && <Button onClick={async () => setFalha(await p.salvar(texto))}>{tr('Salvar correções')}</Button>}
        </>
      }
    >
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>{p.ajuda}</Typography>
      {falha && <Alert severity="error" variant="outlined" sx={{ mb: 1.5, color: 'text.primary' }}>{falha}</Alert>}
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Campo aria-label={p.rotulo} value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} sx={{ fontFamily: fontes.codigo, fontSize: 13.5, height: '50vh', fieldSizing: 'fixed' }} />
      </Box>
    </Janela>
  );
}

function JanelaConflito({ t, pasta, atual, novo }: { t: AppUI; pasta: string; atual: string; novo: string }) {
  const linhas = useMemo(() => diferencas(atual, novo), [atual, novo]);
  const manter = () => void t.resolverConflito(pasta, false);
  const estilo = {
    igual: { sinal: ' ', cor: 'text.secondary' },
    sai: { sinal: '-', cor: 'error.main' },
    entra: { sinal: '+', cor: 'success.main' },
  };
  return (
    <Janela
      larga
      titulo={tr('A nova análise difere do contexto que você corrigiu')}
      aoFechar={manter}
      acoes={
        <>
          <Button onClick={() => void t.resolverConflito(pasta, true)}>{tr('Usar a nova análise')}</Button>
          <Button variant="contained" color="primary" onClick={manter}>{tr('Manter o meu texto')}</Button>
        </>
      }
    >
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>{tr('Linhas com - são suas e sairiam. Linhas com + viriam da nova análise.')}</Typography>
      <Box tabIndex={0} role="region" aria-label={tr('Diferenças')} sx={{ maxHeight: '50vh', overflow: 'auto', p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: fontes.codigo, fontSize: 13.5 }}>
        {linhas.map((l, i) => (
          <Box key={i} sx={{ color: estilo[l.tipo].cor, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minHeight: '1.5em' }}>{`${estilo[l.tipo].sinal} ${l.texto}`}</Box>
        ))}
      </Box>
    </Janela>
  );
}

export function Dialogos({ t }: { t: AppUI }) {
  const d = t.dialogo;
  const fechar = () => t.setDialogo(null);
  if (!d) return null;
  switch (d.tipo) {
    case 'contexto':
      return (
        <Editor
          titulo={tr('O que o app sabe sobre este projeto')}
          ajuda={tr('Corrija o que estiver errado. O seu texto prevalece nas traduções e fica em .wish-prompt/CONTEXTO.md.')}
          rotulo={tr('Contexto do projeto')}
          inicial={d.contexto.markdown}
          aoFechar={fechar}
          salvar={(texto) => t.salvarContexto(texto, d.contexto.markdown)}
          extras={(texto) => texto === d.contexto.markdown && t.projeto && (
            <>
              <Button disabled={!!t.tarefa} onClick={() => void t.analisar(t.projeto!)}>{tr('Analisar de novo')}</Button>
              {!t.projeto.compartilhado && <Button variant="text" onClick={() => t.setDialogo({ tipo: 'compartilhar' })}>{tr('Compartilhar com outros agentes')}</Button>}
            </>
          )}
        />
      );
    case 'dicionario':
      return (
        <Editor
          titulo={tr('Dicionário')}
          ajuda={tr('São os termos que o app usa para escrever os prompts. As mudanças valem para todos os projetos, a partir da próxima tradução.')}
          rotulo={tr('Dicionário')}
          inicial={d.dicionario.texto}
          aoFechar={fechar}
          salvar={t.salvarDicionario}
          extras={(texto, trocar) => <Button variant="text" disabled={texto === d.dicionario.original} onClick={() => trocar(d.dicionario.original)}>{tr('Restaurar o original')}</Button>}
        />
      );
    case 'historico':
      return <JanelaHistorico t={t} itens={d.itens} />;
    case 'mudancas':
      return <JanelaMudancas t={t} />;
    case 'conta':
      return <JanelaConta t={t} />;
    case 'voz':
      return <JanelaVoz t={t} />;
    case 'compartilhar':
      return (
        <Janela
          titulo={tr('Compartilhar o contexto com outros agentes?')}
          aoFechar={fechar}
          acoes={<><Button variant="text" onClick={fechar}>{tr('Não compartilhar')}</Button><Button onClick={() => void t.compartilhar()}>{tr('Acrescentar a linha')}</Button></>}
        >
          <Typography>{tr('O app acrescenta esta linha no fim do CLAUDE.md do projeto, criando o arquivo se ele não existir. Assim, o Claude Code também lê o contexto.')}</Typography>
          <Box sx={{ mt: 1.5, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: fontes.codigo, fontSize: 13.5, color: 'success.main' }}>+ {LINHA_COMPARTILHAR}</Box>
        </Janela>
      );
    case 'conflito':
      return <JanelaConflito t={t} pasta={d.pasta} atual={d.atual} novo={d.novo} />;
    case 'ampla':
      return (
        <Janela
          titulo={tr('Analisar esta pasta inteira?')}
          aoFechar={fechar}
          acoes={<><Button onClick={() => void t.analisar(d.projeto, true)}>{tr('Analisar assim mesmo')}</Button><Button variant="contained" color="primary" onClick={() => { fechar(); t.trocarProjeto(); }}>{tr('Escolher outra')}</Button></>}
        >
          <Typography sx={{ overflowWrap: 'anywhere' }}>{d.projeto.pasta}</Typography>
          <Typography sx={{ mt: 1 }}>{d.projeto.avisoAmpla} {tr('A análise pode demorar, gastar mais do seu limite e ler arquivos que não são do projeto.')}</Typography>
        </Janela>
      );
    case 'gitignore':
      return (
        <Janela
          titulo={tr('Deixar o contexto fora do Git?')}
          aoFechar={fechar}
          acoes={<><Button variant="text" onClick={fechar}>{tr('Não incluir')}</Button><Button onClick={() => void t.ignorarNoGit(d.pasta)}>{tr('Incluir no .gitignore')}</Button></>}
        >
          <Typography>{tr('O app criou a pasta .wish-prompt neste projeto. Incluí-la no .gitignore evita que o contexto entre nos seus commits.')}</Typography>
        </Janela>
      );
    case 'substituir':
      return (
        <Janela
          titulo={tr('Gerar uma nova versão?')}
          aoFechar={fechar}
          acoes={<><Button variant="text" onClick={t.gerarAgora}>{tr('Gerar nova versão')}</Button><Button onClick={fechar}>{tr('Manter o meu texto')}</Button></>}
        >
          <Typography>{tr('Você editou este prompt à mão, e a nova versão não traz essas mudanças. O seu texto continua no histórico, como versão anterior.')}</Typography>
        </Janela>
      );
  }
}
