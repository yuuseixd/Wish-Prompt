import fs from 'node:fs';

/** Grava em um temporário e troca. Uma queda no meio não corrompe o arquivo anterior. */
export function gravarAtomico(arquivo: string, texto: string): void {
  const temporario = `${arquivo}.tmp`;
  fs.rmSync(temporario, { force: true });
  fs.writeFileSync(temporario, texto, { encoding: 'utf8', flag: 'wx' });
  for (let tentativa = 1; ; tentativa++) {
    try {
      fs.renameSync(temporario, arquivo);
      return;
    } catch (e) {
      // Antivírus e indexador do Windows seguram o arquivo por instantes.
      const ocupado = ['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '');
      if (!ocupado || tentativa === 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * tentativa);
    }
  }
}
