import Svg, { Circle, Ellipse, Path } from 'react-native-svg'

/** O rosto do Financin (ADR 0021). */
export function Face({ size = 34 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <Circle cx={32} cy={32} r={30} fill="#f5f5f7" />
      <Ellipse cx={23} cy={29} rx={5.5} ry={7} />
      <Ellipse cx={41} cy={29} rx={5.5} ry={7} />
      <Circle cx={24.5} cy={30} r={2.4} fill="#f5f5f7" />
      <Circle cx={42.5} cy={30} r={2.4} fill="#f5f5f7" />
      <Path
        d="M26.5 42Q32 47 37.5 42"
        fill="none"
        stroke="#000"
        strokeWidth={3}
        strokeLinecap="round"
      />
    </Svg>
  )
}
