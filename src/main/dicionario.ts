import { createHash } from 'node:crypto';
import fs from 'node:fs';
import ingles from '../../resources/dicionario.en.md?raw';
import portugues from '../../resources/dicionario.md?raw';
import { tr, type Lingua } from '../shared/lingua';
import type { Dicionario } from '../shared/tipos';
import { gravarAtomico } from './arquivo';
import { Falha } from './erros';

/**
 * Todos os originais já entregues. Um arquivo igual a um deles nunca foi editado e recebe a versão nova.
 * Ao mudar um dicionário em resources, acrescente o código dele aqui sem tirar os antigos (o teste avisa).
 */
const ENTREGUES = new Set([
  '4f09df3ff6d9e3dd056b095c5126dd9a6d17719f0cbedbb37202b16d0b791f41',
  'ac603bf25c80958333416102bcb9cca73e48e3aa6cfd6fe7f76f9dc455593f34',
  'e73a3f900ce1c0c830eecf457c203ea0f7c140d3dc8efc2f30320c9cc892e2f4',
  '651f513730f0e50581f09d388a592868f1c81dbb2c0b661dec6a64f174d1ebd1',
]);

const limpo = (texto: string) => texto.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');

export const jaEntregue = (texto: string) => ENTREGUES.has(createHash('sha256').update(limpo(texto)).digest('hex'));

/** Copia o original na primeira abertura e o atualiza enquanto a pessoa não editar. Depois vale o que estiver no arquivo. */
export function lerDicionario(arquivo: string, qual: Lingua): Dicionario {
  const original = limpo(qual === 'en' ? ingles : portugues);
  const atual = fs.existsSync(arquivo) ? limpo(fs.readFileSync(arquivo, 'utf8')) : null;
  if (atual !== null && (atual === original || !jaEntregue(atual))) return { texto: atual, original };
  gravarAtomico(arquivo, original);
  return { texto: original, original };
}

export function salvarDicionario(arquivo: string, texto: string): void {
  if (!texto.trim()) throw new Falha('outro', tr('O dicionário não pode ficar vazio. Use "Restaurar o original" se quiser recomeçar.'));
  gravarAtomico(arquivo, texto);
}
