'use client'

import { useTranslations } from 'next-intl'

import { MessageAction } from '@/components/ai-elements/message'
import { CheckIcon, CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

export function CopyAction({ text, tooltip }: { text: string; tooltip?: string }) {
    const t = useTranslations('chat.actions')
    const { copied, copy } = useCopy(1500)
    return (
        <MessageAction tooltip={copied ? t('copiedExclaim') : (tooltip ?? t('copy'))} onClick={() => copy(text)}>
            {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
        </MessageAction>
    )
}
