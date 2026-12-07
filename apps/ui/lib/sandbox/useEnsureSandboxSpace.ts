'use client'

import { getSandboxArchiveStateAction } from '@/app/api/_actions/workspace-restore.actions'
import { ensureSandboxSpaceAction } from '@/app/api/_actions/workspace.actions'
import { useSandboxArchiveStore } from '@/stores/sandbox-archive.store'
import { useBoardStore } from '@/stores/board.store'
import { useErrorText } from '@/hooks/useErrorText'
import { useSession } from '@/supabase/session/SessionProvider'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

// The pool fills in the background: a claim that fails now succeeds a few minutes later, without
// the expert having to reload.
const RETRY_MS = 30_000

// Invariant: an active sandbox always has its Space. Entering through the switcher guarantees it
// (enterSandboxAction), but `users.workspace_id` is persisted: a reload lands straight in the
// sandbox without going through there, and a creator's landing (resolveCreatorLandingWorkspace)
// deliberately falls back on an engine-less sandbox when the pool is empty. Without this catch-up,
// an engine-less sandbox falls into the generic "recruit your first agent" branch: wizard then
// paywall, on a workspace that is already entitled.
export function useEnsureSandboxSpace() {
    const { workspace } = useSession()
    const spaces = useBoardStore(s => s.spaces)
    const hydrated = useBoardStore(s => s.hydrated)
    const errorText = useErrorText()

    const attemptedWorkspaceId = useRef<number | null>(null)
    const activeSandboxId = useRef<number | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    useEffect(() => {
        activeSandboxId.current = workspace?.is_sandbox ? workspace.id : null
    }, [workspace])

    useEffect(() => () => clearTimeout(timer.current), [])

    useEffect(() => {
        if (!hydrated || !workspace?.is_sandbox || spaces.length > 0) return
        if (attemptedWorkspaceId.current === workspace.id) return
        attemptedWorkspaceId.current = workspace.id
        const sandboxId = workspace.id

        // Stay in the sandbox until it has its engine: the board shows "Preparing your sandbox…"
        // and the Space arrives through realtime as soon as the claim goes through. The loop
        // survives re-renders (no cleanup cancels it), and stops by itself if the expert changes
        // workspace between two attempts.
        const attempt = async () => {
            if (activeSandboxId.current !== sandboxId) return
            // The action returns the empty pool as a value, but its authorization guard throws: the
            // catch is needed to avoid an unhandled rejection.
            const result = await ensureSandboxSpaceAction().catch(() => ({ ok: false, error: 'Could not prepare your sandbox', code: 'prepareSandboxFailed' }) as const)
            if (result.ok || activeSandboxId.current !== sandboxId) return
            // Archived for inactivity: no retry will pass before an approval. The banner takes
            // over, including after the purge, when the session carries no sign of the archive
            // anymore.
            if ('locked' in result) {
                const archive = await getSandboxArchiveStateAction().catch(() => null)
                if (activeSandboxId.current === sandboxId) useSandboxArchiveStore.getState().setArchive(sandboxId, archive)
                return
            }

            toast.error(errorText(result))
            timer.current = setTimeout(() => void attempt(), RETRY_MS)
        }

        void attempt()
    }, [hydrated, workspace, spaces.length, errorText])
}
