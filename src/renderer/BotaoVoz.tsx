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

/** Quem vai ouvir no próximo clique, em que língua, e o motivo quando não dá. */
function Situacao({ t: { ia, ditado, linguaFalada } }: { t: AppUI }) {
  const nome = { ia: IAS[ia] };
  const pronto = ditado.fase === 'pronto';
  const texto = ditado.fase === 'falhou'
    ? `${tr('Ditado do {ia} indisponível.', nome)} ${ditado.motivo ?? ''}`
    : pronto ? tr('Ditado do {ia} pronto', nome) : tr('Ligando o ditado do {ia}', nome);
  return (
    <Typography role="status" component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1, fontSize: 13, color: 'text.secondary' }}>
      <Box component="span" aria-hidden="true" sx={{ flexShrink: 0, width: 8, height: 8, borderRadius: '50%', border: 1, borderColor: pronto ? 'success.main' : 'text.secondary', bgcolor: pronto ? 'success.main' : 'transparent' }} />
      {ia === 'claude' && ditado.fase !== 'falhou' ? `${texto} (${nomeDaFala(linguaFalada)})` : texto}
    </Typography>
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
            <Button variant="text" size="small" aria-label={tr('Opções do ditado')} disabled={!!t.tarefa} onClick={() => t.setDialogo({ tipo: 'voz' })}>{tr('Trocar')}</Button>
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

/** Na primeira vez, pede o sim antes de ligar qualquer coisa. Depois, é onde se troca a língua ou se desliga. */
export function JanelaVoz({ t }: { t: AppUI }) {
  const ia = { ia: IAS[t.ia] };
  const fechar = () => t.setDialogo(null);
  const responder = (sim: boolean) => {
    fechar();
    void t.aceitarVoz(sim);
  };
  return (
    <Janela
      titulo={tr('Ditado do {ia}', ia)}
      aoFechar={fechar}
      acoes={t.aceitaVoz
        ? <><Button variant="text" onClick={() => responder(false)}>{tr('Desligar o ditado')}</Button><Button onClick={fechar}>{tr('Fechar')}</Button></>
        : <><Button variant="text" onClick={fechar}>{tr('Agora não')}</Button><Button onClick={() => responder(true)}>{tr('Usar o ditado do {ia}', ia)}</Button></>}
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
