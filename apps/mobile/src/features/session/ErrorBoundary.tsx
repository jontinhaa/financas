import type { ErrorBoundaryProps } from 'expo-router'

import { Button } from '../../ui/blocks.tsx'
import { Message } from './Message.tsx'

/** O erro não vai para log nem para a tela: pode ter dado da pessoa no texto. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <Message
      title="Esta tela falhou"
      text="Seus lançamentos estão guardados no servidor. Abra de novo; se repetir, feche o app e entre outra vez."
    >
      <Button title="Abrir de novo" onPress={() => void retry()} />
    </Message>
  )
}
