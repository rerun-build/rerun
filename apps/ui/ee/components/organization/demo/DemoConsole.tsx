'use client'

import { EMPTY_THEME, MICROS_PER_CREDIT, ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH, whiteLabelMonthlyCents } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { BrandStyle } from '@/components/brand/BrandStyle'
import { Button } from '@/components/ui/button'
import { AccessView } from '@/ee/components/organization/access/AccessView'
import type { CreateProfile } from '@/ee/components/organization/access/profiles'
import { ApiView } from '@/ee/components/organization/api/ApiView'
import { AppsView } from '@/ee/components/organization/apps/AppsView'
import { BillingView } from '@/ee/components/organization/billing/BillingView'
import { BrandView } from '@/ee/components/organization/brand/BrandView'
import { ClientUsage } from '@/ee/components/organization/client/ClientUsage'
import { ClientView } from '@/ee/components/organization/client/ClientView'
import { CreditTransferDialog } from '@/ee/components/organization/CreditTransferDialog'
import { CreditView } from '@/ee/components/organization/credit/CreditView'
import { invitedBy, type ClientDraft } from '@/ee/components/organization/newclient/draft'
import { wholeCredits } from '@/ee/components/organization/input'
import { OrganizationShell } from '@/ee/components/organization/OrganizationShell'
import { SignOutContext } from '@/ee/components/organization/frame/useConsoleSignOut'
import { PreviewPathContext } from '@/ee/components/organization/PreviewFrame'
import { useFrameTheme } from '@/lib/frame-theme'
import { RolesView } from '@/ee/components/organization/roles/RolesView'
import { TeamView } from '@/ee/components/organization/team/TeamView'
import { TemplatesView } from '@/ee/components/organization/templates/TemplatesView'
import { ThemeEditor } from '@/ee/components/organization/theme/ThemeEditor'
import type { ConsoleSection, ConsoleWorkspace } from '@/ee/components/organization/types'
import { WorkspacesView } from '@/ee/components/organization/workspaces/WorkspacesView'
import { CONSOLE_BRAND_THEME, CONSOLE_HOME, CONSOLE_NEW_WORKSPACE, CONSOLE_SECTIONS, consoleWorkspaceIdOf } from '@/ee/lib/organizations/console-routes'
import type { SeatsQuote } from '@/ee/services/organization-seats.service'
import { tellSite, useSiteMessage } from '@/lib/demo/site-frame'
import { ArrowLeftIcon } from '@/lib/icons'

import { DemoModels } from './DemoModels'
import { DemoNewClient } from './DemoNewClient'
import { ACCESS, API_KEYS, APPS, APP_URL, BILLING, BILLING_SEATS, BRAND, BRAND_FIELDS, BRAND_PICTURES, CLIENT_ROLES, CONSOLE_ROLES, DEMO_PERIOD_END, demoPreviewPath, MAX_WORKSPACES, MEMBERS, MOVEMENTS, ORGANIZATION, PAYMENTS, RESERVE_MICROS, SERVER_NAME, TEAM, TEMPLATES, VIEWER, WORKSPACES, machineOf, usageOf } from './fixtures'

/**
 * The real organization console, its own views fed with a make-believe agency, for rerun.build's white label
 * page to frame. Its links stay inside: a section of the rail or a client card changes the page here.
 * The site drives it by message (`site-console`) and hears where it went (`site-console-at`).
 *
 * `?page=` a tab of the console (`workspaces`, `templates`, `roles`, `access`, `models`, `credit`, `team`, `brand`,
 * `apps`, `api`, `billing`), `new`, `theme`, `client` or `open` (both with `&id=`); `&theme=light|dark`.
 * Saving changes nothing but the list of clients: every write answers ok.
 */

type Tab = Exclude<ConsoleSection, 'domains' | 'expert'>
// `theme` is the console's full-screen page; `open` is a client's app, as « Open » enters it.
type Page = { kind: Tab } | { kind: 'client' | 'open'; id: number } | { kind: 'new' | 'theme' }
type Go = { type: 'site-console'; page: Page['kind']; id?: number }

// Every tab of the console as an agency sees it, on its real address; Domains lives under Brand on the site.
const TABS = (Object.keys(CONSOLE_SECTIONS) as ConsoleSection[]).filter((section): section is Tab => section !== 'domains' && section !== 'expert')
const HREFS = Object.fromEntries(TABS.map(tab => [tab, CONSOLE_SECTIONS[tab]])) as Partial<Record<ConsoleSection, string>>
const TAB_OF_PATH = new Map(TABS.map(tab => [CONSOLE_SECTIONS[tab], tab]))
const isTab = (kind: string | null): kind is Tab => TABS.includes(kind as Tab)

export const DEMO_CONSOLE_PAGES = [...TABS, 'new', 'theme', 'client', 'open'] as const

const pageOf = (kind: string | null, id: string | null): Page => {
    if (kind === 'client' || kind === 'open') return { kind, id: Number(id) || 1 }
    if (kind === 'new' || kind === 'theme') return { kind }
    return isTab(kind) ? { kind } : { kind: 'workspaces' }
}

// Where a link of the console would have gone, here: null when it opens another site, 'inert' when it leads to a page
// of the app or of the console the demo does not hold.
function pageOfHref(href: string): Page | null | 'inert' {
    const { origin, pathname: path } = new URL(href, window.location.href)
    if (origin !== window.location.origin && origin !== APP_URL) return null
    if (path === CONSOLE_NEW_WORKSPACE) return { kind: 'new' }
    if (path === CONSOLE_BRAND_THEME) return { kind: 'theme' }
    const tab = TAB_OF_PATH.get(path)
    if (tab) return { kind: tab }
    const client = consoleWorkspaceIdOf(path)
    if (client !== null) return { kind: 'client', id: client }
    return 'inert'
}

// A change of seats priced as Stripe would, about: the raise prorated on the ten days left of the month.
const quoteOf = (seats: number): SeatsQuote => {
    const up = seats > BILLING_SEATS
    return { seats, currency: 'usd', direction: up ? 'up' : 'down', endsTrial: false, dueNowCents: up ? Math.round(((whiteLabelMonthlyCents(seats) - whiteLabelMonthlyCents(BILLING_SEATS)) * 10) / 31) : 0, nextMonthlyCents: whiteLabelMonthlyCents(seats), periodEnd: DEMO_PERIOD_END }
}

const HOST = new URL(APP_URL).host
const noop = () => {}
const stay = async () => {}
const ok = async () => ({ ok: true as const })
const createProfile: CreateProfile = async ({ name, features }) => ({ ok: true, profile: { id: name, name, isDefault: false, settings: { features }, workspaceIds: [] } })
const createKey = async () => ({ ok: true as const, id: 'demo', key: 'rko_demo' })

// The links of the console, caught before they navigate: the demo changes its page instead.
function useConsoleLinks(go: (page: Page) => void) {
    useEffect(() => {
        const follow = (event: MouseEvent) => {
            const anchor = (event.target as Element | null)?.closest?.('a')
            if (!anchor) return
            const next = pageOfHref(anchor.getAttribute('href') ?? '')
            if (next === null) return
            event.preventDefault()
            event.stopPropagation()
            if (next !== 'inert') go(next)
            // Picked in a menu, or in the phone's: it closes as it would after a navigation.
            if (anchor.closest(next === 'inert' ? '[role="menu"]' : '[role="menu"], [role="dialog"]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        }
        document.addEventListener('click', follow, true)
        return () => document.removeEventListener('click', follow, true)
    }, [go])
}

export function DemoConsole({ fontCatalog }: { fontCatalog: string[] }) {
    const t = useTranslations('organization')
    const params = useSearchParams()
    const theme = params.get('theme') === 'dark' ? 'dark' : 'light'
    useFrameTheme(theme)
    const [page, setPage] = useState<Page>(() => pageOf(params.get('page'), params.get('id')))
    const [workspaces, setWorkspaces] = useState(WORKSPACES)
    const [reserveMicros, setReserveMicros] = useState(RESERVE_MICROS)
    const [giving, setGiving] = useState<ConsoleWorkspace | null>(null)
    const [resendingId, setResendingId] = useState<number | null>(null)

    useConsoleLinks(setPage)
    useSiteMessage<Go>('site-console', message => setPage(pageOf(message.page, message.id === undefined ? null : String(message.id))))
    useEffect(() => {
        tellSite({ type: 'site-console-at', page: page.kind, id: 'id' in page ? page.id : undefined })
    }, [page])

    const client = page.kind === 'client' || page.kind === 'open' ? (workspaces.find(workspace => workspace.id === page.id) ?? workspaces[0]) : null
    const allocate = async ({ workspaceId, credits }: { workspaceId: number; credits: number }) => {
        const micros = credits * MICROS_PER_CREDIT
        setWorkspaces(current => current.map(workspace => (workspace.id === workspaceId ? { ...workspace, creditMicros: workspace.creditMicros + micros, status: 'active', coworkers: workspace.coworkers.map(coworker => ({ ...coworker, status: coworker.status === 'offline' ? 'idle' : coworker.status })) } : workspace)))
        setReserveMicros(current => current - micros)
        return { ok: true as const }
    }
    const resend = (workspace: ConsoleWorkspace) => {
        setResendingId(workspace.id)
        window.setTimeout(() => {
            setResendingId(null)
            if (workspace.pendingAdmin) toast.success(t('people.resent', { email: workspace.pendingAdmin.email }))
        }, 700)
    }
    // A new client joins the list as the console shows one just created: its machine still to come, its admin invited.
    const create = (draft: ClientDraft) => {
        const workspaceId = Math.max(...workspaces.map(workspace => workspace.id)) + 1
        const micros = draft.credits * MICROS_PER_CREDIT
        const [admin] = invitedBy(draft)
        const pendingAdmin = admin ? { invitationId: `invite-${workspaceId}`, email: admin.email, expired: false } : null
        const created: ConsoleWorkspace = { id: workspaceId, name: draft.name.trim(), iconUrl: draft.logo?.url ?? null, status: 'provisioning', memberCount: 0, coworkerCount: 0, coworkers: [], pendingAdmin, creditMicros: micros, creditGiven: micros > 0, spentPerDayMicros: 0, machine: 'none', diskPercent: null, lastActivityAt: null }
        setWorkspaces(current => [...current, created])
        setReserveMicros(current => current - micros)
        setPage({ kind: 'client', id: workspaceId })
    }

    return (
        <SignOutContext.Provider value={stay}>
            <PreviewPathContext.Provider value={demoPreviewPath}>
                <BrandStyle brand={BRAND} />
                <style>{'html,body{overflow:hidden}'}</style>
                {page.kind === 'theme' ? (
                    <div className="flex h-dvh flex-col bg-background text-foreground">
                        <ThemeEditor brand={BRAND} saved={EMPTY_THEME} block={null} fontCatalog={fontCatalog} onBack={() => setPage({ kind: 'brand' })} onSave={ok} />
                    </div>
                ) : page.kind === 'open' && client ? (
                    // « Open » leaves the console for the client's app, under the brand: the app's own preview of it.
                    <div className="flex h-dvh flex-col bg-background text-foreground">
                        <div className="flex h-11 shrink-0 items-center border-b px-2">
                            <Button variant="ghost" size="sm" onClick={() => setPage({ kind: 'client', id: client.id })}>
                                <ArrowLeftIcon className="size-4" />
                                {ORGANIZATION.name}
                            </Button>
                        </div>
                        <iframe src={demoPreviewPath('app', theme)} title={client.name} className="min-h-0 w-full flex-1 border-0" />
                    </div>
                ) : (
                    <OrganizationShell
                        organization={ORGANIZATION}
                        active={isTab(page.kind) ? page.kind : 'workspaces'}
                        hrefs={HREFS}
                        viewer={VIEWER}
                        clients={workspaces.length}
                        outOfCredits={workspaces.filter(workspace => workspace.status === 'outOfCredit').length}
                    >
                        {page.kind === 'new' && <DemoNewClient reserve={wholeCredits(reserveMicros)} onCreate={create} />}
                        {page.kind === 'workspaces' && (
                            <WorkspacesView
                                workspaces={workspaces}
                                maxWorkspaces={MAX_WORKSPACES}
                                block={null}
                                host={HOST}
                                pending={resendingId === null ? null : { change: 'resend', id: resendingId }}
                                actions={{ onOpen: ({ id }) => setPage({ kind: 'open', id }), onResend: resend, onCopyLink: noop, onAddCredits: setGiving, onArchive: noop, onRestore: noop }}
                            />
                        )}
                        {client && page.kind === 'client' && (
                            <ClientView
                                key={client.id}
                                workspace={client}
                                members={MEMBERS}
                                invitations={client.pendingAdmin ? [{ id: client.pendingAdmin.invitationId, email: client.pendingAdmin.email, role: 'admin' }] : []}
                                roles={CLIENT_ROLES}
                                reserveMicros={reserveMicros}
                                machine={machineOf(client)}
                                usage={<ClientUsage {...usageOf(client)} />}
                                host={HOST}
                                pending={resendingId === client.id ? 'resend' : null}
                                block={null}
                                actions={{ onOpen: () => setPage({ kind: 'open', id: client.id }), onInvite: ok, onRoleChange: noop, onRemove: noop, onRevoke: noop, onResend: () => resend(client), onCopyLink: noop, onAllocate: allocate, onTakeBack: ok, onRestart: noop, onArchive: noop, onRestore: noop, onDelete: noop }}
                            />
                        )}
                        {page.kind === 'templates' && <TemplatesView templates={TEMPLATES} workspaces={workspaces} trial={false} block={null} onBrowse={noop} onNew={noop} onOpenClient={noop} onSaveTexts={ok} onReachChange={noop} onInstall={ok} onRecapture={noop} onDelete={noop} />}
                        {page.kind === 'access' && <AccessView access={ACCESS} clients={workspaces} color={BRAND.color} block={null} onCreate={createProfile} onSave={ok} onRename={ok} onAssign={ok} onMakeDefault={noop} onDelete={noop} />}
                        {page.kind === 'models' && <DemoModels />}
                        {page.kind === 'credit' && (
                            <CreditView
                                reserveMicros={reserveMicros}
                                workspaces={workspaces}
                                movements={MOVEMENTS}
                                hasMore={false}
                                loadingMore={false}
                                color={BRAND.color}
                                block={null}
                                planBlock={null}
                                canBuy
                                onLoadMore={noop}
                                onGive={async transfers => {
                                    for (const transfer of transfers) await allocate(transfer)
                                    return new Map()
                                }}
                                onTakeBack={ok}
                            />
                        )}
                        {page.kind === 'team' && <TeamView organizationName={ORGANIZATION.name} people={TEAM} invites={[]} block={null} onInvite={ok} onRole={noop} onRemove={noop} onResend={noop} onCancel={noop} />}
                        {page.kind === 'brand' && <BrandView fields={BRAND_FIELDS} brand={BRAND} iconUrl={BRAND.iconUrl} coworkerImages={[]} chiefOfStaffImageUrl={null} pictures={BRAND_PICTURES} block={null} onSave={ok} />}
                        {page.kind === 'apps' && <AppsView state={APPS} brand={BRAND} brandHref={HREFS.brand ?? CONSOLE_HOME} block={null} asked={false} pending={null} onBuy={noop} />}
                        {page.kind === 'billing' && (
                            <BillingView
                                billing={BILLING}
                                brand={BRAND}
                                clients={workspaces}
                                viewerEmail={VIEWER.email}
                                block={null}
                                actions={{ pending: null, onPortal: noop, onKeep: noop, onRenew: noop, onKeepSeats: noop }}
                                onQuote={async seats => ({ ok: true as const, quote: quoteOf(seats) })}
                                onChangeSeats={ok}
                                onAutoTopUp={ok}
                                onCurrency={ok}
                                loadPayments={async () => PAYMENTS}
                            />
                        )}
                        {page.kind === 'roles' && <RolesView data={CONSOLE_ROLES} block={null} onCreate={noop} />}
                        {page.kind === 'api' && (
                            <ApiView
                                connection={{ brandName: ORGANIZATION.name, restUrl: `${APP_URL}${ORGANIZATION_API_BASE}`, mcpUrl: `${APP_URL}${ORGANIZATION_MCP_PATH}`, serverName: SERVER_NAME }}
                                keys={API_KEYS}
                                maxKeys={20}
                                webhooks={[]}
                                adminName={null}
                                block={null}
                                revokeBlock={null}
                                onCreateKey={createKey}
                                onCreatePromptKey={createKey}
                                onRevokeKey={noop}
                                onCreateWebhook={async () => ({ ok: true as const, secret: 'whsec_demo' })}
                                onDeleteWebhook={noop}
                            />
                        )}
                    </OrganizationShell>
                )}
                {giving && <CreditTransferDialog direction="allocate" onOpenChange={open => !open && setGiving(null)} reserveMicros={reserveMicros} workspaces={workspaces} fixedWorkspaceId={giving.id} onSubmit={allocate} />}
            </PreviewPathContext.Provider>
        </SignOutContext.Provider>
    )
}
