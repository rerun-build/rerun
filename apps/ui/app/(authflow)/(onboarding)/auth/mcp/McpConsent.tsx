'use client'

import { McpConsentShell } from '@/components/auth/McpConsentShell'
import { accessOf, CUSTOM_KEY_START, grantsNothing, KeyAccessPicker, type KeyAccessType } from '@/components/dialogs/KeyAccessPicker'
import type { ToolAccess } from '@/lib/mcp/key-access'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { approveMcpAuthorization, type McpAuthorization } from './actions'

export type ConsentWorkspace = { id: number; name: string | null; entitled: boolean }

type Props = { authorization: McpAuthorization; client: string; host: string; denyUrl: string; account: string | null; workspaces: ConsentWorkspace[] }

export function McpConsent({ authorization, client, host, denyUrl, account, workspaces }: Props) {
    const t = useTranslations('auth.mcpConsent')
    const [type, setType] = useState<KeyAccessType>('full')
    const [levels, setLevels] = useState<ToolAccess>(CUSTOM_KEY_START)
    return (
        <McpConsentShell
            client={client}
            host={host}
            denyUrl={denyUrl}
            account={account}
            subtitle={t('body', { client, account: account ?? '' })}
            targetLabel={t('workspace')}
            targets={workspaces.map(workspace => ({ id: String(workspace.id), name: workspace.name || t('unnamedWorkspace', { id: workspace.id }), blocked: workspace.entitled ? null : t('notEntitled') }))}
            empty={{ title: t('noWorkspaceTitle'), body: t('noWorkspaceBody') }}
            revokeLater={t('revokeLater', { client })}
            access={<KeyAccessPicker type={type} onTypeChange={setType} levels={levels} onLevelsChange={setLevels} />}
            accessBlocked={grantsNothing(type, levels) ? t('grantsNothing') : undefined}
            onAllow={workspaceId => approveMcpAuthorization(authorization, Number(workspaceId), accessOf(type, levels))}
        />
    )
}
