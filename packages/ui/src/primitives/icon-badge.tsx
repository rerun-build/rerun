import { Spinner } from './spinner'
import { cn } from '../cn'
import { BorderBeam } from '../BorderBeam'
import type { LucideIcon } from '../icons'

type IconBadgeProps = {
    /** Colored ring of the BorderBeam. */
    tone?: 'brand' | 'white' | 'neutral' | 'green' | 'red' | 'yellow'
    /** Centered icon (optional, absent for a loading state). */
    icon?: LucideIcon
    /** Spins the ring (loading). Default false (static). */
    animated?: boolean
    /** Glow around the ring. Default true. */
    glow?: boolean
    className?: string
}

/**
 * Round icon badge: BorderBeam ring + centered icon.
 * Style shared between the pricing checkmarks and the chat's tool statuses.
 */
export function IconBadge({ tone = 'brand', icon: Icon, animated = false, glow = true, className }: IconBadgeProps) {
    return (
        <span className={cn('relative flex size-5 shrink-0 items-center justify-center rounded-full', className)}>
            <BorderBeam pattern="ring" tone={tone} glow={glow} animated={animated} />
            {Icon ? (
                <Icon className="size-3 text-foreground" />
            ) : animated ? (
                <Spinner className="size-2.5 text-foreground" />
            ) : null}
        </span>
    )
}
