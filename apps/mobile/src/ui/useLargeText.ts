import { useWindowDimensions } from 'react-native'

/** Letra do Android de 130% para cima: valor e nome deixam de caber lado a lado. */
export const LARGE_TEXT = 1.3

export const useLargeText = () => useWindowDimensions().fontScale >= LARGE_TEXT
