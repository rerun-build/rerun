'use client'

import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { useActionRead } from '@/hooks/useActionRead'
import { isSetupAnswered } from '@rerun/contracts'
import { getAgentDetailAction, updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { invalidateAgentContext } from '@/hooks/useAgentContext'
import { AgentSetupFields, type AgentSetupDraft } from '@/components/agent/AgentSetupFields'
import { Button } from '@/components/ui/button'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonForm } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useCanManageAgent } from '@/hooks/useBoxAccess'
import { useBoxManageReason } from '@/hooks/useBoxManageReason'
import { GlassStatus } from '@rerun/ui/primitives'
import { Loader2Icon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

export function AgentPanelSetup({ agentId }: { agentId: string }) {
    const boxManageReason = useBoxManageReason()
    const t = useTranslations('agent.agentPanelSetup')
    const errorText = useErrorText()
    const [edited, setEdited] = useState<{ agentId: string; draft: AgentSetupDraft } | null>(null)
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const canManage = useCanManageAgent(agentId)
    // An engine that does not answer leaves nothing to edit: an empty form saved over the real setup
    // would wipe it.
    const read = useActionRead(agentId, async (): Promise<AgentSetupDraft> => {
        const detail = await getAgentDetailAction(agentId)
        if (!detail) throw new RefusalError({ error: t('unreachable') })
        return { required: detail.config.setup.required, prompt: detail.install }
    })
    const draft = (edited?.agentId === agentId ? edited.draft : undefined) ?? read.data
    const setDraft = (next: AgentSetupDraft) => setEdited({ agentId, draft: next })

    const save = async () => {
        if (!draft) return
        setError(null)
        setSaving(true)
        // The author never installs their own agent, so it is marked done here and now. Only the
        // copy an import creates starts pending, which is what puts the button in front of a buyer.
        const result = await updateAgentConfigAction(agentId, {
            setup: { required: draft.required, completedAt: new Date().toISOString() },
            install: draft.required ? draft.prompt : '',
        })
        setSaving(false)
        if (!result.success) {
            setError(errorText(result, t('saveFailed')))
            return
        }
        invalidateAgentContext(agentId)
        setSaved(true)
        setTimeout(() => setSaved(false), 2000)
    }

    if (read.error && !draft) {
        return (
            <div className="p-4">
                <ReadError error={read.error} onRetry={read.retry} />
            </div>
        )
    }

    if (!draft) {
        return (
            <div className="flex flex-col gap-4 p-4">
                <SkeletonForm />
            </div>
        )
    }

    return (
        <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
            <p className="text-xs text-muted-foreground">
                {t('intro')}
            </p>

            {error && <p className="text-xs text-destructive">{error}</p>}

            <AgentSetupFields value={draft} onChange={setDraft} disabled={saving || !canManage} />

            <TooltipDisabledReason reason={canManage ? undefined : boxManageReason} className="flex w-full">
                <Button type="button" size="sm" onClick={save} disabled={saving || !canManage || !isSetupAnswered(draft)} className="w-full">
                    {saved ? (
                        <>
                            <GlassStatus animated className="me-1.5 [--brand-text:var(--primary-foreground)]" /> {t('saved')}
                        </>
                    ) : saving ? (
                        <>
                            <Loader2Icon className="me-1.5 size-3.5 animate-spin" /> {t('saving')}
                        </>
                    ) : (
                        t('save')
                    )}
                </Button>
            </TooltipDisabledReason>
        </div>
    )
}
