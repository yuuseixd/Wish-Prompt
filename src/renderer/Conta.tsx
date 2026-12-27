import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { tr } from '../shared/lingua';
import { descreverConta, IAS } from '../shared/tipos';
import { Janela } from './Janela';
import { Abertura, BotaoPrincipal, cartao, Erro } from './pecas';
import type { AppUI } from './usarApp';

function Opcao(p: { titulo: string; texto: string; acao: string; principal?: boolean; aoEscolher: () => void }) {
  const Botao = p.principal ? BotaoPrincipal : Button;
  return (
    <Box sx={{ ...cartao, p: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ flex: '1 1 220px' }}>
        <Typography sx={{ fontWeight: 600 }}>{p.titulo}</Typography>
        <Typography color="textSecondary">{p.texto}</Typography>
      </Box>
      <Botao onClick={p.aoEscolher}>{p.acao}</Botao>
    </Box>
  );
}

function Opcoes({ t }: { t: AppUI }) {
  if (t.entrando) {
    return (
      <Box sx={{ display: 'grid', gap: 1.5, justifyItems: 'start' }}>
        <Typography role="status">{tr('Termine o login no navegador. O app percebe sozinho quando você entrar.')}</Typography>
        <LinearProgress color="inherit" aria-label={tr('Esperando o login')} sx={{ width: '100%', borderRadius: 1, color: 'text.secondary' }} />
        <Button onClick={t.cancelarLogin}>{tr('Cancelar login')}</Button>
      </Box>
    );
  }
  if (t.ia === 'chatgpt') {
    return (
      <>
        <Opcao principal titulo={tr('Plano do ChatGPT')} texto={tr('Usa o limite do Codex no seu plano.')} acao={tr('Entrar com ChatGPT')} aoEscolher={() => void t.entrar('assinatura')} />
        <Typography color="textSecondary">
          {tr('O login acontece no site da OpenAI, e o Codex guarda a credencial no cofre do Windows. O app não vê a sua senha: só pergunta se você entrou. Os pedidos e os trechos lidos dos projetos vão para a OpenAI pela sua conta.')}
        </Typography>
      </>
    );
  }
  return (
    <>
      <Opcao principal titulo={tr('Assinatura do Claude')} texto={tr('Usa o limite do seu plano.')} acao={tr('Entrar com Claude')} aoEscolher={() => void t.entrar('assinatura')} />
      {t.bloqueio?.tipo === 'chave_api' ? (
        <Opcao titulo={tr('Continuar como está')} texto={tr('Cada análise e tradução é cobrada à parte.')} acao={tr('Aceitar cobrança por uso')} aoEscolher={() => void t.aceitarUso()} />
      ) : (
        <Opcao titulo={tr('Anthropic Console')} texto={tr('Cobrança por uso, para quem usa a API.')} acao={tr('Entrar pela Console')} aoEscolher={() => void t.entrar('uso')} />
      )}
      <Typography color="textSecondary">
        {tr('O login acontece no site da Anthropic, e quem guarda a credencial é o Claude Code. O app não vê a sua senha: só pergunta se você entrou e qual é o plano. Os pedidos e os trechos lidos dos projetos vão para a Anthropic pela sua conta.')}
      </Typography>
    </>
  );
}

/** Primeira tela de quem ainda não entrou. */
export function Entrada({ t }: { t: AppUI }) {
  const semInstalar = t.bloqueio?.tipo === 'nao_instalado';
  const comChave = t.bloqueio?.tipo === 'chave_api';
  const outra = t.ia === 'claude' ? 'chatgpt' : 'claude';
  return (
    <Abertura titulo={semInstalar ? tr('Falta instalar o {programa}', { programa: t.ia === 'claude' ? 'Claude Code' : 'Codex' }) : comChave ? t.bloqueio!.titulo : tr('Entre com a sua conta do {ia}', { ia: IAS[t.ia] })}>
      {comChave && <Typography>{t.bloqueio!.mensagem}</Typography>}
      {!semInstalar && t.erro?.tipo !== t.bloqueio?.tipo && <Erro t={t} />}
      {semInstalar ? <Erro t={t} fixo={t.bloqueio!} /> : <Opcoes t={t} />}
      {!t.entrando && <Button variant="text" sx={{ justifySelf: 'start' }} onClick={() => void t.mudarIa(outra)}>{tr('Usar o {ia}', { ia: IAS[outra] })}</Button>}
    </Abertura>
  );
}

export function JanelaConta({ t }: { t: AppUI }) {
  const [passo, setPasso] = useState<'inicio' | 'trocar' | 'sair'>('inicio');
  const fechar = () => {
    if (t.entrando) t.cancelarLogin();
    t.setDialogo(null);
  };
  const { conta } = t;
  const ia = IAS[t.ia];
  const chatgpt = t.ia === 'chatgpt';
  if (passo === 'sair') {
    return (
      <Janela
        titulo={tr('Sair da conta do {ia}?', { ia })}
        aoFechar={fechar}
        acoes={<><Button variant="text" onClick={() => void t.sair()}>{tr('Sair da conta')}</Button><Button onClick={() => setPasso('inicio')}>{tr('Continuar conectado')}</Button></>}
      >
        <Typography>{chatgpt ? tr('Vale só para este app. O Codex do terminal e do editor de código continua conectado.') : tr('O login é o do Claude Code e vale para o computador todo. No terminal e no editor de código, ele também vai pedir para entrar de novo.')}</Typography>
      </Janela>
    );
  }
  if (conta && passo === 'inicio' && !t.entrando) {
    return (
      <Janela
        titulo={tr('Conta do {ia}', { ia })}
        aoFechar={fechar}
        acoes={
          <>
            <Box sx={{ mr: 'auto', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              <Button onClick={() => setPasso('trocar')}>{tr('Trocar de conta')}</Button>
              <Button variant="text" onClick={() => setPasso('sair')}>{tr('Sair da conta')}</Button>
            </Box>
            <Button variant="text" onClick={fechar}>{tr('Fechar')}</Button>
          </>
        }
      >
        <Typography>{tr('Conectado com {conta}.', { conta: descreverConta(conta) })}</Typography>
        <Typography color="textSecondary" sx={{ mt: 1 }}>
          {conta.cobranca === 'uso' ? tr('Cada análise e tradução é cobrada à parte pelo provedor.') : tr('Cada análise e tradução usa o limite do seu plano.')} {tr('O app não guarda a sua senha nem credenciais.')}
        </Typography>
        {!chatgpt && conta.cobranca === 'assinatura' && (
          <Box sx={{ mt: 2, display: 'grid', gap: 1, justifyItems: 'start' }}>
            {/* O Claude Code só relê o plano no login, então uma mudança de plano não aparece sozinha. */}
            <Typography color="textSecondary">{tr('Mudou de plano? O Claude Code guarda o que valia no último login. Entre de novo com a mesma conta para atualizar.')}</Typography>
            <Button onClick={() => void t.entrar('assinatura')}>{tr('Atualizar plano')}</Button>
          </Box>
        )}
      </Janela>
    );
  }
  return (
    <Janela titulo={t.entrando ? tr('Entrar no {ia}', { ia }) : conta ? tr('Trocar de conta') : (t.bloqueio?.titulo ?? tr('Entre com a sua conta do {ia}', { ia }))} aoFechar={fechar} acoes={<Button variant="text" onClick={fechar}>{tr('Fechar')}</Button>}>
      <Box sx={{ display: 'grid', gap: 2 }}>
        {conta && !t.entrando && !chatgpt && <Typography>{tr('A troca vale para o computador todo, inclusive para o Claude Code no terminal e no editor de código.')}</Typography>}
        {!conta && t.bloqueio && t.bloqueio.tipo !== 'nao_instalado' && <Typography>{t.bloqueio.mensagem}</Typography>}
        {t.erro?.tipo === 'login' && <Erro t={t} />}
        {t.bloqueio?.tipo === 'nao_instalado' ? <Erro t={t} fixo={t.bloqueio} /> : <Opcoes t={t} />}
      </Box>
    </Janela>
  );
}
