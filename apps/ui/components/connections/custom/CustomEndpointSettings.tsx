'use client'

import { DetailBlock } from '@/components/connections/DetailBlock'
import { CustomHeadersSettings } from '@/components/connections/custom/CustomHeadersSettings'
import { isHttpUrl } from '@/components/connections/custom/custom-endpoint'
import { Input } from '@/components/ui/input'
import { PanelList } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import type { BoxConnection, UpdateBoxConnectionInput } from '@/lib/engine/types'
import { CUSTOM_DEFAULT_CONTEXT_WINDOW, CUSTOM_RETRY, parseRetryField } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

type CustomEndpointSettingsProps = {
    connection: BoxConnection
    onPatch: (patch: UpdateBoxConnectionInput) => void
    // Resolves with what went wrong, null once the machine kept the address.
    onBaseUrl: (baseUrl: string) => Promise<string | null>
    onKeys: (change: { set?: Record<string, string>; remove?: string[] }) => Promise<string | null>
}

function parseWindow(value: string): number | null | undefined {
    const trimmed = value.trim().replace(/[\s_,]/g, '')
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

const shown = (value: number | null | undefined) => (value ? String(value) : '')

// What the server does not say about itself. Each field saves on blur, like the rest of the detail;
// a value that could not be valid yet is an edit in progress, not something to send. A new address
// is asked to the server first: what it refuses stays in the field with the reason under it, and the
// form the machine kept (`https`, `/v1`) replaces what was typed.
export function CustomEndpointSettings({ connection, onPatch, onBaseUrl, onKeys }: CustomEndpointSettingsProps) {
    const t = useTranslations('connections.custom')
    const locale = useLocale()
    const storedBaseUrl = connection.baseUrl ?? ''
    const [baseUrl, setBaseUrl] = useState(storedBaseUrl)
    // The stored address the field last took on; null makes it take the stored one again, for an
    // address typed that the machine saved in the form it already had.
    const [shownStoredBaseUrl, setShownStoredBaseUrl] = useState<string | null>(storedBaseUrl)
    const [checking, setChecking] = useState(false)
    const [baseUrlError, setBaseUrlError] = useState<string | null>(null)
    const [contextWindow, setContextWindow] = useState(shown(connection.contextWindow))
    const [retryAttempts, setRetryAttempts] = useState(shown(connection.retryAttempts))
    const [retryDelay, setRetryDelay] = useState(shown(connection.retryDelaySeconds))

    if (shownStoredBaseUrl !== storedBaseUrl) {
        setShownStoredBaseUrl(storedBaseUrl)
        setBaseUrl(storedBaseUrl)
    }

    const commitBaseUrl = async () => {
        const next = baseUrl.trim()
        if (next === storedBaseUrl) setBaseUrlError(null)
        if (!isHttpUrl(next) || next === storedBaseUrl) return
        setChecking(true)
        const problem = await onBaseUrl(next)
        setBaseUrlError(problem)
        if (!problem) setShownStoredBaseUrl(null)
        setChecking(false)
    }

    const commitWindow = () => {
        const next = parseWindow(contextWindow)
        if (next !== undefined && next !== (connection.contextWindow ?? null)) onPatch({ contextWindow: next })
    }

    const commitAttempts = () => {
        const next = parseRetryField(retryAttempts, CUSTOM_RETRY.attempts)
        if (next !== undefined && next !== (connection.retryAttempts ?? null)) onPatch({ retryAttempts: next })
    }

    const commitDelay = () => {
        const next = parseRetryField(retryDelay, CUSTOM_RETRY.delaySeconds)
        if (next !== undefined && next !== (connection.retryDelaySeconds ?? null)) onPatch({ retryDelaySeconds: next })
    }

    return (
        <DetailBlock title={t('endpoint')}>
            <div className="space-y-3">
                <div className="space-y-1.5">
                    <Input id={`custom-base-url-${connection.id}`} hideRequired label={t('baseUrl')} value={baseUrl} onChange={e => setBaseUrl(e.target.value)} onBlur={() => void commitBaseUrl()} readOnly={checking} aria-invalid={!!baseUrlError && !checking} helperText={checking ? t('checkingAddress') : undefined} inputMode="url" spellCheck={false} className="h-8 font-mono text-xs" />
                    {baseUrlError && !checking && <p className="text-[11px] break-words text-destructive">{baseUrlError}</p>}
                </div>
                <CustomHeadersSettings id={connection.id} stored={connection.customHeaders} onKeys={onKeys} />
                <Input id={`custom-context-${connection.id}`} optional label={t('contextWindow')} value={contextWindow} onChange={e => setContextWindow(e.target.value)} onBlur={commitWindow} inputMode="numeric" placeholder={formatNumber(CUSTOM_DEFAULT_CONTEXT_WINDOW, locale)} helperText={t('contextWindowHelper')} className="h-8 font-mono text-xs" />
                <div className="grid gap-3 sm:grid-cols-2">
                    <Input id={`custom-retry-attempts-${connection.id}`} optional label={t('retryAttempts')} value={retryAttempts} onChange={e => setRetryAttempts(e.target.value)} onBlur={commitAttempts} inputMode="numeric" placeholder={formatNumber(CUSTOM_RETRY.attempts.default, locale)} helperText={t('retryAttemptsHelper', { min: CUSTOM_RETRY.attempts.min, max: CUSTOM_RETRY.attempts.max })} className="h-8 font-mono text-xs" />
                    <Input id={`custom-retry-delay-${connection.id}`} optional label={t('retryDelay')} value={retryDelay} onChange={e => setRetryDelay(e.target.value)} onBlur={commitDelay} inputMode="numeric" placeholder={formatNumber(CUSTOM_RETRY.delaySeconds.default, locale)} helperText={t('retryDelayHelper', { min: CUSTOM_RETRY.delaySeconds.min, max: CUSTOM_RETRY.delaySeconds.max })} className="h-8 font-mono text-xs" />
                </div>
                <PanelList>
                    <PanelToggle title={t('vision')} description={t('visionHelper')} checked={connection.vision === true} onCheckedChange={vision => onPatch({ vision })} />
                    <PanelToggle title={t('responsesApi')} description={t('responsesApiHelper')} checked={connection.wire === 'responses'} onCheckedChange={responses => onPatch({ wire: responses ? 'responses' : 'chat' })} />
                    <PanelToggle title={t('retryLater')} description={t('retryLaterHelper', { minutes: CUSTOM_RETRY.later.everyMinutes, hours: CUSTOM_RETRY.later.forMinutes / 60 })} checked={connection.retryLater === true} onCheckedChange={retryLater => onPatch({ retryLater })} />
                </PanelList>
            </div>
        </DetailBlock>
    )
}
