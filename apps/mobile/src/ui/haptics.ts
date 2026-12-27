/**
 * Vibração com significado (funcoes-e-motion.md): uma para cada coisa, e nunca
 * em rolagem ou enfeite. Respeita o ajuste de toque do próprio Android.
 */
import * as Haptics from 'expo-haptics'
import { Platform } from 'react-native'

const quiet = (run: Promise<unknown>) => void run.catch(() => undefined)

const android = (type: Haptics.AndroidHaptics, other: () => Promise<void>) => () => {
  quiet(Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(type) : other())
}

export const haptic = {
  /** Botão que muda algo ou troca de lugar. */
  tap: () => {
    quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
  },
  /** Passou por uma opção: dia do gráfico, tecla do valor. */
  tick: android(Haptics.AndroidHaptics.Clock_Tick, () => Haptics.selectionAsync()),
  /** Deu certo: lançou, pagou, guardou. */
  done: android(Haptics.AndroidHaptics.Confirm, () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  ),
  /** Não deu, ou falta alguma coisa. */
  reject: android(Haptics.AndroidHaptics.Reject, () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  ),
} as const
