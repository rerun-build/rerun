'use client'

import { AzureKeyForm } from '@/components/connections/azure/AzureKeyForm'
import { AzureSignInSteps } from '@/components/connections/azure/AzureSignInSteps'
import { Button } from '@/components/ui/button'
import { PanelScroller } from '@/components/ui/panel-list'
import { suggestName } from '@/lib/engine/ai-sources'
import type { BoxConnection, CreateBoxConnectionInput } from '@/lib/engine/types'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

type CreateConnectionResult = { success: true; connection: BoxConnection } | { success: false; error?: string; reason?: 'no_plan' }

type AddAzureProviderPageProps = {
    onCreate: (params: CreateBoxConnectionInput) => Promise<CreateConnectionResult>
    // A connection the Microsoft sign-in made on the machine itself, to read back and open.
    onSignedIn: (connectionId: string) => Promise<unknown>
    onOpen: (connectionId: string) => void
    takenNames: string[]
    willBecomeBoxDefault: boolean
    // Whether this server holds Rerun's Microsoft app: without it, only the endpoint and key.
    signInOffered: boolean
}

// A Microsoft Azure AI Foundry resource of the workspace's company, paid on its Azure bill: set up by
// Rerun after a Microsoft sign-in, or reached with the endpoint and key of one that already runs.
export function AddAzureProviderPage({ onSignedIn, signInOffered, ...form }: AddAzureProviderPageProps) {
    const t = useTranslations('connections.azure')
    const [byKey, setByKey] = useState(!signInOffered)
    const connected = async (connectionId: string) => {
        await onSignedIn(connectionId)
        form.onOpen(connectionId)
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <PanelScroller className="space-y-4 p-4">
                {byKey ? <AzureKeyForm {...form} /> : <AzureSignInSteps name={suggestName('azure', form.takenNames)} onConnected={id => void connected(id)} />}
                {signInOffered && (
                    <Button type="button" variant="link" size="xs" className="px-0" onClick={() => setByKey(current => !current)}>
                        {byKey ? t('useMicrosoft') : t('useKey')}
                    </Button>
                )}
            </PanelScroller>
        </div>
    )
}
