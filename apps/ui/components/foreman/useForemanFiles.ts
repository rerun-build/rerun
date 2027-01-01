'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { FOREMAN_AGENT_ID, MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'
import { readFileAction } from '@/app/api/_actions/file.actions'
import { readWorkspaceFileAction } from '@/app/api/_actions/workspace-file.actions'
import { readForemanFileAction } from '@/app/api/_actions/foreman-file.actions'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { agentFileRawUrl, foremanFileRawUrl, sharedFileRawUrl } from '@/lib/files/raw-url'
import { FOREMAN_UPLOAD_TARGET } from '@/lib/foreman/general'
import { readUntilAnswered } from '@/lib/reads/read-until-answered'
import { useForemanStore } from '@/stores/foreman.store'

// The Foreman's files live in its own folder on the workspace's machine. Its older routes, keyed by
// conversation, land in that same folder: they stay for the app builds already installed, and for
// the moment before `filesOnEngine` answers.
// Read as soon as it is called on from its pill too: a screen of its card it opens from there has to
// know the card is there, before the column is ever opened.
export function useForemanFiles({ open, sessionId }: { open: boolean | null; sessionId: string }) {
    const engaged = useForemanStore(state => state.engaged)
    const surface = useForemanStore(state => state.surface)
    const readsEngine = (open === true || engaged) && surface === 'engine'
    const [filesOnEngine, setFilesOnEngine] = useState(false)
    useEffect(() => {
        if (!readsEngine) return
        const stopFiles = readUntilAnswered(() => readBootPart('foremanFiles'), 'foreman files not read', setFilesOnEngine)
        const stopCard = readUntilAnswered(
            () => readBootPart('foremanCoworker'),
            'foreman card not read',
            capabilities => useForemanStore.getState().setCardCapabilities(capabilities),
        )
        return () => {
            stopFiles()
            stopCard()
        }
    }, [readsEngine])
    const rawUrlFor = useCallback((path: string) => (filesOnEngine ? agentFileRawUrl(FOREMAN_AGENT_ID, path) : foremanFileRawUrl(sessionId, path)), [filesOnEngine, sessionId])
    const readFile = useCallback((path: string) => (filesOnEngine ? readFileAction(FOREMAN_AGENT_ID, path) : readForemanFileAction(sessionId, path)), [filesOnEngine, sessionId])
    const sharedFiles = useMemo(() => (filesOnEngine ? { rawUrlFor: sharedFileRawUrl, readFile: readWorkspaceFileAction } : undefined), [filesOnEngine])
    // A file joined to an engine question has to land where the foreman's tools can open it, which is
    // its own workspace on the Box. Until the engine can take them, the question carries no paperclip.
    const answerAttachments = useMemo(() => (filesOnEngine ? { target: FOREMAN_UPLOAD_TARGET, maxFileSize: MAX_UPLOAD_FILE_BYTES } : null), [filesOnEngine])
    return { filesOnEngine, rawUrlFor, readFile, sharedFiles, answerAttachments }
}
