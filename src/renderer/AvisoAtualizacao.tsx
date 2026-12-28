import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { tr } from '../shared/lingua';
import type { AppUI } from './usarApp';

const botao = { minHeight: 34, borderColor: 'currentColor', bgcolor: 'transparent', '&:hover': { bgcolor: 'rgb(128 128 128 / .3)' }, '&.Mui-disabled': { color: 'inherit', borderColor: 'currentColor', opacity: 0.6 }, '&:focus-visible': { outlineColor: 'currentColor' } };

/** Faixa em cores invertidas: chama atenção sem disputar com a cor do próximo passo. */
export function AvisoAtualizacao({ t }: { t: AppUI }) {
  const { nova, mb, falha } = t.atualizacao;
  if (!nova || t.adiada) return null;
  const detalhe = t.baixado !== null
    ? tr('Baixando: {porcento}%. Você pode continuar usando o app.', { porcento: String(t.baixado) })
    : t.atualizando
    ? tr('O app vai fechar e abrir de novo sozinho.')
    : t.tarefa || t.voz
      ? tr('Você pode atualizar quando a tarefa atual terminar.')
      : (falha ?? (mb ? tr('O app baixa {mb} MB, fecha e abre de novo. Seus pedidos ficam guardados.', { mb: String(mb) }) : tr('O app fecha e abre de novo em alguns segundos. Seus pedidos ficam guardados.')));
  return (
    <Box component="section" aria-label={tr('Atualização do app')} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, px: 2, py: 1, bgcolor: 'text.primary', color: 'background.default' }}>
      <Typography role="status" sx={{ flex: '1 1 320px', minWidth: 0, fontSize: 14, overflowWrap: 'anywhere' }}>
        <strong>{tr(t.atualizando ? 'Atualizando para a versão {nova}.' : falha ? 'A versão {nova} não entrou.' : 'Versão {nova} disponível.', { nova })}</strong> {detalhe}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button size="small" variant="text" sx={botao} disabled={t.atualizando} onClick={t.adiarAtualizacao}>{tr('Depois')}</Button>
        <Button size="small" sx={botao} disabled={t.atualizando || !!t.tarefa || !!t.voz} onClick={() => void t.atualizar()}>{falha ? tr('Tentar de novo') : tr('Atualizar agora')}</Button>
      </Box>
    </Box>
  );
}
