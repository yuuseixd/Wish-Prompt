export interface DiffRow {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

/** Line-by-line difference, by longest common subsequence. */
export function differences(before: string, after: string): DiffRow[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = b.length + 1;
  const sizes = new Uint32Array((a.length + 1) * n);
  const t = (i: number, j: number) => sizes[i * n + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      sizes[i * n + j] = a[i] === b[j] ? t(i + 1, j + 1) + 1 : Math.max(t(i + 1, j), t(i, j + 1));
    }
  }
  const output: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      output.push({ kind: 'same', text: a[i++]! });
      j++;
    } else if (i < a.length && (j >= b.length || t(i + 1, j) >= t(i, j + 1))) output.push({ kind: 'removed', text: a[i++]! });
    else output.push({ kind: 'added', text: b[j++]! });
  }
  return output;
}
