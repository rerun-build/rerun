'use client'

import { AzureKeyForm } from '@/components/connections/azure/AzureKeyForm'
import { PanelScroller } from '@/components/ui/panel-list'
import type { BoxConnection, CreateBoxConnectionInput } from '@/lib/engine/types'

type CreateConnectionResult = { success: true; connection: BoxConnection } | { success: false; error?: string; reason?: 'no_plan' }

type AddAzureProviderPageProps = {
    onCreate: (params: CreateBoxConnectionInput) => Promise<CreateConnectionResult>
    onOpen: (connectionId: string) => void
    takenNames: string[]
    willBecomeBoxDefault: boolean
}

// A Microsoft Azure AI Foundry resource of the workspace's company, paid on its Azure bill.
export function AddAzureProviderPage(props: AddAzureProviderPageProps) {
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <PanelScroller className="p-4">
                <AzureKeyForm {...props} />
            </PanelScroller>
        </div>
    )
}
