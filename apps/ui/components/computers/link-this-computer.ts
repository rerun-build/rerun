'use client'

import type { DesktopRemoteComputerState } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { linkThisComputerAction } from '@/app/api/_actions/remote-computers.actions'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import type { ErrorCode } from '@/lib/i18n/action-error'
import { desktopShell } from '@/lib/desktop-shell/client'

export type RemoteComputerShell = NonNullable<NonNullable<ReturnType<typeof desktopShell>>['remoteComputer']>

export function remoteComputerShell(): RemoteComputerShell | null {
    return desktopShell('remoteComputer')?.remoteComputer ?? null
}

// The desktop app refuses in plain English across IPC, which Electron wraps as
// "Error invoking remote method '…': Error: <message>". The ones it is known to send get a code.
const DESKTOP_REFUSALS: Record<string, ErrorCode> = { 'No server': 'desktopNoServer', 'Invalid token': 'desktopInvalidToken' }

export function desktopRefusal(err: unknown): Refusal {
    const message = err instanceof Error ? err.message : String(err)
    const known = Object.keys(DESKTOP_REFUSALS).find(text => message === text || message.endsWith(`Error: ${text}`))
    return { error: message, code: known ? DESKTOP_REFUSALS[known] : undefined }
}

// This very computer, as the desktop app sees it, followed as it changes. Read again when the window
// comes back: a permission turned on in System Settings changes nothing the app is told of. Null on
// the web, and until the app answers.
export function useThisComputer(): DesktopRemoteComputerState | null {
    const [state, setState] = useState<DesktopRemoteComputerState | null>(null)
    useEffect(() => {
        const shell = remoteComputerShell()
        if (!shell) return
        void shell.getState().then(setState)
        const reread = () => void shell.getState().then(setState)
        window.addEventListener('focus', reread)
        const unsubscribe = shell.onState(setState)
        return () => {
            window.removeEventListener('focus', reread)
            unsubscribe()
        }
    }, [])
    return state
}

// Links the computer the desktop app runs on to the workspace open in it, under `name`: the hub
// issues its key, then the app keeps it. Says why in a toast when either refuses, and gives null.
export function useLinkThisComputer(state: DesktopRemoteComputerState | null): (name: string) => Promise<{ handle: string } | null> {
    const errorText = useErrorText()
    return async name => {
        const shell = desktopShell('remoteComputer')
        if (!shell?.remoteComputer || !state) return null
        try {
            const res = await linkThisComputerAction({ name, os: state.machine.os, arch: state.machine.arch, hostname: state.machine.hostname, appVersion: shell.version })
            if (!res.ok) {
                toast.error(errorText(res))
                return null
            }
            await shell.remoteComputer.link({ token: res.token, computer: res.computer, workspaceId: res.workspace.id, workspaceName: res.workspace.name })
            return { handle: res.computer.handle }
        } catch (err) {
            toast.error(errorText(desktopRefusal(err)))
            return null
        }
    }
}
