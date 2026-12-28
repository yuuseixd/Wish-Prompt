import { OLD_CONTEXT_FOLDER } from './legacy';

/** Files no AI may read, in the format of Claude Code's rules. */
export const READ_DENIED = [
  '.env', '.env.*', '*.env', '*.pem', '*.key', '*.pfx', '*.p12', '*.jks', '*.keystore', '*.crt', '*.cer', '*.ppk',
  'id_rsa*', 'id_dsa*', 'id_ecdsa*', 'id_ed25519*', '.npmrc', '.netrc', '.git-credentials', '.wish-prompt/**', `${OLD_CONTEXT_FOLDER}/**`,
];

const PATTERNS = READ_DENIED.filter((p) => !p.includes('/')).map((p) => new RegExp(`^${p.replaceAll('.', '\\.').replaceAll('*', '.*')}$`, 'i'));

export const isSensitive = (name: string): boolean => PATTERNS.some((p) => p.test(name));
