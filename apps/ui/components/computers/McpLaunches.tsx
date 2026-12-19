'use client'

import type { RemoteMcpLaunchGrant } from '@rerun/contracts'
import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { PlugIcon, XIcon } from '@/lib/icons'

type McpLaunchesProps = { launches: RemoteMcpLaunchGrant[]; reason?: string; onRemove: (id: string) => void }

// The MCP servers this computer starts because its owner said yes to their exact launch on a card,
// each one taken back with a click: the server then asks again.
export function McpLaunches({ launches, reason, onRemove }: McpLaunchesProps) {
    const t = useTranslations('computers.detail.mcpLaunches')
    return (
        <PanelList>
            {launches.map(launch => {
                const command = [launch.executable, ...launch.args].join(' ')
                return (
                    <PanelRow
                        key={launch.id}
                        icon={PlugIcon}
                        title={launch.server}
                        description={
                            <span className="block truncate font-mono" title={command}>
                                {command}
                            </span>
                        }
                        actions={
                            <TooltipDisabledReason reason={reason}>
                                <Button variant="ghost" size="icon-xs" className="text-muted-foreground" disabled={!!reason} aria-label={t('remove', { server: launch.server })} onClick={() => onRemove(launch.id)}>
                                    <XIcon className="size-3.5" />
                                </Button>
                            </TooltipDisabledReason>
                        }
                    />
                )
            })}
        </PanelList>
    )
}
