import { track } from '@rerun/analytics/client'
import { useEffect, useRef } from 'react'

import type { ConsoleWorkspaceStatus } from '../types'
import type { ClientTaskKind } from './task'

type ClientPage = { status: ConsoleWorkspaceStatus; trial: boolean; task: ClientTaskKind | null }

// The page opened once, then each task it shows, done once the client no longer needs it.
export function useClientPageEvents({ status, trial, task }: ClientPage) {
    const viewed = useRef(false)
    const shown = useRef<ClientTaskKind | null>(null)
    useEffect(() => {
        if (viewed.current) return
        viewed.current = true
        track('client_page_viewed', { status, plan: trial ? 'trial' : 'paid' })
    }, [status, trial])
    useEffect(() => {
        const before = shown.current
        if (before === task) return
        shown.current = task
        if (before) track('client_task_done', { task: before })
        if (task) track('client_task_shown', { task })
    }, [task])
}
