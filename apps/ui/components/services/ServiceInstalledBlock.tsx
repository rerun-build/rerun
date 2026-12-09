'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { invalidateConnectorServices } from '@/hooks/useConnectorServices'
import { useEffect } from 'react'

type ServiceInstalledBlockProps = {
    name: string
    toolNames?: string[]
    agentId?: string
}

// Shown inline in chat when the agent's service_install returns status 'installed'.
export function ServiceInstalledBlock({ name, toolNames, agentId }: ServiceInstalledBlockProps) {
    const t = useTranslations('services.installed')
    // The registry just gained mcp servers: refresh the map so the tools of this connector show
    // its logo from the next turn on.
    useEffect(() => {
        if (agentId) invalidateConnectorServices(agentId)
    }, [agentId])

    return (
        <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm">
                <GlassStatus size="md" />
                <span className="font-medium">{t('title', { name })}</span>
            </div>
            {toolNames && toolNames.length > 0 && <p className="text-xs text-muted-foreground">{t('nextTurn', { tools: toolNames.join(', ') })}</p>}
        </div>
    )
}
