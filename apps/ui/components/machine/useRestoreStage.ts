'use client'

import { bestEffort, type RestoreStage } from '@rerun/contracts'
import { useCallback, useState } from 'react'

import { getWorkspaceRestoreStageAction } from '@/app/api/_actions/workspace-restore.actions'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'

const STAGE_POLL_MS = 4000

// Where the machine's return stands, followed while `active`. `onOver`: the server says it is there.
export function useRestoreStage({ active = true, onOver }: { active?: boolean; onOver?: () => Promise<void> } = {}): RestoreStage {
    const [stage, setStage] = useState<RestoreStage>('machine')
    const poll = useCallback(() => bestEffort(getWorkspaceRestoreStageAction().then(next => (next ? setStage(next) : onOver?.())), 'machine.restore-stage'), [onOver])
    useVisibleInterval(poll, active ? STAGE_POLL_MS : null)
    return stage
}
