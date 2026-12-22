'use client'

import type { PinnedModel } from '@rerun/contracts'
import { useCoworkerPortraits } from '@rerun/ui/inbox'
import { useEffect, useMemo, useState } from 'react'

import { checkCoworkerAddressAction, newCoworkerAddressDomainAction } from '@/app/api/_actions/coworker-email.actions'
import { NewCoworkerDialog, type NewCoworker, type NewCoworkerAddress, type NewCoworkerBox } from '@/components/dialogs/new-agent/NewCoworkerDialog'
import { NewAgentModelPicker } from '@/components/dialogs/new-agent/NewAgentModelPicker'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useCanInSpace, useSpaceIdsWhereCan } from '@/hooks/useBoxAccess'
import { useStartScratchAgent } from '@/lib/templates/useStartScratchAgent'
import { useBoardStore } from '@/stores/board.store'

// The New coworker dialog, fed from the board: the Boxes the caller may create a coworker in and the
// model picker when the workspace offers it. The coworker is created in the Box picked, on a cell the
// server finds, and its chat opens. Opened from a Box the caller may create a coworker in, that Box is
// picked already.
export function NewAgentDialog({ open, onOpenChange, onBrowseTemplates, spaceId = null }: { open: boolean; onOpenChange: (open: boolean) => void; onBrowseTemplates: (slug?: string) => void; spaceId?: string | null }) {
    const startScratchAgent = useStartScratchAgent()
    const boxes = useCreatableBoxes()
    const asked = useCanInSpace('coworkers.create', spaceId) ? spaceId : null
    const withLook = useCoworkerPortraits() === null
    const modelPicker = useWorkspaceFeature('modelPicker')
    const { address, pending: addressPending } = useNewCoworkerAddress(open)
    // Reset with the dialog, however it closes: the next coworker starts again on the workspace default.
    const [model, setModel] = useState<PinnedModel | null>(null)

    const change = (next: boolean) => {
        if (!next) setModel(null)
        onOpenChange(next)
    }
    const create = (coworker: NewCoworker) => {
        startScratchAgent(coworker, model ?? undefined)
        change(false)
    }

    return (
        <NewCoworkerDialog
            open={open}
            onOpenChange={change}
            boxes={boxes}
            boxId={asked}
            modelSlot={modelPicker && <NewAgentModelPicker value={model} onChange={setModel} />}
            withLook={withLook}
            address={address}
            addressPending={addressPending}
            onCreate={create}
            onBrowseTemplates={() => {
                change(false)
                onBrowseTemplates()
            }}
        />
    )
}

function useCreatableBoxes(): NewCoworkerBox[] {
    const spaces = useBoardStore(s => s.spaces)
    const creatable = useSpaceIdsWhereCan('coworkers.create')
    return useMemo(() => spaces.filter(space => creatable.has(space.id)).map(space => ({ id: space.id, name: space.name })), [spaces, creatable])
}

const checkAddress: NewCoworkerAddress['check'] = (localPart, boxName) => checkCoworkerAddressAction({ localPart, boxName })

// The domain is read the first time the dialog opens, Create waiting for it: without one the install
// sends no mail and no address is asked. A read that failed leaves the address to the hub this time,
// and is tried again the next time the dialog opens.
function useNewCoworkerAddress(open: boolean): { address: NewCoworkerAddress | undefined; pending: boolean } {
    const [read, setRead] = useState<{ domain: string | null } | 'failed' | null>(null)
    const [wasOpen, setWasOpen] = useState(open)
    if (open !== wasOpen) {
        setWasOpen(open)
        if (open && read === 'failed') setRead(null)
    }
    useEffect(() => {
        if (!open || read !== null) return
        let live = true
        void newCoworkerAddressDomainAction().then(domain => {
            if (live) setRead(domain === undefined ? 'failed' : { domain })
        })
        return () => {
            live = false
        }
    }, [open, read])
    const domain = read !== null && read !== 'failed' ? read.domain : null
    const address = useMemo(() => (domain ? { domain, check: checkAddress } : undefined), [domain])
    return { address, pending: read === null }
}
