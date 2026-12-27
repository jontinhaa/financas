const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins')

const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles

/**
 * Botões do Android sobre o fundo preto do app. Sem isto, o sistema pinta uma
 * faixa clara atrás dos três botões quando o celular está no modo claro.
 * Vale também para o tema da abertura: a janela nasce com ele, e é dele que o
 * Android tira a cor dos botões.
 */
module.exports = (config) =>
  withAndroidStyles(config, (result) => {
    const splash = { name: 'Theme.App.SplashScreen', parent: 'Theme.SplashScreen' }
    for (const parent of [getAppThemeGroup(), splash]) {
      for (const [name, targetApi] of [
        ['android:windowLightNavigationBar', '27'],
        ['android:enforceNavigationBarContrast', '29'],
      ]) {
        const item = { add: true, parent, name, value: 'false', targetApi }
        result.modResults = assignStylesValue(result.modResults, item)
      }
    }
    return result
  })
