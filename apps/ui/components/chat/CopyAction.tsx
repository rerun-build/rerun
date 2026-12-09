'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { MessageAction } from '@/components/ai-elements/message'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

export function CopyAction({ text, tooltip }: { text: string; tooltip?: string }) {
    const t = useTranslations('chat.actions')
    const { copied, copy } = useCopy(1500)
    return (
        <MessageAction tooltip={copied ? t('copiedExclaim') : (tooltip ?? t('copy'))} onClick={() => copy(text)}>
            {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
        </MessageAction>
    )
}
