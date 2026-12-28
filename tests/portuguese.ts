/** Letters and words that only show up in this code when someone writes in Portuguese. English words that look the same stay out. */
export const PORTUGUESE = /[ãõçáéíóúâêô]|(?<![a-z])(ainda|aqui|arquivos?|botao|caminhos?|codigo|contexto|dados|depois|entao|erros?|escolha|falha|gera[rd]?|imagens?|janela|lingua|nao|nome|nova|novo|numero|pastas?|pedidos?|perguntas?|pessoa|porque|projetos?|quando|que|rascunho|resposta|sair|sem|senha|sim|teste|texto|titulo|uma|usuario|voce)(?![a-z])/i;

/** Splits names such as nomeDoArquivo and nome_do_arquivo into words. */
export const spaced = (text: string) => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
