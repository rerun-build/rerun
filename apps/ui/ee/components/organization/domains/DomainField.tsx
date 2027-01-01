'use client'

import { track } from '@rerun/analytics/client'
import type { WhiteLabelDomainKind } from '@rerun/analytics'
import { GlowButton } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'

import type { WriteGuard } from '../frame/WriteGuard'
import { readHostname, type HostnameReading } from '../input'
import type { ConsoleResult } from '../types'

const REFUSED = { domainInvalid: 'invalid', domainTaken: 'taken', domainReserved: 'reserved', domainAlreadyAdded: 'already_added', domainLimit: 'limit', pagesDomainSharesApp: 'shares_app' } as const
const refusedAs = (code: string | undefined) => (code && code in REFUSED ? REFUSED[code as keyof typeof REFUSED] : 'failed')

type DomainFieldProps = {
    kind: WhiteLabelDomainKind
    placeholder: string
    hint?: string
    // The main action of its page: the violet button, under a field its step already names.
    leading?: boolean
    refusal: (problem: NonNullable<HostnameReading['problem']>, hostname: string) => string
    held: WriteGuard
    onAdd: (hostname: string) => Promise<ConsoleResult>
}

// One domain typed, refused under the field with what to type instead. A bare domain is taken for the pages alone, whose
// records sit one label under it.
export function DomainField({ kind, placeholder, hint, leading = false, refusal, held, onAdd }: DomainFieldProps) {
    const t = useTranslations('organization.domains')
    const errorText = useErrorText()
    const [typed, setTyped] = useState('')
    const [left, setLeft] = useState(false)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const { hostname, problem } = readHostname(typed, { apex: kind === 'pages' })
    const missing = !typed.trim()
    const problemText = problem && left ? (missing ? t('field.empty') : refusal(problem, hostname)) : null
    const message = error ?? problemText

    const send = async () => {
        setLeft(true)
        if (sending) return
        if (problem) {
            if (!missing) track('white_label_domain_add_submitted', { kind, result: problem })
            return
        }
        setSending(true)
        setError(null)
        const result = await onAdd(hostname)
        track('white_label_domain_add_submitted', { kind, result: result.ok ? 'ok' : refusedAs(result.code) })
        setSending(false)
        if (!result.ok) setError(errorText(result))
    }
    const submit = (event: FormEvent) => {
        event.preventDefault()
        held.guard(() => void send())(event)
    }

    const id = `domain-${kind}`
    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field label={leading ? undefined : t('field.label')} htmlFor={id} helperText={message ? undefined : hint} error={message ?? undefined}>
                <Input
                    id={id}
                    aria-label={leading ? t('field.label') : undefined}
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                    placeholder={placeholder}
                    value={typed}
                    aria-invalid={!!message || undefined}
                    onBlur={() => !missing && setLeft(true)}
                    onChange={event => (setTyped(event.target.value), setError(null))}
                    {...held.field}
                />
            </Field>
            {leading ? (
                <GlowButton type="submit" fill busy={sending} inactive={!!problem}>
                    {t('field.continue')}
                </GlowButton>
            ) : (
                <Button type="submit" variant="outline" loading={sending} className="self-start">
                    {t('field.connect')}
                </Button>
            )}
        </form>
    )
}
