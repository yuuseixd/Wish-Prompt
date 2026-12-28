// Runs before every .exe is built. Accepts only the advisories a person has already accepted, all in the packaging tools.
// A new advisory, in a new package or in the same one, stops the build.
import { execSync } from 'node:child_process';

const ACCEPTED_ON = '25/12/2026';
const ACCEPTED = {
  packages: ['@electron/universal', 'app-builder-lib', 'dmg-builder', 'electron-builder', 'electron-builder-squirrel-windows', 'minimatch', 'semver', 'tar'],
  notices: [
    'GHSA-g3hv-75wg-m249', 'GHSA-c859-jr93-m5j4', 'GHSA-rfgr-cjwv-66j6', 'GHSA-25mm-r35j-6hgm', 'GHSA-mhqm-9wj8-w7r4', 'GHSA-jmj2-9c5q-vw73',
    'GHSA-hqgx-p3r3-2cfg', 'GHSA-gvrf-jx37-rjv5', 'GHSA-6wwr-g865-f46r', 'GHSA-4pf9-5fpx-xmr6', 'GHSA-3wwj-8j6r-q339', 'GHSA-98v3-7xjr-fg83',
    'GHSA-wpwg-r92p-fjjh', 'GHSA-rgjp-p5j7-w36x', 'GHSA-qv2w-fc3h-pm27', 'GHSA-p96f-8xj2-g85p', 'GHSA-mpg7-vg3p-wc3m', 'GHSA-ffhw-4r4q-5cwv',
    'GHSA-7c32-79xj-j3jp', 'GHSA-72fp-85cc-g945', 'GHSA-xm6h-2993-3ch9', 'GHSA-9hmx-4f52-v64x', 'GHSA-5qxq-cgm8-6j7r', 'GHSA-343g-5v7x-x325',
    'GHSA-9239-v992-p74f',
  ],
};

let output;
try {
  output = execSync('npm audit --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 });
} catch (e) {
  output = e.stdout; // npm exits with an error whenever there is an advisory.
}
const { vulnerabilities } = JSON.parse(output || '{}');
if (!vulnerabilities) {
  console.error('npm audit did not respond. Check your internet connection and try again.');
  process.exit(1);
}
const list = Object.values(vulnerabilities);
const added = list.flatMap((v) => {
  const notices = v.via.filter((x) => x.url && !ACCEPTED.notices.includes(x.url.split('/').at(-1))).map((x) => `${v.severity} ${v.name}: ${x.title} ${x.url}`);
  return notices.length || ACCEPTED.packages.includes(v.name) ? notices : [`${v.severity} ${v.name}: new package in the list`];
});
if (added.length) {
  console.error(`Advisories not accepted yet:
${added.join('\n')}`);
  process.exit(1);
}
console.log(`npm audit: ${list.length} packages with advisories, all accepted on ${ACCEPTED_ON}.`);
