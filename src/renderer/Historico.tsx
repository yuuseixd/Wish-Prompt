import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { dataHora, tr } from '../shared/lingua';
import type { Arquivado, Rascunho, Versao } from '../shared/tipos';
import { Janela } from './Janela';
import { BotaoCopiar } from './pecas';
import { fontes } from './temas';
import type { AppUI } from './usarApp';

const Pedido = styled('details')(({ theme }) => ({
  borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}`,
  '& summary': { padding: '12px 0', cursor: 'pointer', overflowWrap: 'anywhere' },
}));

const resumir = (texto: string) => (texto.length > 90 ? `${texto.slice(0, 90).trimEnd()}…` : texto);

function VersaoGuardada({ t, versao, n }: { t: AppUI; versao: Versao; n: number }) {
  return (
    <Box sx={{ mb: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1, pl: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography sx={{ flex: 1, minWidth: 0 }}>
          <strong>{tr('Versão {n}', { n })}</strong>, {dataHora(versao.criadaEm)}{versao.texto !== versao.prompt && `, ${tr('editada à mão')}`}
        </Typography>
        <BotaoCopiar t={t} texto={versao.texto} />
      </Box>
      <Box tabIndex={0} role="region" aria-label={tr('Texto da versão {n}', { n })} sx={{ p: 1.5, maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: fontes.codigo, fontSize: 13.5 }}>
        {versao.texto}
      </Box>
    </Box>
  );
}

function Item({ t, item, quando, atual }: { t: AppUI; item: Rascunho; quando: string; atual?: boolean }) {
  const [excluindo, setExcluindo] = useState(false);
  const total = item.versoes.length;
  return (
    <Pedido>
      <summary>
        <strong>{quando}</strong> {resumir(item.pedido)}{' '}
        <Box component="span" sx={{ color: 'text.secondary' }}>({tr(total === 0 ? 'sem prompt' : total === 1 ? '1 versão' : '{n} versões', { n: total })})</Box>
      </summary>
      <Typography sx={{ mb: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.pedido}</Typography>
      {item.versoes.map((v, i) => <VersaoGuardada key={v.criadaEm} t={t} versao={v} n={i + 1} />).reverse()}
      {!atual && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 2 }}>
          {excluindo ? (
            <>
              <Typography sx={{ flex: 1, minWidth: 200 }}>{tr('Excluir de vez? Não dá para recuperar.')}</Typography>
              <Button variant="text" onClick={() => void t.excluirPedido(item.id)}>{tr('Excluir de vez')}</Button>
              <Button autoFocus onClick={() => setExcluindo(false)}>{tr('Manter')}</Button>
            </>
          ) : (
            <>
              <Button disabled={!!t.tarefa} onClick={() => void t.reabrirPedido(item.id)}>{tr('Reabrir')}</Button>
              <Button variant="text" onClick={() => setExcluindo(true)}>{tr('Excluir')}</Button>
            </>
          )}
        </Box>
      )}
    </Pedido>
  );
}

export function JanelaHistorico({ t, itens }: { t: AppUI; itens: Arquivado[] }) {
  const atual = t.rascunho?.versoes.length ? t.rascunho : null;
  const fechar = () => t.setDialogo(null);
  return (
    <Janela larga titulo={tr('Histórico de {nome}', { nome: t.projeto?.nome ?? '' })} aoFechar={fechar} acoes={<Button onClick={fechar}>{tr('Fechar')}</Button>}>
      <Typography color="textSecondary" sx={{ mb: 1.5 }}>
        {atual || itens.length ? tr('Reabrir traz o pedido de volta com as respostas. O que está na tela vem para cá.') : tr('Nenhum prompt gerado neste projeto ainda.')}
      </Typography>
      {atual && <Item t={t} item={atual} quando={tr('Na tela agora.')} atual />}
      {itens.map((i) => <Item key={i.id} t={t} item={i} quando={`${dataHora(i.arquivadoEm)}.`} />)}
    </Janela>
  );
}
