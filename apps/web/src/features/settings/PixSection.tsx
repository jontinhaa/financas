import { pixKeyTypeOf } from '@financas/core'
import { useCallback, useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../lib/useOnline.ts'
import { PIX_KEY_OPTIONS } from '@financas/app-data/collect/domain/pixForm.ts'
import { PixKeyForm } from '../collect/ui/PixKeyForm.tsx'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { ConfirmAction } from '../ledger/ui/ConfirmAction.tsx'
import { LedgerError } from '../ledger/ui/LedgerError.tsx'
import { SettingsSection } from './SettingsSection.tsx'

/** A chave Pix do "Cobrar" (ADR 0028): ver, trocar e apagar. */
export function PixSection() {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const load = useCallback(() => gateway.getPixProfile(), [gateway])
  const { result, reload } = useLoad('pix-profile', load)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<LedgerErrorCode | null>(null)

  return (
    <SettingsSection
      id="chave-pix"
      title="Chave Pix para cobrar"
      description="Usada só no botão Cobrar de Te devem, para montar o Pix copia e cola. Não vai para o bot nem para a IA."
    >
      <div aria-live="polite" className="text-sm">
        {notice}
      </div>
      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <LedgerError code={result.error} />
      ) : editing || result.value === null ? (
        editing ? (
          <PixKeyForm
            initial={result.value}
            submitLabel="Salvar chave"
            onSaved={() => {
              setEditing(false)
              setNotice('Chave Pix salva.')
              reload()
            }}
            onCancel={() => {
              setEditing(false)
            }}
          />
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm">
              Sem chave ainda. Ela só é pedida quando você for cobrar alguém.
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={!online}
              onClick={() => {
                setNotice(null)
                setEditing(true)
              }}
            >
              Cadastrar chave
            </Button>
          </div>
        )
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm break-all">
            {PIX_KEY_OPTIONS.find((o) => o.type === pixKeyTypeOf(result.value?.key ?? ''))?.label ??
              'Chave'}
            : {result.value.key}
            <br />
            {result.value.name} · {result.value.city}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!online}
              onClick={() => {
                setNotice(null)
                setEditing(true)
              }}
            >
              Trocar
            </Button>
            <ConfirmAction
              label="Apagar"
              accessibleLabel="Apagar a chave Pix"
              question="Apagar a chave? O Cobrar volta a pedir quando você usar."
              confirmLabel="Apagar"
              onConfirm={async () => {
                setError(null)
                const outcome = await gateway.setPixProfile(null)
                if (!outcome.ok) {
                  setError(outcome.error)
                  return
                }
                setNotice('Chave Pix apagada.')
                reload()
              }}
            />
          </div>
          <LedgerError code={error} />
        </div>
      )}
    </SettingsSection>
  )
}
