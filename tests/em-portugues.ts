import { beforeEach } from 'vitest';
import { definirLingua } from '../src/shared/lingua';

/** Os testes conferem os textos em português. Os que tratam do inglês trocam a língua eles mesmos. */
beforeEach(() => definirLingua('pt-BR'));
