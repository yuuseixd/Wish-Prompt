import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { tr, type Texto } from '../shared/lingua';
import { IAS, IDIOMAS, type Ia, type Idioma, type SituacaoDaConta } from '../shared/tipos';
import type { AppUI } from './usarApp';

const Grupo = styled('fieldset')({ minWidth: 0, margin: 0, padding: 0, border: 0 });

/** Cobre a opção inteira: o clique e o foco são os do navegador. */
const Radio = styled('input')({ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'pointer', '&:disabled': { cursor: 'default' } });

const Opcao = styled('label')(({ theme }) => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  minHeight: 40,
  padding: '0 10px',
  borderRadius: 10,
  fontSize: 14,
  fontWeight: 600,
  color: (theme.vars ?? theme).palette.text.secondary,
  '&:hover, &:has(:checked)': { color: (theme.vars ?? theme).palette.text.primary },
  '&:has(:focus-visible)': { outline: `2px solid ${(theme.vars ?? theme).palette.text.primary}`, outlineOffset: -2 },
}));

const Rotulo = ({ children, id }: { children: ReactNode; id: string }) => (
  <Box component="span" id={id} sx={{ display: 'block', fontSize: 13, color: 'text.secondary', px: 1.25, pt: 1.25, pb: 0.5 }}>{children}</Box>
);

const SITUACOES: Record<SituacaoDaConta, Texto> = { conectada: 'Conectada', fora: 'Não conectada', sem_programa: 'Falta instalar' };

/** As duas IAs, cada uma com o estado da conta e o botão que abre a conta. */
function IaComConta({ t }: { t: AppUI }) {
  const id = useId();
  const outra: Ia = t.ia === 'claude' ? 'chatgpt' : 'claude';
  const [daOutra, setDaOutra] = useState<{ ia: Ia; situacao: SituacaoDaConta } | null>(null);
  useEffect(() => {
    let vale = true;
    void window.wishPrompt.situacaoDaConta(outra).then((r) => { if (vale && r.ok) setDaOutra({ ia: outra, situacao: r.dados }); });
    return () => { vale = false; };
  }, [outra, t.dialogo]);
  const situacao = (ia: Ia): SituacaoDaConta | null => {
    if (ia !== t.ia) return daOutra?.ia === ia ? daOutra.situacao : null;
    if (t.bloqueio) return t.bloqueio.tipo === 'nao_instalado' ? 'sem_programa' : 'fora';
    return t.conta ? 'conectada' : null;
  };
  const abrirConta = async (ia: Ia) => {
    if (ia !== t.ia) await t.mudarIa(ia);
    t.setDialogo({ tipo: 'conta' });
  };
  return (
    <Grupo role="radiogroup" aria-labelledby={id} disabled={!!t.tarefa || t.entrando}>
      <Rotulo id={id}>{tr('IA')}</Rotulo>
      <Box sx={{ borderRadius: '10px', bgcolor: 'var(--caixa)' }}>
        {(Object.keys(IAS) as Ia[]).map((ia, i) => {
          const estado = situacao(ia);
          const temConta = estado === 'conectada' || !estado;
          return (
            <Box key={ia} sx={{ display: 'flex', alignItems: 'center', pr: 0.5, ...(i > 0 && { borderTop: 1, borderColor: 'divider' }) }}>
              <Opcao sx={{ flex: 1, minWidth: 0, gap: 1.25, minHeight: 52 }}>
                <Radio type="radio" name="ia" value={ia} aria-label={IAS[ia]} checked={t.ia === ia} onChange={() => void t.mudarIa(ia)} />
                <Box component="span" aria-hidden="true" sx={{ flex: 'none', width: 16, height: 16, borderRadius: '50%', boxShadow: 'inset 0 0 0 2px var(--mui-palette-text-secondary)', 'input:checked + &': { boxShadow: 'inset 0 0 0 5px var(--marca)' } }} />
                <Box component="span" sx={{ minWidth: 0, lineHeight: 1.3 }}>
                  {IAS[ia]}
                  <Box component="span" sx={{ display: 'block', fontSize: 12, fontWeight: 400, color: 'text.secondary', whiteSpace: 'nowrap' }}>{estado ? tr(SITUACOES[estado]) : '…'}</Box>
                </Box>
              </Opcao>
              <Button variant="text" size="small" aria-label={temConta ? tr('Conta do {ia}', { ia: IAS[ia] }) : tr('Entrar com {ia}', { ia: IAS[ia] })} onClick={() => void abrirConta(ia)} sx={{ minWidth: 0, px: 1, fontSize: 13, color: 'text.secondary', '&:hover': { color: 'text.primary', bgcolor: 'divider' } }}>
                {temConta ? tr('Conta') : tr('Entrar')}
              </Button>
            </Box>
          );
        })}
      </Box>
    </Grupo>
  );
}

const Certo = () => <svg aria-hidden="true" width="14" height="11" viewBox="0 0 14 11" fill="none" stroke="var(--marca)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 6l4 4 8-9" /></svg>;
const maiuscula = { display: 'inline-block', '&::first-letter': { textTransform: 'uppercase' } };

/** A lista flutua embaixo do campo, por cima da tela. O navegador a fecha com Esc ou com um clique fora. */
function IdiomaDoPrompt({ t }: { t: AppUI }) {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  return (
    <Grupo disabled={!!t.tarefa}>
      <Rotulo id={`${id}r`}>{tr('Resultado do prompt em')}</Rotulo>
      <Button variant="text" fullWidth popoverTarget={`${id}l`} aria-expanded={aberto} aria-labelledby={`${id}r ${id}v`} sx={{ justifyContent: 'space-between', px: 1.25, bgcolor: 'var(--caixa)', color: 'text.primary', '&:hover': { bgcolor: 'divider' } }}>
        <Box component="span" id={`${id}v`} sx={maiuscula}>{tr(IDIOMAS[t.idioma])}</Box>
        <Box component="svg" aria-hidden="true" viewBox="0 0 10 6" sx={{ width: 10, height: 6, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', transform: aberto ? 'rotate(180deg)' : 'none' }}><path d="M1 1l4 4 4-4" /></Box>
      </Button>
      <Box
        ref={lista}
        role="radiogroup"
        id={`${id}l`}
        aria-labelledby={`${id}r`}
        popover="auto"
        onToggle={(e) => setAberto(e.newState === 'open')}
        sx={{
          // Presa ao botão que a abriu. Só vai para cima se não couber embaixo.
          inset: 'auto', positionArea: 'bottom', positionTryFallbacks: 'flip-block', width: 'anchor-size(width)', m: 0, my: 0.5, p: 0, border: 0, overflow: 'hidden',
          borderRadius: '10px', bgcolor: 'var(--caixa)', color: 'text.primary', boxShadow: '0 0 0 1px var(--mui-palette-divider), 0 18px 40px -8px rgb(0 0 0 / .55)',
        }}
      >
        {(Object.entries(IDIOMAS) as [Idioma, Texto][]).map(([valor, nome]) => (
          <Opcao key={valor} sx={{ justifyContent: 'space-between', borderRadius: 0, '& + &': { borderTop: 1, borderColor: 'divider' }, '&:hover': { bgcolor: 'divider' } }}>
            {/* Com as setas a lista continua aberta; o clique do mouse já é a decisão. */}
            <Radio type="radio" name="idioma" value={valor} aria-label={tr(nome)} checked={t.idioma === valor} onChange={() => void t.mudarIdioma(valor)} onPointerUp={() => setTimeout(() => lista.current?.hidePopover())} />
            <Box component="span" sx={maiuscula}>{tr(nome)}</Box>
            {t.idioma === valor && <Certo />}
          </Opcao>
        ))}
      </Box>
    </Grupo>
  );
}

/** Idioma do prompt e IA. O idioma vem primeiro para a lista ter espaço embaixo. */
export function Seletores({ t }: { t: AppUI }) {
  return (
    <Box sx={{ my: 1, pb: 1.5, borderTop: 1, borderBottom: 1, borderColor: 'divider' }}>
      {t.projeto && <IdiomaDoPrompt t={t} />}
      <IaComConta t={t} />
    </Box>
  );
}
