'use client'

import { BorderBeam } from '@rerun/ui'
import type { VaultOAuthClient } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Segmented } from '@/components/ui/segmented'
import { ChevronDownIcon } from '@/lib/icons'

import { EMPTY_OAUTH_CLIENT, McpOAuthClientFields, type McpOAuthClient } from './McpOAuthClientFields'

// `signIn`: no key, the server's own browser sign-in when it asks for one. `key`: a key sent on every
// call, never a browser sign-in. `headers`: any header the server reads. `client`: the browser
// sign-in, through an OAuth app the person registered at the provider.
type McpAuthMode = 'signIn' | 'key' | 'headers' | 'client'
type McpKeyPlace = 'bearer' | 'query'
export type McpAuth = { mode: McpAuthMode; key: string; place: McpKeyPlace; param: string; client: McpOAuthClient }

export const NO_AUTH: McpAuth = { mode: 'signIn', key: '', place: 'bearer', param: 'api_key', client: EMPTY_OAUTH_CLIENT }

const bareKey = (key: string) => key.trim().replace(/^bearer\s+/i, '')

type Pair = { name: string; value: string }

// What the form sends for a key: an `Authorization: Bearer` header, or a parameter of the address the
// hub keeps as a variable, so the key is never written in the address itself.
export function keyedTarget(auth: McpAuth): { headers: Pair[]; query: Pair[] } | null {
    const key = bareKey(auth.key)
    if (auth.mode !== 'key' || !key) return null
    if (auth.place === 'bearer') return { headers: [{ name: 'Authorization', value: `Bearer ${key}` }], query: [] }
    return { headers: [], query: [{ name: auth.param.trim() || NO_AUTH.param, value: key }] }
}

// What the form sends for the person's own OAuth app: nothing until it has a Client ID.
export function oauthClientOf(auth: McpAuth): VaultOAuthClient | null {
    const clientId = auth.client.clientId.trim()
    if (auth.mode !== 'client' || !clientId) return null
    return { clientId, ...(auth.client.clientSecret ? { clientSecret: auth.client.clientSecret } : {}), tokenAuthMethod: auth.client.method }
}

type Props = {
    auth: McpAuth
    onAuth: (patch: Partial<McpAuth>) => void
    faulty: boolean
    // The header lines of the server, drawn as they are once custom headers are chosen.
    headersField: ReactNode
    redirectUri: string
}

type Tab = 'key' | 'client' | 'headers'

// How a remote custom MCP server is signed in to, one tab per way in: an optional API key (left empty,
// the server's own browser sign-in when it asks for one), the person's own OAuth app, or any header.
export function McpServerAuth({ auth, onAuth, faulty, headersField, redirectUri }: Props) {
    const t = useTranslations('vault.addMcp.auth.tabs')
    const tab: Tab = auth.mode === 'client' || auth.mode === 'headers' ? auth.mode : 'key'
    const pick = (next: Tab) => onAuth({ mode: next === 'key' ? (auth.key ? 'key' : 'signIn') : next })
    return (
        <div className="space-y-3">
            <Segmented
                label={t('label')}
                options={[
                    { value: 'key', label: t('key') },
                    { value: 'client', label: t('client') },
                    { value: 'headers', label: t('headers') },
                ]}
                value={tab}
                onChange={pick}
            />
            {tab === 'key' && <KeyFields auth={auth} onAuth={onAuth} faulty={faulty} />}
            {tab === 'client' && <ClientFields auth={auth} onAuth={onAuth} redirectUri={redirectUri} />}
            {tab === 'headers' && headersField}
        </div>
    )
}

function ClientFields({ auth, onAuth, redirectUri }: Pick<Props, 'auth' | 'onAuth' | 'redirectUri'>) {
    return <McpOAuthClientFields value={auth.client} onChange={patch => onAuth({ mode: 'client', client: { ...auth.client, ...patch } })} redirectUri={redirectUri} />
}

function KeyFields({ auth, onAuth, faulty }: Pick<Props, 'auth' | 'onAuth' | 'faulty'>) {
    const t = useTranslations('vault.addMcp.auth')
    const typeKey = (key: string) => onAuth({ key, mode: key ? 'key' : 'signIn' })
    return (
        <>
            <Field label={t('key')} htmlFor="vault-mcp-key" optional helperText={auth.key ? t('keyHint') : t('emptyKeyHint')}>
                <div className="relative rounded-lg">
                    <InputGroup className="h-10">
                        <div className="min-w-0 flex-1">
                            <InputGroupInput id="vault-mcp-key" type="password" autoComplete="off" className="font-mono" value={auth.key} onChange={e => typeKey(e.target.value)} placeholder={t('keyPlaceholder')} />
                        </div>
                        <InputGroupAddon align="inline-end">
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <InputGroupButton className="text-muted-foreground">
                                        {auth.place === 'bearer' ? t('places.bearerShort') : t('places.queryShort')}
                                        <ChevronDownIcon />
                                    </InputGroupButton>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-56">
                                    <DropdownMenuRadioGroup value={auth.place} onValueChange={place => onAuth({ place: place as McpKeyPlace })}>
                                        <DropdownMenuRadioItem value="bearer">{t('places.bearer')}</DropdownMenuRadioItem>
                                        <DropdownMenuRadioItem value="query">{t('places.query')}</DropdownMenuRadioItem>
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </InputGroupAddon>
                    </InputGroup>
                    {faulty && <BorderBeam pattern="arcs" tone="red" width={1} outset={1} />}
                </div>
            </Field>
            {auth.place === 'query' && <ParamField auth={auth} onAuth={onAuth} />}
        </>
    )
}

function ParamField({ auth, onAuth }: { auth: McpAuth; onAuth: (patch: Partial<McpAuth>) => void }) {
    const t = useTranslations('vault.addMcp.auth')
    return (
        <Field label={t('param')} htmlFor="vault-mcp-param">
            <Input id="vault-mcp-param" className="font-mono" value={auth.param} onChange={e => onAuth({ param: e.target.value })} placeholder={NO_AUTH.param} />
        </Field>
    )
}
