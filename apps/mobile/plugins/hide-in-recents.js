const { withMainActivity } = require('expo/config-plugins')

const LINE = `    // Nada do app na miniatura da troca de aplicativos. Foto da tela continua permitida.
    if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
`

/** Saldo e gastos não ficam à vista na lista de aplicativos abertos (Android 13 ou mais novo). */
module.exports = (config) =>
  withMainActivity(config, (result) => {
    const { contents, language } = result.modResults
    if (language !== 'kt') throw new Error('hide-in-recents: a MainActivity não está em Kotlin.')
    if (contents.includes('setRecentsScreenshotEnabled')) return result
    const next = contents.replace(/( *super\.onCreate\(.*\)\n)/, `$1${LINE}`)
    if (next === contents) throw new Error('hide-in-recents: não achei o onCreate da MainActivity.')
    result.modResults.contents = next.includes('import android.os.Build')
      ? next
      : next.replace(/^(package .*\n)/m, '$1\nimport android.os.Build\n')
    return result
  })
