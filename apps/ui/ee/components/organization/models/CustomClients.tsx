'use client'

import type { AiProfile } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import type { CustomAiClient } from '@/ee/services/organization-ai-profiles.service'

import type { WriteGuard } from '../frame/WriteGuard'
import { LISTED } from '../page/listed'
import { SquareLogo } from '../SquareLogo'

type CustomClientsProps = { clients: (CustomAiClient & { iconUrl: string | null })[]; fallback: AiProfile; held: WriteGuard; onFollow: (client: CustomAiClient) => void }

// The clients with models, a cap or a key of their own: they are on no profile.
export function CustomClients({ clients, fallback, held, onFollow }: CustomClientsProps) {
    const t = useTranslations('organization.models.custom')
    const tWorkspaces = useTranslations('organization.workspaces')
    const [moving, setMoving] = useState<CustomAiClient | null>(null)
    const nameOf = (client: CustomAiClient) => client.name || tWorkspaces('unnamed')
    const lineOf = ({ allowed, ownKey }: CustomAiClient) => {
        if (allowed === null) return t(ownKey ? 'ownKey' : 'ownSettings')
        return t(ownKey ? 'levelsAndKey' : 'levels', { count: allowed })
    }
    return (
        <>
            <PanelList>
                <AnimatedList appearOnMount={false}>
                    {clients.map(client => (
                        <AnimatedListItem key={client.id} className={LISTED}>
                            <PanelRow
                                leading={<SquareLogo name={nameOf(client)} iconUrl={client.iconUrl} className="size-8" />}
                                title={
                                    <Link href={consoleWorkspacePath(client.id)} className="hover:underline">
                                        {nameOf(client)}
                                    </Link>
                                }
                                description={lineOf(client)}
                                actions={
                                    <Button variant="outline" size="xs" onClick={held.guard(() => setMoving(client))}>
                                        {t('follow')}
                                    </Button>
                                }
                            >
                                {client.keyError && <span className="text-xs text-pretty text-warning">{t(client.keyError === 'out_of_funds' ? 'outOfFunds' : 'refused')}</span>}
                            </PanelRow>
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            </PanelList>
            <ConfirmDialog
                open={moving !== null}
                onOpenChange={open => !open && setMoving(null)}
                title={t('confirm.title', { client: moving ? nameOf(moving) : '', profile: fallback.name })}
                description={t('confirm.line')}
                confirmLabel={t('confirm.confirm')}
                onConfirm={() => {
                    if (moving) onFollow({ ...moving, name: nameOf(moving) })
                    setMoving(null)
                }}
            />
        </>
    )
}
