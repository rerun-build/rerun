'use client'

import { ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH } from '@rerun/contracts'

import { createOrganizationApiKeyAction, listOrganizationApiKeysAction, revokeOrganizationApiKeyAction } from '@/ee/actions/organization.actions'
import type { OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import { mcpServerName } from '@/lib/mcp/connect'

import { ApiView } from './ApiView'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

type ApiKeys = { keys: OrganizationApiKeyEntry[] }

// `origin` is where this page was served, for an organization with no address of its own.
export function ApiScreen({ initial, origin }: { initial: ApiKeys; origin: string }) {
    const { brand, role } = useConsole()
    const block = useWriteBlock('owner')
    const { data, expect, reload } = useConsoleData<ApiKeys>(initial, listOrganizationApiKeysAction)
    const { submit, change } = useConsoleChange(reload)
    const appUrl = brand.appUrl ?? origin

    return (
        <ApiView
            restUrl={`${appUrl}${ORGANIZATION_API_BASE}`}
            mcpUrl={`${appUrl}${ORGANIZATION_MCP_PATH}`}
            serverName={mcpServerName(brand)}
            keys={data.keys}
            block={block}
            revokeBlock={role === 'owner' ? null : 'ownerOnly'}
            onCreate={input => submit(() => createOrganizationApiKeyAction(input))}
            onRevoke={({ id }) => {
                const undo = expect(current => ({ keys: current.keys.filter(key => key.id !== id) }))
                void change(() => revokeOrganizationApiKeyAction(id), undo)
            }}
        />
    )
}
