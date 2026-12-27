import { useCallback, useState } from 'react'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import {
  buildCategoryTree,
  categoryLabel,
  selectableCategories,
} from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { CategoryRule } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from './BackLink.tsx'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'

export function RulesPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.categories} label="Categorias" />
      <PageHeader
        title="Regras de categoria"
        description="Nascem quando você confirma um lançamento importado. Na próxima importação, a categoria já vem sugerida."
      />
      <LedgerGate>
        <Rules />
      </LedgerGate>
    </div>
  )
}

function Rules() {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const load = useCallback(() => gateway.listRules(), [gateway])
  const { result, reload } = useLoad('rules', load)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  /** focus: depois de excluir, a linha some e o foco vai para o aviso. */
  const [notice, setNotice] = useState<{ text: string; focus: boolean } | null>(null)
  const focusNotice = useCallback((el: HTMLDivElement | null) => {
    el?.focus()
  }, [])

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) {
    return (
      <div className="flex flex-col items-start gap-3">
        <LedgerError code={result.error} />
        <Button variant="outline" onClick={reload}>
          Tentar de novo
        </Button>
      </div>
    )
  }

  const noticeAlert =
    notice === null ? null : notice.focus ? (
      <Alert ref={focusNotice} tabIndex={-1} className="focus:outline-none">
        {notice.text}
      </Alert>
    ) : (
      <Alert>{notice.text}</Alert>
    )

  if (result.value.length === 0) {
    // Também depois de excluir a última regra: o aviso continua na tela.
    return (
      <>
        {noticeAlert}
        <Card>
          <CardContent className="pt-6 text-sm">
            Nenhuma regra ainda. Elas aparecem sozinhas quando você confirma lançamentos importados
            na revisão.
          </CardContent>
        </Card>
      </>
    )
  }

  async function change(
    action: () => ReturnType<typeof gateway.deleteRule>,
    text: string,
    focus: boolean,
  ) {
    setError(null)
    setNotice(null)
    const outcome = await action()
    if (outcome.ok) setNotice({ text, focus })
    else setError(outcome.error)
    reload()
  }

  return (
    <>
      {noticeAlert}
      <LedgerError code={error} />
      <Card>
        <ul className="flex flex-col divide-y">
          {result.value.map((rule) => (
            <li key={rule.id}>
              <RuleRow
                rule={rule}
                disabled={!online}
                onCategory={(categoryId) =>
                  void change(
                    () => gateway.updateRule(rule.id, categoryId),
                    'Regra atualizada.',
                    false,
                  )
                }
                onDelete={() =>
                  void change(() => gateway.deleteRule(rule.id), 'Regra excluída.', true)
                }
              />
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

function RuleRow({
  rule,
  disabled,
  onCategory,
  onDelete,
}: {
  rule: CategoryRule
  disabled: boolean
  onCategory: (categoryId: string) => void
  onDelete: () => void
}) {
  const { categories } = useLedgerData()
  const current = categories.find((c) => c.id === rule.categoryId)
  const options =
    current === undefined
      ? []
      : buildCategoryTree(selectableCategories(categories, rule.categoryId), current.kind).flatMap(
          ({ category, children }) => [category, ...children],
        )
  const selectId = `regra-${rule.id}`

  return (
    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
      <label htmlFor={selectId} className="min-w-0 flex-1 text-sm">
        Quando a descrição tiver <span className="font-medium">“{rule.pattern}”</span>
        <span className="text-muted-foreground">
          {' '}
          · usada {rule.hits === 1 ? '1 vez' : `${rule.hits.toLocaleString('pt-BR')} vezes`}
        </span>
      </label>
      <div className="flex gap-2">
        <NativeSelect
          id={selectId}
          value={rule.categoryId}
          disabled={disabled}
          className="min-w-0 flex-1 sm:w-56 sm:flex-none"
          onChange={(e) => {
            onCategory(e.target.value)
          }}
        >
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryLabel(c, categories)}
            </option>
          ))}
        </NativeSelect>
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          aria-label={`Excluir a regra “${rule.pattern}”`}
          onClick={onDelete}
        >
          Excluir
        </Button>
      </div>
    </div>
  )
}
