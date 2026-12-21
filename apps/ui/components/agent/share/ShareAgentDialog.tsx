'use client'

import type { CoworkerShareFormat } from '@rerun/contracts'
import { AnimatedSize, StepTransition } from '@rerun/ui/steps'
import { useLocale, useTranslations } from 'next-intl'
import * as React from 'react'

import { createAgentShareAction, planAgentShareAction } from '@/app/api/_actions/agent-share.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import type { CoworkerShareCardId } from '@/lib/coworker-share/stats'
import { formatBytes } from '@/lib/files/format'
import { Link2 } from '@/lib/icons'

import { ShareAgentSend } from './ShareAgentSend'
import { ShareAgentStats, ShareStatsActions, type StatsPick } from './ShareAgentStats'
import { ShareChoiceTiles, type ShareChoice } from './ShareChoiceTiles'
import { useCoworkerShareCards } from './useCoworkerShareCards'
import { useShareAgentFlow, type ShareActions, type ShareFlow } from './useShareAgentFlow'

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
            <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">{open && <ShareAgentBody agentId={agentId} agentName={agentName} onClose={() => onOpenChange(false)} />}</DialogContent>
        </Dialog>
    )
}

function ShareAgentBody({ agentId, agentName, onClose }: { agentId: string; agentName: string; onClose: () => void }) {
    const actions = React.useMemo<ShareActions>(
        () => ({
            plan: () => planAgentShareAction(agentId),
            create: include => createAgentShareAction({ agentId, include }),
        }),
        [agentId],
    )
    const flow = useShareAgentFlow(actions)
    const cards = useCoworkerShareCards(agentId)
    const t = useTranslations('agent.shareAgentDialog')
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

            <DialogFooter className="m-0">
                {choice === 'stats' ? (
                    <ShareStatsActions agentId={agentId} cards={cards} pick={pick} />
                ) : flow.step === 'link' ? (
                    <Button type="button" size="lg" onClick={onClose}>
                        {t('done')}
                    </Button>
                ) : (
                    <>
                        <Button type="button" variant="outline" size="lg" onClick={onClose}>
                            {t('cancel')}
                        </Button>
                        <CreateLinkButton flow={flow} agentId={agentId} agentName={agentName} />
                    </>
                )}
            </DialogFooter>
        </>
    )
}

// Sending the coworker alone needs no ceremony. Sending someone's memories, database or files out of
// the workspace does, and the confirmation spells out what that means rather than asking twice.
function CreateLinkButton({ flow, agentId, agentName }: { flow: ShareFlow; agentId: string; agentName: string }) {
    const locale = useLocale()
    const t = useTranslations('agent.shareAgentDialog')
    const canManage = useCanOnAgent('coworkers.share', agentId)
    const manageReason = useAgentPermissionReason('coworkers.share', agentId)
    const button = (
        <Button type="button" size="lg" disabled={!canManage || flow.busy || flow.loading || !flow.plan} onClick={flow.carriesData ? undefined : () => void flow.create()}>
            <Link2 className="size-4" />
            {flow.busy ? t('packing') : t('createLink')}
        </Button>
    )
    if (!canManage) return <TooltipDisabledReason reason={manageReason}>{button}</TooltipDisabledReason>
    if (!flow.carriesData || !flow.plan) return button

    const carried = [
        flow.include.memories && flow.plan.contents.memories.count > 0 ? t('carried.memories', { count: flow.plan.contents.memories.count }) : null,
        flow.include.database && flow.plan.contents.database.count > 0 ? t('carried.database', { size: formatBytes(flow.plan.contents.database.bytes, locale) }) : null,
        flow.include.files && flow.plan.contents.files.count > 0 ? t('carried.files', { count: flow.plan.contents.files.count }) : null,
    ].filter((entry): entry is string => entry !== null)

    // A switch turned on over an empty bucket carries nothing, so there is nothing to confirm.
    if (carried.length === 0) return button

    return (
        <ConfirmDialog
            title={t('confirmTitle', { name: agentName })}
            description={t('confirmDescription', { items: new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(carried) })}
            confirmVariant="default"
            confirmLabel={t('createLink')}
            pending={flow.busy}
            onConfirm={() => void flow.create()}
        >
            {button}
        </ConfirmDialog>
    )
}
