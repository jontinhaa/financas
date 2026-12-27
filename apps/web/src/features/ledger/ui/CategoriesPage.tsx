import type { TransactionKind } from '@financas/core'
import { ListChecks, Plus, Tags } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { buildCategoryTree, categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Category } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { CategoryForm } from './CategoryForm.tsx'
import { KindToggle } from './KindToggle.tsx'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'

const TAB_LABELS: Record<TransactionKind, string> = { expense: 'Gastos', income: 'Receitas' }

export function CategoriesPage() {
  return (
    <LedgerGate>
      <Categories />
    </LedgerGate>
  )
}

type Notice = { kind: 'ok' | 'warning'; text: string } | { kind: 'error'; code: LedgerErrorCode }

function Categories() {
  const gateway = useLedgerGateway()
  const { categories, reload } = useLedgerData()
  const [kind, setKind] = useState<TransactionKind>('expense')
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const active = categories.filter((c) => c.archivedAt === null)
  const archived = categories.filter((c) => c.archivedAt !== null && c.kind === kind)
  const tree = buildCategoryTree(active, kind)
  // Mãe possível: principal, ativa e do mesmo tipo. A mãe atual entra mesmo
  // arquivada, para salvar o nome não tirar a subcategoria de dentro dela.
  const parentsFor = (self?: Category) =>
    categories.filter(
      (c) =>
        c.kind === kind &&
        c.parentId === null &&
        c.id !== self?.id &&
        (c.archivedAt === null || c.id === self?.parentId),
    )

  function done(text: string) {
    setNotice({ kind: 'ok', text })
    setCreating(false)
    setEditingId(null)
    reload()
  }

  async function setArchived(category: Category, archive: boolean) {
    if (archive && active.some((c) => c.parentId === category.id)) {
      setNotice({
        kind: 'warning',
        text: `“${category.name}” tem subcategorias ativas. Arquive ou mova as subcategorias antes.`,
      })
      return
    }
    const result = await gateway.setCategoryArchived(category.id, archive)
    if (result.ok) {
      done(archive ? `“${category.name}” foi arquivada.` : `“${category.name}” voltou.`)
    } else {
      setNotice({ kind: 'error', code: result.error })
    }
  }

  function renderItem(category: Category) {
    if (editingId === category.id) {
      return (
        <div className="flex flex-col gap-4 py-3">
          <CategoryForm
            kind={kind}
            initial={category}
            parents={parentsFor(category)}
            hasChildren={categories.some((c) => c.parentId === category.id)}
            onCancel={() => {
              setEditingId(null)
            }}
            onSubmit={async (input) => {
              const result = await gateway.updateCategory(category.id, {
                name: input.name,
                parentId: input.parentId,
              })
              if (result.ok) done(`Categoria “${input.name}” salva.`)
              return result
            }}
          />
          <div className="border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void setArchived(category, true)
              }}
            >
              Arquivar
            </Button>
          </div>
        </div>
      )
    }
    return (
      <div className="flex items-center justify-between gap-4 py-2">
        <span className="min-w-0 truncate">{category.name}</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Editar ${category.name}`}
          onClick={() => {
            setEditingId(category.id)
            setCreating(false)
            setNotice(null)
          }}
        >
          Editar
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Categorias"
        description="Para saber para onde vai e de onde vem o dinheiro."
        action={
          !creating && (
            <Button
              variant="outline"
              onClick={() => {
                setCreating(true)
                setEditingId(null)
                setNotice(null)
              }}
            >
              <Plus aria-hidden />
              Nova categoria
            </Button>
          )
        }
      />

      <nav aria-label="Mais sobre categorias" className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to={PATHS.rules}>
            <ListChecks aria-hidden />
            Regras de categoria
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to={PATHS.tags}>
            <Tags aria-hidden />
            Tags
          </Link>
        </Button>
      </nav>

      <KindToggle
        name="aba-categorias"
        legend="Mostrar categorias de"
        labels={TAB_LABELS}
        value={kind}
        onChange={(next) => {
          setKind(next)
          setEditingId(null)
          setCreating(false)
        }}
      />

      {notice?.kind === 'ok' && <Alert>{notice.text}</Alert>}
      {notice?.kind === 'warning' && <Alert variant="warning">{notice.text}</Alert>}
      {notice?.kind === 'error' && <LedgerError code={notice.code} />}

      {creating && (
        <Card aria-labelledby="nova-categoria">
          <CardHeader>
            <h2 id="nova-categoria" className="text-lg font-semibold tracking-tight">
              Nova categoria de {kind === 'expense' ? 'gasto' : 'receita'}
            </h2>
          </CardHeader>
          <CardContent>
            <CategoryForm
              kind={kind}
              parents={parentsFor()}
              onCancel={() => {
                setCreating(false)
              }}
              onSubmit={async (input) => {
                const result = await gateway.createCategory(input)
                if (result.ok) done(`Categoria “${result.value.name}” criada.`)
                return result
              }}
            />
          </CardContent>
        </Card>
      )}

      <Card aria-labelledby="lista-categorias">
        <CardHeader>
          <h2 id="lista-categorias" className="text-lg font-semibold tracking-tight">
            {TAB_LABELS[kind]}
          </h2>
        </CardHeader>
        <CardContent>
          {tree.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma categoria ativa aqui.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {tree.map(({ category, children }) => (
                <li key={category.id}>
                  {renderItem(category)}
                  {children.length > 0 && (
                    <ul
                      aria-label={`Subcategorias de ${category.name}`}
                      className="mb-2 ml-4 flex flex-col border-l pl-4"
                    >
                      {children.map((child) => (
                        <li key={child.id} className="text-sm">
                          {renderItem(child)}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {archived.length > 0 && (
        <details className="rounded-2xl border bg-card px-4 py-1">
          <summary className="cursor-pointer py-3 text-sm font-medium">
            Arquivadas ({archived.length})
          </summary>
          <ul className="flex flex-col divide-y border-t">
            {archived.map((category) => (
              <li key={category.id} className="flex items-center justify-between gap-4 py-3">
                <span className="min-w-0 truncate">{categoryLabel(category, categories)}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void setArchived(category, false)
                  }}
                >
                  Desarquivar
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
