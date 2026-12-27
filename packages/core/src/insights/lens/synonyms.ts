/**
 * Dicionário do jeito que o Jhonatan fala (ADR 0037). Cada palavra da pergunta,
 * já normalizada, puxa as palavras do catálogo que querem dizer a mesma coisa.
 * As palavras puxadas entram na busca com peso menor que as que ele escreveu,
 * para o sinônimo ajudar a achar e não passar na frente do que foi dito.
 *
 * É a "expansão da consulta" que as notas do JusBot deixaram como trabalho
 * futuro (tcc_notes, seção 13), feita aqui com um dicionário fechado, sem IA.
 */
import { normalizeLensText } from './normalize.ts'

/** Peso das palavras que vieram de sinônimo. */
export const SYNONYM_WEIGHT = 0.5

const GROUPS: readonly (readonly [readonly string[], readonly string[]])[] = [
  // gastar
  [
    [
      'torrei',
      'torro',
      'torrar',
      'torrando',
      'torrou',
      'queimei',
      'queimar',
      'esbanjei',
      'gastao',
      'gastona',
      'gastador',
      'gastadeira',
    ],
    ['gastei', 'gasto'],
  ],
  [
    ['grana', 'bufunfa', 'dindin', 'dinheirinho', 'money', 'reais', 'real', 'conto', 'contos'],
    ['dinheiro'],
  ],
  [
    ['caro', 'carissimo', 'cara', 'salgado', 'salgada'],
    ['cara', 'maior'],
  ],
  [
    ['barato', 'leve', 'tranquilo', 'tranquila', 'melhor'],
    ['leve', 'tranquilo'],
  ],
  [
    ['pior', 'pesado', 'pesada', 'apertado', 'apertada'],
    ['pesado', 'pior'],
  ],
  // cartão e fatura
  [
    ['cartao', 'cartoes', 'credito', 'card', 'nubank', 'roxinho', 'inter'],
    ['cartao', 'credito', 'fatura'],
  ],
  [
    ['fatura', 'faturas', 'fatur'],
    ['fatura', 'cartao'],
  ],
  [['limite', 'limites'], ['limite']],
  [
    [
      'parcela',
      'parcelas',
      'parcelinha',
      'parcelinhas',
      'prestacao',
      'prestacoes',
      'parcelado',
      'parcelei',
    ],
    ['parcelas', 'parcelado'],
  ],
  // contas e saldo
  [
    ['saldo', 'saldos', 'extrato', 'conta', 'contas', 'bancos', 'banco'],
    ['saldo', 'banco', 'contas'],
  ],
  [
    ['guardado', 'guardei', 'poupanca', 'reserva', 'economias'],
    ['guardado', 'economia'],
  ],
  [
    ['economizar', 'economizei', 'economia', 'poupar', 'poupei', 'guardar'],
    ['economia', 'guardado', 'sem gastar'],
  ],
  [
    ['render', 'rendeu', 'rendimento', 'renderia', 'investido', 'investir', 'aplicado'],
    ['rendido', 'renderia', 'rendimento'],
  ],
  // pagamentos
  [
    ['pix', 'pixs', 'transferi', 'transferencia', 'mandei'],
    ['pix', 'pagamento', 'transferencia'],
  ],
  [
    ['boleto', 'boletos'],
    ['boleto', 'pagamento'],
  ],
  [['salario', 'salarios', 'holerite', 'contracheque', 'ordenado'], ['salario']],
  [
    [
      'juros',
      'juro',
      'iof',
      'multa',
      'multas',
      'tarifa',
      'tarifas',
      'taxa',
      'taxas',
      'anuidade',
      'encargos',
    ],
    ['juros', 'tarifa', 'iof', 'multa'],
  ],
  [
    ['divida', 'dividas', 'devo', 'devendo', 'endividado', 'quitar'],
    ['divida', 'devo'],
  ],
  [
    ['reembolso', 'reembolsos', 'emprestei', 'emprestimo', 'cobrar', 'receber'],
    ['receber', 'reembolso', 'devendo'],
  ],
  // assinaturas e fixos
  [
    [
      'assinatura',
      'assinaturas',
      'mensalidade',
      'mensalidades',
      'streaming',
      'netflix',
      'spotify',
      'prime',
      'disney',
      'youtube',
      'icloud',
    ],
    ['assinatura', 'mensalidade'],
  ],
  [
    ['fixo', 'fixos', 'fixa', 'fixas', 'recorrente', 'recorrentes'],
    ['fixo', 'contas fixas', 'recorrentes'],
  ],
  [
    ['aumentou', 'subiu', 'reajuste', 'reajustou', 'encareceu', 'mudou'],
    ['aumentou', 'subiu', 'mudaram'],
  ],
  // categorias e lugares
  [
    ['categoria', 'categorias', 'setor', 'setores', 'area', 'areas'],
    ['categoria', 'categorias'],
  ],
  [
    [
      'pizza',
      'fatia',
      'fatias',
      'torta',
      'porcentagem',
      'percentual',
      'cento',
      'porcento',
      'divisao',
      'distribuicao',
    ],
    ['pizza', 'fatias', 'porcentagem'],
  ],
  [
    ['ranking', 'top', 'podio'],
    ['ranking', 'top'],
  ],
  [
    ['comida', 'alimentacao', 'restaurante', 'restaurantes'],
    ['categoria', 'mercado'],
  ],
  [['mercado', 'supermercado', 'mercadinho', 'feira', 'atacadao', 'assai'], ['mercado']],
  [
    [
      'lugar',
      'lugares',
      'loja',
      'lojas',
      'estabelecimento',
      'role',
      'roles',
      'frequento',
      'visitei',
      'visitado',
    ],
    ['lugar', 'loja', 'frequento'],
  ],
  [
    [
      'ifood',
      'delivery',
      'lanche',
      'lanches',
      'besteira',
      'besteiras',
      'bobagem',
      'bobagens',
      'cafezinho',
      'cafe',
      'comprinha',
      'comprinhas',
      'miudo',
      'miudos',
      'pequeno',
      'pequenos',
    ],
    ['gastinhos', 'besteira', 'lanche', 'pequenos'],
  ],
  [
    ['azul', 'vermelho', 'positivo', 'negativo', 'sobrou', 'sobra', 'faltou', 'lucro', 'prejuizo'],
    ['positivo', 'negativo'],
  ],
  // tempo
  [['diario', 'diaria'], ['dia']],
  [
    ['segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo', 'semana'],
    ['dia da semana'],
  ],
  [
    ['fds', 'findi', 'finde', 'weekend', 'sabadao', 'domingao'],
    ['fim de semana', 'sabado', 'domingo'],
  ],
  [['util', 'uteis'], ['dias uteis']],
  [
    ['calendario', 'heatmap', 'calor', 'mapa'],
    ['calendario', 'calor'],
  ],
  [
    [
      'hora',
      'horas',
      'horario',
      'horarios',
      'manha',
      'tarde',
      'noite',
      'madrugada',
      'noitada',
      'meianoite',
      'cedo',
    ],
    ['horario', 'hora'],
  ],
  [
    ['previsao', 'projecao', 'estimativa', 'projetar', 'prever', 'ritmo'],
    ['projecao', 'previsao', 'ritmo'],
  ],
  [['media', 'medias', 'normalmente', 'geralmente'], ['media']],
  [['ano', 'anual', 'anos'], ['ano']],
  [['mes', 'meses', 'mensal'], ['mes']],
  // marcas e retrospectiva
  [
    ['recorde', 'recordes', 'marca', 'marcas', 'quebrei', 'bati', 'batido'],
    ['recorde', 'recordes', 'bati'],
  ],
  [
    ['retrospectiva', 'wrapped', 'rewind', 'retro', 'stories', 'story'],
    ['retrospectiva', 'wrapped'],
  ],
  [
    ['sequencia', 'streak', 'seguidos', 'seguidas', 'ofensiva'],
    ['sequencia', 'streak'],
  ],
  [
    [
      'conquista',
      'conquistas',
      'medalha',
      'medalhas',
      'trofeu',
      'trofeus',
      'badge',
      'badges',
      'selo',
      'selos',
    ],
    ['conquistas', 'medalhas'],
  ],
  [
    ['primeira', 'primeiro', 'ultima', 'ultimo', 'desde'],
    ['primeira vez', 'ultima vez'],
  ],
  [
    ['orcamento', 'orcamentos', 'budget', 'teto', 'tetos', 'meta', 'metas', 'estourei', 'estourou'],
    ['orcamento', 'teto'],
  ],
  [
    ['desejo', 'desejos', 'wishlist', 'cabe', 'bolso', 'comprar'],
    ['cabe no bolso', 'desejos'],
  ],
  [
    ['fechar', 'fechamento', 'fechei', 'revisao', 'revisar', 'balanco'],
    ['fechamento', 'fechar'],
  ],
  [
    ['resumo', 'salvar', 'compartilhar', 'postar', 'print', 'imagem', 'card'],
    ['resumo', 'imagem', 'salvar'],
  ],
  [
    [
      'entrou',
      'entrada',
      'entradas',
      'recebi',
      'ganhei',
      'saiu',
      'saida',
      'saidas',
      'movimentei',
      'movimentacao',
      'fluxo',
    ],
    ['entrou', 'saiu', 'movimentacao'],
  ],
]

const LOOKUP: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>()
  for (const [from, to] of GROUPS) {
    const targets = to.flatMap((t) => normalizeLensText(t).split(' '))
    for (const word of from) {
      const key = normalizeLensText(word)
      const list = map.get(key) ?? []
      for (const t of targets) if (t !== key && !list.includes(t)) list.push(t)
      map.set(key, list)
    }
  }
  return map
})()

/** Hora escrita como "22h", "8h30" ou "10hrs". */
const HOUR = /^\d{1,2}h(?:\d{2}|rs?)?$/

/**
 * Palavras do catálogo que a palavra da pergunta puxa. A palavra já vem
 * normalizada (sem acento, minúscula). Devolve [] quando não há sinônimo.
 */
export function synonymsOf(word: string): readonly string[] {
  if (HOUR.test(word)) return ['horario', 'hora']
  return LOOKUP.get(word) ?? []
}

/** Todas as palavras que o dicionário conhece, para corrigir digitação. */
export const SYNONYM_KEYS: readonly string[] = [...LOOKUP.keys()]
