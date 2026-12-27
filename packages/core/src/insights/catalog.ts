/**
 * Catálogo dos gráficos, das telas da retrospectiva e das telas que já existem
 * (plano dos painéis, seção 3.4). É a única lista que a lupa procura e de onde
 * saem os links diretos. Fica no core porque o app e a função assistant
 * precisam dela, e os dois só importam o core.
 *
 * Status:
 * - ready: a tela existe e abre.
 * - soon: planejado, ainda sem tela. A lupa mostra "em breve" e nunca "exato".
 *   O agente das telas troca para ready quando o componente existir.
 * - excluded: deixado de fora de propósito; excludedReason diz por quê.
 *
 * Todo texto daqui é código do app: é o que vai para a IA na lupa, junto com a
 * pergunta mascarada. Nunca coloque dado da pessoa (valor, nome, conta).
 */
import type { PeriodPreset } from './period.ts'

export type CatalogSection = 'mes' | 'saldos' | 'padroes' | 'historico' | 'retrospectiva' | 'app'

export type CatalogPlace =
  | { screen: 'panels'; anchor: string }
  | { screen: 'wrapped'; anchor: string }
  | { screen: 'existing'; path: string }

export type CatalogStatus = 'ready' | 'soon' | 'excluded'

export interface CatalogEntry {
  /** Estável, em kebab-case português. */
  id: string
  /** Curto, como aparece no cartão. */
  title: string
  /** Uma frase: o que mostra. */
  summary: string
  /** 4 a 8 perguntas do jeito que o Jhonatan fala. */
  examples: readonly string[]
  keywords: readonly string[]
  section: CatalogSection
  place: CatalogPlace
  /** [] = não tem filtro de período. */
  periods: readonly PeriodPreset[]
  status: CatalogStatus
  excludedReason?: string
}

const PANEL_PERIODS: readonly PeriodPreset[] = ['week', 'month', 'year', 'all']
const WRAPPED_PERIODS: readonly PeriodPreset[] = ['month', 'year', 'all', 'custom']

type PanelSpec = Omit<CatalogEntry, 'place' | 'status' | 'periods'> & {
  periods?: readonly PeriodPreset[]
}

/** Painel: abre em /paineis, âncora = id. Pronto desde a rodada das telas (ADR 0036). */
function panel(spec: PanelSpec): CatalogEntry {
  return {
    ...spec,
    periods: spec.periods ?? PANEL_PERIODS,
    place: { screen: 'panels', anchor: spec.id },
    status: 'ready',
  }
}

/** Tela da retrospectiva: abre em /retrospectiva, âncora = id. Pronta desde a rodada das telas. */
function retro(spec: Omit<PanelSpec, 'section'>): CatalogEntry {
  return {
    ...spec,
    section: 'retrospectiva',
    periods: spec.periods ?? WRAPPED_PERIODS,
    place: { screen: 'wrapped', anchor: spec.id },
    status: 'ready',
  }
}

/** Tela que já existe no app. */
function existing(spec: Omit<PanelSpec, 'section' | 'periods'> & { path: string }): CatalogEntry {
  const { path, ...rest } = spec
  return {
    ...rest,
    section: 'app',
    periods: [],
    place: { screen: 'existing', path },
    status: 'ready',
  }
}

export const CATALOG: readonly CatalogEntry[] = [
  // --- Mês -----------------------------------------------------------------
  panel({
    id: 'pizza-do-mes',
    title: 'Pizza das categorias',
    summary: 'Quanto cada categoria pesou no gasto do período, em fatias.',
    examples: [
      'onde foi parar meu dinheiro esse mês?',
      'qual categoria eu mais gastei?',
      'mostra a pizza dos gastos',
      'quanto % foi de mercado?',
      'divisão dos meus gastos por categoria',
    ],
    keywords: ['pizza', 'fatias', 'categorias', 'porcentagem', 'divisão', 'distribuição'],
    section: 'mes',
  }),
  panel({
    id: 'ranking-categorias',
    title: 'Ranking das categorias',
    summary: 'As categorias da que mais gastou para a que menos, com a diferença para antes.',
    examples: [
      'top categorias que mais gasto',
      'ranking dos meus gastos',
      'qual categoria subiu mais?',
      'em que eu tô gastando mais que antes?',
      'lista das categorias do maior pro menor',
    ],
    keywords: ['ranking', 'top', 'categorias', 'ordem', 'subiu', 'caiu'],
    section: 'mes',
  }),
  panel({
    id: 'quanto-passou',
    title: 'Quanto passou por mim',
    summary: 'Tudo que entrou e saiu no período, sem contar transferência entre contas.',
    examples: [
      'quanto dinheiro passou na minha mão?',
      'quanto entrou e quanto saiu?',
      'entradas e saídas do ano',
      'movimentei quanto esse mês?',
      'fiquei no positivo ou no negativo?',
    ],
    keywords: ['entrou', 'saiu', 'movimentação', 'fluxo', 'entradas', 'saídas', 'saldo do período'],
    section: 'mes',
  }),
  panel({
    id: 'projecao-do-mes',
    title: 'Projeção do mês',
    summary: 'Quanto já gastou no mês e onde deve fechar se continuar nesse ritmo.',
    examples: [
      'quanto vou gastar até o fim do mês?',
      'previsão de gasto do mês',
      'se eu continuar assim fecho o mês em quanto?',
      'tô acima da média dos outros meses?',
    ],
    keywords: ['projeção', 'previsão', 'fim do mês', 'ritmo', 'estimativa'],
    section: 'mes',
    periods: [],
  }),
  panel({
    id: 'fixos-x-variaveis',
    title: 'Fixos x variáveis',
    summary:
      'Quanto do gasto é conta fixa (contas que voltam e assinaturas) e quanto é do dia a dia.',
    examples: [
      'quanto eu gasto com coisa fixa?',
      'gasto fixo e variável',
      'quanto das contas é fixo todo mês?',
      'meu custo fixo tá em quanto?',
    ],
    keywords: ['fixo', 'variável', 'contas fixas', 'assinaturas', 'custo fixo'],
    section: 'mes',
  }),
  panel({
    id: 'gastinhos',
    title: 'Gastinhos',
    summary: 'Os gastos pequenos (até R$ 20 por padrão) somados: quantos foram, quanto deu e onde.',
    examples: [
      'quanto eu gasto com besteira?',
      'quanto deu os gastinhos pequenos?',
      'cafezinho e lanche somados dá quanto?',
      'quantas comprinhas eu fiz?',
      'gastos pequenos que viram muito',
    ],
    keywords: ['gastinhos', 'pequenos', 'besteira', 'lanche', 'comprinhas', 'miúdos'],
    section: 'mes',
  }),
  panel({
    id: 'comparacao-mes-passado',
    title: 'Este mês x mês passado',
    summary: 'O gasto deste mês ao lado do anterior, categoria por categoria.',
    examples: [
      'gastei mais que mês passado?',
      'compara esse mês com o anterior',
      'diferença do mês passado pra esse',
      'em que eu gastei mais que no mês passado?',
    ],
    keywords: ['comparar', 'mês passado', 'anterior', 'diferença', 'comparação'],
    section: 'mes',
    periods: [],
  }),
  panel({
    id: 'mesmo-mes-ano-passado',
    title: 'Mesmo mês do ano passado',
    summary: 'Este mês comparado com o mesmo mês do ano anterior, por categoria.',
    examples: [
      'gastei mais que dezembro do ano passado?',
      'compara com o mesmo mês do ano passado',
      'como tava esse mês ano passado?',
      'ano passado nessa época eu gastava quanto?',
    ],
    keywords: ['ano passado', 'mesmo mês', 'comparar', 'ano anterior'],
    section: 'historico',
    periods: [],
  }),

  // --- Saldos --------------------------------------------------------------
  panel({
    id: 'saldo-bancos',
    title: 'Saldo nos bancos',
    summary: 'Quanto tem em cada conta que não é cartão, e o total.',
    examples: [
      'quanto eu tenho no banco?',
      'saldo de todas as contas',
      'quanto tenho guardado somando tudo?',
      'meu saldo total',
      'quanto tem em cada banco?',
    ],
    keywords: ['saldo', 'banco', 'contas', 'dinheiro', 'total', 'quanto tenho'],
    section: 'saldos',
    periods: [],
  }),
  panel({
    id: 'credito',
    title: 'Crédito',
    summary: 'Por cartão: a fatura aberta, o limite usado e o limite total.',
    examples: [
      'quanto tá a fatura do cartão?',
      'quanto do limite eu já usei?',
      'meu limite tá em quanto?',
      'quanto devo no cartão?',
      'fatura aberta de cada cartão',
    ],
    keywords: ['cartão', 'crédito', 'limite', 'fatura', 'devo'],
    section: 'saldos',
    periods: [],
  }),
  panel({
    id: 'medias-mensais',
    title: 'Médias mensais',
    summary: 'A média do saldo dos bancos no fim de cada mês e do gasto no cartão.',
    examples: [
      'quanto eu gasto por mês no cartão em média?',
      'média do meu saldo no fim do mês',
      'em média eu termino o mês com quanto?',
      'média mensal dos gastos',
    ],
    keywords: ['média', 'mensal', 'por mês', 'fim do mês', 'cartão'],
    section: 'saldos',
    periods: [],
  }),
  panel({
    id: 'parcelas-comprometidas',
    title: 'Parcelas comprometidas',
    summary: 'Quanto das próximas faturas já está preso em parcelas.',
    examples: [
      'quanto eu ainda devo de parcela?',
      'quanto das próximas faturas já tá comprometido?',
      'parcelas que ainda vão cair',
      'quando eu termino de pagar as parcelas?',
      'quanto tenho parcelado no total?',
    ],
    keywords: ['parcelas', 'parcelado', 'comprometido', 'próximas faturas', 'dívida'],
    section: 'saldos',
    periods: [],
  }),
  panel({
    id: 'salario-dura',
    title: 'Quanto o salário dura',
    summary: 'Em quantos dias o gasto alcançou o valor do último salário.',
    examples: [
      'meu salário dura quantos dias?',
      'em quantos dias eu torro o salário?',
      'o salário tá durando até o fim do mês?',
      'quando o dinheiro do salário acabou?',
    ],
    keywords: ['salário', 'dura', 'dias', 'acabou', 'pagamento'],
    section: 'saldos',
    periods: [],
  }),
  panel({
    id: 'se-tivesse-guardado',
    title: 'Se tivesse guardado',
    summary: 'Quanto um hábito custou e quanto teria rendido se o dinheiro fosse guardado.',
    examples: [
      'quanto eu teria se não gastasse com ifood?',
      'se eu tivesse guardado o dinheiro do lanche?',
      'quanto renderia o que gastei com besteira?',
      'quanto eu perdi de rendimento gastando nisso?',
    ],
    keywords: ['guardado', 'rendido', 'investido', 'economia', 'hábito', 'juros'],
    section: 'saldos',
  }),

  // --- Padrões -------------------------------------------------------------
  panel({
    id: 'dia-da-semana',
    title: 'Dia da semana',
    summary: 'Quanto gasta em média em cada dia da semana, e qual é o campeão.',
    examples: [
      'qual dia da semana eu mais gasto?',
      'sexta eu gasto mais?',
      'gasto por dia da semana',
      'que dia é mais perigoso pro meu bolso?',
    ],
    keywords: ['dia da semana', 'segunda', 'sexta', 'sábado', 'domingo', 'campeão'],
    section: 'padroes',
  }),
  panel({
    id: 'fim-de-semana',
    title: 'Fim de semana x dias úteis',
    summary: 'O gasto médio por dia no fim de semana ao lado dos dias úteis.',
    examples: [
      'gasto mais no fim de semana?',
      'fim de semana x dia útil',
      'quanto vai no sábado e domingo?',
      'meu fds sai caro?',
    ],
    keywords: ['fim de semana', 'fds', 'sábado', 'domingo', 'dias úteis'],
    section: 'padroes',
  }),
  panel({
    id: 'lugares',
    title: 'Lugares',
    summary: 'Onde mais compra: quantas vezes foi, quanto deixou, a primeira e a última vez.',
    examples: [
      'onde eu mais compro?',
      'qual lugar eu mais gasto?',
      'quantas vezes fui no mercado?',
      'loja que mais levou meu dinheiro',
      'lugar que eu mais frequento',
    ],
    keywords: ['lugar', 'loja', 'estabelecimento', 'onde', 'vezes', 'frequento'],
    section: 'padroes',
  }),
  panel({
    id: 'juros-e-tarifas',
    title: 'Juros e tarifas',
    summary: 'Quanto foi embora em juros, IOF, multa e tarifa, mês a mês.',
    examples: [
      'quanto eu paguei de juros?',
      'quanto gastei com tarifa e iof?',
      'dinheiro jogado fora com juros do cartão',
      'paguei multa esse ano?',
    ],
    keywords: ['juros', 'tarifa', 'iof', 'multa', 'anuidade', 'encargos'],
    section: 'padroes',
  }),
  panel({
    id: 'calendario-de-calor',
    title: 'Calendário de calor',
    summary: 'Cada dia pintado pelo tanto que gastou, com o dia mais pesado em destaque.',
    examples: [
      'qual foi meu dia mais gastão?',
      'em que dia eu mais gastei?',
      'calendário dos meus gastos',
      'mostra os dias que eu torrei dinheiro',
      'dia que eu mais gastei no ano',
    ],
    keywords: ['calendário', 'calor', 'dia', 'mais gastão', 'heatmap', 'mapa de calor', 'diário'],
    section: 'padroes',
  }),
  panel({
    id: 'assinaturas-mudaram',
    title: 'Assinaturas que mudaram',
    summary: 'Contas que voltam novas e as que subiram ou baixaram de preço.',
    examples: [
      'alguma assinatura aumentou?',
      'apareceu cobrança nova todo mês?',
      'netflix subiu de preço?',
      'assinaturas que mudaram de valor',
    ],
    keywords: ['assinatura', 'aumentou', 'preço', 'cobrança nova', 'reajuste', 'mensalidade'],
    section: 'padroes',
    periods: [],
  }),
  panel({
    id: 'sequencia-sem-gastar',
    title: 'Sequência sem gastar',
    summary: 'Quantos dias seguidos ficou sem gasto variável, agora e no recorde.',
    examples: [
      'quantos dias eu fiquei sem gastar?',
      'minha sequência sem gastar',
      'qual foi meu recorde de dias sem gasto?',
      'tô quantos dias sem comprar nada?',
    ],
    keywords: ['sequência', 'dias sem gastar', 'streak', 'economia', 'recorde'],
    section: 'padroes',
    periods: [],
  }),
  {
    id: 'horario-do-dia',
    title: 'Horário em que mais gasta',
    summary: 'O gasto por hora do dia.',
    examples: [
      'que horas eu mais gasto?',
      'gasto mais de manhã ou de noite?',
      'horário que eu mais compro',
      'gasto de madrugada',
    ],
    keywords: ['horário', 'hora', 'manhã', 'tarde', 'noite', 'madrugada'],
    section: 'padroes',
    place: { screen: 'panels', anchor: 'horario-do-dia' },
    periods: [],
    status: 'excluded',
    excludedReason: 'a fatura do Inter não traz a hora da compra',
  },

  // --- Histórico -----------------------------------------------------------
  panel({
    id: 'compra-mais-cara',
    title: 'Compra mais cara',
    summary: 'O maior gasto do período, em qualquer conta.',
    examples: [
      'qual foi minha compra mais cara?',
      'maior compra do ano',
      'o que eu comprei de mais caro?',
      'maior gasto que eu fiz',
    ],
    keywords: ['mais cara', 'maior compra', 'maior gasto', 'caro'],
    section: 'historico',
  }),
  panel({
    id: 'maior-pagamento',
    title: 'Maior pagamento',
    summary: 'A maior saída única da conta (Pix ou boleto), sem transferência e sem fatura.',
    examples: [
      'qual foi o maior pix que eu mandei?',
      'maior boleto que paguei',
      'maior pagamento que saiu da conta',
      'maior transferência pra alguém',
    ],
    keywords: ['pix', 'boleto', 'pagamento', 'maior', 'saída', 'transferência', 'mais alto'],
    section: 'historico',
  }),
  panel({
    id: 'meses-mais-pesados',
    title: 'Meses mais pesados',
    summary: 'Os meses do que mais gastou para o que menos.',
    examples: [
      'qual mês eu mais gastei?',
      'mês mais pesado do ano',
      'meses que eu mais gastei',
      'qual foi o mês mais tranquilo?',
    ],
    keywords: ['mês', 'pesado', 'mais gastei', 'leve', 'ranking de meses'],
    section: 'historico',
  }),
  panel({
    id: 'recordes',
    title: 'Recordes',
    summary: 'Dia mais gastão, maior compra, mês mais pesado e mais leve e a maior sequência.',
    examples: [
      'meus recordes de gasto',
      'bati algum recorde?',
      'qual foi meu recorde de gasto num dia?',
      'maiores marcas dos meus gastos',
    ],
    keywords: ['recorde', 'recordes', 'maior', 'bati', 'marca'],
    section: 'historico',
    periods: [],
  }),
  panel({
    id: 'primeira-e-ultima',
    title: 'Primeira e última vez',
    summary:
      'Quando gastou pela primeira e pela última vez num lugar ou categoria, e quantas vezes.',
    examples: [
      'quando foi a primeira vez que pedi ifood?',
      'última vez que fui no cinema',
      'desde quando eu pago academia?',
      'quantas vezes já comprei nessa loja?',
    ],
    keywords: ['primeira vez', 'última vez', 'desde quando', 'quantas vezes'],
    section: 'historico',
    periods: [],
  }),
  panel({
    id: 'conquistas',
    title: 'Conquistas',
    summary: 'As 8 conquistas: as que já liberou e quanto falta para as outras.',
    examples: [
      'minhas conquistas',
      'quais medalhas eu já ganhei?',
      'falta quanto pra próxima conquista?',
      'troféus do app',
    ],
    keywords: ['conquistas', 'medalhas', 'troféus', 'metas', 'progresso'],
    section: 'historico',
    periods: [],
  }),

  // --- Retrospectiva -------------------------------------------------------
  retro({
    id: 'retrospectiva',
    title: 'Retrospectiva',
    summary: 'O resumo do período em telas, no estilo das retrospectivas de fim de ano.',
    examples: [
      'mostra minha retrospectiva',
      'retrospectiva do ano',
      'resumo do meu ano em gastos',
      'meu wrapped',
      'como foi meu ano de dinheiro?',
    ],
    keywords: ['retrospectiva', 'wrapped', 'resumo do ano', 'stories', 'ano'],
  }),
  retro({
    id: 'retro-total',
    title: 'Total gasto',
    summary: 'Na retrospectiva: o total gasto no período e a média por dia.',
    examples: [
      'quanto eu gastei no ano todo?',
      'total gasto no ano',
      'gastei quanto em 2026?',
      'quanto deu tudo somado?',
    ],
    keywords: ['total', 'ano', 'tudo', 'somado', 'retrospectiva'],
  }),
  retro({
    id: 'retro-meses',
    title: 'Mês mais pesado e mais leve',
    summary: 'Na retrospectiva: o mês em que mais gastou e o mais tranquilo.',
    examples: [
      'mês mais pesado e mais leve do ano',
      'qual mês foi o pior do ano?',
      'melhor e pior mês',
      'mês que eu mais economizei',
    ],
    keywords: ['mês', 'pesado', 'leve', 'pior', 'melhor', 'retrospectiva'],
  }),
  retro({
    id: 'retro-dia-perigoso',
    title: 'Dia perigoso',
    summary: 'Na retrospectiva: o dia da semana que mais pesou no bolso.',
    examples: [
      'meu dia perigoso da semana',
      'que dia da semana mais me quebrou no ano?',
      'dia mais perigoso pro bolso',
      'dia da semana que eu mais gastei no ano',
    ],
    keywords: ['dia perigoso', 'dia da semana', 'retrospectiva'],
  }),
  retro({
    id: 'retro-lugar',
    title: 'Lugar do ano',
    summary: 'Na retrospectiva: o lugar onde mais gastou, fora as contas fixas, revelado ao tocar.',
    examples: [
      'lugar onde eu mais gastei no ano',
      'meu lugar do ano',
      'onde eu mais comprei esse ano?',
      'loja preferida do ano',
    ],
    keywords: ['lugar', 'loja', 'mais gastei', 'retrospectiva'],
  }),
  retro({
    id: 'retro-maior-compra',
    title: 'Maior compra de cada mês',
    summary: 'Na retrospectiva: a compra mais cara de cada mês.',
    examples: [
      'maior compra de cada mês',
      'o que eu comprei de mais caro em cada mês?',
      'maiores compras mês a mês',
      'compras grandes do ano',
    ],
    keywords: ['maior compra', 'cada mês', 'mês a mês', 'retrospectiva'],
  }),
  retro({
    id: 'retro-resumo',
    title: 'Resumo para salvar',
    summary: 'Na retrospectiva: o fechamento do período numa imagem para salvar.',
    examples: [
      'resumo da retrospectiva pra salvar',
      'imagem do meu ano',
      'quero salvar o resumo do ano',
      'card do resumo pra postar',
    ],
    keywords: ['resumo', 'imagem', 'salvar', 'compartilhar', 'retrospectiva'],
  }),
  retro({
    id: 'retro-recorde',
    title: 'Recorde novo',
    summary: 'Tela que só aparece quando um recorde foi batido nos últimos 7 dias.',
    examples: [
      'bati recorde essa semana?',
      'recorde novo de gasto',
      'tela de recorde',
      'quebrei algum recorde agora?',
    ],
    keywords: ['recorde', 'novo', 'semana', 'retrospectiva'],
    periods: [],
  }),

  // --- Telas que já existem ------------------------------------------------
  existing({
    id: 'painel-do-mes',
    title: 'Painel do mês',
    summary: 'A tela inicial: ritmo do gasto, previsão, comparativo e receitas do mês.',
    examples: [
      'como tá meu mês?',
      'resumo do mês',
      'tô gastando rápido demais?',
      'ritmo dos gastos do mês',
      'painel do mês',
    ],
    keywords: ['painel', 'início', 'mês', 'ritmo', 'previsão', 'resumo'],
    path: '/',
  }),
  existing({
    id: 'orcamento',
    title: 'Orçamento',
    summary: 'Os tetos de cada categoria e quanto já foi usado de cada um.',
    examples: [
      'como tá meu orçamento?',
      'quanto ainda posso gastar de mercado?',
      'estourei algum teto?',
      'limite por categoria',
    ],
    keywords: ['orçamento', 'teto', 'limite', 'meta', 'estourei'],
    path: '/orcamento',
  }),
  existing({
    id: 'fatura',
    title: 'Fatura do cartão',
    summary:
      'A fatura de cada cartão, com fechamento, vencimento e parcelas; abre pela conta do cartão.',
    examples: [
      'ver a fatura do cartão',
      'quando fecha minha fatura?',
      'o que tem na fatura desse mês?',
      'vencimento do cartão',
    ],
    keywords: ['fatura', 'cartão', 'vencimento', 'fechamento'],
    path: '/contas',
  }),
  existing({
    id: 'raio-x',
    title: 'Raio-X do dinheiro perdido',
    summary: 'O dinheiro que foi embora em juros, multas e tarifas, e o plano para sair da dívida.',
    examples: [
      'raio-x do dinheiro perdido',
      'quanto eu perco com juros?',
      'plano pra quitar dívida',
      'onde tô perdendo dinheiro?',
    ],
    keywords: ['raio-x', 'perdido', 'juros', 'dívida', 'quitar'],
    path: '/raio-x',
  }),
  existing({
    id: 'contas-que-voltam',
    title: 'Contas que voltam',
    summary: 'As cobranças que se repetem todo mês ou todo ano e quanto guardar para as anuais.',
    examples: [
      'minhas contas fixas',
      'o que eu pago todo mês?',
      'cobranças que se repetem',
      'quanto guardar pras contas do ano?',
    ],
    keywords: ['contas fixas', 'recorrentes', 'todo mês', 'assinaturas', 'anuais'],
    path: '/contas-que-voltam',
  }),
  existing({
    id: 'fechamento',
    title: 'Fechamento do mês',
    summary: 'O ritual de 5 minutos para fechar o mês que acabou e ajustar os tetos.',
    examples: [
      'fechar o mês',
      'fechamento do mês passado',
      'revisão do mês que acabou',
      'ajustar o orçamento do próximo mês',
    ],
    keywords: ['fechamento', 'fechar', 'ritual', 'mês passado', 'revisão'],
    path: '/fechamento',
  }),
  existing({
    id: 'a-receber',
    title: 'A receber',
    summary: 'Quem deve dinheiro e quanto falta receber dos reembolsos.',
    examples: [
      'quem tá me devendo?',
      'quanto tenho pra receber?',
      'reembolsos em aberto',
      'cobrar quem me deve',
    ],
    keywords: ['receber', 'devendo', 'reembolso', 'cobrar', 'dívida'],
    path: '/a-receber',
  }),
  existing({
    id: 'antes-de-comprar',
    title: 'Antes de comprar',
    summary: '"Cabe no bolso?" e a geladeira de desejos.',
    examples: [
      'cabe no bolso comprar isso?',
      'posso comprar um tênis de 300?',
      'minha lista de desejos',
      'vale a pena comprar agora?',
    ],
    keywords: ['comprar', 'cabe no bolso', 'desejos', 'geladeira', 'posso'],
    path: '/antes-de-comprar',
  }),
]

/** Todos os ids, na ordem do catálogo; serve de enum para a lupa. */
export const CATALOG_IDS = CATALOG.map((e) => e.id) as unknown as readonly [string, ...string[]]

const BY_ID = new Map(CATALOG.map((e) => [e.id, e]))

/** A entrada pelo id; undefined se não existe. */
export function catalogEntry(id: string): CatalogEntry | undefined {
  return BY_ID.get(id)
}
