'use client'

import { useEffect } from 'react'

import { useActionRead } from '@/hooks/useActionRead'
import { readBootPart } from '@/lib/boot/read-boot-part'

const RECHECK_MS = 60_000

/**
 * Whether the machine of the workspace can delete a conversation: an older engine cannot, read again until it is
 * updated. Unread, Delete stays on and the hub says no itself.
 */
export function useConversationsDeletable(): boolean {
    const { data, retry } = useActionRead('conversations-deletable', () => readBootPart('conversationsDeletable'))
    const outdated = data === false
    useEffect(() => {
        if (!outdated) return
        const timer = setInterval(retry, RECHECK_MS)
        return () => clearInterval(timer)
    }, [outdated, retry])
    return !outdated
}
