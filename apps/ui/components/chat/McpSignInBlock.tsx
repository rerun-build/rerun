'use client'

import { BorderBeam } from '@rerun/ui'
import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { markVaultEntryAuthorizedAction } from '@/app/api/_actions/vault.actions'
import { McpOAuthAuthorize } from '@/components/agent/McpOAuthAuthorize'
import { CustomMcpStatusBadge } from '@/components/services/CustomMcpStatusBadge'
import { ConnectButton } from '@/components/services/connect-link/ConnectButton'
import { dropSignIn, type PendingLink, type SignInStart } from '@/components/services/connect-link/connect-link'
import { openPendingSignInPopup } from '@/components/services/sign-in-popup'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Separator } from '@/components/ui/separator'
import { invalidateConnectorServices, useConnectorServices } from '@/hooks/useConnectorServices'
import { useErrorText } from '@/hooks/useErrorText'
import { refreshMcpServerStatuses, useMcpServerStatuses } from '@/hooks/useMcpServerStatuses'
import { useVaultSignIn } from '@/hooks/useVaultSignIn'
import { humanizeToolSegment } from '@/lib/chat/connector-tools'
import { serializeMcpSignInResult, type McpSignInRequest } from '@/lib/chat-hitl'
import { serviceIconProps } from '@/lib/services/icons'
import { cn } from '@/lib/utils'

type McpSignInBlockProps = McpSignInRequest & {
    agentId: string
    // Sends the reply that resumes the run, once.
    onDone: (summary: string) => void
    onSkip: () => void
    // Rendered in the thread rather than docked above the composer: no dock margin.
    inline?: boolean
}

// The sign-in an agent asks for, for a server it registered that answered 401 or one the workspace keeps in
// its Vault: the user connects here and the agent picks up on its own, the way a suggested app does.
export function McpSignInBlock({ agentId, name, reason, onDone, onSkip, inline }: McpSignInBlockProps) {
    const t = useTranslations('chat')
    const errorText = useErrorText()
    const connectors = useConnectorServices(agentId)
    const { statuses, loading: probing } = useMcpServerStatuses(agentId)
    const vault = useVaultSignIn(agentId, name)
    const [signIn, setSignIn] = useState<SignInStart | null>(null)
    const [submitted, setSubmitted] = useState(false)
    // An OAuth result can be delivered twice within one render, so the latch answering the agent is a ref.
    const submittedRef = useRef(false)
    const refetched = useRef(false)
    const opened = useRef(false)
    const probedOnOpen = useRef(false)

    const vaultItemId = vault.entry?.vaultItemId
    const server = vault.entry?.server ?? connectors.custom.find(s => s.name === name)
    const status = vault.entry ? { name, status: vault.entry.status, toolCount: vault.entry.toolCount ?? 0 } : statuses.get(name)
    const known = !!server && !!status
    const loading = !vault.loaded || (!vault.entry && probing)
    const connected = !loading && status?.status === 'connected'

    // The statuses are probed once per page: a read made before a token expired still says connected,
    // and answering the agent "connected" on it sent it straight back to "needs sign-in" (RER-401).
    // Probing again before the first paint keeps Continue off the card until a fresh answer lands.
    useLayoutEffect(() => {
        if (opened.current) return
        opened.current = true
        if (probing) return
        probedOnOpen.current = true
        refreshMcpServerStatuses(agentId)
    }, [agentId, probing])

    // The agent registered the server moments ago, so both stores can predate it.
    useEffect(() => {
        if (refetched.current || !connectors.loaded || loading || known) return
        refetched.current = true
        invalidateConnectorServices(agentId)
        if (!probedOnOpen.current) refreshMcpServerStatuses(agentId)
    }, [agentId, connectors.loaded, loading, known])

    const answer = (send: () => void) => {
        if (submittedRef.current) return
        submittedRef.current = true
        setSubmitted(true)
        send()
    }

    const displayName = server?.displayName ?? humanizeToolSegment(name)
    const service = { name: displayName, icon: server?.icon ?? null }
    const subtitle = reason ?? (server?.host ? t('mcpServer.customWithHost', { host: server.host }) : t('mcpServer.custom'))
    const startSignIn = () => setSignIn({ popup: openPendingSignInPopup(service) })
    const signInByLink = (link: PendingLink) => setSignIn({ popup: null, link })

    const finishSignIn = async () => {
        if (vaultItemId) {
            const marked = await markVaultEntryAuthorizedAction(vaultItemId)
            if (!marked.ok) {
                setSignIn(null)
                toast.error(errorText(marked))
                return
            }
        } else refreshMcpServerStatuses(agentId)
        answer(() => onDone(serializeMcpSignInResult(name)))
    }

    return (
        <div className={cn('relative space-y-3 overflow-hidden rounded-lg border border-border bg-muted/30 p-3', !inline && 'mb-2')}>
            <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />
            <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <Icon {...serviceIconProps(server?.icon ?? null, 'custom')} size="sm" />
                <div className="min-w-32 flex-1">
                    <span className="block truncate font-medium leading-snug">{t('mcpSignIn.title', { name: displayName })}</span>
                    <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
                </div>
                <CustomMcpStatusBadge status={status} loading={loading || !connectors.loaded} />
                {!signIn && (
                    <div className="flex items-center gap-1">
                        <Button size="sm" variant="ghost" disabled={submitted} onClick={() => answer(onSkip)}>
                            {t('actions.notNow')}
                        </Button>
                        {connected ? (
                            <>
                                {/* A server can answer while its tools still refuse the account: a fresh sign-in replaces the token (RER-1663). */}
                                {server?.signInUrl && (
                                    <ConnectButton variant="outline" disabled={submitted} onConnect={startSignIn} onCopyLink={signInByLink}>
                                        {t('mcpSignIn.signInAgain')}
                                    </ConnectButton>
                                )}
                                <Button size="sm" disabled={submitted} onClick={() => answer(() => onDone(serializeMcpSignInResult(name)))}>
                                    {t('actions.continue')}
                                </Button>
                            </>
                        ) : (
                            <ConnectButton disabled={submitted || !server?.signInUrl} onConnect={startSignIn} onCopyLink={signInByLink}>
                                {t('actions.connect')}
                            </ConnectButton>
                        )}
                    </div>
                )}
                {signIn && (
                    <Button size="sm" variant="ghost" disabled={submitted} onClick={event => {
                            // Cancel takes the place of Connect: the second half of a double click there is not a change of mind.
                            if (event.detail > 1) return
                            dropSignIn(signIn)
                            setSignIn(null)
                        }}
                        className="text-muted-foreground">
                        {t('actions.cancel')}
                    </Button>
                )}
            </div>
            {signIn && server?.signInUrl && (
                <>
                    <Separator className="-mx-3 border-t border-dashed bg-transparent data-horizontal:h-0 data-horizontal:w-auto" />
                    <Appear preset="rise" initial={!!signIn.link}>
                        <McpOAuthAuthorize
                            url={server.signInUrl}
                            agentId={agentId}
                            vaultItemId={vaultItemId}
                            serverName={name}
                            service={service}
                            autoStart
                            pendingPopup={signIn.popup}
                            pendingLink={signIn.link}
                            cancelable={false}
                            askCoworker={{ app: displayName, send: prompt => answer(() => onDone(prompt)) }}
                            onAuthorized={finishSignIn}
                        />
                    </Appear>
                </>
            )}
        </div>
    )
}
