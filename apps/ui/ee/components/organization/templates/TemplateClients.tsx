'use client'

import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'

import type { WriteGuard } from '../frame/WriteGuard'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleTemplate, ConsoleWorkspace } from '../types'
import { canReceive } from './standing'

type TemplateClientsProps = {
    template: ConsoleTemplate
    workspaces: ConsoleWorkspace[]
    held: WriteGuard
    clientHref?: (workspaceId: number) => string
    onRetry: (workspaceId: number) => void
}

// Who has it, after those it could not reach and those it is on its way to.
export function TemplateClients({ template, workspaces, held, clientHref, onRetry }: TemplateClientsProps) {
    const t = useTranslations('organization.templates')
    const { installs, installedIn } = template
    const failed = installs.filter(({ status }) => status === 'failed')
    const waiting = installs.filter(({ status }) => status === 'waiting')
    const rows = [...failed, ...waiting, ...installedIn.filter(id => !failed.some(({ workspaceId }) => workspaceId === id)).map(workspaceId => ({ workspaceId, status: 'installed' as const, problem: null }))].flatMap(install => {
        const workspace = workspaces.find(({ id }) => id === install.workspaceId)
        return workspace ? [{ ...install, workspace }] : []
    })
    if (rows.length === 0) return null

    return (
        <PanelList>
            {rows.map(({ workspace, status, problem }) => (
                <PanelRow
                    key={workspace.id}
                    leading={<SquareLogo name={workspace.name} iconUrl={workspace.iconUrl} className="size-6 rounded-md" />}
                    title={
                        clientHref ? (
                            <Link href={clientHref(workspace.id)} className="underline-offset-2 hover:underline">
                                {workspace.name}
                            </Link>
                        ) : (
                            workspace.name
                        )
                    }
                    description={problem ? t(`problems.${problem}`) : undefined}
                    actions={
                        status === 'waiting' ? (
                            <Badge size="xs" tone="cyan" animated>
                                {t('installIn.underWay')}
                            </Badge>
                        ) : status === 'failed' && canReceive(template, workspace) ? (
                            <Button variant="outline" size="xs" onClick={held.guard(() => onRetry(workspace.id))}>
                                {t('detail.retry')}
                            </Button>
                        ) : undefined
                    }
                />
            ))}
        </PanelList>
    )
}
