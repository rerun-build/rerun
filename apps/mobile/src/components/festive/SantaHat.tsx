import { SANTA_HAT_FUR as FUR, SANTA_HAT_RED as RED, santaHatShape, type HatFit } from '@rerun/contracts'
import { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg'

// Ported from packages/ui/src/festive/SantaHat: the red cone, its tip flopped over to the back right,
// a fur trim and a pompom. `lit` paints its gradients, flat colours otherwise for the small sizes.
export function SantaHat({ uid, fit, lit }: { uid: string; fit: HatFit; lit: boolean }) {
    const { cx, rx, ry } = fit
    const { top, cone, fold, band, pompom } = santaHatShape(fit)
    const { x, y, r } = pompom

    return (
        <G>
            {lit && (
                <Defs>
                    <LinearGradient id={`${uid}-hat-red`} x1="0" y1="0" x2="1" y2="0.4">
                        <Stop offset="0" stopColor={RED.light} />
                        <Stop offset="0.45" stopColor={RED.mid} />
                        <Stop offset="1" stopColor={RED.dark} />
                    </LinearGradient>
                    <LinearGradient id={`${uid}-hat-fur`} x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={FUR.light} />
                        <Stop offset="1" stopColor={FUR.dark} />
                    </LinearGradient>
                    <RadialGradient id={`${uid}-pompom`} cx="38%" cy="32%" r="70%">
                        <Stop offset="0" stopColor={FUR.light} />
                        <Stop offset="1" stopColor={FUR.dark} />
                    </RadialGradient>
                </Defs>
            )}
            <Ellipse cx={cx} cy={top} rx={rx} ry={ry} fill={lit ? FUR.top : FUR.flat} />
            <Path d={cone} fill={lit ? `url(#${uid}-hat-red)` : RED.flat} />
            {lit && <Path d={fold} fill="none" stroke={RED.dark} strokeOpacity={0.55} strokeWidth={1.4} strokeLinecap="round" />}
            <Path d={band} fill={lit ? `url(#${uid}-hat-fur)` : FUR.flat} stroke={lit ? FUR.dark : 'none'} strokeWidth={0.5} />
            <Circle cx={x} cy={y} r={r} fill={lit ? `url(#${uid}-pompom)` : FUR.flat} />
            {lit && <Circle cx={x - r * 0.3} cy={y - r * 0.35} r={r * 0.35} fill="#fff" fillOpacity={0.8} />}
        </G>
    )
}
