'use client'

import type { CoworkerShareFormat } from '@rerun/contracts'
import { AnimatedSize, StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import * as React from 'react'

import { createAgentShareAction, planAgentShareAction } from '@/app/api/_actions/agent-share.actions'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import type { CoworkerShareCardId } from '@/lib/coworker-share/stats'
import { Link2, PlusIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'

import { CreateLinkButton } from './CreateLinkButton'
import { ShareAgentSend } from './ShareAgentSend'
import { ShareAgentStats, ShareStatsActions, type StatsPick } from './ShareAgentStats'
import { ShareChoiceTiles, type ShareChoice } from './ShareChoiceTiles'
import { ShareError } from './ShareError'
import { useCoworkerShareCards } from './useCoworkerShareCards'
import { ShareTeamContent, useShareableBoxes } from './team/ShareTeamDialog'
import { useShareAgentFlow, type ShareActions } from './useShareAgentFlow'

// One dialog for both ways of sharing a coworker: send a copy of it (the archive is built when the
// link is created and never again, so what is agreed to here is exactly what the recipient gets), or
// show what it did as the cards its public page tells. Sending comes first: it is what most people
// open it for.
export function ShareAgentDialog({ agentId, agentName, open, onOpenChange }: { agentId: string; agentName: string; open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* `p-0`: the header and the footer bring their own padding and the body scrolls between
                them. The body is mounted only while the dialog is open: its inspection streams an
                archive plan off the machine, and closing throws the answers away. */}
            <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">{open && <ShareContent agentId={agentId} agentName={agentName} onClose={() => onOpenChange(false)} />}</DialogContent>
        </Dialog>
    )
}

type ShareContentProps = { agentId: string; agentName: string; onClose: () => void }

function ShareContent({ agentId, agentName, onClose }: ShareContentProps) {
    const boxId = useBoardStore(state => state.agents.find(agent => agent.id === agentId)?.spaceId)
    const others = useShareableBoxes().some(box => box.members.some(member => member.id !== agentId))
    const [withOthers, setWithOthers] = React.useState(false)
    if (withOthers && boxId) return <ShareTeamContent fromBoxId={boxId} agentId={agentId} onClose={onClose} />
    return <ShareAgentBody agentId={agentId} agentName={agentName} onClose={onClose} onAddCoworkers={boxId && others ? () => setWithOthers(true) : undefined} />
}

function ShareAgentBody({ agentId, agentName, onClose, onAddCoworkers }: ShareContentProps & { onAddCoworkers?: () => void }) {
    const actions = React.useMemo<ShareActions>(
        () => ({
            plan: () => planAgentShareAction(agentId),
            create: include => createAgentShareAction({ agentIds: [agentId], include }),
        }),
        [agentId],
    )
    const flow = useShareAgentFlow(actions)
    const cards = useCoworkerShareCards(agentId)
    const t = useTranslations('agent.shareAgentDialog')
    const canManage = useCanOnAgent('coworkers.share', agentId)
    const manageReason = useAgentPermissionReason('coworkers.share', agentId)
    const [choice, setChoice] = React.useState<ShareChoice>('copy')
    const [format, setFormat] = React.useState<CoworkerShareFormat>('story')
    const [picked, setPicked] = React.useState<CoworkerShareCardId | null>(null)
    const pick: StatsPick = { format, setFormat, card: picked ?? cards.cards[0] ?? null, setCard: setPicked }

    return (
        <>
            <DialogHeaderBar icon={Link2} title={t('title', { name: agentName })} description={t('description')} />

            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="px-4 pt-4">
                    <ShareChoiceTiles agentId={agentId} choice={choice} onPick={setChoice} stats={cards.draft?.stats ?? null} />
                </div>
                <AnimatedSize>
                    <StepTransition stepKey={choice} direction={choice === 'stats' ? 1 : -1}>
                        {choice === 'stats' ? <ShareAgentStats cards={cards} pick={pick} /> : <ShareAgentSend flow={flow} />}
                    </StepTransition>
                </AnimatedSize>
            </div>

            <ShareError error={choice === 'copy' ? flow.error : null} />
            <DialogFooter className="m-0">
                {choice === 'stats' ? (
                    <ShareStatsActions agentId={agentId} cards={cards} pick={pick} />
                ) : flow.step === 'link' ? (
                    <Button type="button" size="lg" onClick={onClose}>
                        {t('done')}
                    </Button>
                ) : (
                    <>
                        {onAddCoworkers && canManage && (
                            <Button type="button" variant="ghost" size="lg" disabled={flow.busy} onClick={onAddCoworkers} className="sm:me-auto">
                                <PlusIcon className="size-4" />
                                {t('addCoworkers')}
                            </Button>
                        )}
                        <Button type="button" variant="outline" size="lg" onClick={onClose}>
                            {t('cancel')}
                        </Button>
                        <CreateLinkButton flow={flow} count={1} confirmTitle={t('confirmTitle', { name: agentName })} packing={t('packing')} refusedReason={canManage ? undefined : manageReason} />
                    </>
                )}
            </DialogFooter>
        </>
    )
}
