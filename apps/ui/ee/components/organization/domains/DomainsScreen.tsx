'use client'

import { track } from '@rerun/analytics/client'
import type { WhiteLabelDomainKind } from '@rerun/analytics'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

import { skipDomainStepAction } from '@/ee/actions/organization-start.actions'
import { addOrganizationDomainAction, addOrganizationPagesDomainAction, checkOrganizationDomainAction, checkOrganizationEmailDomainAction, listOrganizationDomainsAction, removeOrganizationDomainAction, removeOrganizationEmailDomainAction, setOrganizationEmailDomainAction } from '@/ee/actions/organization.actions'
import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'
import type { OrganizationDomains } from '@/ee/services/organization-domains.service'

import { addressOf } from '../preview-page'
import { consoleDomainOf, consoleEmailOf } from '../console-data'
import { useConsole, useWriteBlock } from '../ConsoleProvider'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { DomainsView } from './DomainsView'
import { COWORKER_EMAIL_DOMAIN_CHECK, EMAIL_DOMAIN_CHECK } from './setup-domain'

const checked = (kind: WhiteLabelDomainKind) => track('white_label_domain_checked', { kind, trigger: 'manual' })

// Every domain of the organization that is served, whatever goes through it.
function liveHostnamesOf({ domains, pages, email, coworkerEmail }: OrganizationDomains): string[] {
    const served = [...domains, ...(pages ? [pages] : [])].filter(({ status }) => status === 'active').map(({ hostname }) => hostname)
    const verified = [email.domain, coworkerEmail?.domain].flatMap(domain => (domain?.status === 'verified' ? [domain.domain] : []))
    return [...served, ...verified]
}

// A domain that went live while the page was open says so.
function useLiveToast(live: string[]) {
    const t = useTranslations('organization.domains.live')
    const known = useRef(live)
    const key = live.join(' ')
    useEffect(() => {
        const fresh = key.split(' ').filter(hostname => hostname && !known.current.includes(hostname))
        for (const hostname of fresh) toast.success(t('toast', { hostname }))
        known.current = [...known.current, ...fresh]
    }, [key, t])
}

export function DomainsScreen({ initial }: { initial: OrganizationDomains }) {
    const t = useTranslations('organization.domains.problems')
    const tEmail = useTranslations('organization.domains.email.problems')
    const tCoworkerEmail = useTranslations('organization.domains.coworkerEmail.problems')
    const router = useRouter()
    const { brand, setup, reload: reloadConsole } = useConsole()
    const block = useWriteBlock('owner')
    const { data, expect, reload } = useConsoleData<OrganizationDomains>(initial, listOrganizationDomainsAction)
    const { pending, run, submit, change } = useConsoleChange<string>(reload)
    useLiveToast(liveHostnamesOf(data))

    const hasLive = initial.domains.some(({ status }) => status === 'active')
    useEffect(() => track('white_label_domains_viewed', { has_live_domain: hasLive }), [hasLive])

    const skip = async () => {
        if (!(await change(skipDomainStepAction)).ok) return
        await reloadConsole()
        router.push(CONSOLE_GETTING_STARTED)
    }

    return (
        <DomainsView
            brand={brand}
            defaultHostname={data.defaultHostname ?? addressOf(brand)}
            domains={data.domains.map(domain => consoleDomainOf(domain, problem => t(problem)))}
            pages={data.pages && consoleDomainOf(data.pages, problem => t(problem))}
            pagesDefaultHostname={data.pagesDefaultHostname}
            email={consoleEmailOf(data.email, problem => tEmail(problem))}
            coworkerEmail={data.coworkerEmail && consoleEmailOf(data.coworkerEmail, problem => tCoworkerEmail(problem))}
            checkingId={pending}
            block={block}
            onAdd={hostname => submit(() => addOrganizationDomainAction(hostname))}
            onSkip={setup?.domain === 'none' ? () => void skip() : undefined}
            onCheck={({ id }) => {
                checked(id === data.pages?.id ? 'pages' : 'app')
                void run(id, () => checkOrganizationDomainAction(id))
            }}
            onAddPages={hostname => submit(() => addOrganizationPagesDomainAction(hostname))}
            onRemove={({ id }) => {
                const undo = expect(current => ({ ...current, domains: current.domains.filter(domain => domain.id !== id), pages: current.pages?.id === id ? null : current.pages }))
                void change(() => removeOrganizationDomainAction(id), undo)
            }}
            onSetEmail={domain => submit(() => setOrganizationEmailDomainAction(domain))}
            onCheckEmail={() => {
                checked('email')
                void run(EMAIL_DOMAIN_CHECK, () => checkOrganizationEmailDomainAction())
            }}
            onRemoveEmail={() => {
                const undo = expect(current => ({ ...current, email: { ...current.email, domain: null } }))
                void change(() => removeOrganizationEmailDomainAction(), undo)
            }}
            onSetCoworkerEmail={domain => submit(() => setOrganizationEmailDomainAction(domain, 'coworkers'))}
            onCheckCoworkerEmail={() => {
                checked('coworker')
                void run(COWORKER_EMAIL_DOMAIN_CHECK, () => checkOrganizationEmailDomainAction('coworkers'))
            }}
            onRemoveCoworkerEmail={() => {
                const undo = expect(current => ({ ...current, coworkerEmail: current.coworkerEmail && { ...current.coworkerEmail, domain: null } }))
                void change(() => removeOrganizationEmailDomainAction('coworkers'), undo)
            }}
        />
    )
}
