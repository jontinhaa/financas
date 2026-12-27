/**
 * Teste de contrato do catálogo (plano dos painéis, seções 3.4 e 4.1). A lupa,
 * os links e as telas dependem destas garantias.
 */
import { describe, expect, it } from 'vitest'

import { CATALOG, CATALOG_IDS, catalogEntry } from './catalog.ts'
import { WRAPPED_SCREEN_IDS } from './wrapped.ts'

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Os ids da tabela 3.3 do plano: cada função tem a sua entrada. */
const PANEL_IDS = [
  'pizza-do-mes',
  'ranking-categorias',
  'saldo-bancos',
  'credito',
  'medias-mensais',
  'dia-da-semana',
  'compra-mais-cara',
  'maior-pagamento',
  'meses-mais-pesados',
  'quanto-passou',
  'recordes',
  'projecao-do-mes',
  'parcelas-comprometidas',
  'fixos-x-variaveis',
  'gastinhos',
  'lugares',
  'juros-e-tarifas',
  'calendario-de-calor',
  'comparacao-mes-passado',
  'mesmo-mes-ano-passado',
  'salario-dura',
  'fim-de-semana',
  'primeira-e-ultima',
  'assinaturas-mudaram',
  'se-tivesse-guardado',
  'sequencia-sem-gastar',
  'conquistas',
]

describe('catálogo', () => {
  it('ids únicos e em kebab-case', () => {
    expect(new Set(CATALOG_IDS).size).toBe(CATALOG.length)
    for (const id of CATALOG_IDS) expect(id).toMatch(KEBAB)
  })

  it('toda entrada tem de 4 a 8 exemplos, sem repetir, e palavras-chave', () => {
    for (const entry of CATALOG) {
      expect(entry.examples.length, entry.id).toBeGreaterThanOrEqual(4)
      expect(entry.examples.length, entry.id).toBeLessThanOrEqual(8)
      expect(new Set(entry.examples).size, entry.id).toBe(entry.examples.length)
      expect(entry.keywords.length, entry.id).toBeGreaterThan(0)
      expect(entry.title.trim(), entry.id).not.toBe('')
      expect(entry.summary.trim(), entry.id).not.toBe('')
    }
  })

  it('nenhuma pergunta de exemplo aparece em duas entradas', () => {
    const seen = new Map<string, string>()
    for (const entry of CATALOG) {
      for (const example of entry.examples) {
        const key = example.toLowerCase()
        expect(seen.get(key), `"${example}" em ${entry.id}`).toBeUndefined()
        seen.set(key, entry.id)
      }
    }
  })

  it('só a entrada excluída tem motivo, e toda excluída tem', () => {
    for (const entry of CATALOG) {
      if (entry.status === 'excluded') expect(entry.excludedReason?.trim(), entry.id).toBeTruthy()
      else expect(entry.excludedReason, entry.id).toBeUndefined()
    }
    expect(catalogEntry('horario-do-dia')?.status).toBe('excluded')
  })

  it('soon e excluded nunca apontam para uma tela que já existe', () => {
    for (const entry of CATALOG) {
      if (entry.status !== 'ready') expect(entry.place.screen, entry.id).not.toBe('existing')
    }
  })

  it('tela que já existe é ready e sem filtro de período', () => {
    for (const entry of CATALOG.filter((e) => e.place.screen === 'existing')) {
      expect(entry.status, entry.id).toBe('ready')
      expect(entry.periods, entry.id).toEqual([])
    }
  })

  it('painéis e retrospectiva estão prontos, com âncora igual ao id', () => {
    for (const entry of CATALOG) {
      if (entry.place.screen === 'existing' || entry.status === 'excluded') continue
      expect(entry.status, entry.id).toBe('ready')
      expect(entry.place.anchor, entry.id).toBe(entry.id)
    }
  })

  it('cobre todas as funções da tabela 3.3 e todas as telas da retrospectiva', () => {
    for (const id of PANEL_IDS) expect(catalogEntry(id)?.place.screen, id).toBe('panels')
    for (const id of WRAPPED_SCREEN_IDS) expect(catalogEntry(id)?.place.screen, id).toBe('wrapped')
    expect(catalogEntry('retrospectiva')?.place.screen).toBe('wrapped')
  })

  it('o texto do catálogo não traz valor em reais (vai para a IA)', () => {
    for (const entry of CATALOG) {
      const text = [entry.title, entry.summary, ...entry.keywords].join(' ')
      // Só o limite padrão do gastinho, que é do app e não da pessoa.
      expect(text.replace('R$ 20', ''), entry.id).not.toMatch(/R\$\s?\d/)
    }
  })
})
