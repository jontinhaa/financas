/**
 * MCP local (ADR 0029) contra o Supabase local: login com senha + TOTP,
 * ferramentas de ponta a ponta pela sessão da própria pessoa, recusa de
 * sessão sem 2FA e isolamento entre duas pessoas. Nada aqui usa chave
 * secreta: o MCP só tem a publishable.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import { createFinancasClient, openStore, type SessionStorage } from '../../apps/mcp/src/client.ts'
import { login } from '../../apps/mcp/src/login.ts'
import { StoreError } from '../../apps/mcp/src/store.ts'
import { createSupabaseStore } from '../../apps/mcp/src/supabaseStore.ts'
import { TOOLS, type ToolContext } from '../../apps/mcp/src/tools.ts'
import { createReadyUser, env, newClient, PASSWORD, totp, type ReadyUser } from './support.ts'

function memoryStorage(): SessionStorage & { keys: () => string[] } {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
    keys: () => [...data.keys()],
  }
}

function toolsFor(user: ReadyUser) {
  const store = createSupabaseStore(user.client)
  const ctx: ToolContext = {
    getStore: () => Promise.resolve(store),
    now: () => new Date(),
  }
  return (name: string, args: unknown = {}) => {
    const tool = TOOLS.find((t) => t.name === name)
    if (tool === undefined) throw new Error(name)
    return tool.call(ctx, args)
  }
}

const idOf = (text: string) => /id ([0-9a-f-]{36})/.exec(text)?.[1] ?? ''
const tokenOf = (text: string) => /confirmacao: "([^"]+)"/.exec(text)?.[1] ?? ''

describe('MCP local contra o Supabase', () => {
  let ana: ReadyUser
  let bia: ReadyUser

  beforeAll(async () => {
    ana = await createReadyUser('mcp-ana')
    bia = await createReadyUser('mcp-bia')
    const { error } = await ana.client.from('accounts').insert({ name: 'Bolso', kind: 'cash' })
    if (error) throw new Error(`conta: ${error.code}`)
  })

  it('entra com senha + TOTP e só então abre a porta de dados', async () => {
    const storage = memoryStorage()
    const client = createFinancasClient(env.url, env.publishableKey, storage)
    await expect(openStore(client)).rejects.toMatchObject({ code: 'signed_out' })

    const result = await login(client, {
      email: () => Promise.resolve(ana.email),
      password: () => Promise.resolve(PASSWORD),
      code: () => totp(ana.secret),
      say: () => undefined,
    })
    expect(result).toEqual({ ok: true })
    expect(storage.keys()).toEqual(['financas-mcp'])
    const accounts = await (await openStore(client)).listAccounts()
    expect(accounts.map((a) => a.name)).toContain('Bolso')
  })

  it('código errado: não sobra sessão só de senha', async () => {
    const storage = memoryStorage()
    const client = createFinancasClient(env.url, env.publishableKey, storage)
    const result = await login(client, {
      email: () => Promise.resolve(ana.email),
      password: () => Promise.resolve(PASSWORD),
      code: () => Promise.resolve('000000'),
      say: () => undefined,
    })
    expect(result).toEqual({ ok: false, reason: 'wrong_code' })
    await expect(openStore(client)).rejects.toMatchObject({ code: 'signed_out' })
  })

  it('sessão só de senha (aal1): openStore recusa e o banco não grava', async () => {
    const client = newClient()
    const { error } = await client.auth.signInWithPassword({ email: ana.email, password: PASSWORD })
    expect(error).toBeNull()
    await expect(openStore(client)).rejects.toMatchObject({ code: 'signed_out' })

    const store = createSupabaseStore(client)
    expect(await store.listAccounts()).toEqual([])
    const accountId = (await createSupabaseStore(ana.client).listAccounts())[0]?.id ?? ''
    const attempt = store.createTransaction({
      accountId,
      categoryId: null,
      amountCents: -100,
      occurredOn: '2026-12-01',
      description: 'Teste',
    })
    await expect(attempt).rejects.toBeInstanceOf(StoreError)
  })

  it('lança, lista, resume, edita e exclui pelas ferramentas', async () => {
    const call = toolsFor(ana)
    const created = await call('lancar', { frase: 'almoço 32,50 bolso' })
    expect(created).toContain('Almoço · -R$ 32,50 · Bolso')
    const id = idOf(created)

    expect(await call('listar_lancamentos', { busca: 'almoço' })).toContain(id)
    expect(await call('resumo_do_mes')).toContain('- Gastos: R$ 32,50')
    await expect(call('lancar', { frase: 'almoço 32,50 bolso' })).rejects.toThrow('Já está lançado')

    const edited = await call('editar_lancamento', { id, valor: '40', categoria: 'alimentação' })
    expect(edited).toContain('Agora:')
    expect(edited).toContain('-R$ 40,00 · Bolso · Alimentação')

    const preview = await call('excluir_lancamento', { id })
    expect(preview).toContain('Nada foi excluído ainda')
    expect(await call('listar_lancamentos', { busca: 'almoço' })).toContain(id)
    await expect(call('excluir_lancamento', { id, confirmacao: 'inventado' })).rejects.toThrow(
      'não vale',
    )
    expect(await call('excluir_lancamento', { id, confirmacao: tokenOf(preview) })).toContain(
      'Excluído',
    )
    expect(await call('listar_lancamentos', { busca: 'almoço' })).not.toContain(id)
  })

  it('a outra pessoa não vê nem mexe no lançamento', async () => {
    const created = await toolsFor(ana)('lancar', { frase: 'cinema 25 bolso' })
    const id = idOf(created)
    const biaStore = createSupabaseStore(bia.client)
    expect(await biaStore.getTransaction(id)).toBeNull()
    expect(await biaStore.previewDelete(id)).toBeNull()
    expect(await biaStore.confirmDelete(id, 'qualquer')).toBe('expired')
    // Nem com o código da Ana: a prévia é da pessoa e do lançamento.
    const token = tokenOf(await toolsFor(ana)('excluir_lancamento', { id }))
    expect(await biaStore.confirmDelete(id, token)).toBe('expired')
    await expect(toolsFor(bia)('excluir_lancamento', { id, confirmacao: token })).rejects.toThrow(
      'Não achei',
    )
    expect(await createSupabaseStore(ana.client).getTransaction(id)).not.toBeNull()
  })
})
