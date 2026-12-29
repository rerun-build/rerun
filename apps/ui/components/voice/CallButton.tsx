'use client'

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { PhoneIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// Beside the coworker's conversations in the header of its chat: rings it, as the Call button of the phone does.
export function CallButton({ name, active = false, onCall }: { name: string; active?: boolean; onCall: () => void }) {
    const t = useTranslations('chat.call')
    return (
        <TooltipLabeled label={t('callName', { name })}>
            <Button variant="ghost" size="icon-sm" aria-label={t('callName', { name })} aria-pressed={active} onClick={onCall} className={cn(active && 'bg-accent')}>
                <PhoneIcon className="size-4" />
            </Button>
        </TooltipLabeled>
    )
}
