import { useCallback, useId, useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { CopyButton } from '../../auth/ui/CopyButton.tsx'
import type {
  PixProfile,
  Reimbursement,
  Transaction,
} from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { chargeCode, chargeMessage } from '@financas/app-data/collect/domain/chargeMessage.ts'
import { PixKeyForm } from './PixKeyForm.tsx'

/**
 * "Cobrar" de um reembolso (ADR 0028): a prévia editável da mensagem com o
 * Pix copia-e-cola do valor. "Enviar" abre o compartilhar do Android, só com
 * texto; sem ele, copia. Nada da mensagem é gravado.
 */
export function CollectPanel({
  reimbursement,
  expense,
  onClose,
}: {
  reimbursement: Reimbursement
  expense: Transaction | undefined
  onClose: () => void
}) {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getPixProfile(), [gateway])
  const { result } = useLoad('pix-profile', load)
  const [saved, setSaved] = useState<PixProfile | null>(null)
  const [editingKey, setEditingKey] = useState(false)

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) return <LedgerError code={result.error} />

  const profile = saved ?? result.value
  const code = profile === null ? null : chargeCode(profile, reimbursement.amountCents)

  if (profile === null || code === null || editingKey) {
    return (
      <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
        <h3 className="font-medium">
          {profile === null ? 'Falta sua chave Pix' : 'Confira sua chave Pix'}
        </h3>
        <p className="text-sm">Ela vai no código que você manda. Fica só na sua conta.</p>
        <PixKeyForm
          initial={profile}
          submitLabel="Salvar e cobrar"
          onSaved={(next) => {
            setSaved(next)
            setEditingKey(false)
          }}
          onCancel={onClose}
        />
      </div>
    )
  }

  return (
    <ChargePreview
      code={code}
      destination={`${formatBRL(reimbursement.amountCents)} para ${profile.key} (${profile.name})`}
      initialMessage={chargeMessage({
        debtorName: reimbursement.debtorName,
        description: expense?.description ?? null,
        occurredOn: expense?.occurredOn ?? null,
        amountCents: reimbursement.amountCents,
      })}
      onChangeKey={() => {
        setEditingKey(true)
      }}
      onClose={onClose}
    />
  )
}

function ChargePreview({
  code,
  destination,
  initialMessage,
  onChangeKey,
  onClose,
}: {
  code: string
  /** Valor e chave do código, fora do texto editável: é o que o amigo paga. */
  destination: string
  initialMessage: string
  onChangeKey: () => void
  onClose: () => void
}) {
  const id = useId()
  const [message, setMessage] = useState(initialMessage)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  // O código vai numa linha à parte: copiado junto do balão, o banco recusa.
  const full = `${message.trim()}\n\n${code}`
  const canShare = typeof navigator.share === 'function'

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-mensagem`} className="text-sm font-medium">
          Mensagem
        </label>
        <textarea
          id={`${id}-mensagem`}
          value={message}
          rows={4}
          maxLength={500}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground"
          onChange={(e) => {
            setMessage(e.target.value)
            setCopied(false)
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Pix copia e cola</span>
        <p className="text-sm">O Pix vai com {destination}. Mudar o texto não muda o valor.</p>
        <p className="font-mono text-sm break-all">{code}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canShare ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              // Só texto, nunca URL: o código não passa por endereço nenhum.
              navigator.share({ text: full }).catch(() => {
                // Fechou o compartilhar sem escolher: nada a fazer.
              })
            }}
          >
            Enviar
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              navigator.clipboard.writeText(full).then(
                () => {
                  setCopied(true)
                },
                () => {
                  setCopyFailed(true)
                },
              )
            }}
          >
            <span aria-live="polite">{copied ? 'Mensagem copiada' : 'Copiar mensagem'}</span>
          </Button>
        )}
        <CopyButton text={code} label="Copiar código" />
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
      {copyFailed && (
        <p role="alert" className="text-sm text-destructive">
          Não deu para copiar. Selecione a mensagem e o código e copie à mão.
        </p>
      )}
      <Button
        type="button"
        variant="link"
        className="min-h-11 self-start px-0"
        onClick={onChangeKey}
      >
        Trocar a chave Pix
      </Button>
    </div>
  )
}
