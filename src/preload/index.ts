import { contextBridge, ipcRenderer } from 'electron';
import type { Api, Avisos, EventoDitado } from '../shared/tipos';

const api: Api & Avisos = {
  ia: () => ipcRenderer.invoke('ia'),
  mudarIa: (ia) => ipcRenderer.invoke('mudarIa', ia),
  situacaoDaConta: (ia) => ipcRenderer.invoke('situacaoDaConta', ia),
  verificar: () => ipcRenderer.invoke('verificar'),
  entrar: (cobranca) => ipcRenderer.invoke('entrar', cobranca),
  cancelarLogin: () => ipcRenderer.invoke('cancelarLogin'),
  sair: () => ipcRenderer.invoke('sair'),
  aceitarUso: () => ipcRenderer.invoke('aceitarUso'),
  ultimoProjeto: () => ipcRenderer.invoke('ultimoProjeto'),
  escolherPasta: () => ipcRenderer.invoke('escolherPasta'),
  abrirProjeto: (caminho) => ipcRenderer.invoke('abrirProjeto', caminho),
  analisar: (pasta, confirmouAmpla) => ipcRenderer.invoke('analisar', pasta, confirmouAmpla),
  resolverConflito: (pasta, usarNova) => ipcRenderer.invoke('resolverConflito', pasta, usarNova),
  salvarContexto: (pasta, texto, original) => ipcRenderer.invoke('salvarContexto', pasta, texto, original),
  ignorarNoGit: (pasta) => ipcRenderer.invoke('ignorarNoGit', pasta),
  escreverPedido: (pasta, pedido) => ipcRenderer.invoke('escreverPedido', pasta, pedido),
  escolherTipos: (pasta, tipos) => ipcRenderer.invoke('escolherTipos', pasta, tipos),
  interpretar: (pasta) => ipcRenderer.invoke('interpretar', pasta),
  responder: (pasta, respostas) => ipcRenderer.invoke('responder', pasta, respostas),
  gerar: (pasta) => ipcRenderer.invoke('gerar', pasta),
  editarPrompt: (pasta, texto) => ipcRenderer.invoke('editarPrompt', pasta, texto),
  mudarPedido: (pasta, manterTexto) => ipcRenderer.invoke('mudarPedido', pasta, manterTexto),
  historico: (pasta) => ipcRenderer.invoke('historico', pasta),
  reabrirPedido: (pasta, id) => ipcRenderer.invoke('reabrirPedido', pasta, id),
  excluirPedido: (pasta, id) => ipcRenderer.invoke('excluirPedido', pasta, id),
  recentes: () => ipcRenderer.invoke('recentes'),
  esquecerProjeto: (pasta) => ipcRenderer.invoke('esquecerProjeto', pasta),
  conferirAnalise: (pasta) => ipcRenderer.invoke('conferirAnalise', pasta),
  compartilhar: (pasta) => ipcRenderer.invoke('compartilhar', pasta),
  cancelar: () => ipcRenderer.invoke('cancelar'),
  copiar: (texto) => ipcRenderer.invoke('copiar', texto),
  imagens: (pasta) => ipcRenderer.invoke('imagens', pasta),
  copiarImagens: (pasta, numeros) => ipcRenderer.invoke('copiarImagens', pasta, numeros),
  arrastarImagens: (pasta, numeros) => ipcRenderer.invoke('arrastarImagens', pasta, numeros),
  abrirImagens: (pasta, numeros) => ipcRenderer.invoke('abrirImagens', pasta, numeros),
  apoiar: () => ipcRenderer.invoke('apoiar'),
  mudarTema: (tema) => ipcRenderer.invoke('mudarTema', tema),
  lingua: () => ipcRenderer.invoke('lingua'),
  idioma: () => ipcRenderer.invoke('idioma'),
  mudarIdioma: (idioma) => ipcRenderer.invoke('mudarIdioma', idioma),
  estadoVoz: () => ipcRenderer.invoke('estadoVoz'),
  aceitarVoz: (sim) => ipcRenderer.invoke('aceitarVoz', sim),
  mudarFala: (fala) => ipcRenderer.invoke('mudarFala', fala),
  comecarDitado: (ia, oferta) => ipcRenderer.invoke('comecarDitado', ia, oferta),
  pararDitado: () => ipcRenderer.invoke('pararDitado'),
  cancelarDitado: () => ipcRenderer.invoke('cancelarDitado'),
  ouvirDitado(avisar) {
    const receber = (_: unknown, evento: EventoDitado) => avisar(evento);
    ipcRenderer.on('ditado', receber);
    return () => void ipcRenderer.removeListener('ditado', receber);
  },
  atualizacao: () => ipcRenderer.invoke('atualizacao'),
  baixarAtualizacao: () => ipcRenderer.invoke('baixarAtualizacao'),
  atualizar: () => ipcRenderer.invoke('atualizar'),
  ouvirDownload(avisar) {
    const receber = (_: unknown, porcento: number) => avisar(porcento);
    ipcRenderer.on('baixando', receber);
    return () => void ipcRenderer.removeListener('baixando', receber);
  },
};

contextBridge.exposeInMainWorld('wishPrompt', api);
