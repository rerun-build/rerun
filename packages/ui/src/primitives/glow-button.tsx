'use client'

import type { ComponentProps, ReactNode } from 'react'

import { cn } from '../cn'
import { ArrowRightIcon } from '../icons'
import { Spinner } from './spinner'

type GlowFrameProps = { fill?: boolean; size?: 'default' | 'compact'; busy?: boolean; inactive?: boolean; className?: string; children: ReactNode }

// The rim, its light and its halo around a `.gt-button` of the caller's own (a link of the site, a store badge).
export function GlowFrame({ fill = false, size = 'default', busy = false, inactive = false, className, children }: GlowFrameProps) {
    return (
        <span className={cn('gt motion-orbit', className)} data-size={size} data-fill={fill ? '' : undefined} data-busy={busy ? '' : undefined} data-inactive={inactive ? '' : undefined}>
            <span aria-hidden className="gt-halo" />
            {children}
            <span aria-hidden className="gt-lit" />
        </span>
    )
}

export function GlowLabel({ busy = false, children }: { busy?: boolean; children: ReactNode }) {
    return (
        <>
            <span className="gt-label">{children}</span>
            <span aria-hidden className="gt-disc">
                {busy ? (
                    <Spinner className="size-[1.1rem]" />
                ) : (
                    <>
                        <ArrowRightIcon className="size-[1.1rem]" />
                        <ArrowRightIcon className="size-[1.1rem]" />
                    </>
                )}
            </span>
        </>
    )
}

type GlowButtonProps = Omit<ComponentProps<'button'>, 'disabled'> & Pick<GlowFrameProps, 'fill' | 'size' | 'busy' | 'inactive'>

// The violet pill of the main action, one per screen. `inactive` greys it without disabling it: a press then says
// what is missing under each field.
export function GlowButton({ fill, size, busy = false, inactive = false, type = 'button', className, children, onClick, ...props }: GlowButtonProps) {
    return (
        <GlowFrame fill={fill} size={size} busy={busy} inactive={inactive} className={className}>
            <button
                type={type}
                aria-busy={busy || undefined}
                className="gt-button"
                onClick={event => {
                    if (busy) event.preventDefault()
                    else onClick?.(event)
                }}
                {...props}
            >
                <GlowLabel busy={busy}>{children}</GlowLabel>
            </button>
        </GlowFrame>
    )
}
