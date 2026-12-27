// Roda antes de gerar cada .exe. Aceita só os avisos que a pessoa já aceitou, todos nas ferramentas de empacotamento.
// Aviso novo, em pacote novo ou no mesmo pacote, interrompe a geração.
import { execSync } from 'node:child_process';

const ACEITOS_EM = '25/12/2026';
const ACEITOS = {
  pacotes: ['@electron/universal', 'app-builder-lib', 'dmg-builder', 'electron-builder', 'electron-builder-squirrel-windows', 'minimatch', 'semver', 'tar'],
  avisos: [
    'GHSA-g3hv-75wg-m249', 'GHSA-c859-jr93-m5j4', 'GHSA-rfgr-cjwv-66j6', 'GHSA-25mm-r35j-6hgm', 'GHSA-mhqm-9wj8-w7r4', 'GHSA-jmj2-9c5q-vw73',
    'GHSA-hqgx-p3r3-2cfg', 'GHSA-gvrf-jx37-rjv5', 'GHSA-6wwr-g865-f46r', 'GHSA-4pf9-5fpx-xmr6', 'GHSA-3wwj-8j6r-q339', 'GHSA-98v3-7xjr-fg83',
    'GHSA-wpwg-r92p-fjjh', 'GHSA-rgjp-p5j7-w36x', 'GHSA-qv2w-fc3h-pm27', 'GHSA-p96f-8xj2-g85p', 'GHSA-mpg7-vg3p-wc3m', 'GHSA-ffhw-4r4q-5cwv',
    'GHSA-7c32-79xj-j3jp', 'GHSA-72fp-85cc-g945', 'GHSA-xm6h-2993-3ch9', 'GHSA-9hmx-4f52-v64x', 'GHSA-5qxq-cgm8-6j7r', 'GHSA-343g-5v7x-x325',
    'GHSA-9239-v992-p74f',
  ],
};

let saida;
try {
  saida = execSync('npm audit --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
} catch (e) {
  saida = e.stdout; // O npm sai com erro sempre que há aviso.
}
const { vulnerabilities } = JSON.parse(saida || '{}');
if (!vulnerabilities) {
  console.error('O npm audit não respondeu. Confira a internet e tente de novo.');
  process.exit(1);
}
const lista = Object.values(vulnerabilities);
const novos = lista.flatMap((v) => {
  const avisos = v.via.filter((x) => x.url && !ACEITOS.avisos.includes(x.url.split('/').at(-1))).map((x) => `${v.severity} ${v.name}: ${x.title} ${x.url}`);
  return avisos.length || ACEITOS.pacotes.includes(v.name) ? avisos : [`${v.severity} ${v.name}: pacote novo na lista`];
});
if (novos.length) {
  console.error(`Avisos ainda não aceitos:\n${novos.join('\n')}`);
  process.exit(1);
}
console.log(`npm audit: ${lista.length} pacotes com aviso, todos aceitos em ${ACEITOS_EM}.`);
