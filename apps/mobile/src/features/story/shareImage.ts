/**
 * A imagem do resumo sai do próprio aparelho para onde a pessoa escolher.
 * Os módulos são carregados no toque: a tela abre mesmo onde eles faltam.
 */
import type { ComponentRef, RefObject } from 'react'
import type { View } from 'react-native'

export async function shareView(
  view: RefObject<ComponentRef<typeof View> | null>,
  fileName: string,
): Promise<boolean> {
  try {
    const [{ captureRef }, Sharing] = await Promise.all([
      import('react-native-view-shot'),
      import('expo-sharing'),
    ])
    if (!(await Sharing.isAvailableAsync())) return false
    const uri = await captureRef(view, { format: 'png', quality: 1, fileName })
    await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Mandar o resumo' })
    return true
  } catch {
    return false
  }
}
