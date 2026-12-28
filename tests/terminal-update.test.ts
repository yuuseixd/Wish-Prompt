import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, '..', 'update.ps1');
const EXPECTED_HASH = createHash('sha256').update('installer').digest('hex');

/** Runs the real update.ps1 with simulated internet, registry, processes and installer. Nothing is installed. */
async function run({ installedVersion = '', after = '9.9.9', opened = false, hash = EXPECTED_HASH, code = 0, withoutNetwork = false } = {}) {
  const simulated = `
    $global:installed = '${installedVersion}'
    function Invoke-RestMethod { ${withoutNetwork ? "throw 'no network'" : ''}; [pscustomobject]@{ tag_name = 'v9.9.9'; assets = @([pscustomobject]@{ name = 'Wish-Prompt-Setup-9.9.9.exe'; size = 1MB; digest = 'sha256:${hash}' }) } }
    function Invoke-WebRequest($Uri, $OutFile, [switch]$UseBasicParsing) { [IO.File]::WriteAllText($OutFile, 'installer'); $global:downloaded = $OutFile; [Console]::WriteLine("DOWNLOADED $Uri") }
    function Get-ItemProperty { if ($global:installed) { [pscustomobject]@{ DisplayName = "Wish Prompt $global:installed"; DisplayVersion = $global:installed } } }
    function Get-Process { ${opened ? '1' : ''} }
    function Start-Process($FilePath, $ArgumentList, [switch]$PassThru) {
      [Console]::WriteLine("INSTALLED $ArgumentList"); $global:installed = '${after}'
      [pscustomobject]@{ Handle = 1; ExitCode = ${code} } | Add-Member ScriptMethod WaitForExit {} -PassThru
    }
    Get-Content -Raw '${SCRIPT}' | Invoke-Expression
    if ($global:downloaded -and (Test-Path $global:downloaded)) { 'FILE LEFT BEHIND' }
    'TERMINAL OPEN'`;
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', simulated], { windowsHide: true });
  expect(stdout).toContain('TERMINAL OPEN');
  expect(stdout).not.toContain('FILE LEFT BEHIND');
  return stdout;
}

test.concurrent('updates without recreating shortcuts and reopens the app', async () => {
  const s = await run({ installedVersion: '0.18.1' });
  expect(s).toContain('DOWNLOADED https://github.com/yuuseixd/Wish-Prompt/releases/download/v9.9.9/Wish-Prompt-Setup-9.9.9.exe');
  expect(s).toContain('INSTALLED --updated /S --force-run');
  expect(s).toContain('Wish Prompt 9.9.9 is installed');
});

test.concurrent('installs for someone who does not have the app yet', async () => {
  expect(await run()).toContain('INSTALLED /S --force-run');
});

test.concurrent('downloads nothing if it is already the latest version', async () => {
  const s = await run({ installedVersion: '9.9.9' });
  expect(s).toContain('9.9.9 is up to date');
  expect(s).not.toContain('DOWNLOADED');
});

test.concurrent('with the app open, asks to close it and touches nothing', async () => {
  const s = await run({ installedVersion: '0.18.1', opened: true });
  expect(s).toContain('Close the app');
  expect(s).not.toContain('DOWNLOADED');
});

test.concurrent('a file that differs from the published one is never run', async () => {
  const s = await run({ installedVersion: '0.18.1', hash: '0'.repeat(64) });
  expect(s).toContain('does not match the SHA-256');
  expect(s).not.toContain('INSTALLED');
});

test.concurrent('an installer failure, an unchanged version and no network are all reported', async () => {
  const [a, b, c] = await Promise.all([run({ code: 2 }), run({ installedVersion: '0.18.1', after: '0.18.1' }), run({ withoutNetwork: true })]);
  expect(a).toContain('stopped with code 2');
  expect(b).toContain('the version did not change');
  expect(c).toContain('Wish Prompt was not updated: no network');
});
