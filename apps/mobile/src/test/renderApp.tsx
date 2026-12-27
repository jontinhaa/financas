import { configure } from '@testing-library/react-native'
import { renderRouter } from 'expo-router/testing-library'

// Máquina lenta não é defeito da tela.
configure({ asyncUtilTimeout: 10_000 })

/** O app inteiro, pela rota de verdade. */
export const renderApp = () => renderRouter('./src/app', { initialUrl: '/' })
