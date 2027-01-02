'use client'

import { computerHandleOf } from '@rerun/contracts'
import { useCallback, useState } from 'react'

import { useVisibleInterval } from '@/hooks/useVisibleInterval'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { canOpenTerminal } from '@/lib/computers/terminal'
import type { ComputerItem } from '@/lib/computers/types'

import { useOpenTerminal } from './TerminalWindowContext'

const READ_MS = 60_000

// Opens a job of a computer named by its #handle, where the person may: undefined otherwise. While the
// job runs it is read again now and then, the switch of the computer being turned on meanwhile.
export function useComputerTerminal({ handle, jobId, title, running }: { handle: string; jobId: string; title: string; running: boolean }) {
    const open = useOpenTerminal()
    const [computer, setComputer] = useState<ComputerItem | null | undefined>(undefined)
    const read = useCallback(async () => {
        const res = await readBootPart('mentionComputers')
        if (res.ok) setComputer(res.computers.find(item => item.handle === computerHandleOf(handle)) ?? null)
    }, [handle])
    useVisibleInterval(read, open && (running || computer === undefined) ? READ_MS : null)

    if (!open || !computer || !canOpenTerminal(computer)) return undefined
    return (from: HTMLElement) => open({ target: { kind: 'computer', computerId: computer.id, jobId }, title, from })
}
