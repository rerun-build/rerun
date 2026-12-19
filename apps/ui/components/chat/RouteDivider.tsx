'use client'

import { ThreadDividerDialog } from '@/components/chat/ThreadDividerDialog'
import { ThreadDividerDot, ThreadDividerLine, ThreadDividerLink } from '@/components/chat/ThreadDividerLine'
import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { modelName } from '@/lib/engine/ai-sources'
import { ZapIcon } from '@/lib/icons'
import { RERUN_CONNECTION_ID, REASONING_EFFORT_KEY, type RouteChoice } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// Where Smart routing picked the model of the conversation: on its first message, and again where the
// cache was empty anyway and the route moved. Why it did is one click away.
export function RouteDivider({ choice }: { choice: RouteChoice }) {
    const t = useTranslations('chat.routeDivider')
    const tPicker = useTranslations('agent.modelSelector')
    const { name: brandName } = useBrand()
    const { connections } = useWorkspaceConnections()
    const [whyOpen, setWhyOpen] = useState(false)
    // Two connections can serve the same model (a ChatGPT plan and an OpenAI key): the name of the
    // connection tells which one bills the chat. Rerun's own models already carry the brand.
    const connection = choice.connectionId === RERUN_CONNECTION_ID ? undefined : connections.find(candidate => candidate.id === choice.connectionId)?.name
    const label = modelName(choice.connectionId, choice.model, brandName, connections)
    const model = connection ? t('modelOn', { model: label, connection }) : label
    const runsOn = choice.effort ? tPicker('pillWithEffort', { model, effort: tPicker(REASONING_EFFORT_KEY[choice.effort]) }) : model
    const route = choice.name ?? t('otherwise')

    return (
        <>
            <ThreadDividerLine wrap icon={<ZapIcon className="size-3.5" />}>
                {t('label')}
                <ThreadDividerDot />
                <span className="min-w-0 truncate font-medium text-foreground">{route}</span>
                <ThreadDividerDot />
                <span className="min-w-0 truncate">{runsOn}</span>
                <ThreadDividerDot />
                <ThreadDividerLink onClick={() => setWhyOpen(true)}>{t('why')}</ThreadDividerLink>
            </ThreadDividerLine>
            <ThreadDividerDialog open={whyOpen} onOpenChange={setWhyOpen} icon={ZapIcon} title={t('whyTitle', { route })}>
                <div className="flex flex-col gap-2 text-muted-foreground">
                    <p>{t(`boundary.${choice.boundary}`)}</p>
                    {choice.status === 'routed' && choice.criterion ? (
                        <p>
                            {choice.confidence !== null ? t('matchedSure', { percent: Math.round(choice.confidence * 100) }) : t('matched')}{' '}
                            <span className="text-foreground">{choice.criterion}</span>
                        </p>
                    ) : (
                        <p>{t(choice.status === 'low-confidence' ? 'unsure' : 'unavailable', { model })}</p>
                    )}
                    <p>{t('stays', { model: runsOn })}</p>
                </div>
            </ThreadDividerDialog>
        </>
    )
}
