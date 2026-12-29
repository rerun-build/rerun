'use client'

import type { SharedCoworkers } from '@rerun/contracts'
import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ScrollFade } from '@rerun/ui/primitives'
import { getSharedAgentAction } from '@/app/api/_actions/agent-share.actions'
import { SharedAgentBoard } from '@/components/agent/share/SharedAgentBoard'
import { SharedInstallFooter } from '@/components/agent/share/SharedInstallFooter'
import { useSharedAgentCardProps } from '@/components/agent/share/shared-agent-contents'
import { SharedTeamPanel } from '@/components/agent/share/team/SharedTeamPanel'
import { useCoworkerNames } from '@/components/agent/share/useCoworkerNames'
import { TemplateDetailAgentCard } from '@/components/templates/TemplateDetailAgentCard'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useAgentShareCta } from '@/lib/agents/useAgentShareCta'
import { useAgentShareStore } from '@/stores/agent-share.store'

// The landing page of a share link, in the app. Same shape as TemplateDeepLinkDialog: one card,
// one decision.
export function AgentShareDeepLinkDialog({ token }: { token: string }) {
    const t = useTranslations('dialogs.agentShare')
    const preview = useAgentShareStore(s => s.preview)
    const closeLink = useAgentShareStore(s => s.closeLink)
    const namesOf = useCoworkerNames()
    const count = preview?.coworkers.length ?? 1

    useEffect(() => {
        if (useAgentShareStore.getState().preview) return
        let cancelled = false
        void getSharedAgentAction(token).then(found => {
            if (cancelled) return
            if (!found) {
                toast.error(t('unavailable'))
                useAgentShareStore.getState().closeLink()
                return
            }
            useAgentShareStore.getState().resolveLink(found)
        })
        return () => {
            cancelled = true
        }
    }, [token, t])

    return (
        <Dialog open onOpenChange={open => !open && closeLink()}>
            <DialogContent className="gap-0 overflow-hidden p-0 max-sm:h-[85dvh] sm:max-w-lg">
                <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col sm:h-[min(52rem,92dvh)]">
                    {/* The panel already shows the title: this only exists for Radix, which requires
                        an accessible title and description on any dialog content. */}
                    <DialogHeader className="sr-only">
                        <DialogTitle>{preview ? t('titleNamed', { name: namesOf(preview.coworkers.map(({ agent }) => agent.name)) }) : t('title')}</DialogTitle>
                        <DialogDescription>{t('description', { count })}</DialogDescription>
                    </DialogHeader>
                    {preview ? <SharedCoworkersPanel token={token} preview={preview} onDone={closeLink} /> : <SharedAgentSkeleton />}
                </div>
            </DialogContent>
        </Dialog>
    )
}

function SharedCoworkersPanel({ token, preview, onDone }: { token: string; preview: SharedCoworkers; onDone: () => void }) {
    const count = preview.coworkers.length
    useEffect(() => {
        track('agent_share_opened', { coworkers: count })
    }, [count])

    const footer = <SharedInstallFooter cta={useAgentShareCta(token, preview, onDone)} />
    return count > 1 ? <SharedTeamPanel preview={preview} footer={footer} /> : <SharedAgentPanel preview={preview} footer={footer} />
}

function SharedAgentPanel({ preview: { coworkers, sharedBy }, footer }: { preview: SharedCoworkers; footer: ReactNode }) {
    const t = useTranslations('dialogs.agentShare')
    const [coworker] = coworkers
    const { agent, connectors } = coworker
    const { comesWith, notes } = useSharedAgentCardProps(coworker)
    const agents = useMemo(() => [agent], [agent])

    return (
        <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
            {/* The board is edge to edge and the text starts under it: it is the first thing on the
                only page this coworker has, and a picture framed inside the padding would read as an
                illustration of the card rather than as the agent itself. */}
            <ScrollFade className="min-h-0 flex-1">
                <SharedAgentBoard agents={agents} connectors={connectors} />
                <div className="flex flex-col gap-5 p-5">
                    <div className="space-y-1.5">
                        <h2 className="text-lg font-medium">{agent.name}</h2>
                        <p className="text-sm text-muted-foreground">{sharedBy ? t('sentBy', { name: sharedBy }) : t('sentBySomeone')}</p>
                    </div>

                    <TemplateDetailAgentCard agent={agent} connectors={connectors} comesWith={comesWith} notes={notes} />
                </div>
            </ScrollFade>
            {footer}
        </div>
    )
}

function SharedAgentSkeleton() {
    return (
        <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
                <Skeleton className="aspect-[1200/630] w-full shrink-0 rounded-none" />
                <div className="flex flex-col gap-5 p-5">
                    <div className="space-y-2">
                        <Skeleton className="h-5 w-2/3" />
                        <Skeleton className="h-3 w-full" />
                    </div>
                    <Skeleton className="h-64 w-full rounded-lg" />
                </div>
            </div>
            <div className="border-t bg-muted/50 px-5 py-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <Skeleton className="h-9 w-full" />
            </div>
        </div>
    )
}
