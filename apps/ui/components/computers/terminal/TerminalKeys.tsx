'use client'

import { useTranslations } from 'next-intl'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { ArrowKey } from './TerminalScreen'

// As printed on the keys: the app's arrow icons turn around in a right-to-left language.
const ARROWS: { key: ArrowKey; sign: string }[] = [
    { key: 'up', sign: '↑' },
    { key: 'down', sign: '↓' },
    { key: 'left', sign: '←' },
    { key: 'right', sign: '→' },
]

type TerminalKeysProps = {
    control: boolean
    onControl: (held: boolean) => void
    onType: (data: string) => void
    onArrow: (key: ArrowKey) => void
}

// The keys a phone's keyboard lacks, on a touch screen only. Ctrl holds until the next key.
export function TerminalKeys({ control, onControl, onType, onArrow }: TerminalKeysProps) {
    const t = useTranslations('computers.terminal.keys')
    return (
        <div className="hidden shrink-0 items-center gap-1 overflow-x-auto border-t border-border px-2 py-1.5 [scrollbar-width:none] pointer-coarse:flex">
            <Key onClick={() => onType('\x1b')}>{t('escape')}</Key>
            <Key onClick={() => onType('\t')}>{t('tab')}</Key>
            <Key aria-pressed={control} className={cn(control && 'bg-foreground text-background hover:bg-foreground hover:text-background')} onClick={() => onControl(!control)}>
                {t('control')}
            </Key>
            {ARROWS.map(({ key, sign }) => (
                <Key key={key} aria-label={t(key)} onClick={() => onArrow(key)}>
                    {sign}
                </Key>
            ))}
        </div>
    )
}

// The keyboard stays up: a key never takes the focus from the terminal.
function Key({ className, ...props }: ComponentProps<typeof Button>) {
    return <Button variant="ghost" size="sm" className={cn('min-w-10 shrink-0 font-mono text-xs', className)} onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} {...props} />
}
