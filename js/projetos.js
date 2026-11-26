/* projetos.js — configuração dos projetos do painel (modo "só Meta").
   É aqui que se diz qual conta de anúncio é de qual projeto e produto, e o custo/imposto usados no lucro.
   Para mudar: edite este arquivo e publique de novo.

   Regras de produto de cada conta:
   - `produto`: toda a conta é desse produto;
   - `regras`: o produto sai do nome da campanha (trechos, sem diferenciar maiúsculas nem acentos).
     Campanha que não casa com nenhuma regra fica "(sem produto)": entra no total do projeto, em nenhum produto.

   Lucro = faturamento atribuído pelo Meta − gasto − imposto (% do faturamento) − custo do produto × compras.
   Custos estão em 0 até a CEO informar os valores reais. */
export const PROJETOS = [
  {
    id: 'rosana',
    nome: 'Dra. Rosana Vecchi',
    imposto_pct: null,   // null = usa o imposto já salvo no painel (painel.config); ou um número, ex.: 6
    produtos: [
      { id: 'protocolo-naturface', nome: 'Protocolo NatureFace', custo: 0 },
      { id: 'naturface-homecare', nome: 'NatureFace HomeCare', custo: 0 },
      { id: 'blefaro-sem-cortes', nome: 'Blefaro Sem Cortes', custo: 0 },
      { id: 'adeus-manchas', nome: 'Adeus Manchas', custo: 0 },
      { id: 'formacao-internacional', nome: 'Formação Internacional', custo: 0 },
    ],
    contas: [
      { id: 'act_1902976553677118', nome: 'CA 01 - Protocolo NatureFace', produto: 'protocolo-naturface' },
      { id: 'act_1454380297764827', nome: 'CA 02 - Adeus Manchas', produto: 'adeus-manchas' },
      {
        id: 'act_868503006304703', nome: 'CA 03 - Blefaro Sem Cortes',
        regras: [
          { produto: 'blefaro-sem-cortes', trechos: ['IMERS', 'BLEFARO'] },
          { produto: 'adeus-manchas', trechos: ['TRANSFORMANDO', 'MANCHAS'] },
        ],
      },
    ],
  },
  {
    id: 'daniel',
    nome: 'Daniel Caldas',
    imposto_pct: null,   // null = usa o imposto já salvo no painel (painel.config); ou um número, ex.: 6
    produtos: [
      { id: 'introducao-alimentar', nome: 'Introdução Alimentar', custo: 0 },
    ],
    contas: [
      // token próprio: system user do portfólio Caldas e Caldas (secret META_ADS_TOKEN_DANIEL no meta-sync)
      { id: 'act_1194772526210324', nome: 'Caldas e Caldas', produto: 'introducao-alimentar' },
    ],
  },
]
