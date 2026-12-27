export interface Microfone {
  nome: string;
  fluxo: MediaStream;
  contexto: AudioContext;
  origem: MediaStreamAudioSourceNode;
  /** Desliga o microfone e mantém o resto. */
  calar: () => void;
  soltar: () => void;
}

/** `aoNivel` recebe o volume, de 0 a 1. */
export async function abrirMicrofone(aoNivel: (nivel: number) => void): Promise<Microfone> {
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const contexto = new AudioContext();
  const medidor = contexto.createAnalyser();
  const origem = contexto.createMediaStreamSource(fluxo);
  origem.connect(medidor);
  const onda = new Float32Array(medidor.fftSize);
  const relogio = setInterval(() => {
    medidor.getFloatTimeDomainData(onda);
    aoNivel(Math.min(1, Math.sqrt(onda.reduce((s, v) => s + v * v, 0) / onda.length) * 6));
  }, 100);
  const calar = () => {
    clearInterval(relogio);
    fluxo.getTracks().forEach((t) => t.stop());
    aoNivel(0);
  };
  const soltar = () => {
    calar();
    void contexto.close().catch(() => undefined);
  };
  return { nome: fluxo.getAudioTracks()[0]?.label ?? '', fluxo, contexto, origem, calar, soltar };
}

export interface Ligacao {
  oferta: string;
  /** Termina quando o áudio já está chegando do outro lado. */
  conectar: (resposta: string) => Promise<void>;
  desligar: () => void;
}

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Chamada WebRTC que só envia: o que vier de volta nunca é tocado. */
export async function ligar(mic: Microfone, aoCair: () => void): Promise<Ligacao> {
  const pc = new RTCPeerConnection();
  // Passa por um nó próprio: depois de desligar o microfone, a chamada segue em silêncio até o texto terminar de chegar.
  const saida = mic.contexto.createMediaStreamDestination();
  mic.origem.connect(saida);
  for (const faixa of saida.stream.getAudioTracks()) pc.addTrack(faixa, saida.stream);
  pc.createDataChannel('oai-events');
  await pc.setLocalDescription(await pc.createOffer());
  const reunidos = new Promise<void>((r) => pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); }));
  await Promise.race([reunidos, esperar(500)]);
  return {
    oferta: pc.localDescription!.sdp,
    async conectar(resposta) {
      await pc.setRemoteDescription({ type: 'answer', sdp: resposta });
      const conectou = new Promise<void>((certo, errado) => {
        const ver = () => {
          if (pc.connectionState === 'connected') certo();
          else if (pc.connectionState === 'failed') errado(new Error('conexão'));
        };
        pc.addEventListener('connectionstatechange', ver);
        ver();
      });
      await Promise.race([conectou, esperar(10_000).then(() => Promise.reject(new Error('conexão')))]);
      pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') aoCair(); });
    },
    desligar: () => pc.close(),
  };
}
