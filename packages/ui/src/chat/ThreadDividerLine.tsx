'use client'

import { cn } from '../cn'
import { type ReactNode, useId } from 'react'

const WAVELENGTH = 12
const AMPLITUDE = 2
const WAVE_HEIGHT = AMPLITUDE * 2 + 2

const FADE_TOWARD_EDGE = {
    left: '[mask-image:linear-gradient(to_right,transparent,black_70%)]',
    right: '[mask-image:linear-gradient(to_left,transparent,black_70%)]',
}

// Both halves flow toward the label, so the right one runs its pattern backwards.
function WaveLine({ side, flowing }: { side: 'left' | 'right'; flowing: boolean }) {
    const patternId = `divider-wave${useId().replace(/[^a-zA-Z0-9]/g, '')}`
    const middle = WAVE_HEIGHT / 2

    return (
        <svg aria-hidden height={WAVE_HEIGHT} className={cn('min-w-6 flex-1 text-border', FADE_TOWARD_EDGE[side])}>
            <defs>
                <pattern id={patternId} width={WAVELENGTH} height={WAVE_HEIGHT} patternUnits="userSpaceOnUse">
                    <path d={`M0 ${middle} Q ${WAVELENGTH / 4} ${middle - AMPLITUDE * 2} ${WAVELENGTH / 2} ${middle} T ${WAVELENGTH} ${middle}`} fill="none" stroke="currentColor" strokeWidth={1} />
                    {flowing && <animateTransform attributeName="patternTransform" type="translate" from="0 0" to={`${side === 'left' ? WAVELENGTH : -WAVELENGTH} 0`} dur="1.4s" repeatCount="indefinite" />}
                </pattern>
            </defs>
            <rect width="100%" height={WAVE_HEIGHT} fill={`url(#${patternId})`} />
        </svg>
    )
}

// `wrap` lets a line too long for the width break between its items, each one kept whole, instead of overflowing.
export function ThreadDividerLine({ icon, flowing = false, wrap = false, children }: { icon?: ReactNode; flowing?: boolean; wrap?: boolean; children: ReactNode }) {
    return (
        <div className="flex w-full items-center gap-3 py-1 text-xs text-muted-foreground">
            <WaveLine side="left" flowing={flowing} />
            <span className={cn('flex min-w-0 items-center gap-1.5 whitespace-nowrap [&>svg]:shrink-0', wrap && 'flex-wrap justify-center gap-y-0.5')}>
                {icon}
                {children}
            </span>
            <WaveLine side="right" flowing={flowing} />
        </div>
    )
}

// A whole sentence between the waves, in place of the line's own `icon`: too long for the width, it breaks
// between its words, its icon staying against the first one.
export function ThreadDividerText({ icon, children }: { icon: ReactNode; children: ReactNode }) {
    return (
        <span className="min-w-0 whitespace-normal text-center wrap-break-word">
            <span className="me-1.5 inline-flex align-middle">{icon}</span>
            {children}
        </span>
    )
}

export function ThreadDividerDot() {
    return <span aria-hidden>·</span>
}

export function ThreadDividerLink({ onClick, disabled = false, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
    return (
        <button type="button" disabled={disabled} className="underline-offset-2 transition-colors enabled:hover:text-foreground enabled:hover:underline disabled:pointer-events-none disabled:opacity-60" onClick={onClick}>
            {children}
        </button>
    )
}
