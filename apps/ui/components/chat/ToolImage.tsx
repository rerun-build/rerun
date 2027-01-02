'use client'

import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { AttachmentLightbox } from '@/components/chat/AttachmentLightbox'
import { rawUrlResolver, type RawUrlFor } from '@/lib/files/raw-url'

type ToolImageThumbProps = { agentId?: string; path: string; rawUrlFor?: RawUrlFor; fallback: ReactNode }

/** The picture a step looked at, small, which opens full screen on click; the tool's icon when it cannot be shown. */
export function ToolImageThumb({ agentId, path, rawUrlFor, fallback }: ToolImageThumbProps) {
    const t = useTranslations('chat.attachments')
    const [open, setOpen] = useState(false)
    const [broken, setBroken] = useState(false)
    const rawUrl = rawUrlResolver(agentId, rawUrlFor)
    if (!rawUrl || broken) return fallback
    const name = path.split('/').pop() ?? path
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                title={name}
                aria-label={t('open', { name })}
                data-picture-src={rawUrl(path)}
                className="pointer-events-auto relative h-5 w-8 shrink-0 overflow-hidden rounded-[5px] border border-border bg-muted transition-opacity hover:opacity-85"
            >
                <img src={rawUrl(path)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="size-full object-cover object-top" />
            </button>
            {open && <AttachmentLightbox agentId={agentId} paths={[path]} index={0} rawUrlFor={rawUrlFor} onIndexChange={() => {}} onClose={() => setOpen(false)} />}
        </>
    )
}
