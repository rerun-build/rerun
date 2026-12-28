'use client'

import { API_METHODS, isApiBaseUrl, type AddVaultApiInputView, type ApiMethod } from '@rerun/contracts'
import { AnimatedSize } from '@rerun/ui/steps'
import { useState } from 'react'
import { useTranslations } from 'next-intl'

import { addVaultApiAction } from '@/app/api/_actions/vault.actions'

import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelSection } from '@/components/ui/panel-list'
import { Segmented } from '@/components/ui/segmented'
import { useErrorText } from '@/hooks/useErrorText'

type ApiAuthMode = AddVaultApiInputView['auth']['mode']

const isHttpsUrl = (text: string) => isApiBaseUrl(text.trim())

// An API the coworkers may call without a shell: one address, the methods allowed under it, and the
// credentials the engine adds to each request, never shown to the coworker.
export function VaultAddApi({ onAdded }: { onAdded: (itemId: string) => Promise<void> }) {
    const t = useTranslations('vault.addApi')
    const errorText = useErrorText()
    const [name, setName] = useState('')
    const [baseUrl, setBaseUrl] = useState('')
    const [methods, setMethods] = useState<ApiMethod[]>(['GET'])
    const [authMode, setAuthMode] = useState<ApiAuthMode>('basic')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [token, setToken] = useState('')
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const toggleMethod = (method: ApiMethod) => setMethods(current => (current.includes(method) ? current.filter(item => item !== method) : API_METHODS.filter(item => item === method || current.includes(item))))

    const credentialsReady = authMode === 'none' || (authMode === 'bearer' ? !!token : !!username || !!password)
    const urlError = baseUrl.trim() && !isHttpsUrl(baseUrl) ? t('urlInvalid') : undefined
    const ready = !!name.trim() && isHttpsUrl(baseUrl) && methods.length > 0 && credentialsReady

    const authOf = (): AddVaultApiInputView['auth'] => {
        if (authMode === 'none') return { mode: 'none' }
        if (authMode === 'bearer') return { mode: 'bearer', token }
        return { mode: 'basic', username, password }
    }

    const submit = async () => {
        setPending(true)
        setError(null)
        const res = await addVaultApiAction({ name: name.trim(), baseUrl: baseUrl.trim(), methods, auth: authOf() })
        setPending(false)
        if (!res.ok) return setError(errorText(res))
        await onAdded(res.result.id)
    }

    return (
        <div className="space-y-5">
            <Field label={t('name')} htmlFor="vault-api-name">
                <Input id="vault-api-name" value={name} onChange={event => setName(event.target.value)} placeholder={t('namePlaceholder')} autoFocus />
            </Field>
            <Field label={t('url')} htmlFor="vault-api-url" helperText={t('urlHint')} error={urlError}>
                <Input id="vault-api-url" className="font-mono" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" inputMode="url" />
            </Field>

            <Field label={t('methods')}>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('methods')}>
                    {API_METHODS.map(method => (
                        <Chip key={method} selected={methods.includes(method)} onClick={() => toggleMethod(method)}>
                            <span className="font-mono">{method}</span>
                        </Chip>
                    ))}
                </div>
            </Field>

            <PanelSection label={t('auth')}>
                <Segmented
                    className="w-full"
                    value={authMode}
                    onChange={setAuthMode}
                    options={[
                        { value: 'basic', label: t('authBasic') },
                        { value: 'bearer', label: t('authBearer') },
                        { value: 'none', label: t('authNone') },
                    ]}
                />
                <AnimatedSize>
                    {authMode === 'basic' && (
                        <div className="grid gap-3 pt-1 sm:grid-cols-2">
                            <Field label={t('username')} htmlFor="vault-api-user">
                                <Input id="vault-api-user" autoComplete="off" value={username} onChange={event => setUsername(event.target.value)} />
                            </Field>
                            <Field label={t('password')} htmlFor="vault-api-pass">
                                <Input id="vault-api-pass" type="password" autoComplete="off" value={password} onChange={event => setPassword(event.target.value)} />
                            </Field>
                        </div>
                    )}
                    {authMode === 'bearer' && (
                        <div className="pt-1">
                            <Field label={t('token')} htmlFor="vault-api-token">
                                <Input id="vault-api-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} />
                            </Field>
                        </div>
                    )}
                </AnimatedSize>
            </PanelSection>

            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end">
                <Button size="sm" disabled={!ready || pending} onClick={() => void submit()}>
                    {t('add')}
                </Button>
            </div>
        </div>
    )
}
