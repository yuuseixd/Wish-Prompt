import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button, { type ButtonProps } from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { tr, type Texto } from '../shared/lingua';
import { juntarFala, SEM_PROJETO, type ErroApp } from '../shared/tipos';
import { fontes } from './temas';
import { ERROS_DE_AMBIENTE, type AppUI } from './usarApp';
import { Titulo } from './visual';

/** Campo de texto que cresce com o conteúdo. */
export const Campo = styled('textarea')(({ theme }) => ({
  display: 'block',
  width: '100%',
  fieldSizing: 'content',
  resize: 'none',
  border: 0,
  padding: 16,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  fontSize: 15,
  lineHeight: 1.6,
  '&::placeholder': { color: (theme.vars ?? theme).palette.text.secondary, opacity: 1 },
  '&:focus-visible': { outlineOffset: -2, borderRadius: theme.shape.borderRadius },
}));

const CampoCaminho = styled('input')(({ theme }) => ({
  width: '100%',
  minHeight: 44,
  padding: '0 12px',
  font: 'inherit',
  color: 'inherit',
  background: (theme.vars ?? theme).palette.background.default,
  border: `1px solid ${(theme.vars ?? theme).palette.text.secondary}`,
  borderRadius: theme.shape.borderRadius,
  '&::placeholder': { color: (theme.vars ?? theme).palette.text.secondary, opacity: 1 },
}));

export function Tempo({ inicio }: { inicio: number }) {
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((agora - inicio) / 1000));
  return <Typography aria-label={tr('Tempo decorrido')} sx={{ fontVariantNumeric: 'tabular-nums' }}>{`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`}</Typography>;
}

export function CampoPedido({ t, sx }: { t: AppUI; sx?: object }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const pasta = t.projeto?.pasta;
  // Depois de uma fala, o cursor vai para o fim do texto que entrou.
  useEffect(() => {
    const campo = ref.current;
    campo?.focus();
    if (t.falas) campo?.setSelectionRange(campo.value.length, campo.value.length);
  }, [pasta, t.falas]);
  const pedido = t.rascunho?.pedido ?? '';
  // Acompanha as palavras que vão entrando.
  useEffect(() => {
    if (t.vivo) ref.current?.scrollTo(0, ref.current.scrollHeight);
  }, [t.vivo]);
  return (
    <Campo
      ref={ref}
      aria-label={tr('Seu pedido')}
      placeholder={t.livre ? tr('Escreva do jeito que vier à cabeça. Ex.: um site para a minha padaria, com cardápio e pedidos') : tr('Escreva do jeito que vier à cabeça. Ex.: o botão de salvar às vezes salva duas vezes')}
      value={t.vivo ? juntarFala(pedido, t.vivo) : pedido}
      readOnly={!!t.tarefa || !!t.voz}
      onChange={(e) => t.escreverPedido(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          t.traduzir();
        }
      }}
      sx={sx}
    />
  );
}

export function BotaoCopiar({ t, texto, lembrete = '', grande }: { t: AppUI; texto: string; lembrete?: string; grande?: boolean }) {
  const [copiado, setCopiado] = useState(false);
  useEffect(() => setCopiado(false), [texto]);
  return (
    <Button
      variant="contained"
      color="primary"
      sx={grande ? { minWidth: 200, minHeight: 48, fontSize: 16 } : { minWidth: 104 }}
      onClick={async () => {
        const ok = await t.copiar(texto);
        setCopiado(ok);
        t.setAviso(ok ? `${tr('Prompt copiado.')} ${lembrete}`.trim() : tr('Não foi possível copiar. Selecione o texto e use Ctrl+C.'));
      }}
    >
      {copiado ? tr('Copiado') : tr('Copiar')}
    </Button>
  );
}

const ESPERA: Record<'analisando' | 'interpretando' | 'gerando', Texto> = {
  analisando: 'Lendo o projeto para conhecer a estrutura e as regras',
  interpretando: 'Lendo o seu pedido para levantar o que falta decidir',
  gerando: 'Escrevendo o prompt com as suas respostas',
};

export function Espera({ t }: { t: AppUI }) {
  if (!t.tarefa) return null;
  return (
    <Box sx={{ p: 2 }}>
      <Typography role="status" sx={{ fontSize: 17, fontWeight: 600 }}>{tr(ESPERA[t.tarefa.tipo])}</Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, my: 1.5 }}>
        <LinearProgress color="primary" aria-label={tr('Em andamento')} sx={{ flex: 1, height: 6, borderRadius: 1, bgcolor: 'var(--realce)' }} />
        <Tempo inicio={t.tarefa.inicio} />
      </Box>
      <Button onClick={t.cancelar}>{tr('Cancelar')}</Button>
    </Box>
  );
}

/** `fixo`: um aviso que continua na tela até o motivo acabar. */
export function Erro({ t, fixo }: { t: AppUI; fixo?: ErroApp }) {
  const erro = fixo ?? t.erro;
  if (!erro) return null;
  return (
    <Alert
      severity={erro.tipo === 'cancelado' || erro.tipo === 'sem_fala' ? 'info' : 'error'}
      variant="outlined"
      onClose={fixo ? undefined : t.fecharErro}
      slotProps={{ closeButton: { 'aria-label': tr('Fechar aviso') } }}
      sx={{ color: 'text.primary', bgcolor: 'background.paper', overflowWrap: 'anywhere', '& .MuiAlert-message': { flex: 1 }, '& .MuiAlert-action button': { width: 36, height: 36 } }}
    >
      <AlertTitle sx={{ fontWeight: 600 }}>{erro.titulo}</AlertTitle>
      {erro.mensagem}
      {erro.comando && (
        <Box component="code" sx={{ display: 'block', my: 1.5, p: 1.25, fontFamily: fontes.codigo, bgcolor: 'background.default', borderRadius: 1 }}>
          {erro.comando}
        </Box>
      )}
      {(erro.comando || ERROS_DE_AMBIENTE.includes(erro.tipo)) && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: erro.comando ? 0 : 1.5 }}>
          {['sem_login', 'chave_api'].includes(erro.tipo) && <Button onClick={() => t.setDialogo({ tipo: 'conta' })}>{erro.tipo === 'sem_login' ? tr('Entrar na conta') : tr('Escolher como continuar')}</Button>}
          <Button onClick={() => void t.verificar()}>{tr('Verificar de novo')}</Button>
          {erro.comando && (
            <Button variant="text" onClick={async () => { if (await t.copiar(erro.comando!)) t.setAviso(tr('Comando copiado.')); }}>
              {tr('Copiar comando')}
            </Button>
          )}
        </Box>
      )}
    </Alert>
  );
}

/** Telas de entrada: título grande e uma coluna. */
export function Abertura({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <Box sx={{ width: '100%', maxWidth: 680, m: 'auto', px: 3, pt: 9, pb: 4, display: 'grid', gap: 2 }}>
      <Titulo h1 tamanho={38}>{titulo}</Titulo>
      {children}
    </Box>
  );
}

export function PrimeiroAcesso({ t }: { t: AppUI }) {
  const [caminho, setCaminho] = useState('');
  return (
    <Abertura titulo={tr('Qual projeto vamos usar?')}>
      <Typography color="textSecondary">
        {tr('Na primeira vez, o app lê o projeto e guarda um resumo na pasta .wish-prompt. Nas próximas, ele já conhece o projeto.')}
      </Typography>
      <Typography color="textSecondary">{tr('Sem projeto? "Just Prompt" trabalha só com o que você escrever ou falar.')}</Typography>
      <Box component="form" onSubmit={(e) => { e.preventDefault(); void t.abrir(caminho); }} sx={{ display: 'grid', gap: 2 }}>
      <CampoCaminho aria-label={tr('Pasta do projeto')} placeholder={tr('Cole a pasta do projeto')} autoFocus value={caminho} onChange={(e) => setCaminho(e.target.value)} />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button sx={{ fontSize: 16 }} onClick={() => void t.abrir(SEM_PROJETO)}>Just Prompt</Button>
        <BotaoPrincipal type="submit">{tr('Abrir projeto')}</BotaoPrincipal>
        <Button sx={{ fontSize: 16 }} onClick={() => void t.escolherPasta()}>{tr('Escolher pasta')}</Button>
        {t.projeto && <Button variant="text" onClick={t.voltar}>{tr('Voltar para {nome}', { nome: t.projeto.nome })}</Button>}
      </Box>
      </Box>
      <Erro t={t} />
    </Abertura>
  );
}

export const cartao = { border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' };

/** O próximo passo da tela. Só um por vez. */
export function BotaoPrincipal(p: ButtonProps) {
  return <Button variant="contained" color="primary" {...p} sx={{ minHeight: 46, px: 3, fontSize: 16, ...p.sx }} />;
}

const preferencia = window.matchMedia('(prefers-color-scheme: dark)');
const ouvirTema = (avisar: () => void) => {
  preferencia.addEventListener('change', avisar);
  return () => preferencia.removeEventListener('change', avisar);
};

export function BotaoTema(p: ButtonProps) {
  const escuro = useSyncExternalStore(ouvirTema, () => preferencia.matches);
  const desenho = escuro
    ? 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1'
    : 'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z';
  return (
    <Button
      {...p}
      startIcon={<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={desenho} /></svg>}
      onClick={() => void window.wishPrompt.mudarTema(escuro ? 'light' : 'dark')}
    >
      {escuro ? tr('Tema claro') : tr('Tema escuro')}
    </Button>
  );
}

export function SemContexto({ t }: { t: AppUI }) {
  if (!t.projeto || t.conhecido || t.tarefa) return null;
  const { projeto } = t;
  return (
    <Box sx={{ p: 2 }}>
      <Typography sx={{ mb: 1.5 }}>{tr('O app ainda não conhece este projeto. A análise vem antes da primeira tradução.')}</Typography>
      <Button onClick={() => void t.analisar(projeto)}>{tr('Analisar projeto')}</Button>
    </Box>
  );
}
