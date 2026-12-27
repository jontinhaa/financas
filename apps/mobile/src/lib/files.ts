/**
 * Arquivo de texto que sai do app: para uma pasta do celular ou para outro app.
 * Os módulos são carregados no toque: a tela abre mesmo onde eles faltam.
 */
export type SaveOutcome = 'saved' | 'cancelled' | 'failed'

/** Pasta só do app. O que passou por ela some na próxima vez e ao sair da conta. */
const OUTBOX = 'para-mandar'

export async function forgetOutbox(): Promise<void> {
  try {
    const { Directory, Paths } = await import('expo-file-system')
    const folder = new Directory(Paths.cache, OUTBOX)
    if (folder.exists) folder.delete()
  } catch {
    // Sem o módulo, nada foi gravado.
  }
}

/** O seletor de pasta avisa a desistência com um erro próprio. */
export const isCancel = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'ERR_PICKER_CANCELLED'

/** A pessoa escolhe a pasta; o app só enxerga essa. */
export async function saveToPhone(name: string, type: string, text: string): Promise<SaveOutcome> {
  let folder
  try {
    const { Directory } = await import('expo-file-system')
    folder = await Directory.pickDirectoryAsync()
  } catch (error) {
    // Voltar sem escolher também chega como erro; os outros a pessoa precisa saber.
    return isCancel(error) ? 'cancelled' : 'failed'
  }
  try {
    await folder.createFile(name, type).write(text)
    return 'saved'
  } catch {
    return 'failed'
  }
}

export async function sendFile(name: string, type: string, text: string): Promise<boolean> {
  try {
    const [{ Directory, File, Paths }, Sharing] = await Promise.all([
      import('expo-file-system'),
      import('expo-sharing'),
    ])
    if (!(await Sharing.isAvailableAsync())) return false
    await forgetOutbox()
    const folder = new Directory(Paths.cache, OUTBOX)
    folder.create({ intermediates: true })
    const file = new File(folder, name)
    await file.write(text)
    // Não apaga na volta: o outro app ainda pode estar lendo.
    await Sharing.shareAsync(file.uri, { mimeType: type, dialogTitle: 'Mandar o arquivo' })
    return true
  } catch {
    return false
  }
}
