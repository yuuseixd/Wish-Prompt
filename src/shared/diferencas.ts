export interface LinhaDiferenca {
  tipo: 'igual' | 'sai' | 'entra';
  texto: string;
}

/** Diferença por linha, pela maior subsequência comum. */
export function diferencas(antes: string, depois: string): LinhaDiferenca[] {
  const a = antes.split('\n');
  const b = depois.split('\n');
  const n = b.length + 1;
  const tamanhos = new Uint32Array((a.length + 1) * n);
  const t = (i: number, j: number) => tamanhos[i * n + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      tamanhos[i * n + j] = a[i] === b[j] ? t(i + 1, j + 1) + 1 : Math.max(t(i + 1, j), t(i, j + 1));
    }
  }
  const saida: LinhaDiferenca[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      saida.push({ tipo: 'igual', texto: a[i++]! });
      j++;
    } else if (i < a.length && (j >= b.length || t(i + 1, j) >= t(i, j + 1))) saida.push({ tipo: 'sai', texto: a[i++]! });
    else saida.push({ tipo: 'entra', texto: b[j++]! });
  }
  return saida;
}
