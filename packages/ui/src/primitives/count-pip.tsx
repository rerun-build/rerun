import { cn } from '../cn'

const COUNT_PIP_TONES = {
    brand: '[--pip:var(--brand)] text-brand-ink',
    error: '[--pip:var(--destructive)] text-white',
    attention: '[--pip:var(--attention)] text-white',
} as const

export type CountPipTone = keyof typeof COUNT_PIP_TONES

// Lit from the top, a faint shade at its foot and a soft glow of its own hue, so it reads as a
// small object rather than a flat patch of colour.
const RELIEF =
    'bg-linear-to-b from-[color-mix(in_oklab,var(--pip),white_14%)] to-(--pip) shadow-[inset_0_1px_0_oklch(1_0_0/0.28),inset_0_-1px_0_oklch(0_0_0/0.1),0_1px_1.5px_color-mix(in_oklab,var(--pip)_28%,transparent),0_2px_4px_-2px_color-mix(in_oklab,var(--pip)_25%,transparent)]'

type CountPipProps = { tone?: CountPipTone; className?: string } & (
    | { count: number; dot?: never; label?: never; pinned?: boolean }
    | { dot: true; label: string; count?: never; pinned?: never }
)

// The round counter of a row, a tab or a list. `pinned` sits it on the corner of an icon or an
// avatar: one size down, and a ring of the surface cuts it from what it covers. `dot` says that
// something is new without saying how much.
export function CountPip({ count, dot, label, pinned = false, tone = 'brand', className }: CountPipProps) {
    if (dot) return <span role="img" aria-label={label} className={cn('size-2 shrink-0 rounded-full', COUNT_PIP_TONES[tone], RELIEF, className)} />
    if (count <= 0) return null
    return (
        <span
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full leading-none font-semibold tabular-nums [text-shadow:0_0.5px_0_oklch(0_0_0/0.18)]',
                pinned ? 'h-4 min-w-4 px-1 text-[10px] ring-2 ring-popover' : 'h-5 min-w-5 px-1.5 text-[11px]',
                COUNT_PIP_TONES[tone],
                RELIEF,
                className,
            )}
        >
            {count > 9 ? '9+' : count}
        </span>
    )
}
