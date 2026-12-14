import { SANTA_HAT_FUR as FUR, SANTA_HAT_RED as RED, santaHatShape, type HatFit } from '@rerun/contracts'

// The red cone, its tip flopped over to the back right, a fur trim and a pompom.
export function SantaHat({ uid, fit, lit }: { uid: string; fit: HatFit; lit: boolean }) {
    const { cx, rx, ry } = fit
    const { top, cone, fold, band, pompom } = santaHatShape(fit)

    return (
        <g>
            {lit && (
                <defs>
                    <linearGradient id={`${uid}-hat-red`} x1="0" y1="0" x2="1" y2="0.4">
                        <stop offset="0%" stopColor={RED.light} />
                        <stop offset="45%" stopColor={RED.mid} />
                        <stop offset="100%" stopColor={RED.dark} />
                    </linearGradient>
                    <linearGradient id={`${uid}-hat-fur`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={FUR.light} />
                        <stop offset="100%" stopColor={FUR.dark} />
                    </linearGradient>
                </defs>
            )}
            <ellipse cx={cx} cy={top} rx={rx} ry={ry} fill={lit ? FUR.top : FUR.flat} />
            <path d={cone} fill={lit ? `url(#${uid}-hat-red)` : RED.flat} />
            {lit && <path d={fold} fill="none" stroke={RED.dark} strokeOpacity={0.55} strokeWidth={1.4} strokeLinecap="round" />}
            <path d={band} fill={lit ? `url(#${uid}-hat-fur)` : FUR.flat} stroke={lit ? FUR.dark : 'none'} strokeWidth={0.5} />
            <Pompom uid={uid} {...pompom} lit={lit} />
        </g>
    )
}

function Pompom({ uid, x, y, r, lit }: { uid: string; x: number; y: number; r: number; lit: boolean }) {
    if (!lit) return <circle cx={x} cy={y} r={r} fill={FUR.flat} />
    return (
        <g>
            <defs>
                <radialGradient id={`${uid}-pompom`} cx="38%" cy="32%" r="70%">
                    <stop offset="0%" stopColor={FUR.light} />
                    <stop offset="100%" stopColor={FUR.dark} />
                </radialGradient>
            </defs>
            <circle cx={x} cy={y} r={r} fill={`url(#${uid}-pompom)`} />
            <circle cx={x - r * 0.3} cy={y - r * 0.35} r={r * 0.35} fill="#fff" fillOpacity={0.8} />
        </g>
    )
}
