import { cn } from '../cn'

export const STARS = [0, 1, 2, 3, 4] as const
export const STAR_PATH = 'M10 1.6l2.47 5.3 5.8.68-4.29 3.97 1.14 5.74L10 14.43l-5.12 2.86 1.14-5.74L1.73 7.58l5.8-.68L10 1.6Z'
// Trustpilot's own marks: its green square, and the grey of an empty one.
const TRUSTPILOT_GREEN = '#00b67a'
const TRUSTPILOT_EMPTY = '#dcdce6'

// A score out of five as Trustpilot draws it, to the nearest half star. `label` says it in words.
export function StarRating({ score, label, className }: { score: number; label: string; className?: string }) {
    const halves = Math.round(score * 2)
    return (
        <span role="img" aria-label={label} className={cn('flex gap-0.5', className)}>
            {STARS.map(star => {
                const filled = Math.min(2, Math.max(0, halves - star * 2))
                return (
                    <span key={star} className="relative grid size-4 place-items-center" style={{ backgroundColor: TRUSTPILOT_EMPTY }}>
                        {filled > 0 && <span className="absolute inset-y-0 start-0" style={{ width: `${filled * 50}%`, backgroundColor: TRUSTPILOT_GREEN }} />}
                        <svg viewBox="0 0 20 20" aria-hidden className="relative size-[78%] fill-white">
                            <path d={STAR_PATH} />
                        </svg>
                    </span>
                )
            })}
        </span>
    )
}
