import geracaoMd from '../../resources/geracao.md?raw';
import { tr, type Lingua } from '../shared/lingua';
import { itensDe, linguaDe, textoDe, valorDe, type TipoItem } from '../shared/confirmacao';
import { IDIOMAS, type Entrega, type Fato, type Geracao, type Idioma, type Interpretacao, type LinguaDoPedido, type Pergunta, type Rascunho } from '../shared/tipos';
import { Falha } from './erros';
import { caminhoNoProjeto } from './imagens';

const tag = (nome: string, conteudo: string) => (conteudo ? `<${nome}>\n${conteudo}\n</${nome}>\n` : '');

export function entradaInterpretacao(contexto: string, pedido: string, escolha: Entrega[] = []): string {
  return [tag('contexto_do_projeto', contexto), tag('tipos_escolhidos', escolha.join(', ')), tag('pedido_original', pedido)].filter(Boolean).join('\n');
}

/** Leva só decisões tomadas. O que foi recusado vai à parte, como proibido. */
export function entradaGeracao(contexto: string, r: Rascunho): string {
  const itens = itensDe(r).map((i) => ({ ...i, texto: textoDe(r, i), valor: valorDe(r, i) }));
  const aceitos = (tipo: TipoItem) => itens.filter((i) => i.tipo === tipo && i.valor).map((i) => `[${i.id}] ${i.valor}`).join('\n');
  return [
    tag('contexto_do_projeto', contexto),
    tag('fatos_do_projeto', (r.fatos ?? []).map((f) => `[${f.id}] ${f.texto} (${f.arquivo})`).join('\n')),
    tag('arquivos_relevantes', (r.interpretacao?.arquivos_relevantes ?? []).join('\n')),
    tag('pedido_original', r.pedido),
    tag('respostas', itens.filter((i) => i.tipo === 'pergunta').map((i) => `[${i.id}] ${i.texto}\nResposta: ${i.valor}`).join('\n')),
    tag('premissas_confirmadas', aceitos('premissa')),
    tag('ajustes_incluidos', aceitos('ajuste')),
    tag('itens_proibidos', itens.filter((i) => i.valor === '').map((i) => `- ${i.texto}`).join('\n')),
  ].filter(Boolean).join('\n');
}

/** Just Prompt: a pessoa começou sem projeto, e as duas etapas não podem supor que existe um. */
export const SEM_PROJETO_NA_LEITURA = `
SEM PROJETO
A pessoa preferiu começar sem abrir um projeto. Esta seção vale acima das outras.
- Não há pasta, arquivo nem contexto para consultar. Trabalhe só com o pedido_original.
- Devolva fatos e arquivos_relevantes vazios.
- Não escreva sobre arquivo, comando, tecnologia ou regra que a pessoa não citou. Se
  uma dessas coisas muda o resultado, pergunte.
- Quem recebe o prompt pode ser qualquer IA. Pergunte qual só se isso mudar o texto.
- Não avise que falta um projeto: foi uma escolha.
`;
const SEM_PROJETO_NA_ESCRITA = `
SEM PROJETO
A pessoa preferiu começar sem abrir um projeto. Esta seção vale acima das outras.
- Não existe contexto, fato nem arquivo de projeto. "contexto" não vale como origem.
- Não cite arquivo, comando ou tecnologia que não esteja no pedido nem nas respostas.
- destino é "agente" só quando o prompt for para um agente de código. No resto, "externo".
- Devolva imagens vazia.
`;

/** Em português as instruções ficam como foram avaliadas. Nas outras línguas, dizem em qual a pessoa lê. */
export const comLingua = (instrucoes: string, qual: Lingua, regra: string) => (qual === 'pt-BR' ? instrucoes : `${instrucoes}\nIDIOMA DA PESSOA\nA pessoa lê o app em ${IDIOMAS[qual]}. Escreva em ${IDIOMAS[qual]} ${regra}\n`);

const VISUAL = `Na parte de imagem ou vídeo, não explique regra do projeto, motivo de uma decisão nem
como algo funciona, mesmo que esteja nas fontes: quem gera pode pôr a explicação no
resultado. Isso vale acima do que as outras seções dizem sobre motivos e regras. O que
a pessoa respondeu ou aprovou entra sempre, como descrição do resultado. Se quem
recebe for um agente do projeto, acrescente só a ferramenta, os arquivos e as etapas
que ele vai usar.`;

/** Filtro por tipo de entrega: quantos fatos seguem e o que o prompt pode levar. */
const FILTROS: Record<Entrega, { fatos: number; nome: string; regra: string }> = {
  codigo: { fatos: 4, nome: 'código', regra: 'Do projeto, leve só o que evita um erro. Não descreva o que quem recebe percebe ao abrir o arquivo citado.' },
  imagem: { fatos: 3, nome: 'imagem', regra: 'Escreva só o que deve aparecer nela: assunto, composição, estilo, cores, luz, medidas e textos exatos.' },
  video: { fatos: 4, nome: 'vídeo', regra: 'Escreva só o que se vê e se ouve: cenas em ordem, ação, câmera, estilo, duração, formato, som e textos exatos.' },
  documento: { fatos: 4, nome: 'documento', regra: 'Do projeto, leve o que já está decidido, os valores a comparar e o modelo a seguir. Não descreva como o código funciona por dentro, a não ser que isso mude uma decisão do documento.' },
  outro: { fatos: 3, nome: 'outro resultado', regra: 'Do projeto, leve só o que muda o resultado pedido.' },
};
const MAX_FATOS = 6;

function regrasDaEntrega(entregas: Entrega[], escolhida: boolean): string {
  if (!entregas.length) return '';
  return [
    'TIPO DE ENTREGA',
    ...entregas.map((e) => `- ${FILTROS[e].nome}: ${FILTROS[e].regra}`),
    ...(entregas.length > 1 ? ['São entregas diferentes do mesmo pedido. Cada uma segue só a regra dela. Separe no prompt o que é de cada uma, com um título, e diga uma vez só o que vale para todas.'] : []),
    ...(entregas.some((e) => e === 'imagem' || e === 'video') ? [VISUAL] : []),
    escolhida ? 'A pessoa escolheu o tipo na tela. Não acrescente nem troque.' : 'Se as respostas mudaram o que vai ser entregue, siga as respostas.',
  ].join('\n') + '\n\n';
}

export function instrucoesGeracao(idioma: Idioma, qual: LinguaDoPedido, entregas: Entrega[] = [], escolhida = false, semProjeto = false): string {
  const tipo = regrasDaEntrega(entregas, escolhida);
  const ajustes = idioma === qual
    ? 'O app coloca o texto aprovado.'
    : `Traduza o texto aprovado para ${IDIOMAS[idioma]}, sem acrescentar, tirar nem suavizar nada. Se já estiver nesse idioma, copie sem mudar.`;
  return geracaoMd.replace('{{TIPO}}', tipo).replaceAll('{{IDIOMA}}', IDIOMAS[idioma]).replaceAll('{{AJUSTES}}', ajustes).replaceAll('{{LINGUA}}', qual === 'outra' ? 'língua igual à do pedido_original' : IDIOMAS[qual]) + (semProjeto ? SEM_PROJETO_NA_ESCRITA : '');
}

function normalizarPergunta(p: Pergunta, id: string): Pergunta {
  // O app acrescenta "Outra". Se a IA também mandar, fica só a do app.
  const semOutra = p.opcoes.filter((o) => !/^(outr[ao]|other|otr[ao]|autre|andere|altr[ao])\.?$/i.test(o.trim()));
  const opcoes = semOutra.length >= 2 ? semOutra : p.opcoes;
  return { ...p, id, opcoes, recomendada: opcoes.indexOf(p.opcoes[p.recomendada] ?? '') };
}

/** Troca os ids da IA por ids do app, sem repetição, e tira caminhos que não existem no projeto. */
export function normalizarInterpretacao(pasta: string, i: Interpretacao): Interpretacao {
  return {
    ...i,
    perguntas: i.perguntas.map((p, n) => normalizarPergunta(p, `p${n + 1}`)),
    premissas: i.premissas.map((p, n) => ({ ...p, id: `s${n + 1}` })),
    ajustes: i.ajustes.map((a, n) => ({ ...a, id: `a${n + 1}` })),
    arquivos_relevantes: i.arquivos_relevantes.filter((c) => caminhoNoProjeto(pasta, c) !== null),
  };
}

/** Fato sem arquivo que exista no projeto fica de fora: não dá para saber de onde ele veio. */
export function normalizarFatos(pasta: string, fatos: Omit<Fato, 'id'>[], entregas: Entrega[]): Fato[] {
  const limite = Math.min(MAX_FATOS, entregas.reduce((s, e) => s + FILTROS[e].fatos, 0));
  return fatos
    .map((f) => ({ texto: f.texto.trim(), arquivo: caminhoNoProjeto(pasta, f.arquivo.trim().replace(/:\d+([-,:]\d+)*$/, ''))?.replaceAll('\\', '/') }))
    .filter((f): f is Omit<Fato, 'id'> => !!f.texto && !!f.arquivo)
    .slice(0, limite)
    .map((f, n) => ({ id: `f${n + 1}`, ...f }));
}

export const normalizarExtra = (p: Pergunta): Pergunta => normalizarPergunta(p, 'x1');

const igualar = (t: string) => t.toLowerCase().replace(/[\s.;:,"'`]+/g, ' ').trim();

const marcador = (linha = '') => /^\s*(?:([-*•])|\d+[.)])\s/.exec(linha)?.[0].trim().replace(/\d+/, '1') ?? null;

/** Um parágrafo por parte. Itens seguidos da mesma lista ficam juntos, sem linha em branco no meio. */
function juntar(textos: string[]): string {
  return textos.reduce((tudo, texto) => {
    const anterior = marcador(tudo.split('\n').at(-1));
    return `${tudo}${anterior && anterior === marcador(texto.split('\n')[0]) ? '\n' : '\n\n'}${texto}`;
  });
}

/**
 * Monta o prompt só com partes que têm origem aprovada. Quando o prompt sai na língua em que a pessoa decidiu,
 * o texto dos ajustes vem do rascunho, nunca da IA. Nos outros idiomas ele é a tradução da IA para o texto aprovado.
 */
export function montarPrompt(r: Rascunho, partes: Geracao['partes'], idioma: Idioma, semProjeto = false): string {
  const traduzido = idioma !== linguaDe(r);
  const itens = itensDe(r);
  const ajustes = new Map(itens.filter((i) => i.tipo === 'ajuste' && valorDe(r, i)).map((i) => [i.id, valorDe(r, i)!]));
  const origens = new Set(['pedido', ...(semProjeto ? [] : ['contexto']), ...(r.fatos ?? []).map((f) => f.id), ...itens.filter((i) => valorDe(r, i)).map((i) => i.id)]);
  const proibidos = itens.filter((i) => valorDe(r, i) === '').map((i) => igualar(textoDe(r, i))).filter(Boolean);
  const usados = new Set<string>();
  const textos: string[] = [];

  for (const parte of partes) {
    if (!parte.origens.length || parte.origens.some((o) => !origens.has(o))) throw new Falha('sem_origem');
    const ajuste = parte.origens.find((o) => ajustes.has(o));
    if (ajuste) {
      // Misturado com outra origem, não dá para garantir o texto aprovado.
      if (parte.origens.some((o) => o !== ajuste)) throw new Falha('sem_origem');
      const texto = traduzido ? parte.texto.trim() : ajustes.get(ajuste)!;
      if (!texto) continue;
      if (!usados.has(ajuste)) textos.push(texto);
      usados.add(ajuste);
      continue;
    }
    const texto = parte.texto.trim();
    if (proibidos.some((p) => igualar(texto).includes(p))) {
      throw new Falha('sem_origem', tr('A IA usou um item que você recusou. Suas respostas continuam aqui; gere de novo.'));
    }
    if (texto) textos.push(texto);
  }
  // Ajuste aprovado que a IA esqueceu entra no fim. Sem a tradução dele, o prompt ficaria incompleto.
  for (const [id, texto] of ajustes) {
    if (usados.has(id)) continue;
    if (traduzido) throw new Falha('sem_origem', tr('A IA deixou de fora um ajuste que você aprovou. Suas respostas continuam aqui; gere de novo.'));
    textos.push(texto);
  }
  if (!textos.length) throw new Falha('resposta_invalida');
  return juntar(textos);
}
