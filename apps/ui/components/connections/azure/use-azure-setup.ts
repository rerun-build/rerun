'use client'

import { openPendingSignInPopup, redirectPendingSignInPopup } from '@/components/services/sign-in-popup'
import { RefusalError, useErrorText, useThrownText, type Refusal } from '@/hooks/useErrorText'
import { useOAuthPopupResult } from '@/hooks/useOAuthPopupResult'
import { usePopupClosePoll } from '@/hooks/usePopupClosePoll'
import type { AzureAccount, AzureSubscription } from '@/lib/azure/arm'
import type { AzureOfferModel } from '@/lib/azure/offer'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

const RESULT_TYPES = ['azure-oauth-success', 'azure-oauth-error'] as const
// A new resource takes about a minute to be made, a deployment a few seconds.
const POLL_MS = 4000
const POLL_ATTEMPTS = 60

export type AzurePhase = 'idle' | 'signing-in' | 'choosing' | 'creating' | 'connected'

export const NEW_RESOURCE = 'new'

export type PartnerDetails = { organizationName: string; countryCode: string; industry: string }

async function setup<T>(body: Record<string, unknown>): Promise<T> {
    const res = await fetch('/api/oauth/azure/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json()
    if (!res.ok) throw new RefusalError(data as Refusal)
    return data as T
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// The Microsoft side of adding an Azure resource, step by step: the sign-in in a popup, the
// subscription and the resource, the models the subscription may deploy, then the resource, the
// deployments and the connection made one after another.
export function useAzureSetup({ name, onConnected }: { name: string; onConnected: (connectionId: string) => void }) {
    const t = useTranslations('connections.azure')
    const errorText = useErrorText()
    const thrownText = useThrownText()
    const [phase, setPhase] = useState<AzurePhase>('idle')
    const [error, setError] = useState<string | null>(null)
    const [subscriptions, setSubscriptions] = useState<AzureSubscription[]>([])
    const [subscriptionId, setSubscriptionId] = useState<string | null>(null)
    const [resources, setResources] = useState<AzureAccount[]>([])
    const [resource, setResource] = useState<string>(NEW_RESOURCE)
    const [models, setModels] = useState<AzureOfferModel[] | null>(null)
    const [picked, setPicked] = useState<Set<string>>(new Set())
    const [progress, setProgress] = useState<string[]>([])
    const popupRef = useRef<Window | null>(null)

    const fail = (err: unknown) => setError(thrownText(err, t('setupFailed')))

    const loadOffer = async (subscription: string, account: AzureAccount | undefined) => {
        setModels(null)
        const offer = await setup<{ models: AzureOfferModel[] }>({ step: 'offer', subscriptionId: subscription, ...(account ? { account: { name: account.name, resourceGroup: account.resourceGroup, region: account.region } } : {}) })
        setModels(offer.models)
        setPicked(new Set(offer.models.filter(model => model.available && !model.deployed && model.model === 'gpt-5.4-mini').map(model => model.model)))
    }

    const pickSubscription = async (subscription: string) => {
        setSubscriptionId(subscription)
        setResource(NEW_RESOURCE)
        setError(null)
        try {
            const found = await setup<{ resources: AzureAccount[] }>({ step: 'resources', subscriptionId: subscription })
            setResources(found.resources)
            await loadOffer(subscription, undefined)
        } catch (err) {
            fail(err)
        }
    }

    const pickResource = async (value: string) => {
        setResource(value)
        setError(null)
        if (!subscriptionId) return
        try {
            await loadOffer(subscriptionId, resources.find(account => account.name === value))
        } catch (err) {
            fail(err)
        }
    }

    const afterSignIn = async () => {
        setPhase('choosing')
        try {
            const found = await setup<{ subscriptions: AzureSubscription[] }>({ step: 'subscriptions' })
            setSubscriptions(found.subscriptions)
            if (found.subscriptions[0]) await pickSubscription(found.subscriptions[0].id)
        } catch (err) {
            fail(err)
        }
    }

    const armResult = useOAuthPopupResult<{ type: string } & Refusal>('azure-oauth', RESULT_TYPES, data => {
        popupRef.current?.close()
        if (data.type === 'azure-oauth-success') return void afterSignIn()
        setError(errorText(data, t('signInFailed')))
        setPhase('idle')
    })
    const watchPopup = usePopupClosePoll(() => setPhase(current => (current === 'signing-in' ? 'idle' : current)))

    const signIn = async () => {
        setError(null)
        setPhase('signing-in')
        const pending = openPendingSignInPopup('Microsoft')
        armResult()
        try {
            const res = await fetch('/api/oauth/azure/start', { method: 'POST' })
            const data = await res.json()
            if (!res.ok) throw new RefusalError(data as Refusal)
            popupRef.current = redirectPendingSignInPopup(pending, data.authorizationUrl) ?? window.open(data.authorizationUrl, 'rerun-sign-in', 'width=500,height=640,popup=yes')
            watchPopup(popupRef.current)
        } catch (err) {
            pending?.close()
            fail(err)
            setPhase('idle')
        }
    }

    const toggle = (model: string, on: boolean) => setPicked(current => new Set(on ? [...current, model] : [...current].filter(entry => entry !== model)))

    const create = async (partner: PartnerDetails | null) => {
        if (!subscriptionId || !models) return
        setError(null)
        setPhase('creating')
        setProgress([])
        const note = (line: string) => setProgress(current => [...current, line])
        const existing = resources.find(account => account.name === resource)
        let reached: AzureAccount | undefined = existing
        try {
            let account = (await setup<{ resource: AzureAccount }>({ step: 'provision', subscriptionId, ...(existing ? { account: { name: existing.name, resourceGroup: existing.resourceGroup, region: existing.region } } : {}) })).resource
            reached = account
            if (!existing) {
                // Picked from now on: a try after a failure takes this resource up again instead of making another.
                setResources(current => [...current, account])
                setResource(account.name)
            }
            note(existing ? t('progress.reused', { name: account.name }) : t('progress.creating', { name: account.name }))
            for (let attempt = 0; account.provisioningState !== 'Succeeded' && attempt < POLL_ATTEMPTS; attempt++) {
                await wait(POLL_MS)
                account = (await setup<{ resource: AzureAccount }>({ step: 'provision', subscriptionId, creating: { name: account.name } })).resource
            }
            if (account.provisioningState !== 'Succeeded') throw new Error(t('progress.tooSlow'))
            const chosen = models.filter(model => picked.has(model.model) && model.available && !model.deployed)
            if (chosen.length) {
                const deployed = await setup<{ results: { model: string; ok: boolean; error?: string }[] }>({ step: 'deploy', subscriptionId, resourceGroup: account.resourceGroup, account: account.name, models: chosen, ...(partner && chosen.some(model => model.partner) ? { provider: partner } : {}) })
                for (const result of deployed.results) note(result.ok ? t('progress.deployed', { model: result.model }) : t('progress.notDeployed', { model: result.model, reason: result.error ?? '' }))
            }
            const unavailable = models.filter(model => !model.available && !model.deployed).map(model => model.model)
            for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
                const done = await setup<{ status: 'pending' } | { status: 'connected'; connectionId: string }>({ step: 'finish', subscriptionId, resourceGroup: account.resourceGroup, account: account.name, region: account.region, name, unavailable })
                if (done.status === 'connected') {
                    setPhase('connected')
                    return onConnected(done.connectionId)
                }
                await wait(POLL_MS)
            }
            throw new Error(t('progress.tooSlow'))
        } catch (err) {
            fail(err)
            setPhase('choosing')
            // What is deployed on it now reads as such, so the next try does not deploy it twice.
            if (reached) await loadOffer(subscriptionId, reached).catch(() => setModels(models))
        }
    }

    return { phase, error, subscriptions, subscriptionId, resources, resource, models, picked, progress, signIn, pickSubscription, pickResource, toggle, create }
}
