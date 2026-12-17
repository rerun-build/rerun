'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { Dialog, DialogContent } from '@/components/ui/dialog'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { useBoxViewer, useSpaceIdsWhereCan } from '@/hooks/useBoxAccess'
import { ChevronRightIcon, BoxIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'

// Where a coworker made from the Simple view lands, when the workspace has several Boxes the caller
// may create one in. The list has no grid to drop it on: the server finds it a free spot in the Box picked.
export function BoxPickerDialog() {
    const t = useTranslations('dialogs.boxPicker')
    const tAgent = useTranslations('agent')
    const request = useBoardStore(s => s.boxChoice)
    const spaces = useBoardStore(s => s.spaces)
    const agents = useBoardStore(s => s.agents)
    const creatable = useSpaceIdsWhereCan('coworkers.create')
    const viewer = useBoxViewer()
    const boxes = useMemo(() => spaces.filter(space => creatable.has(space.id)).map(space => ({ space, coworkers: agents.filter(agent => agent.spaceId === space.id).length })), [spaces, creatable, agents])
    const choose = (spaceId: string | null) => useBoardStore.getState().chooseBox(spaceId, viewer)

    return (
        <Dialog open={request !== null} onOpenChange={open => !open && choose(null)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={BoxIcon} title={t('title')} description={t('description')} />
                <div className="max-h-[min(24rem,60dvh)] overflow-y-auto">
                    <PanelList>
                        {boxes.map(({ space, coworkers }) => (
                            <PanelRow
                                key={space.id}
                                title={space.name?.trim() || tAgent('untitledBox')}
                                description={t('coworkers', { count: coworkers })}
                                onClick={() => choose(space.id)}
                                actions={<ChevronRightIcon className="size-4 text-muted-foreground" />}
                            />
                        ))}
                    </PanelList>
                </div>
            </DialogContent>
        </Dialog>
    )
}
