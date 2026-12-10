'use client'

import { AiProvidersAside, AiSectionBody, useSectionHeader } from '@/components/connections/AiProvidersList'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { ForemanAccent } from '@/components/onboarding/panels/ForemanAccent'
import { PanelStage, PanelWindow } from '@/components/onboarding/panels/PanelStage'
import { keyProviders, planProviders, type RerunCredit } from '@/lib/engine/ai-sources'
import type { BoxBackupModels, BoxConnection, BoxDefault } from '@/lib/engine/types'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useState } from 'react'

const RESETS_IN_MS = 3 * 60 * 60 * 1000
const NO_CREDIT: RerunCredit = { usedMicros: 0, budgetMicros: 0, resetAt: null, percent: 0 }
const DEFAULT: BoxDefault = { connectionId: 'claude', model: 'claude-opus-5-5' }
const NO_BACKUPS: BoxBackupModels = { backups: [], rerunCreditLastResort: false }
const noop = () => {}

function planConnections(now: number): BoxConnection[] {
    const capturedAt = new Date(now).toISOString()
    const resetsAt = new Date(now + RESETS_IN_MS).toISOString()
    const shared = { models: [], extraModels: [], createdAt: capturedAt, connected: true, credentialRejected: false, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
    return [
        {
            ...shared,
            id: 'claude',
            name: 'Claude Ultra',
            provider: 'claude',
            planLimits: {
                capturedAt,
                windows: [
                    { kind: 'session', label: null, usedPercent: 18, resetsAt },
                    { kind: 'weekly', label: null, usedPercent: 37, resetsAt },
                ],
            },
        },
        { ...shared, id: 'codex', name: 'ChatGPT Pro', provider: 'codex', planLimits: { capturedAt, windows: [{ kind: 'weekly', label: null, usedPercent: 12, resetsAt }] } },
    ]
}

// The AI providers dialog on its Subscriptions, as a workspace with two plans plugged in sees it. Its
// header takes its title from the dialog's context: a closed root gives it one without opening anything.
export function ConnectSlide() {
    const header = useSectionHeader('plans')
    const [plans] = useState(() => planConnections(Date.now()))
    return (
        <PanelStage width={620} height={505} maxScale={0.86} accent={<ForemanAccent facing="left" className="right-10" />}>
            <DialogPrimitive.Root open={false}>
                <PanelWindow>
                    <AiProvidersAside active="plans" onSelect={noop} connections={plans} credit={NO_CREDIT}>
                        <DialogHeaderBar {...header} />
                        <AiSectionBody
                            section="plans"
                            connections={plans}
                            current={DEFAULT}
                            credit={NO_CREDIT}
                            backups={NO_BACKUPS}
                            onAdd={noop}
                            plans={planProviders(true)}
                            keys={keyProviders(true)}
                            onOpen={noop}
                            onPickDefault={noop}
                            onSaveBackups={noop}
                        />
                    </AiProvidersAside>
                </PanelWindow>
            </DialogPrimitive.Root>
        </PanelStage>
    )
}
