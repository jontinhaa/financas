/** O catálogo da lupa nas telas daqui. O que não está na lista é um painel. */
import type { Href } from 'expo-router'

const SCREENS: Readonly<Record<string, Href>> = {
  'painel-do-mes': '/',
  orcamento: '/orcamento',
  fatura: '/contas',
  'saldo-bancos': '/contas',
  credito: '/contas',
  'raio-x': { pathname: '/paineis', params: { painel: 'juros-e-tarifas' } },
  'contas-que-voltam': '/contas-a-pagar',
  fechamento: '/fechamento',
  'a-receber': '/te-devem',
  'antes-de-comprar': '/planos',
  retrospectiva: '/retrospectiva',
}

export const screenHref = (id: string): Href =>
  SCREENS[id] ??
  (id.startsWith('retro-') ? '/retrospectiva' : { pathname: '/paineis', params: { painel: id } })
