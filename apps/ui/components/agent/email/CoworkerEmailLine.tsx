'use client'

import { useTranslations } from 'next-intl'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MailIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { CoworkerEmailViewProps } from './coworker-email'
import { CopyAddressButton } from './CoworkerEmailParts'
import { CoworkerEmailPanel } from './CoworkerEmailPanel'

// The coworker's own address under its name: copied in one click, or opened on who may write to it.
// Struck through while it receives nothing.
export function CoworkerEmailLine(props: CoworkerEmailViewProps) {
    const t = useTranslations('agent.coworkerEmail')
    const { email, workspaceReceives } = props
    const receives = workspaceReceives && email.level !== 'off'

    return (
        <div className="flex max-w-full items-center justify-center">
            <Popover>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        aria-label={t('open', { address: email.address })}
                        className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs text-muted-foreground transition-colors ease-standard duration-(--motion-fast) hover:bg-accent/40 hover:text-foreground"
                    >
                        <MailIcon className="size-3 shrink-0" />
                        <span className={cn('truncate', !receives && 'line-through opacity-60')}>{email.address}</span>
                    </button>
                </PopoverTrigger>
                <PopoverContent side="bottom" align="center" aria-label={t('title')} collisionPadding={12} className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain p-0">
                    <CoworkerEmailPanel {...props} />
                </PopoverContent>
            </Popover>
            <CopyAddressButton address={email.address} variant="ghost" />
        </div>
    )
}
