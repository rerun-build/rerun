'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ComponentProps, MouseEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

type CopyImageButtonProps = Omit<ComponentProps<typeof Button>, 'children'> & { src: string }

// Puts the picture shown on the clipboard. Takes the props of a button, so a tooltip can wrap it.
export function CopyImageButton({ src, onClick, ...props }: CopyImageButtonProps) {
    const t = useTranslations('chat.attachments')
    const { copied, copyImage } = useCopy()
    const copy = async (event: MouseEvent<HTMLButtonElement>) => {
        onClick?.(event)
        if (!(await copyImage(src))) toast.error(t('imageCopyFailed'))
    }
    return (
        <Button variant="ghost" size="icon-sm" aria-label={t(copied ? 'imageCopied' : 'copyImage')} {...props} onClick={event => void copy(event)}>
            {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
        </Button>
    )
}
