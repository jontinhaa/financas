import { describe, expect, it } from 'vitest'

import { handleMessage, type ServerOptions } from './protocol.ts'
import { StoreError } from './store.ts'
import { createFakeStore } from './testing.ts'
import { TOOLS } from './tools.ts'

function server(
  getStore = () => Promise.resolve(createFakeStore()),
): ServerOptions & { logs: string[] } {
  const logs: string[] = []
  return {
    tools: TOOLS,
    context: {
      getStore,
      now: () => new Date('2026-12-14T15:00:00Z'),
    },
    log: (m) => logs.push(m),
    logs,
  }
}

describe('protocolo MCP', () => {
  it('initialize devolve a versão pedida quando suportada', async () => {
    const response = await handleMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      server(),
    )
    expect(response?.result).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'financas' },
    })
  })

  it('initialize com versão desconhecida devolve a mais nova', async () => {
    const response = await handleMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
      server(),
    )
    expect(response?.result).toMatchObject({ protocolVersion: '2025-11-25' })
  })

  it('notificação não tem resposta', async () => {
    expect(
      await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, server()),
    ).toBeNull()
  })

  it('lista as sete ferramentas com esquema e marca só a exclusão como destrutiva', async () => {
    const response = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, server())
    const tools = (
      response?.result as {
        tools: {
          name: string
          inputSchema: { type: string }
          annotations: { destructiveHint: boolean }
        }[]
      }
    ).tools
    expect(tools.map((t) => t.name)).toEqual([
      'contas_e_categorias',
      'listar_lancamentos',
      'resumo_do_mes',
      'orcamento_do_mes',
      'lancar',
      'editar_lancamento',
      'excluir_lancamento',
    ])
    for (const tool of tools) expect(tool.inputSchema.type).toBe('object')
    expect(tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name)).toEqual([
      'excluir_lancamento',
    ])
  })

  it('chama ferramenta e devolve texto', async () => {
    const response = await handleMessage(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'contas_e_categorias', arguments: {} },
      },
      server(),
    )
    expect(response?.result).toMatchObject({ isError: false })
  })

  it('entrada inválida vira erro da ferramenta, legível', async () => {
    const response = await handleMessage(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'excluir_lancamento', arguments: { id: 'x' } },
      },
      server(),
    )
    const result = response?.result as { isError: boolean; content: { text: string }[] }
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('id de lançamento inválido')
  })

  it('sem login, a ferramenta pede pnpm mcp:entrar e o log não leva dado', async () => {
    const options = server(() => Promise.reject(new StoreError('signed_out')))
    const response = await handleMessage(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'resumo_do_mes', arguments: { mes: '2026-12' } },
      },
      options,
    )
    const result = response?.result as { isError: boolean; content: { text: string }[] }
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('pnpm mcp:entrar')
    expect(options.logs).toEqual(['resumo_do_mes: erro do banco (signed_out)'])
  })

  it('no conector do Claude, o erro manda reconectar, sem citar o terminal', async () => {
    for (const code of ['signed_out', 'not_allowed'] as const) {
      const options = {
        ...server(() => Promise.reject(new StoreError(code))),
        transport: 'http' as const,
      }
      const response = await handleMessage(
        {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'resumo_do_mes', arguments: { mes: '2026-12' } },
        },
        options,
      )
      const text = (response?.result as { content: { text: string }[] }).content[0]?.text
      expect(text).toMatch(/reconecte o conector/i)
      expect(text).not.toContain('pnpm')
    }
  })

  it('erro inesperado não vaza a mensagem', async () => {
    const options = server(() => Promise.reject(new Error('detalhe interno com dado')))
    const response = await handleMessage(
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'contas_e_categorias' } },
      options,
    )
    const text = (response?.result as { content: { text: string }[] }).content[0]?.text ?? ''
    expect(text).not.toContain('detalhe interno')
    expect(options.logs.join()).not.toContain('detalhe interno')
  })

  it('ferramenta e método desconhecidos', async () => {
    const tool = await handleMessage(
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'apagar_tudo' } },
      server(),
    )
    expect(tool?.error?.code).toBe(-32602)
    const method = await handleMessage(
      { jsonrpc: '2.0', id: 8, method: 'resources/list' },
      server(),
    )
    expect(method?.error?.code).toBe(-32601)
    const ping = await handleMessage({ jsonrpc: '2.0', id: 9, method: 'ping' }, server())
    expect(ping?.result).toEqual({})
  })

  it('mensagem fora do JSON-RPC', async () => {
    expect((await handleMessage([1, 2], server()))?.error?.code).toBe(-32600)
    expect(
      (await handleMessage({ jsonrpc: '2.0', id: {}, method: 'ping' }, server()))?.error?.code,
    ).toBe(-32600)
  })
})
