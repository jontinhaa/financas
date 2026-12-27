import { Download } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { downloadText } from '../../../lib/download.ts'
import type { AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { CopyButton } from './CopyButton.tsx'
import { RecoveryCodesError } from './RecoveryCodesError.tsx'
import { SignOutButton } from './SignOutButton.tsx'

export function RecoveryCodesPage() {
  const { gateway, pendingRecoveryCodes, showRecoveryCodes, finishRecoveryCodes } = useAuth()
  const [error, setError] = useState<AuthErrorCode | null>(null)
  const [saved, setSaved] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const generating = useRef(false)

  const generate = useCallback(() => {
    generating.current = true
    void gateway.regenerateRecoveryCodes().then((result) => {
      if (result.ok) showRecoveryCodes(result.value)
      else setError(result.error)
      generating.current = false
    })
  }, [gateway, showRecoveryCodes])

  // Chegou aqui sem códigos na mão (2FA recém-ativado, ou a página recarregou
  // antes do "Guardei"): gera um lote agora. O anterior, se havia, nunca valeu.
  // Depois do "Continuar", os códigos somem antes de a sessão recarregar e a tela
  // sair: gerar ali apagaria o lote recém-confirmado e prenderia a pessoa aqui.
  useEffect(() => {
    if (pendingRecoveryCodes !== null || generating.current || error !== null || finishing) return
    generate()
  }, [generate, pendingRecoveryCodes, error, finishing])

  const codes = pendingRecoveryCodes ?? []
  const asText = codes.join('\n')

  return (
    <AuthLayout
      title="Guarde seus códigos de recuperação"
      description="Se perder o celular, um destes códigos deixa você entrar. Eles aparecem só agora."
      footer={<SignOutButton />}
    >
      <RecoveryCodesError code={error} />
      {codes.length === 0 && error !== null && (
        <Button
          variant="outline"
          onClick={() => {
            setError(null)
          }}
        >
          Tentar de novo
        </Button>
      )}
      {codes.length > 0 && (
        <>
          <ol
            className="grid grid-cols-2 gap-2 rounded-lg border bg-muted p-4 font-mono text-sm tabular-nums"
            aria-label="Códigos de recuperação"
          >
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={asText} label="Copiar todos" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                downloadText(
                  'financas-codigos-de-recuperacao.txt',
                  `Fin4n: códigos de recuperação do 2FA\nCada código vale uma vez.\n\n${asText}\n`,
                )
              }}
            >
              <Download aria-hidden />
              Baixar .txt
            </Button>
          </div>
          <Alert variant="warning">
            Guarde fora do celular: gerenciador de senhas, papel na gaveta. Quem tiver um código e a
            sua senha consegue entrar.
          </Alert>
          <div className="flex items-start gap-3">
            <Checkbox
              id="guardei"
              checked={saved}
              onCheckedChange={(v) => {
                setSaved(v === true)
              }}
            />
            <Label htmlFor="guardei" className="font-normal leading-snug">
              Guardei os códigos num lugar seguro.
            </Label>
          </div>
          <Button
            disabled={!saved || finishing}
            onClick={() => {
              setFinishing(true)
              setError(null)
              void finishRecoveryCodes().then((result) => {
                if (!result.ok) {
                  setError(result.error)
                  setFinishing(false)
                }
              })
            }}
          >
            Continuar
          </Button>
        </>
      )}
    </AuthLayout>
  )
}
