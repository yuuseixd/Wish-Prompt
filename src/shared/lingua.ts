import { EN } from './en';

/** Língua da tela: sempre inglês no app. A língua em que o prompt sai é outra escolha: veja IDIOMAS em tipos.ts. */
export type Lingua = 'en' | 'pt-BR';
export const LINGUA_PADRAO: Lingua = 'en';

/** O texto em português é a chave. Sem tradução em en.ts, o projeto não compila. */
export type Texto = keyof typeof EN;
type Valores = Record<string, string | number>;

// Cada processo tem o seu: a tela pergunta ao principal ao abrir.
let atual: Lingua = LINGUA_PADRAO;
export const lingua = () => atual;
export const definirLingua = (nova: Lingua) => { atual = nova; };

export function trEm(qual: Lingua, texto: Texto, valores: Valores = {}): string {
  const modelo: string = qual === 'en' ? EN[texto] : texto;
  return modelo.replace(/\{(\w+)\}/g, (tudo, nome: string) => String(valores[nome] ?? tudo));
}
export const tr = (texto: Texto, valores?: Valores) => trEm(atual, texto, valores);

/** Em inglês o mês vai por extenso: 03/04 muda de sentido de um país para outro. */
export const dataCurta = (iso: string, qual = atual) => new Intl.DateTimeFormat(qual, { dateStyle: qual === 'en' ? 'medium' : 'short' }).format(new Date(iso));
/** Dia e mês, para lugares estreitos. O ano só aparece quando não é o atual. */
export const dataDia = (iso: string, qual = atual, hoje = new Date()) => {
  const data = new Date(iso);
  return data.getFullYear() === hoje.getFullYear() ? new Intl.DateTimeFormat(qual, { day: 'numeric', month: 'short' }).format(data) : dataCurta(iso, qual);
};
export const dataHora = (iso: string) => new Intl.DateTimeFormat(atual, { dateStyle: atual === 'en' ? 'medium' : 'short', timeStyle: 'short' }).format(new Date(iso));
