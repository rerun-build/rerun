import { CoworkerFace } from '@rerun/ui/inbox'

import { cn } from '@/lib/utils'

const BUDDIES = ['front-desk', 'recall', 'reviews']

// Three coworkers standing together: the team a first client gets.
export function Buddies({ size = 56, className }: { size?: number; className?: string }) {
    return (
        <span aria-hidden className={cn('flex items-end -space-x-3', className)}>
            {BUDDIES.map((id, index) => (
                <span key={id} className={cn('flex', index === 1 && 'relative z-10')}>
                    <CoworkerFace agentId={id} size={index === 1 ? Math.round(size * 1.15) : size} alive />
                </span>
            ))}
        </span>
    )
}
