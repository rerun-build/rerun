import { SANTA_BEARD_COLORS, santaBeardShape } from '@rerun/contracts'

const { white: WHITE, shadow: SHADOW } = SANTA_BEARD_COLORS

// Drawn in the face's own plane, under the plate whose centre is (`cx`, `eyeY`): a full beard and a
// moustache.
export function SantaBeard({ uid, cx, eyeY, lit }: { uid: string; cx: number; eyeY: number; lit: boolean }) {
    const { beard, moustache, strands } = santaBeardShape(cx, eyeY)

    return (
        <g>
            {lit && (
                <defs>
                    <linearGradient id={`${uid}-beard`} x1="0" y1="0" x2="0.3" y2="1">
                        <stop offset="0%" stopColor={WHITE} />
                        <stop offset="100%" stopColor={SHADOW} />
                    </linearGradient>
                </defs>
            )}
            {lit && <path d={beard} fill="#000" fillOpacity={0.18} transform="translate(0.6 1.2)" />}
            <path d={beard} fill={lit ? `url(#${uid}-beard)` : WHITE} />
            {lit && (
                <g fill="none" stroke={SHADOW} strokeWidth={0.7} strokeLinecap="round">
                    {strands.map(strand => (
                        <path key={strand} d={strand} />
                    ))}
                </g>
            )}
            <path d={moustache} fill={WHITE} stroke={lit ? SHADOW : 'none'} strokeWidth={0.5} />
        </g>
    )
}
