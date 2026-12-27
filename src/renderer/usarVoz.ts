import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../shared/lingua';
import type { ErroApp, EstadoDitado, Fala, Ia, Resposta } from '../shared/tipos';
import { abrirMicrofone, ligar, type Ligacao, type Microfone } from './microfone';

const api = window.wishPrompt;

export interface EstadoVoz {
  ia: Ia;
  fase: 'ligando' | 'ouvindo' | 'fechando';
  inicio: number;
}

const erroMicrofone = (e: unknown): ErroApp => {
  const nome = (e as DOMException | null)?.name;
  const mensagem = nome === 'NotFoundError'
    ? tr('Conecte um microfone e tente de novo.')
    : nome === 'NotAllowedError'
      ? tr('O Windows bloqueou o acesso. Em Configurações > Privacidade e segurança > Microfone, permita o acesso para aplicativos da área de trabalho.')
      : tr('Outro programa pode estar usando o microfone. Feche-o ou escolha outro microfone nas configurações de som do Windows.');
  return { tipo: 'microfone', titulo: nome === 'NotFoundError' ? tr('Nenhum microfone encontrado') : tr('Não foi possível usar o microfone'), mensagem };
};

export function usarVoz(o: { ia: Ia; chave: string; aoTexto: (texto: string) => void; aoErro: (erro: ErroApp | null) => void; aoAviso: (texto: string) => void; perguntar: () => void }) {
  /** A pessoa já concordou em mandar o áudio para a IA escolhida. */
  const [aceita, setAceita] = useState(false);
  const [lingua, setLingua] = useState<Fala>('en');
  const [ditado, setDitado] = useState<EstadoDitado>({ fase: 'desligado', motivo: null });
  /** O que o ditado já entendeu desta fala. */
  const [vivo, setVivo] = useState('');
  const ultimoVivo = useRef('');
  const ditando = useRef(false);
  const [voz, setVoz] = useState<EstadoVoz | null>(null);
  /** De 0 a 1. Mostra que o microfone certo está captando. */
  const [nivel, setNivel] = useState(0);
  /** Microfone e chamada do ditado do ChatGPT. O do Claude ouve fora da tela. */
  const ligacao = useRef<{ mic: Microfone; chamada?: Ligacao } | null>(null);
  const vez = useRef(0);
  const atual = useRef(o);
  atual.current = o;

  const soltarLigacao = () => {
    ligacao.current?.chamada?.desligar();
    ligacao.current?.mic.soltar();
    ligacao.current = null;
  };

  const descartar = useCallback(() => {
    vez.current++;
    soltarLigacao();
    ditando.current = false;
    void api.cancelarDitado();
    setVivo('');
    setVoz(null);
  }, []);

  const parar = useCallback(async (motivo: string | null) => {
    if (!ditando.current) return;
    ditando.current = false;
    const minha = vez.current;
    ligacao.current?.mic.calar();
    setVoz((v) => v && { ...v, fase: 'fechando', inicio: Date.now() });
    const r = await api.pararDitado();
    if (minha !== vez.current) return;
    vez.current++;
    soltarLigacao();
    setVivo('');
    setVoz(null);
    // Se o programa do ditado fechou no meio, vale o que já estava na tela.
    const texto = r.ok ? r.dados : r.erro.tipo === 'sem_fala' ? '' : ultimoVivo.current;
    if (!texto) return atual.current.aoErro(r.ok || !motivo ? (r.ok ? null : r.erro) : { ...r.erro, mensagem: motivo });
    atual.current.aoTexto(texto);
    if (motivo) atual.current.aoAviso(motivo);
  }, []);

  useEffect(() => {
    void api.estadoVoz().then((r) => {
      if (!r.ok) return;
      setAceita(r.dados.aceita);
      setLingua(r.dados.fala);
      setDitado(r.dados.ditado);
    });
    return api.ouvirDitado((e) => {
      if (e.tipo === 'estado') setDitado(e.estado);
      else if (e.tipo === 'parou') void parar(e.motivo);
      else if (ditando.current) setVivo((ultimoVivo.current = e.texto));
    });
  }, [parar]);

  // Trocar de projeto, de pedido ou de tela não pode deixar o microfone aberto.
  useEffect(() => descartar, [o.chave, descartar]);

  /** Liga o microfone e a chamada. Lança só quando o problema é o microfone. */
  const ligarChatgpt = async (minha: number): Promise<Resposta<string | null>> => {
    const mic = await abrirMicrofone(setNivel);
    // A permissão pode ter demorado: confere se ainda é o mesmo pedido.
    if (minha !== vez.current) {
      mic.soltar();
      return { ok: true, dados: null };
    }
    ligacao.current = { mic };
    const caiu: Resposta<null> = { ok: false, erro: { tipo: 'ditado', titulo: tr('O ditado do ChatGPT falhou'), mensagem: tr('A conexão com o serviço de voz caiu.') } };
    let chamada: Ligacao;
    try {
      chamada = await ligar(mic, () => void parar(caiu.erro.mensagem));
    } catch {
      return caiu;
    }
    if (minha !== vez.current) {
      chamada.desligar();
      return caiu;
    }
    ligacao.current = { mic, chamada };
    const r = await api.comecarDitado('chatgpt', chamada.oferta);
    if (!r.ok || minha !== vez.current) return r;
    try {
      await chamada.conectar(r.dados ?? '');
      return r;
    } catch {
      if (minha === vez.current) void api.cancelarDitado();
      return caiu;
    }
  };

  const falar = async () => {
    if (voz) return;
    if (!aceita) return atual.current.perguntar();
    const minha = ++vez.current;
    const { ia } = atual.current;
    atual.current.aoErro(null);
    ultimoVivo.current = '';
    ditando.current = true;
    setVoz({ ia, fase: 'ligando', inicio: Date.now() });
    let falha: ErroApp | null = null;
    try {
      const r = await (ia === 'chatgpt' ? ligarChatgpt(minha) : api.comecarDitado(ia));
      if (!r.ok) falha = r.erro;
    } catch (e) {
      falha = erroMicrofone(e);
    }
    if (minha !== vez.current) return;
    if (!falha) return setVoz((v) => v && (v.fase === 'ligando' ? { ...v, fase: 'ouvindo', inicio: Date.now() } : v));
    ditando.current = false;
    soltarLigacao();
    setVoz(null);
    atual.current.aoErro(falha);
  };

  return {
    voz, nivel, vivo, aceitaVoz: aceita, linguaFalada: lingua, ditado,
    async aceitarVoz(sim: boolean) {
      const r = await api.aceitarVoz(sim);
      if (r.ok) setAceita(sim);
      else atual.current.aoErro(r.erro);
    },
    async mudarFala(nova: Fala) {
      const r = await api.mudarFala(nova);
      if (r.ok) setLingua(nova);
      else atual.current.aoErro(r.erro);
    },
    falar: () => void falar(),
    pararDeFalar: () => void parar(null),
    cancelarVoz: descartar,
  };
}
