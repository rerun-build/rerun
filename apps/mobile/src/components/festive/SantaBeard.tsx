import { SANTA_BEARD_COLORS, santaBeardShape } from '@rerun/contracts'
import { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg'

const { white: WHITE, shadow: SHADOW } = SANTA_BEARD_COLORS

// Ported from packages/ui/src/festive/SantaBeard: drawn in the face's own plane, under the plate whose
// centre is (`cx`, `eyeY`), a full beard and a moustache.
export function SantaBeard({ uid, cx, eyeY, lit }: { uid: string; cx: number; eyeY: number; lit: boolean }) {
    const { beard, moustache, strands } = santaBeardShape(cx, eyeY)

    return (
        <G>
            {lit && (
                <Defs>
                    <LinearGradient id={`${uid}-beard`} x1="0" y1="0" x2="0.3" y2="1">
                        <Stop offset="0" stopColor={WHITE} />
                        <Stop offset="1" stopColor={SHADOW} />
                    </LinearGradient>
                </Defs>
            )}
            {lit && <Path d={beard} fill="#000" fillOpacity={0.18} translateX={0.6} translateY={1.2} />}
            <Path d={beard} fill={lit ? `url(#${uid}-beard)` : WHITE} />
            {lit && (
                <G fill="none" stroke={SHADOW} strokeWidth={0.7} strokeLinecap="round">
                    {strands.map(strand => (
                        <Path key={strand} d={strand} />
                    ))}
                </G>
            )}
            <Path d={moustache} fill={WHITE} stroke={lit ? SHADOW : 'none'} strokeWidth={0.5} />
        </G>
    )
}
