import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { lingua, tr } from '../shared/lingua';
import { FALAS, IAS, type Fala } from '../shared/tipos';
import { Janela } from './Janela';
import { Tempo } from './pecas';
import type { AppUI } from './usarApp';

const Microfone = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v4" />
  </svg>
);
const Quadrado = () => <Box component="span" aria-hidden="true" sx={{ width: 12, height: 12, borderRadius: 0.25, bgcolor: 'error.main' }} />;

const nomeDaFala = (fala: Fala) => {
  const nome = new Intl.DisplayNames([lingua()], { type: 'language' }).of(fala) ?? fala;
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

/** Quem vai ouvir no próximo clique, e o motivo quando não dá. */
function Situacao({ t: { ia, ditado } }: { t: AppUI }) {
  const nome = { ia: IAS[ia] };
  const pronto = ditado.fase === 'pronto';
  const texto = ditado.fase === 'falhou'
    ? `${tr('Ditado do {ia} indisponível.', nome)} ${ditado.motivo ?? ''}`
    : pronto ? tr('Ditado do {ia} pronto', nome) : tr('Ligando o ditado do {ia}', nome);
  return (
    <Typography role="status" component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1, fontSize: 13, color: 'text.secondary' }}>
      <Box component="span" aria-hidden="true" sx={{ flexShrink: 0, width: 8, height: 8, borderRadius: '50%', border: 1, borderColor: pronto ? 'success.main' : 'text.secondary', bgcolor: pronto ? 'success.main' : 'transparent' }} />
      {texto}
    </Typography>
  );
}

/** A caixa e a lista são do navegador, com teclado e busca pela letra, só que nas cores do app. */
const Caixa = styled('select')(({ theme }) => ({
  '&, &::picker(select)': { appearance: 'base-select' as 'none' },
  display: 'inline-flex',
  alignItems: 'center',
  gap: 10,
  minHeight: 40,
  padding: '0 14px',
  border: 0,
  borderRadius: 10,
  font: 'inherit',
  fontSize: 14,
  fontWeight: 600,
  color: (theme.vars ?? theme).palette.text.primary,
  backgroundColor: 'var(--realce)',
  cursor: 'pointer',
  '&:hover:enabled': { backgroundColor: (theme.vars ?? theme).palette.divider },
  '&:focus-visible': { outline: `2px solid ${(theme.vars ?? theme).palette.text.primary}`, outlineOffset: 2 },
  '&:disabled': { cursor: 'default', opacity: 0.6 },
  '&::picker-icon': { content: '""', width: 7, height: 7, marginTop: -4, borderRight: '2px solid', borderBottom: '2px solid', transform: 'rotate(45deg)' },
  '&::picker(select)': {
    minWidth: 'max(anchor-size(width), 190px)',
    // O navegador abriria para o lado com mais espaço. Aqui abre para baixo, e só sobe se não couber.
    positionTryOrder: 'normal',
    maxHeight: 290,
    margin: '6px 0',
    padding: 4,
    border: 0,
    borderRadius: 10,
    color: (theme.vars ?? theme).palette.text.primary,
    backgroundColor: 'var(--caixa)',
    boxShadow: `0 0 0 1px ${(theme.vars ?? theme).palette.divider}, 0 18px 40px -8px rgb(0 0 0 / .55)`,
  },
  '& option': { minHeight: 36, padding: '0 10px', borderRadius: 7, fontWeight: 500, justifyContent: 'space-between' },
  '& option:hover, & option:focus-visible': { outline: 0, backgroundColor: (theme.vars ?? theme).palette.divider },
  '& option::checkmark': { order: 1, color: 'var(--marca)' },
  '& hr': { margin: '4px 0', border: 0, borderTop: `1px solid ${(theme.vars ?? theme).palette.divider}` },
}));

const DESLIGAR = 'desligar';

/** Só o Claude precisa saber a língua. Com o ChatGPT, a mesma caixa diz que é automática. */
function LinguaDaFala({ t }: { t: AppUI }) {
  const claude = t.ia === 'claude';
  return (
    <Box component="label" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, fontSize: 13, color: 'text.secondary', whiteSpace: 'nowrap' }}>
      {tr('Língua da fala')}
      <Caixa name="lingua-da-fala" disabled={!!t.tarefa} value={claude ? t.linguaFalada : 'automatica'} onChange={({ target: { value } }) => void (value === DESLIGAR ? t.aceitarVoz(false) : t.mudarFala(value as Fala))}>
        {claude ? FALAS.map((f) => <option key={f} value={f}>{nomeDaFala(f)}</option>) : <option value="automatica">{tr('Automática')}</option>}
        <hr />
        <option value={DESLIGAR}>{tr('Desligar o ditado')}</option>
      </Caixa>
    </Box>
  );
}

/** Clicar começa a ouvir, clicar de novo para e fixa o texto. */
export function BotaoVoz({ t }: { t: AppUI }) {
  const { voz } = t;
  if (!voz) {
    return (
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, minWidth: 0 }}>
        <Button startIcon={<Microfone />} disabled={!!t.tarefa} onClick={t.falar}>{tr('Falar')}</Button>
        {t.aceitaVoz && (
          <>
            <Situacao t={t} />
            <LinguaDaFala t={t} />
          </>
        )}
      </Box>
    );
  }
  const ouvindo = voz.fase === 'ouvindo';
  const texto = voz.fase === 'ligando' ? tr('Ligando o microfone. Espere para falar') : ouvindo ? tr('Ouvindo pelo ditado do {ia}', { ia: IAS[voz.ia] }) : tr('Fechando o texto');
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
      {ouvindo && <Button autoFocus startIcon={<Quadrado />} onClick={t.pararDeFalar}>{tr('Parar')}</Button>}
      <Button variant="text" onClick={t.cancelarVoz}>{tr('Cancelar')}</Button>
      {/* O Claude ouve fora da tela, então não há volume para mostrar. */}
      {ouvindo && voz.ia === 'chatgpt' && (
        <Box aria-hidden="true" sx={{ width: 64, height: 6, borderRadius: 1, bgcolor: 'divider', overflow: 'hidden' }}>
          <Box sx={{ width: 1, height: 1, bgcolor: 'success.main', transformOrigin: 'left', transition: 'transform 100ms linear' }} style={{ transform: `scaleX(${t.nivel})` }} />
        </Box>
      )}
      {voz.fase !== 'ligando' && <Tempo inicio={voz.inicio} />}
      <Typography role="status" noWrap sx={{ fontSize: 13, color: 'text.secondary', maxWidth: 260 }} title={texto}>{texto}</Typography>
    </Box>
  );
}

const Lista = styled('select')(({ theme }) => ({
  width: '100%',
  minHeight: 44,
  marginTop: 6,
  padding: '0 12px',
  font: 'inherit',
  color: 'inherit',
  background: (theme.vars ?? theme).palette.background.default,
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
}));

/** Na primeira vez, pede o sim antes de ligar qualquer coisa. */
export function JanelaVoz({ t }: { t: AppUI }) {
  const ia = { ia: IAS[t.ia] };
  const fechar = () => t.setDialogo(null);
  return (
    <Janela
      titulo={tr('Ditado do {ia}', ia)}
      aoFechar={fechar}
      acoes={
        <>
          <Button variant="text" onClick={fechar}>{tr('Agora não')}</Button>
          <Button onClick={() => { fechar(); void t.aceitarVoz(true); }}>{tr('Usar o ditado do {ia}', ia)}</Button>
        </>
      }
    >
      <Typography>
        {t.ia === 'claude'
          ? tr('As palavras aparecem enquanto você fala. O áudio vai para a Anthropic, pela sua conta do Claude, e precisa de internet. Para responder na hora, o app mantém um Claude Code aberto em segundo plano, em uma pasta própria que fica marcada como confiável.')
          : tr('As palavras aparecem enquanto você fala. O áudio vai para a OpenAI, pela sua conta do ChatGPT, e precisa de internet. O app usa o canal de conversa por voz do Codex, que é experimental e pode mudar. A resposta falada do ChatGPT é descartada, e nada do que você diz vira tarefa.')}
      </Typography>
      <Typography sx={{ mt: 1 }}>{tr('Se você trocar de IA na lateral, o ditado troca junto, e o áudio passa a ir para a empresa da IA escolhida.')}</Typography>
      {t.ia === 'claude' ? (
        <Box component="label" sx={{ display: 'block', mt: 2, fontWeight: 600 }}>
          {tr('Língua que você vai falar')}
          <Lista name="fala" value={t.linguaFalada} onChange={(e) => void t.mudarFala(e.target.value as Fala)}>
            {FALAS.map((f) => <option key={f} value={f}>{nomeDaFala(f)}</option>)}
          </Lista>
        </Box>
      ) : <Typography sx={{ mt: 2 }}>{tr('Não precisa escolher a língua: o ChatGPT reconhece a que você falar.')}</Typography>}
    </Janela>
  );
}
