'use client'

import { brandPalette } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { cardBandColors } from '@rerun/ui/shader-band'
import { motion } from 'motion/react'
import { useMemo, useState, type ComponentType, type ReactNode } from 'react'

import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { ShaderBand } from '@/components/ui/shader-band'
import { cn } from '@/lib/utils'

export type Mark = { name: string } & ({ src: string } | { icon: ComponentType<{ className?: string }>; colored?: boolean })

export type BandUse = { id: string; title: string; line: string; covers: string[]; marks: Mark[] }

const CHIP_MARKS = 3
const OPEN_DELAY_MS = 120
const CLOSE_DELAY_MS = 80

// `top`: what stands above its title.
type UsesBandProps = { title: string; lead: string; top?: ReactNode; uses: BandUse[]; color: string | null; onOpen?: (use: string) => void }

// What something pays for or adds, on one line over the agency's colour: each use is a chip that opens its card. The
// colour is the shade of it white words read on, whatever the agency picked.
export function UsesBand({ title, lead, top, uses, color, onOpen }: UsesBandProps) {
    const colors = useMemo(() => cardBandColors(brandPalette(color).light.brandText), [color])
    return (
        <motion.section {...MOTION.rise} aria-label={title} className="relative isolate overflow-hidden rounded-2xl text-white">
            <ShaderBand colors={colors} fade={false} className="-z-10" />
            <div className="flex flex-col gap-3 p-4 sm:px-5 lg:flex-row lg:items-center lg:gap-6">
                <div className="min-w-0 space-y-0.5 lg:w-52 lg:shrink-0">
                    {top}
                    <h2 className="text-base font-semibold tracking-[-0.02em] text-balance">{title}</h2>
                    <p className="text-xs text-pretty text-white/80">{lead}</p>
                </div>
                {uses.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 lg:flex-1">
                        {uses.map(use => (
                            <li key={use.id}>
                                <UseChip use={use} onOpen={onOpen} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </motion.section>
    )
}

function UseChip({ use, onOpen }: { use: BandUse; onOpen?: (use: string) => void }) {
    const [open, setOpen] = useState(false)
    const change = (next: boolean) => {
        if (next && !open) onOpen?.(use.id)
        setOpen(next)
    }
    return (
        <HoverCard open={open} onOpenChange={change} openDelay={OPEN_DELAY_MS} closeDelay={CLOSE_DELAY_MS}>
            <HoverCardTrigger asChild>
                <button type="button" onClick={() => change(!open)} aria-expanded={open} className="flex items-center gap-1.5 rounded-full bg-black/20 py-1 ps-1 pe-2.5 backdrop-blur-md transition-colors duration-(--motion-fast) ease-standard outline-none hover:bg-black/30 focus-visible:ring-3 focus-visible:ring-white/50 data-[state=open]:bg-black/35">
                    <Marks marks={use.marks.slice(0, CHIP_MARKS)} small />
                    <span className="text-xs font-medium whitespace-nowrap">{use.title}</span>
                </button>
            </HoverCardTrigger>
            <HoverCardContent side="bottom" align="start" sideOffset={8} collisionPadding={12} className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 p-3.5">
                <Marks marks={use.marks} />
                <div className="space-y-1">
                    <p className="text-sm font-semibold">{use.title}</p>
                    <p className="text-xs leading-snug text-pretty text-muted-foreground">{use.line}</p>
                </div>
                <ul className="flex flex-wrap gap-1">
                    {use.covers.map(entry => (
                        <li key={entry}>
                            <Badge size="sm" tone="neutral" glow={false}>
                                {entry}
                            </Badge>
                        </li>
                    ))}
                </ul>
            </HoverCardContent>
        </HoverCard>
    )
}

// `small`: one mark on a phone, up to three from a tablet up.
function Marks({ marks, small = false }: { marks: Mark[]; small?: boolean }) {
    const size = small ? 'size-3.5' : 'size-4'
    return (
        <span aria-hidden className={cn('flex', small ? '-space-x-1 max-sm:[&>span:nth-child(n+2)]:hidden' : '-space-x-1.5')}>
            {marks.map(mark => (
                <span key={mark.name} title={mark.name} className={cn('flex shrink-0 items-center justify-center rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.12)] ring-1 ring-black/5', small ? 'size-6' : 'size-8')}>
                    {'src' in mark ? <img src={mark.src} alt="" className={size} /> : <mark.icon className={cn(size, !mark.colored && 'text-black/70')} />}
                </span>
            ))}
        </span>
    )
}
