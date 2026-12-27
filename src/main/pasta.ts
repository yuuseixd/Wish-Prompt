import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../shared/lingua';
import { Falha } from './erros';

/** Aceita o caminho como o Windows costuma copiar: com aspas, espaços nas pontas e barra no fim. */
export function normalizarPasta(entrada: string): string {
  const limpo = entrada.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!limpo) throw new Falha('pasta', tr('Cole o caminho da pasta ou use "Escolher pasta".'));
  if (!path.isAbsolute(limpo)) {
    throw new Falha('pasta', tr('Use o caminho completo, como C:\\Projetos\\minha-loja.'));
  }
  const pasta = path.resolve(limpo);
  let info: fs.Stats;
  try {
    info = fs.statSync(pasta);
  } catch (e) {
    const negado = ['EACCES', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '');
    throw new Falha('pasta', tr(negado ? 'O Windows negou o acesso a {pasta}.' : 'A pasta não existe: {pasta}', { pasta }));
  }
  if (!info.isDirectory()) throw new Falha('pasta', tr('Este caminho é um arquivo, não uma pasta: {pasta}', { pasta }));
  // Resolve atalhos de diretório e a caixa das letras, para o aviso de pasta ampla não ser contornado.
  const real = fs.realpathSync.native(pasta);
  // Unidade de rede mapeada: mantém a letra, porque o Claude Code nega leitura por caminho \\servidor.
  return real.startsWith('\\\\') ? pasta : real;
}

export function avisoPastaAmpla(pasta: string, casa = os.homedir(), env: NodeJS.ProcessEnv = process.env): string | null {
  const igual = (a: string, b: string) => path.relative(a, b) === '';
  const contem = (pai: string, filho: string) => {
    const r = path.relative(pai, filho);
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  };
  if (igual(pasta, path.parse(pasta).root)) return tr('Esta é a raiz do disco.');
  if (igual(pasta, casa)) return tr('Esta é a pasta do seu usuário, com documentos e arquivos pessoais.');
  if (contem(pasta, casa)) return tr('Esta pasta contém os arquivos de todos os usuários do PC.');
  const pessoais = ['Desktop', 'Documents', 'Downloads', 'AppData'].map((n) => path.join(casa, n));
  if (env.OneDrive) pessoais.push(env.OneDrive, path.join(env.OneDrive, 'Desktop'), path.join(env.OneDrive, 'Documents'));
  if (pessoais.some((p) => igual(pasta, p))) return tr('Esta pasta costuma reunir muitos arquivos pessoais e vários projetos.');
  const sistema = [env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData].filter((p): p is string => !!p);
  if (sistema.some((p) => contem(p, pasta))) return tr('Esta é uma pasta do Windows ou de programas instalados.');
  return null;
}
