import ingles from '../../resources/dicionario.en.md?raw';
import portugues from '../../resources/dicionario.md?raw';
import type { Lingua } from '../shared/lingua';

/** Termos que vão nas instruções da IA. Vêm com o app, para que toda versão nova valha para todos. */
export const dicionario = (qual: Lingua) => (qual === 'en' ? ingles : portugues).replaceAll('\r\n', '\n');
