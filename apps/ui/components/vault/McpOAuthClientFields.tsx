'use client'

import type { TokenAuthMethod } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { ChevronDownIcon } from '@/lib/icons'

// The label of each way the secret reaches the token endpoint. Without a secret the client is public, PKCE alone.
const METHOD_LABEL = { client_secret_post: 'post', client_secret_basic: 'basic' } as const satisfies Record<TokenAuthMethod, string>

export type McpOAuthClient = { clientId: string; clientSecret: string; method: TokenAuthMethod }

export const EMPTY_OAUTH_CLIENT: McpOAuthClient = { clientId: '', clientSecret: '', method: 'client_secret_post' }

// The callback of `callbackUrl` on the server, on the address the form is open at: the sign-in of the
// entry starts there, so the provider sends it back there.
export const MCP_OAUTH_CALLBACK_PATH = '/api/mcp/oauth/callback'

export function mcpOAuthRedirectUri(): string {
    return typeof window === 'undefined' ? '' : `${window.location.origin}${MCP_OAUTH_CALLBACK_PATH}`
}

type Props = {
    value: McpOAuthClient
    onChange: (patch: Partial<McpOAuthClient>) => void
    // Rerun's callback, to register in the app the person creates at the provider.
    redirectUri: string
}

// An OAuth client the person registered at the provider, for a server that registers none on its own.
export function McpOAuthClientFields({ value, onChange, redirectUri }: Props) {
    const t = useTranslations('vault.addMcp.auth.client')
    return (
        <div className="space-y-3">
            <Field label={t('redirect')} htmlFor="vault-mcp-redirect" helperText={t('redirectHint')}>
                <InputGroup className="h-10">
                    <div className="min-w-0 flex-1">
                        <InputGroupInput id="vault-mcp-redirect" readOnly className="font-mono text-muted-foreground" value={redirectUri} onFocus={e => e.target.select()} />
                    </div>
                    <InputGroupAddon align="inline-end">
                        <CopyIconButton value={redirectUri} label={t('copy')} />
                    </InputGroupAddon>
                </InputGroup>
            </Field>
            <Field label={t('id')} htmlFor="vault-mcp-client-id">
                <Input id="vault-mcp-client-id" className="font-mono" autoComplete="off" value={value.clientId} onChange={e => onChange({ clientId: e.target.value.trim() })} />
            </Field>
            <Field label={t('secret')} htmlFor="vault-mcp-client-secret" optional>
                <InputGroup className="h-10">
                    <div className="min-w-0 flex-1">
                        <InputGroupInput id="vault-mcp-client-secret" type="password" autoComplete="off" className="font-mono" value={value.clientSecret} onChange={e => onChange({ clientSecret: e.target.value })} />
                    </div>
                    {value.clientSecret && (
                        <InputGroupAddon align="inline-end">
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <InputGroupButton className="text-muted-foreground">
                                        {t(`methods.${METHOD_LABEL[value.method]}Short`)}
                                        <ChevronDownIcon />
                                    </InputGroupButton>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-56">
                                    <DropdownMenuRadioGroup value={value.method} onValueChange={method => onChange({ method: method as TokenAuthMethod })}>
                                        <DropdownMenuRadioItem value="client_secret_post">{t('methods.post')}</DropdownMenuRadioItem>
                                        <DropdownMenuRadioItem value="client_secret_basic">{t('methods.basic')}</DropdownMenuRadioItem>
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </InputGroupAddon>
                    )}
                </InputGroup>
            </Field>
        </div>
    )
}
