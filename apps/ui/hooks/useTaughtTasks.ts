'use client'

import type { TaughtTask } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'

import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { isRefusal, useActionRead, type ActionRead } from '@/hooks/useActionRead'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

const FAILED_READ_RETRY_MS = 3_000
const FAILED_READ_RETRIES = 3

function useReadAgainOnChange(agentId: string | null, retry: () => void) {
    const revision = useTaughtTasksStore(s => (agentId ? (s.revisions[agentId] ?? 0) : 0))
    const read = useRef({ agentId, revision })
    useEffect(() => {
        const moved = read.current.agentId === agentId && read.current.revision !== revision
        read.current = { agentId, revision }
        if (moved) retry()
    }, [agentId, revision, retry])
}

// The tasks a coworker was shown, null where it cannot be shown any (an older machine, a workspace without
// computers). `null` as id reads nothing.
export function useTaughtTasks(agentId: string | null): ActionRead<TaughtTask[] | null> {
    const id = useWorkspaceFeature('computer') ? agentId : null
    const read = useActionRead(id && `taught-tasks:${id}`, () => readBootPartFor('taughtTasks', id!))
    useReadAgainOnChange(id, read.retry)
    return read
}

// Whether a coworker can be shown a task. What offers it has nowhere to say that the read failed, so it asks again by itself.
export function useCanShowTask(agentId: string | null): boolean {
    const { data, error, retry } = useTaughtTasks(agentId)
    const [failures, setFailures] = useState({ agentId, count: 0 })
    const failed = failures.agentId === agentId ? failures.count : 0
    const askAgain = !!error && !isRefusal(error) && failed < FAILED_READ_RETRIES
    useEffect(() => {
        if (!askAgain) return
        const timer = setTimeout(() => {
            setFailures({ agentId, count: failed + 1 })
            retry()
        }, FAILED_READ_RETRY_MS)
        return () => clearTimeout(timer)
    }, [askAgain, agentId, failed, retry])
    return !!data
}

// One task as it stands, null once it was deleted.
export function useTaughtTask(agentId: string, slug: string): ActionRead<TaughtTask | null> {
    const read = useActionRead(`taught-task:${agentId}:${slug}`, () => readFromHub('taughtTask', agentId, slug))
    useReadAgainOnChange(agentId, read.retry)
    return read
}
