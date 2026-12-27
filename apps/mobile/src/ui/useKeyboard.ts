/** O teclado do Android não empurra a tela: quem está embaixo sobe com ele. */
import { useEffect, useState } from 'react'
import { Keyboard } from 'react-native'
import { useSharedValue, withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { motion } from '../theme/tokens.ts'

export function useKeyboard() {
  const { bottom } = useSafeAreaInsets()
  const [height, setHeight] = useState(0)
  const offset = useSharedValue(0)
  useEffect(() => {
    const move = (size: number) => {
      setHeight(size)
      offset.set(withSpring(size, motion.sheet))
    }
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      // O React Native desconta a barra de navegação, e a tela aqui vai até a borda.
      move(event.endCoordinates.height + bottom)
    })
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      move(0)
    })
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [offset, bottom])
  return { height, offset }
}
