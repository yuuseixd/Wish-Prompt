export interface Microphone {
  name: string;
  flow: MediaStream;
  context: AudioContext;
  origin: MediaStreamAudioSourceNode;
  /** Turns off the microphone and keeps the rest. */
  silence: () => void;
  release: () => void;
}

/** `onLevel` receives the volume, from 0 to 1. */
export async function openMicrophone(onLevel: (volume: number) => void): Promise<Microphone> {
  const flow = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext();
  const meter = context.createAnalyser();
  const origin = context.createMediaStreamSource(flow);
  origin.connect(meter);
  const wave = new Float32Array(meter.fftSize);
  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    onLevel(Math.min(1, Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length) * 6));
  }, 100);
  const silence = () => {
    clearInterval(timer);
    flow.getTracks().forEach((t) => t.stop());
    onLevel(0);
  };
  const release = () => {
    silence();
    void context.close().catch(() => undefined);
  };
  return { name: flow.getAudioTracks()[0]?.label ?? '', flow, context, origin, silence, release };
}

export interface PeerLink {
  offer: string;
  /** Resolves when the audio is already reaching the other side. */
  connectAccount: (answer: string) => Promise<void>;
  turnOff: () => void;
}

const waitFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Send-only WebRTC call: whatever comes back is never played. */
export async function turnOn(mic: Microphone, onDrop: () => void): Promise<PeerLink> {
  const pc = new RTCPeerConnection();
  // Goes through a node of its own: after the microphone is off, the call goes on in silence until the text finishes arriving.
  const output = mic.context.createMediaStreamDestination();
  mic.origin.connect(output);
  for (const strip of output.stream.getAudioTracks()) pc.addTrack(strip, output.stream);
  pc.createDataChannel('oai-events');
  await pc.setLocalDescription(await pc.createOffer());
  const gathered = new Promise<void>((r) => pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); }));
  await Promise.race([gathered, waitFor(500)]);
  return {
    offer: pc.localDescription!.sdp,
    async connectAccount(answer) {
      await pc.setRemoteDescription({ type: 'answer', sdp: answer });
      const didConnect = new Promise<void>((ok, failed) => {
        const inspect = () => {
          if (pc.connectionState === 'connected') ok();
          else if (pc.connectionState === 'failed') failed(new Error('connection'));
        };
        pc.addEventListener('connectionstatechange', inspect);
        inspect();
      });
      await Promise.race([didConnect, waitFor(10_000).then(() => Promise.reject(new Error('connection')))]);
      pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') onDrop(); });
    },
    turnOff: () => pc.close(),
  };
}
