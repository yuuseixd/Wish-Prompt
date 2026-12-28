import fs from 'node:fs';

/** Writes to a temporary file and swaps it in. A crash halfway doesn't corrupt the previous file. */
export function writeAtomic(file: string, text: string): void {
  const temporaryFile = `${file}.tmp`;
  fs.rmSync(temporaryFile, { force: true });
  fs.writeFileSync(temporaryFile, text, { encoding: 'utf8', flag: 'wx' });
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(temporaryFile, file);
      return;
    } catch (e) {
      // Windows antivirus and indexing hold the file for a moment.
      const busy = ['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '');
      if (!busy || attempt === 5) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * attempt);
    }
  }
}
