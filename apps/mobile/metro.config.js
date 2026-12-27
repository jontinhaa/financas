const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

const config = getDefaultConfig(__dirname)

// O React Native exige a mesma cópia do React em todo lugar, e o site usa outra
// versão de correção. Tudo que vier de packages/ pega a cópia do app.
const ONE_COPY = new Set(['react', 'react/jsx-runtime', 'react/jsx-dev-runtime'])
const origin = path.join(__dirname, 'package.json')
const resolve = config.resolver.resolveRequest

config.resolver.resolveRequest = (context, name, platform) => {
  const from = ONE_COPY.has(name) ? { ...context, originModulePath: origin } : context
  return (resolve ?? context.resolveRequest)(from, name, platform)
}

module.exports = config
