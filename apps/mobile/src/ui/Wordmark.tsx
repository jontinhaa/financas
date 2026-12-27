import Svg, { Circle, Path } from 'react-native-svg'

import { color } from '../theme/tokens.ts'

/** Logotipo do ADR 0034: o 4 e o n dividem a mesma haste. */
export function Wordmark({ height = 30 }: { height?: number }) {
  return (
    <Svg
      width={(height * 219) / 100}
      height={height}
      viewBox="0 0 219 100"
      accessibilityRole="image"
      accessibilityLabel="Fin4n"
    >
      <Path
        d="M15 80V20H45M15 52H39M65 80V42M90 80V42M90 60Q90 42 106 42Q122 42 122 60V80M172 80V22L147 64H172M172 60Q172 42 188 42Q204 42 204 60V80"
        fill="none"
        stroke={color.ink}
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={65} cy={25} r={6.2} fill={color.ink} />
    </Svg>
  )
}
