'use client'

import { ForemanTrack } from '@/components/connections/plan-connect/ForemanTrack'
import { StepError } from '@/components/connections/plan-connect/step-bits'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { AzureOfferModel } from '@/lib/azure/offer'
import { modelLabel } from '@/lib/engine/models'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { AZURE_QUOTA_REQUEST_URL } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import { NEW_RESOURCE, useAzureSetup, type PartnerDetails } from './use-azure-setup'

// Three steps: sign in with Microsoft, pick where and what, let Rerun make it. The Foreman says
// where the person stands, as on the plans' sign-ins.
export function AzureSignInSteps({ name, onConnected }: { name: string; onConnected: (connectionId: string) => void }) {
    const t = useTranslations('connections.azure')
    const setup = useAzureSetup({ name, onConnected })
    const { phase } = setup
    const at = phase === 'idle' || phase === 'signing-in' ? 0 : phase === 'choosing' ? 1 : 2
    const busy = phase === 'signing-in' || phase === 'creating' || (phase === 'choosing' && setup.models === null && !setup.error)

    return (
        <ForemanTrack
            at={at}
            done={phase === 'connected' ? 3 : at}
            orb={busy ? 'thinking' : phase === 'connected' ? 'speaking' : 'listening'}
            remark={t(`remarks.${setup.error ? 'retry' : phase}`)}
            thinking={busy}
            steps={[
                {
                    title: t('signInStep'),
                    body:
                        at === 0 ? (
                            <div className="flex flex-col gap-2">
                                <Button type="button" onClick={() => void setup.signIn()} disabled={phase === 'signing-in'} className="gap-1.5 self-start">
                                    <ProviderIcon provider="azure" className="size-3.5" />
                                    {t('signIn')}
                                </Button>
                                <StepError error={setup.error} />
                            </div>
                        ) : null,
                },
                { title: t('pickStep'), body: at === 1 ? <PickStep setup={setup} /> : null },
                {
                    title: t('createStep'),
                    body:
                        at === 2 ? (
                            <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                                {setup.progress.map(line => (
                                    <li key={line}>{line}</li>
                                ))}
                            </ul>
                        ) : null,
                },
            ]}
        />
    )
}

function PickStep({ setup }: { setup: ReturnType<typeof useAzureSetup> }) {
    const t = useTranslations('connections.azure')
    const id = useId()
    const [partner, setPartner] = useState<PartnerDetails>({ organizationName: '', countryCode: '', industry: '' })
    const chosen = (setup.models ?? []).filter(model => setup.picked.has(model.model))
    const needsPartner = chosen.some(model => model.partner)
    const partnerReady = !needsPartner || (!!partner.organizationName.trim() && partner.countryCode.trim().length === 2 && !!partner.industry.trim())
    const ready = !!setup.models && (chosen.length > 0 || setup.models.some(model => model.deployed)) && partnerReady

    return (
        <div className="flex flex-col gap-3">
            <Field label={t('subscription')} htmlFor={`${id}-subscription`}>
                <Select value={setup.subscriptionId ?? undefined} onValueChange={value => void setup.pickSubscription(value)}>
                    <SelectTrigger id={`${id}-subscription`} className="h-8 w-full text-sm">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {setup.subscriptions.map(subscription => (
                            <SelectItem key={subscription.id} value={subscription.id}>
                                {subscription.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            <Field label={t('resource')} htmlFor={`${id}-resource`}>
                <Select value={setup.resource} onValueChange={value => void setup.pickResource(value)}>
                    <SelectTrigger id={`${id}-resource`} className="h-8 w-full text-sm">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={NEW_RESOURCE}>{t('newResource')}</SelectItem>
                        {setup.resources.map(resource => (
                            <SelectItem key={resource.name} value={resource.name}>
                                {resource.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            {setup.models === null ? (
                <div className="h-24 animate-pulse rounded-lg bg-muted/60" />
            ) : (
                <Field label={t('models')}>
                    <ul className="flex flex-col">
                        {setup.models.map(model => (
                            <ModelRow key={model.model} model={model} checked={model.deployed || setup.picked.has(model.model)} onToggle={on => setup.toggle(model.model, on)} />
                        ))}
                    </ul>
                </Field>
            )}
            {needsPartner && (
                <div className="grid gap-2 sm:grid-cols-3">
                    <Input id={`${id}-org`} label={t('partner.organization')} value={partner.organizationName} onChange={e => setPartner({ ...partner, organizationName: e.target.value })} className="h-8" />
                    <Input id={`${id}-country`} label={t('partner.country')} value={partner.countryCode} maxLength={2} placeholder="FR" onChange={e => setPartner({ ...partner, countryCode: e.target.value.toUpperCase() })} className="h-8" />
                    <Input id={`${id}-industry`} label={t('partner.industry')} value={partner.industry} placeholder="Technology" onChange={e => setPartner({ ...partner, industry: e.target.value })} className="h-8" />
                </div>
            )}
            <StepError error={setup.error} />
            <Button type="button" size="sm" disabled={!ready} onClick={() => void setup.create(needsPartner ? partner : null)} className="self-end">
                {t('create')}
            </Button>
        </div>
    )
}

function ModelRow({ model, checked, onToggle }: { model: AzureOfferModel; checked: boolean; onToggle: (on: boolean) => void }) {
    const t = useTranslations('connections.azure')
    const id = useId()
    const off = !model.available || model.deployed
    return (
        <li className="flex items-center gap-2.5 py-1.5">
            <Checkbox id={id} size="sm" checked={checked} disabled={off} onCheckedChange={value => onToggle(value === true)} />
            <label htmlFor={id} className={off && !model.deployed ? 'flex min-w-0 flex-1 flex-col text-muted-foreground' : 'flex min-w-0 flex-1 flex-col'}>
                <span className="truncate text-sm">{modelLabel(model.model)}</span>
                {(model.anyRegion || model.deployed) && <span className="truncate text-[11px] text-muted-foreground">{model.deployed ? t('alreadyDeployed') : t('anyRegion')}</span>}
            </label>
            {!model.available && !model.deployed && (
                <a href={AZURE_QUOTA_REQUEST_URL} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-foreground underline underline-offset-2">
                    {t('requestQuota')}
                </a>
            )}
        </li>
    )
}
