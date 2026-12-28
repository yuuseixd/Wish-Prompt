import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, '..', 'update.ps1');
const CERTO = createHash('sha256').update('instalador').digest('hex');

/** Roda o update.ps1 de verdade, com internet, registro, processos e instalador simulados. Nada é instalado. */
async function rodar({ instalada = '', depois = '9.9.9', aberto = false, hash = CERTO, codigo = 0, semRede = false } = {}) {
  const simulado = `
    $global:instalada = '${instalada}'
    function Invoke-RestMethod { ${semRede ? "throw 'sem rede'" : ''}; [pscustomobject]@{ tag_name = 'v9.9.9'; assets = @([pscustomobject]@{ name = 'Wish-Prompt-Setup-9.9.9.exe'; size = 1MB; digest = 'sha256:${hash}' }) } }
    function Invoke-WebRequest($Uri, $OutFile, [switch]$UseBasicParsing) { [IO.File]::WriteAllText($OutFile, 'instalador'); $global:baixado = $OutFile; [Console]::WriteLine("BAIXOU $Uri") }
    function Get-ItemProperty { if ($global:instalada) { [pscustomobject]@{ DisplayName = "Wish Prompt $global:instalada"; DisplayVersion = $global:instalada } } }
    function Get-Process { ${aberto ? '1' : ''} }
    function Start-Process($FilePath, $ArgumentList, [switch]$PassThru) {
      [Console]::WriteLine("INSTALOU $ArgumentList"); $global:instalada = '${depois}'
      [pscustomobject]@{ Handle = 1; ExitCode = ${codigo} } | Add-Member ScriptMethod WaitForExit {} -PassThru
    }
    Get-Content -Raw '${SCRIPT}' | Invoke-Expression
    if ($global:baixado -and (Test-Path $global:baixado)) { 'SOBROU ARQUIVO' }
    'TERMINAL ABERTO'`;
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', simulado], { windowsHide: true });
  expect(stdout).toContain('TERMINAL ABERTO');
  expect(stdout).not.toContain('SOBROU ARQUIVO');
  return stdout;
}

test.concurrent('atualiza sem recriar atalhos e reabre o app', async () => {
  const s = await rodar({ instalada: '0.18.1' });
  expect(s).toContain('BAIXOU https://github.com/yuuseixd/Wish-Prompt/releases/download/v9.9.9/Wish-Prompt-Setup-9.9.9.exe');
  expect(s).toContain('INSTALOU --updated /S --force-run');
  expect(s).toContain('Wish Prompt 9.9.9 is installed');
});

test.concurrent('instala em quem ainda não tem o app', async () => {
  expect(await rodar()).toContain('INSTALOU /S --force-run');
});

test.concurrent('não baixa nada se já está na última versão', async () => {
  const s = await rodar({ instalada: '9.9.9' });
  expect(s).toContain('9.9.9 is up to date');
  expect(s).not.toContain('BAIXOU');
});

test.concurrent('com o app aberto, pede para fechar e não mexe em nada', async () => {
  const s = await rodar({ instalada: '0.18.1', aberto: true });
  expect(s).toContain('Close the app');
  expect(s).not.toContain('BAIXOU');
});

test.concurrent('arquivo diferente do publicado nunca é executado', async () => {
  const s = await rodar({ instalada: '0.18.1', hash: '0'.repeat(64) });
  expect(s).toContain('does not match the SHA-256');
  expect(s).not.toContain('INSTALOU');
});

test.concurrent('falha do instalador, versão que não mudou e falta de rede aparecem', async () => {
  const [a, b, c] = await Promise.all([rodar({ codigo: 2 }), rodar({ instalada: '0.18.1', depois: '0.18.1' }), rodar({ semRede: true })]);
  expect(a).toContain('stopped with code 2');
  expect(b).toContain('the version did not change');
  expect(c).toContain('Wish Prompt was not updated: sem rede');
});
