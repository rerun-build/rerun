'use client'

import { useEffect, useEffectEvent, useState } from 'react'

import { CoworkerEmailScreen } from '@/components/agent/email/CoworkerEmail'
import { useWhatsappRouting } from '@/components/apps/useWhatsappRouting'
import { WhatsappAccessMirror, chatAccessOf, reachOf } from '@/components/apps/WhatsappChatAccess'
import { CoworkerRows, RoutingError, WhatsappRoutingScreen } from '@/components/apps/WhatsappRoutingScreen'
import { CoworkerDomainSettings } from '@/components/coworker-domain/CoworkerDomainSettings'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { Skeleton } from '@/components/ui/skeleton'
import { countryFromLocale } from '@/lib/phone/normalize'
import { CoworkerFace } from '@rerun/ui/inbox'

import type { AddonView } from './addon'
import { AddonIcon } from './AddonIcon'
import { useAddonText } from './useAddonText'

export type AddonStepOpen = { kind: 'answers' | 'chats'; accountId: string } | { kind: 'mail'; coworkerId: string } | { kind: 'domain' }

// `trail` goes from the list of add-ons to the one this screen belongs to.
type StepProps = { addons: AddonView[]; trail: Crumb[]; onBack: () => void }
type Crumb = { label: string; onClick: () => void }

// What an add-on opens over its page: who a WhatsApp number answers and what is read on it, one
// coworker's address, the workspace's own email domain.
export function AddonStep({ step, onLeave, ...rest }: Omit<StepProps, 'trail'> & { step: AddonStepOpen; onLeave: () => void }) {
    const { t } = useAddonText()
    const slug = step.kind === 'answers' || step.kind === 'chats' ? 'whatsapp' : 'email'
    const props = { ...rest, trail: [{ label: t('title'), onClick: onLeave }, { label: t(`name.${slug}`), onClick: rest.onBack }] }
    if (step.kind === 'domain') return <DomainStep {...props} />
    if (step.kind === 'mail') return <MailStep key={step.coworkerId} coworkerId={step.coworkerId} {...props} />
    return <NumberStep key={`${step.kind}:${step.accountId}`} kind={step.kind} accountId={step.accountId} {...props} />
}

function DomainStep({ trail, onBack }: StepProps) {
    const { t } = useAddonText()
    useSettingsSubPage({ key: 'addon:domain', icon: <AddonIcon slug="email" />, title: t('steps.domain'), onBack, trail })
    return <CoworkerDomainSettings />
}

function MailStep({ coworkerId, addons, trail, onBack }: StepProps & { coworkerId: string }) {
    const name = addons.find(addon => addon.slug === 'email')?.coworkers.find(coworker => coworker.id === coworkerId)?.name ?? ''
    useSettingsSubPage({ key: `addon:mail:${coworkerId}`, icon: <CoworkerFace agentId={coworkerId} size={40} />, title: name, onBack, trail })
    return <CoworkerEmailScreen agentId={coworkerId} name={name} />
}

function NumberStep({ kind, accountId, addons, trail, onBack }: StepProps & { kind: 'answers' | 'chats'; accountId: string }) {
    const { t, accountName } = useAddonText()
    const [country] = useState(() => countryFromLocale(navigator.language))
    const [pending, setPending] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [reader, setReader] = useState<string | null>(null)
    const { view, chats, open, ...routing } = useWhatsappRouting({ setPending, setError })
    const start = useEffectEvent(() => void open(accountId))
    useEffect(() => start(), [accountId])

    const addon = addons.find(item => item.slug === 'whatsapp')
    const account = addon?.accounts.find(item => item.id === accountId)
    const coworker = view?.coworkers.find(item => item.id === reader)
    const title = t(kind === 'answers' ? 'rules.whoAnswers' : 'rules.chats')
    useSettingsSubPage(
        coworker
            ? { key: `addon:access:${coworker.id}`, icon: <CoworkerFace agentId={coworker.address} size={40} />, title: coworker.name, onBack: () => setReader(null), trail: [...trail, { label: title, onClick: () => setReader(null) }] }
            : { key: `addon:${kind}:${accountId}`, icon: <AddonIcon slug="whatsapp" />, title, description: addon && account ? accountName(addon, account) : undefined, onBack, trail },
    )

    if (kind === 'answers') return <WhatsappRoutingScreen routing={view} defaultCountry={country} pending={pending} error={error} onAdd={routing.addSender} onRouteAgent={routing.routeAgent} onRemove={routing.removeSender} onUnlisted={routing.chooseUnlisted} />

    const holders = view?.coworkers.filter(item => view.access[item.id]) ?? []
    return (
        <div className="flex flex-col gap-4 px-4 pt-2 pb-8">
            {error && <RoutingError error={error} />}
            {coworker ? (
                <WhatsappAccessMirror coworker={coworker} chats={chats} access={chatAccessOf(view, coworker.id)} onChange={access => routing.changeAccess(coworker.id, access)} />
            ) : view ? (
                holders.length > 0 ? (
                    <CoworkerRows coworkers={holders} entry={{ reachOf: agentId => reachOf(chatAccessOf(view, agentId), chats), onOpen: setReader }} />
                ) : (
                    <p className="py-8 text-center text-sm text-muted-foreground">{t('summary.coworkers', { count: 0 })}</p>
                )
            ) : (
                !error && <Skeleton className="h-30 rounded-xl" />
            )}
        </div>
    )
}
