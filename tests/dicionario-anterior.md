# Dicionário

## Escopo e autonomia

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Implemente × Sugira | Se a IA age ou só opina | "Altere a função X para..." |
| Diff mínimo | Impede mudanças além do necessário | "Corrija com o diff mínimo, sem reformatar" |
| Não-objetivos | Nomeia o que parece incluído, mas não está | "Não-objetivos: login social, painel" |
| Ponta a ponta | Exige o fluxo completo funcionando | "Da tela ao banco, com teste" |
| Critério de aceite | Define quando terminou, de forma testável | "Pronto quando..." |
| Reversível | Separa o que pode fazer sozinha do que exige aprovação | "Antes de apagar ou publicar, peça confirmação" |
| Pare se | Gatilho para devolver a decisão | "Pare se exigir mudar o banco" |

## Raciocínio e decisão

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Causa raiz | Origem do defeito, não o sintoma | "Explique por que acontece antes de corrigir" |
| Hipóteses concorrentes | Evita apego à primeira explicação | "3 hipóteses e o teste mais barato para cada" |
| Trade-off | Ganho e custo de cada opção | "Compare em custo, prazo e manutenção" |
| Recomende uma | Exige posição, não "depende" | "Escolha uma e diga o que mudaria sua opinião" |
| Premissas | Torna visível o que foi suposto | "Liste suas premissas" |
| Pré-mortem | Acha riscos supondo que já falhou | "Deu errado em 30 dias: por quê?" |
| Refute | Reduz concordância automática | "Ataque esta ideia com os argumentos mais fortes" |
| Decomponha | Partes verificáveis, com dependências | "Divida em etapas entregáveis" |

## Verificação e qualidade

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Reproduza primeiro | Prova que entendeu o erro | "Crie um teste que falha antes de corrigir" |
| Verifique executando | Prova por execução, não por leitura | "Rode e mostre a saída" |
| Evidência | Liga afirmação a algo conferível | "Cite arquivo e linha" |
| Fundamentado | Restringe às fontes dadas | "Se não estiver no texto, escreva 'não consta'" |
| Casos de borda | Testa os limites | "Cubra vazio, zero, duplicado, simultâneo" |
| Rubrica | Avaliação com critérios e notas | "De 1 a 5 em clareza e precisão" |
| Grau de confiança | Separa fato de palpite | "Confirmado, provável ou incerto" |
| Calcule antes de responder | Evita número errado | "Mostre a conta e depois o total" |

## Formato e saída

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Conclusão primeiro | Resposta na primeira linha | "Conclusão primeiro, depois até 3 motivos" |
| Público-alvo | Vocabulário e profundidade | "Para quem usa o app, mas não programa" |
| Schema | Campos e tipos fixos | "Devolva neste formato; use null se faltar" |
| Exemplos | Padrão a imitar | "Entrada → saída, com um caso difícil" |
| Priorizado × Exaustivo | Cortar ou listar tudo | "Os 3 de maior impacto" |
| Literal | Proíbe parafrasear | "Copie a mensagem de erro sem corrigir" |
| Limite de tamanho | Troca "breve" por número | "Até 5 frases" |
| Delimitadores | Separa instrução de dados | "Use tags para contexto e pedido" |

## Código e engenharia

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Refatore | Muda a estrutura, não o comportamento | "Os testes atuais passam sem edição" |
| Idempotente | Repetir não duplica o efeito | "Dois envios geram uma cobrança" |
| Atômico | Tudo ou nada | "Pedido e estoque na mesma transação" |
| Invariante | Regra sempre verdadeira | "O saldo nunca fica negativo" |
| Contrato | Congela a interface externa | "Não altere rotas nem campos" |
| Retrocompatível | O antigo continua funcionando | "Adicione como campo opcional" |
| Regressão | Impede a volta de um defeito | "Teste que falhe na versão anterior" |
| Condição de corrida | Problemas de simultaneidade | "Dois usuários ao mesmo tempo" |
| Falhe cedo | Erro claro em vez de padrão silencioso | "Pare ao iniciar se faltar a variável" |
| Meça antes de otimizar | Ataca o gargalo real | "Mostre o tempo antes e depois" |
| Observabilidade | Dados para entender falhas | "Registre motivo e duração, sem dados pessoais" |

## Agentes, contexto e API

| Termo | O que fecha | Trecho modelo |
| --- | --- | --- |
| Effort | Quanto o modelo trabalha | "medium para começar, high se for complexo" |
| Pensamento adaptativo | Onde concentrar a análise | "Pense a fundo só na modelagem" |
| max_tokens | Teto da saída, incluindo pensamento | "Reserve espaço para a entrega completa" |
| Cache de prompt | Reaproveita o início idêntico | "Parte fixa primeiro, variável no fim" |
| Janela de contexto | O que vale a pena ler | "Leia só o módulo; amplie se faltar algo" |
| Compactação | O que preservar em conversa longa | "Guarde decisões, arquivos e pendências" |
| Checkpoint | Retomada em outra sessão | "Atualize PROGRESSO.md a cada etapa" |
| Subagente | Paralelismo em partes independentes | "Um por módulo; sozinho se forem poucos arquivos" |
| Orquestrador e executor | Modelo forte decide, barato executa | "Revise só os casos duvidosos" |
| RAG | Busca trechos antes de responder | "Cite a página ou diga que não encontrou" |
| Eval | Mede prompts com casos fixos | "30 casos, incluindo 10 difíceis" |

## Palavras fracas

| Evite | Troque por |
| --- | --- |
| Melhore | A dimensão e a meta: "abaixo de 2 s" |
| Seja breve | Um número: "até 5 frases" |
| Boas práticas | As regras exatas |
| Robusto | Contra o quê: "tolere queda da rede" |
| Escalável | O volume: "500 acessos simultâneos" |
| Bonito, moderno | Características visuais concretas |
| Não use X | O que fazer no lugar |
| CRÍTICO, SEMPRE, NUNCA em excesso | A regra em tom normal, com o motivo |
| Você é o melhor engenheiro do mundo | O papel e a responsabilidade na tarefa |
| Confira tudo duas vezes | A verificação específica |
