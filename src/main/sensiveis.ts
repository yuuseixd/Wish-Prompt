/** Arquivos que nenhuma IA pode ler, no formato das regras do Claude Code. */
export const LEITURA_NEGADA = [
  '.env', '.env.*', '*.env', '*.pem', '*.key', '*.pfx', '*.p12', '*.jks', '*.keystore', '*.crt', '*.cer', '*.ppk',
  'id_rsa*', 'id_dsa*', 'id_ecdsa*', 'id_ed25519*', '.npmrc', '.netrc', '.git-credentials', '.wish-prompt/**', '.tradutor/**',
];

const PADROES = LEITURA_NEGADA.filter((p) => !p.includes('/')).map((p) => new RegExp(`^${p.replaceAll('.', '\\.').replaceAll('*', '.*')}$`, 'i'));

export const ehSensivel = (nome: string): boolean => PADROES.some((p) => p.test(nome));
