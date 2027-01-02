'use client'

import type { TerminalTarget } from '@rerun/contracts'

import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Dialog } from '@/components/ui/dialog'
import { useSettingsStore } from '@/stores/settings.store'

import { ComputersPanel } from './ComputersPanel'
import { useOpenTerminal } from './terminal/TerminalWindowContext'
import { useComputers } from './useComputers'

// The computers linked to the workspace. Like the Vault, they belong to the workspace and its one
// machine, never to a Box.
export function ComputersDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { list, error, reload } = useComputers(open)
    const openSettings = useSettingsStore(s => s.openSettings)
    const openThisComputer = () => {
        onOpenChange(false)
        openSettings('this_computer')
    }
    const openTerminal = useOpenTerminal()
    // The window of the terminals sits under a dialog: this one gives it the room.
    const showTerminal = (target: TerminalTarget, title: string) => {
        onOpenChange(false)
        openTerminal?.({ target, title, from: null })
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <PanelDialogContent className="sm:h-[min(44rem,90dvh)] sm:max-w-xl">
                <ComputersPanel list={list} error={error} onChanged={reload} onOpenSettings={openThisComputer} onOpenTerminal={openTerminal ? showTerminal : undefined} />
            </PanelDialogContent>
        </Dialog>
    )
}
