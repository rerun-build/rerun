'use client'

import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { useErrorText } from '@/hooks/useErrorText'
import { createApiKeyAction, listApiKeysAction, revokeApiKeyAction, type ApiKeyView } from '@/app/api/_actions/api-keys.actions'
import type { ApiKeyAccess } from '@/lib/mcp/key-access'
import { ApiKeyList } from '@/components/dialogs/ApiKeyList'
import { CreatedApiKey } from '@/components/dialogs/CreatedApiKey'
import { McpSnippets } from '@/components/dialogs/McpSnippets'
import { NewApiKeyForm } from '@/components/dialogs/NewApiKeyForm'
import { RevokeApiKeyDialog } from '@/components/dialogs/RevokeApiKeyDialog'
import { Button } from '@/components/ui/button'
import { DocsLink } from '@/components/ui/docs-link'
import { PanelSteps } from '@/components/ui/panel-steps'
import { SkeletonList } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { KeyIcon, PlusIcon } from '@/lib/icons'
import { useIsWorkspaceAdmin } from '@/supabase/session/SessionProvider'
import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3 px-1">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{children}</h3>
            {action}
        </div>
    )
}

// The API keys tab of the API & MCP page: how to connect, and the keys. The one key shown in clear
// goes away with the page, never held for the next opening.
export function ApiKeysPage() {
    const t = useTranslations('dialogs.apiKeys')
    const errorText = useErrorText()
    const [keys, setKeys] = useState<ApiKeyView[]>([])
    const [mcpUrl, setMcpUrl] = useState('')
    const [loading, setLoading] = useState(true)
    const [page, setPage] = useState<'list' | 'new'>('list')
    const [busy, setBusy] = useState(false)
    const [createdKey, setCreatedKey] = useState<string | null>(null)
    const [revoking, setRevoking] = useState<ApiKeyView | null>(null)
    const adminReason = useIsWorkspaceAdmin() ? undefined : t('adminOnly')

    const refresh = useCallback(async () => {
        const result = await listApiKeysAction()
        if (!result.ok) {
            toast.error(errorText(result))
            setLoading(false)
            return
        }
        setKeys(result.keys)
        setMcpUrl(result.mcpUrl)
        setLoading(false)
    }, [errorText])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list once as the page opens
        void refresh()
    }, [refresh])

    useSettingsSubPage(page === 'new' ? { key: 'new', icon: KeyIcon, title: t('newKey.title'), description: t('newKey.description'), onBack: () => setPage('list'), backLabel: t('title') } : null)

    const create = async (name: string, access: ApiKeyAccess) => {
        const result = await createApiKeyAction(name, access)
        if (!result.ok) {
            toast.error(errorText(result))
            return
        }
        track('api_key_created', { type: access.type })
        setCreatedKey(result.key)
        setPage('list')
        refresh()
    }

    // Revoking breaks whatever runs on that key, so it goes through a confirmation rather than
    // straight off the row.
    const revoke = async () => {
        const key = revoking
        if (!key || busy) return
        setBusy(true)
        const result = await revokeApiKeyAction(key.id)
        setBusy(false)
        if (!result.ok) return toast.error(errorText(result))
        toast.success(t('revoked', { name: key.name }))
        setRevoking(null)
        refresh()
    }

    return (
        <>
            <PanelSteps stepKey={page} depth={page === 'new' ? 1 : 0}>
                {page === 'new' ? (
                    <div className="p-4">
                        <NewApiKeyForm disabledReason={adminReason} onCreate={create} />
                    </div>
                ) : (
                    <div className="space-y-4 p-4">
                        {loading ? (
                            <SkeletonList rows={3} />
                        ) : (
                            <>
                                <section className="min-w-0 space-y-2">
                                    <SectionTitle>{t('connectSection')}</SectionTitle>
                                    {/* The fresh key takes the snippets' place rather than sitting under the fold:
                                        it is the one thing on screen that cannot be recovered by reopening the page. */}
                                    {createdKey ? <CreatedApiKey value={createdKey} mcpUrl={mcpUrl} onDismiss={() => setCreatedKey(null)} /> : <McpSnippets mcpUrl={mcpUrl} />}
                                </section>

                                <section className="min-w-0 space-y-2">
                                    <SectionTitle
                                        action={
                                            <TooltipDisabledReason reason={adminReason}>
                                                <Button size="sm" variant="outline" disabled={!!adminReason} onClick={() => setPage('new')}>
                                                    <PlusIcon />
                                                    {t('newKey.open')}
                                                </Button>
                                            </TooltipDisabledReason>
                                        }
                                    >
                                        {t('keysSection')}
                                    </SectionTitle>
                                    <ApiKeyList keys={keys} busy={busy} disabledReason={adminReason} onRevoke={setRevoking} />
                                    <div className="flex justify-end px-1">
                                        <DocsLink path="/api/authentication">{t('docsLink')}</DocsLink>
                                    </div>
                                </section>
                            </>
                        )}
                    </div>
                )}
            </PanelSteps>

            <RevokeApiKeyDialog apiKey={revoking} pending={busy} onOpenChange={next => !next && setRevoking(null)} onConfirm={revoke} />
        </>
    )
}
