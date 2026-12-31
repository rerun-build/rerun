'use client'

import { AGENT_SHARE_MAX_COWORKERS } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Link2 } from '@/lib/icons'

import { CreateLinkButton } from '../CreateLinkButton'
import { ShareAgentLink } from '../ShareAgentLink'
import { ShareError } from '../ShareError'
import { ShareTeamColumns } from './ShareTeamColumns'
import type { ShareTeamFlow, TeamBox } from './useShareTeamFlow'

type ShareTeamDialogBodyProps = {
    boxes: TeamBox[]
    // The Box, or the coworker's Box, the dialog was opened from: shown first and unfolded.
    fromBoxId: string
    flow: ShareTeamFlow
    onClose: () => void
}

// Several coworkers in one link: who goes, what of theirs goes with them, then the link.
export function ShareTeamDialogBody({ boxes, fromBoxId, flow, onClose }: ShareTeamDialogBodyProps) {
    return (
        <>
            <TeamHeader flow={flow} />
            <div className="min-h-0 flex-1 overflow-y-auto">{flow.share.url ? <LinkStep flow={flow} /> : <ShareTeamColumns boxes={boxes} fromBoxId={fromBoxId} flow={flow} />}</div>
            <ShareError error={flow.share.error} />
            <DialogFooter className="m-0">
                <TeamActions flow={flow} onClose={onClose} />
            </DialogFooter>
        </>
    )
}

function TeamHeader({ flow }: { flow: ShareTeamFlow }) {
    const t = useTranslations('agent.shareTeam')
    return <DialogHeaderBar icon={Link2} title={t('title')} description={flow.full ? t('full', { max: AGENT_SHARE_MAX_COWORKERS }) : t('description', { count: flow.picked.length })} />
}

function LinkStep({ flow }: { flow: ShareTeamFlow }) {
    return (
        <div className="px-4 pt-6 pb-4">
            <ShareAgentLink url={flow.share.url ?? ''} reused={flow.share.reused} count={flow.picked.length} />
        </div>
    )
}

function TeamActions({ flow, onClose }: { flow: ShareTeamFlow; onClose: () => void }) {
    const t = useTranslations('agent.shareTeam')
    const tDialog = useTranslations('agent.shareAgentDialog')
    if (flow.share.url)
        return (
            <Button type="button" size="lg" onClick={onClose}>
                {tDialog('done')}
            </Button>
        )
    return (
        <>
            <Button type="button" variant="outline" size="lg" onClick={onClose}>
                {tDialog('cancel')}
            </Button>
            <CreateLinkButton flow={flow.share} count={flow.picked.length} confirmTitle={t('confirmTitle', { count: flow.picked.length })} packing={t('packing', { count: flow.picked.length })} />
        </>
    )
}
