import { FOREMAN_AGENT_ID, HITL_CANCELLED, pendingServices, pendingServiceTarget, serializeServiceSetupResult, type ResolvedService, type ServiceSetupOutcome } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { resolveServices } from '@/api/services'
import { useAuth } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { OrDivider } from '@/components/auth/OrDivider'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { supportAction } from '@/components/home/account-actions'
import { paidAppScreen } from '@/components/paid-apps/paid-app-model'
import { methodOf, missingInputs, ServiceHeader, ServiceSetupFields } from '@/components/services/ServiceSetupFields'
import { useVaultAccounts } from '@/data/useVaultAccounts'
import { addService } from '@/lib/add-service'
import { openInPhoneBrowser } from '@/lib/url'
import { spacing } from '@/theme/tokens'

import { HitlAction, HitlCard } from './HitlCard'
import { HitlSteps } from './HitlSteps'
import type { HitlWidgetProps } from './registry'

type Entry = { slug: string; name: string; outcome: ServiceSetupOutcome; site?: string }

// The apps a coworker suggests connecting, one at a time. A sign-in opens in the in-app browser and
// comes back to the app; a key is typed here and goes onto the Box. An app the coworker can also use
// as a site on its own computer offers that under the buttons. The reply leaves once every app is
// connected, left to the computer or skipped. The Chief of Staff may suggest them for a coworker:
// they go onto that coworker, and its computer is not offered. Only the Chief of Staff names one, as
// on the web: any other card connects the apps to the coworker of the chat.
export function ServiceWidget({ pending, agentId: chatAgentId, onAnswer, webUrl }: HitlWidgetProps) {
    const target = chatAgentId === FOREMAN_AGENT_ID ? pendingServiceTarget(pending.input) : null
    const agentId = target ?? chatAgentId
    const sites = useMemo(() => new Map(target ? [] : pendingServices(pending.input).flatMap(item => (item.computer ? [[item.slug, item.computer.site] as const] : []))), [pending.input, target])
    const t = useTranslations('mobileHitl')
    const tActivation = useTranslations('mobileConnectors.activation')
    const caller = useCaller()
    const contactSupport = supportAction(useAuth().me)
    const [services, setServices] = useState<ResolvedService[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [index, setIndex] = useState(0)
    const [entries, setEntries] = useState<(Entry | null)[]>([])
    const [values, setValues] = useState<Record<string, Record<string, string>>>({})
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const sent = useRef(false)
    const vault = useVaultAccounts(agentId)
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        resolveServices({ accessToken, workspaceId }, agentId, pendingServices(pending.input))
            .then(list => {
                setServices(list)
                setEntries(list.map(service => (service.notFound ? { slug: service.slug, name: service.name, outcome: 'not-found' } : service.installStatus === 'active' ? { slug: service.slug, name: service.name, outcome: 'connected' } : null)))
                const open = list.findIndex(service => !service.notFound && service.installStatus !== 'active')
                setIndex(open >= 0 ? open : 0)
            })
            .catch(() => setFailed(true))
    }, [accessToken, workspaceId, agentId, pending.input])

    // A paid app is connected on its own screen: back from it, the app is read again, and an account
    // picked there settles its step.
    const awaitingPaidApp = useRef<string | null>(null)
    const [paidAppReturns, setPaidAppReturns] = useState(0)
    useFocusEffect(
        useCallback(() => {
            if (awaitingPaidApp.current) setPaidAppReturns(count => count + 1)
        }, [])
    )
    useEffect(() => {
        const slug = awaitingPaidApp.current
        if (!paidAppReturns || !slug || !accessToken || !workspaceId || !services) return
        let alive = true
        resolveServices({ accessToken, workspaceId }, agentId, [{ slug }]).then(
            ([resolved]) => {
                if (!alive || resolved?.installStatus !== 'active') return
                awaitingPaidApp.current = null
                setEntries(current => current.map((entry, at): Entry | null => (entry === null && services[at]?.slug === slug ? { slug, name: services[at].name, outcome: 'connected' } : entry)))
            },
            // Read again at the next return to the chat.
            () => undefined
        )
        return () => {
            alive = false
        }
    }, [paidAppReturns, accessToken, workspaceId, agentId, services])

    useEffect(() => {
        if (!services || sent.current || entries.length === 0 || entries.some(entry => entry === null)) return
        sent.current = true
        onAnswer(serializeServiceSetupResult(entries.filter((entry): entry is Entry => entry !== null)))
    }, [services, entries, onAnswer])

    if (failed) {
        return (
            <HitlCard symbol="link" label={t('service.label')}>
                <AppText variant="callout" tone="muted">
                    {t('service.loadFailed')}
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm }}>
                    <HitlAction label={t('actions.notNow')} onPress={() => onAnswer(HITL_CANCELLED.service)} />
                    <HitlAction label={t('actions.openOnWeb')} primary onPress={() => openInPhoneBrowser(webUrl)} />
                </View>
            </HitlCard>
        )
    }
    if (!services) {
        return (
            <HitlCard symbol="link" label={t('service.label')}>
                <AppText variant="callout" tone="muted">
                    {t('service.loading')}
                </AppText>
            </HitlCard>
        )
    }

    const service = services[index]
    if (!service) return null
    const method = methodOf(service)
    const typed = values[service.slug] ?? {}

    const goTo = (next: number) => {
        setIndex(next)
        setError(null)
    }

    const settle = (outcome: ServiceSetupOutcome, at = index) => {
        const settled = services[at]
        const site = outcome === 'computer' ? sites.get(settled.slug) : undefined
        const next = entries.map((entry, other) => (other === at ? { slug: settled.slug, name: settled.name, outcome, ...(site ? { site } : {}) } : entry))
        setEntries(next)
        setValues(current => ({ ...current, [settled.slug]: {} }))
        setError(null)
        const open = next.findIndex(entry => entry === null)
        if (open >= 0) setIndex(open)
    }

    const connect = async () => {
        if (!caller || !method) return
        setBusy(true)
        setError(null)
        try {
            const outcome = await addService(caller, agentId, service.slug, typed, method.id)
            if (outcome.status === 'added') settle('connected')
            else if (outcome.status === 'paid_app') {
                awaitingPaidApp.current = service.slug
                router.push(paidAppScreen(outcome.app, { agentId, icon: service.icon }))
            } else if (outcome.status === 'web_only') setError(t('service.webOnly'))
            else if (outcome.status === 'needs_config' || outcome.status === 'error') setError(outcome.message)
        } catch (err) {
            setError(err instanceof Error ? err.message : t('service.connectFailed'))
        } finally {
            setBusy(false)
        }
    }

    const missing = missingInputs(method, typed)
    const decided = entries[index]
    const fromVault = vault.accountsFor(service.slug).length > 0
    const lending = vault.lending !== null
    const site = sites.get(service.slug)
    // "Or for free" only reads true under an app that costs something.
    const paid = service.authMethods.some(authMethod => authMethod.kind === 'app')

    return (
        <HitlCard symbol="link" label={t('service.label')}>
            <HitlSteps
                count={services.length}
                index={index}
                onIndexChange={goTo}
                done={at => entries[at] !== null}
                renderStep={at => {
                    const outcome = entries[at]?.outcome
                    const onRequest = services[at].needsTeamActivation && !outcome
                    const step = onRequest ? { ...services[at], reason: tActivation('short'), authMethods: [] } : services[at]
                    const stepValues = values[step.slug] ?? {}
                    return (
                        <>
                            <ServiceHeader service={step} />
                            {outcome === 'computer' ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                                    <GlassStatus />
                                    <AppText variant="callout" tone="muted" style={{ flexShrink: 1 }}>
                                        {t('service.onComputer', { site: entries[at]?.site ?? '' })}
                                    </AppText>
                                </View>
                            ) : outcome ? (
                                <AppText variant="callout" tone="muted">
                                    {outcome === 'connected' ? t('service.connected', { name: step.name }) : outcome === 'not-found' ? t('service.notFound') : t('service.skipped')}
                                </AppText>
                            ) : (
                                <ServiceSetupFields service={step} values={stepValues} vault={vault} disabled={busy} onLent={() => settle('connected', at)} onChange={(key, text) => setValues(current => ({ ...current, [step.slug]: { ...current[step.slug], [key]: text } }))} />
                            )}
                            {at === index && error && (
                                <AppText variant="footnote" tone="destructive">
                                    {error}
                                </AppText>
                            )}
                        </>
                    )
                }}
                actions={
                    !decided && (
                        <>
                            <HitlAction label={services.length > 1 ? t('actions.skip') : t('actions.notNow')} onPress={() => settle('skipped')} disabled={busy || lending} />
                            {service.needsTeamActivation ? (
                                contactSupport && <HitlAction label={tActivation('contact')} primary={!fromVault} disabled={busy || lending} onPress={contactSupport} />
                            ) : (
                                <HitlAction label={busy ? t('actions.connecting') : fromVault ? t('actions.connectNew') : t('actions.connect')} primary={!fromVault} disabled={busy || lending || missing || !method} onPress={connect} />
                            )}
                        </>
                    )
                }
            />
            {!decided && site && (
                <>
                    <OrDivider label={paid ? t('service.orFree') : undefined} />
                    <Button label={t('service.useComputer', { site })} symbol="monitor" variant="outline" size="sm" disabled={busy || lending} onPress={() => settle('computer')} />
                </>
            )}
        </HitlCard>
    )
}
