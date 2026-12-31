'use client'

import { EMPTY_THEME, FULL_ACCESS, MICROS_PER_CREDIT, ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH, whiteLabelMonthlyCents } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { BrandStyle } from '@/components/brand/BrandStyle'
import { Button } from '@/components/ui/button'
import { AccessView } from '@/ee/components/organization/AccessView'
import { ApiView } from '@/ee/components/organization/ApiView'
import { AppsView } from '@/ee/components/organization/apps/AppsView'
import { BillingView } from '@/ee/components/organization/BillingView'
import { BrandView } from '@/ee/components/organization/BrandView'
import { countAlerts } from '@/ee/components/organization/console-alerts'
import { CreditTransferDialog } from '@/ee/components/organization/CreditTransferDialog'
import { CreditView } from '@/ee/components/organization/CreditView'
import { ModelsCatalogView } from '@/ee/components/organization/ModelsCatalogView'
import { NewWorkspaceView, type NewWorkspace } from '@/ee/components/organization/NewWorkspaceView'
import { OrganizationShell } from '@/ee/components/organization/OrganizationShell'
import { PreviewPathContext } from '@/ee/components/organization/PreviewFrame'
import { useFrameTheme } from '@/lib/frame-theme'
import { RolesView } from '@/ee/components/organization/RolesView'
import { TeamView } from '@/ee/components/organization/TeamView'
import { TemplatesView } from '@/ee/components/organization/TemplatesView'
import { ThemeEditor } from '@/ee/components/organization/theme/ThemeEditor'
import type { ConsoleSection, ConsoleWorkspace } from '@/ee/components/organization/types'
import { WorkspaceDetailView } from '@/ee/components/organization/WorkspaceDetailView'
import { WorkspacesView } from '@/ee/components/organization/WorkspacesView'
import { WorkspaceUsage } from '@/ee/components/organization/WorkspaceUsage'
import { CONSOLE_BRAND_THEME, CONSOLE_HOME, CONSOLE_NEW_WORKSPACE, CONSOLE_SECTIONS, consoleWorkspaceIdOf } from '@/ee/lib/organizations/console-routes'
import type { SeatsQuote } from '@/ee/services/organization-seats.service'
import { tellSite, useSiteMessage } from '@/lib/demo/site-frame'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { ArrowLeftIcon } from '@/lib/icons'

import { ACCESS, API_KEYS, APPS, APP_URL, BILLING, BILLING_SEATS, BRAND, BRAND_FIELDS, BRAND_PICTURES, CLIENT_ROLES, DEMO_PERIOD_END, demoPreviewPath, MAX_WORKSPACES, MEMBERS, MODELS, MOVEMENTS, ORGANIZATION, REGIONS, RESERVE_MICROS, ROLES, SERVER_NAME, TEAM, TEMPLATES, VIEWER, WORKSPACES, machineOf, usageOf } from './fixtures'

/**
 * The real organization console, its own views fed with a make-believe agency, for rerun.build's white label
 * page to frame. Its links stay inside: a tab, a client card or the switcher at the top changes the page here.
 * The site drives it by message (`site-console`) and hears where it went (`site-console-at`).
 *
 * `?page=` a tab of the console (`workspaces`, `templates`, `roles`, `access`, `models`, `credit`, `team`, `brand`,
 * `apps`, `api`, `billing`), `new`, `theme`, `client` or `open` (both with `&id=`); `&theme=light|dark`.
 * Saving changes nothing but the list of clients: every write answers ok.
 */

type Tab = Exclude<ConsoleSection, 'domains'>
// `new` and `theme` are the console's full-screen pages; `open` is a client's app, as « Open » enters it.
type Page = { kind: Tab } | { kind: 'client' | 'open'; id: number } | { kind: 'new' | 'theme' }
type Go = { type: 'site-console'; page: Page['kind']; id?: number }

// Every tab of the console as an agency sees it, on its real address; Domains lives under Brand on the site.
const TABS = (Object.keys(CONSOLE_SECTIONS) as ConsoleSection[]).filter((section): section is Tab => section !== 'domains')
const HREFS = Object.fromEntries(TABS.map(tab => [tab, CONSOLE_SECTIONS[tab]])) as Partial<Record<ConsoleSection, string>>
const TAB_OF_PATH = new Map(TABS.map(tab => [CONSOLE_SECTIONS[tab], tab]))
const isTab = (kind: string | null): kind is Tab => TABS.includes(kind as Tab)

export const DEMO_CONSOLE_PAGES = [...TABS, 'new', 'theme', 'client', 'open'] as const

const pageOf = (kind: string | null, id: string | null): Page => {
    if (kind === 'client' || kind === 'open') return { kind, id: Number(id) || 1 }
    if (kind === 'new' || kind === 'theme') return { kind }
    return isTab(kind) ? { kind } : { kind: 'workspaces' }
}

// Where a link of the console would have gone, here: null when it leaves the console, 'inert' when it leads to a
// page the demo does not hold.
function pageOfHref(href: string): Page | null | 'inert' {
    const path = href.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]
    if (path === CONSOLE_NEW_WORKSPACE) return { kind: 'new' }
    if (path === CONSOLE_BRAND_THEME) return { kind: 'theme' }
    const tab = TAB_OF_PATH.get(path)
    if (tab) return { kind: tab }
    const client = consoleWorkspaceIdOf(path)
    if (client !== null) return { kind: 'client', id: client }
    return path.startsWith(CONSOLE_HOME) ? 'inert' : null
}

// A change of seats priced as Stripe would, about: the raise prorated on the ten days left of the month.
const quoteOf = (seats: number): SeatsQuote => {
    const up = seats > BILLING_SEATS
    return { seats, currency: 'usd', direction: up ? 'up' : 'down', endsTrial: false, dueNowCents: up ? Math.round(((whiteLabelMonthlyCents(seats) - whiteLabelMonthlyCents(BILLING_SEATS)) * 10) / 31) : 0, nextMonthlyCents: whiteLabelMonthlyCents(seats), periodEnd: DEMO_PERIOD_END }
}

const noop = () => {}
const ok = async () => ({ ok: true as const })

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
            if (next === 'inert') return
            go(next)
            // A client picked in the switcher's menu: the menu closes as it would after a navigation.
            if (anchor.closest('[role="menu"]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        }
        document.addEventListener('click', follow, true)
        return () => document.removeEventListener('click', follow, true)
    }, [go])
}

export function DemoConsole({ invitation, fontCatalog }: { invitation: string; fontCatalog: string[] }) {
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
    const create = async ({ name, adminEmail, starting, templateIds }: NewWorkspace) => {
        const workspaceId = Math.max(...workspaces.map(workspace => workspace.id)) + 1
        const micros = (starting?.credits ?? 0) * MICROS_PER_CREDIT
        const coworkers = TEMPLATES.filter(template => templateIds.includes(template.id)).flatMap(template => template.coworkers.map(coworker => ({ ...coworker, id: `${workspaceId}-${coworker.id}`, status: 'idle' as const })))
        const created: ConsoleWorkspace = { id: workspaceId, name, iconUrl: null, status: 'provisioning', memberCount: 0, coworkerCount: coworkers.length, coworkers, pendingAdmin: { invitationId: `invite-${workspaceId}`, email: adminEmail, expired: false }, creditMicros: micros, creditGiven: micros > 0, spentPerDayMicros: 0, machine: 'none', diskPercent: null, lastActivityAt: null }
        setWorkspaces(current => [...current, created])
        setReserveMicros(current => current - micros)
        return { ok: true as const, workspaceId }
    }

    return (
        <PreviewPathContext.Provider value={demoPreviewPath}>
            <BrandStyle brand={BRAND} />
            <style>{'html,body{overflow:hidden}'}</style>
            {page.kind === 'new' ? (
                <div className="h-dvh overflow-y-auto">
                    <NewWorkspaceView
                        brand={BRAND}
                        email={invitation}
                        reserveMicros={reserveMicros}
                        limitReached={workspaces.length >= MAX_WORKSPACES ? MAX_WORKSPACES : null}
                        block={null}
                        templates={TEMPLATES.map(({ id, name, description, coworkers }) => ({ id, name, description, coworkers }))}
                        regions={REGIONS}
                        autoFocus={false}
                        onCreate={create}
                    />
                </div>
            ) : page.kind === 'theme' ? (
                <div className="flex h-dvh flex-col bg-background text-foreground">
                    <ThemeEditor brand={BRAND} saved={EMPTY_THEME} blockReason={null} fontCatalog={fontCatalog} onBack={() => setPage({ kind: 'brand' })} onSave={ok} />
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
                    reserveMicros={reserveMicros}
                    alerts={countAlerts(workspaces)}
                    current={client ? { workspace: client, workspaces } : undefined}
                >
                    {page.kind === 'workspaces' && <WorkspacesView workspaces={workspaces} maxWorkspaces={MAX_WORKSPACES} reserveMicros={reserveMicros} block={null} resendingId={resendingId} onAddCredit={setGiving} onResend={resend} />}
                    {client && page.kind === 'client' && (
                        <WorkspaceDetailView
                            key={client.id}
                            workspace={client}
                            members={MEMBERS}
                            invitations={client.pendingAdmin ? [{ id: client.pendingAdmin.invitationId, email: client.pendingAdmin.email, role: 'admin' }] : []}
                            roles={CLIENT_ROLES}
                            reserveMicros={reserveMicros}
                            machine={machineOf(client)}
                            usage={<WorkspaceUsage {...usageOf(client)} />}
                            pending={null}
                            block={null}
                            onOpenWorkspace={() => setPage({ kind: 'open', id: client.id })}
                            onInvite={ok}
                            onRoleChange={noop}
                            onRemove={noop}
                            onRevoke={noop}
                            onResend={() => resend(client)}
                            onCopyLink={noop}
                            onAllocate={allocate}
                            onTakeBack={ok}
                            onRestart={noop}
                            onArchive={noop}
                            onRestore={noop}
                            onDelete={noop}
                        />
                    )}
                    {page.kind === 'templates' && <TemplatesView templates={TEMPLATES} workspaces={workspaces} block={null} onNew={noop} onReachChange={noop} onRecapture={noop} onDelete={noop} />}
                    {page.kind === 'access' && <AccessView settings={ACCESS} block={null} onSave={ok} />}
                    {page.kind === 'models' && <ModelsCatalogView models={MODELS} rerunModels={RERUN_UPSTREAM_MODELS} openRouterModels={[]} onSave={ok} />}
                    {page.kind === 'credit' && (
                        <CreditView
                            reserveMicros={reserveMicros}
                            workspaces={workspaces}
                            movements={MOVEMENTS}
                            hasMore={false}
                            loadingMore={false}
                            block={null}
                            onLoadMore={noop}
                            onGive={async transfers => {
                                for (const transfer of transfers) await allocate(transfer)
                                return new Map()
                            }}
                            onTakeBack={ok}
                        />
                    )}
                    {page.kind === 'team' && <TeamView people={TEAM} invitations={[]} block={null} onInvite={ok} onRoleChange={noop} onRemove={noop} onRevoke={noop} />}
                    {page.kind === 'brand' && <BrandView fields={BRAND_FIELDS} brand={BRAND} iconUrl={BRAND.iconUrl} coworkerImages={[]} chiefOfStaffImageUrl={null} pictures={BRAND_PICTURES} block={null} onSave={ok} />}
                    {page.kind === 'apps' && <AppsView state={APPS} brand={BRAND} brandHref={HREFS.brand ?? CONSOLE_HOME} pending={null} onBuy={noop} />}
                    {page.kind === 'billing' && <BillingView billing={BILLING} block={null} onQuote={async seats => ({ ok: true as const, quote: quoteOf(seats) })} onChangeSeats={ok} onPortal={ok} onKeep={ok} onKeepSeats={ok} onAutoTopUp={ok} onRenew={ok} onCurrency={ok} />}
                    {page.kind === 'roles' && <RolesView roles={ROLES} workspaces={workspaces} features={FULL_ACCESS} block={null} onCreate={noop} onChange={noop} onDelete={noop} />}
                    {page.kind === 'api' && <ApiView restUrl={`${APP_URL}${ORGANIZATION_API_BASE}`} mcpUrl={`${APP_URL}${ORGANIZATION_MCP_PATH}`} serverName={SERVER_NAME} keys={API_KEYS} block={null} revokeBlock={null} onCreate={async () => ({ ok: true as const, key: 'rko_demo' })} onRevoke={noop} />}
                </OrganizationShell>
            )}
            {giving && <CreditTransferDialog direction="allocate" onOpenChange={open => !open && setGiving(null)} reserveMicros={reserveMicros} workspaces={workspaces} fixedWorkspaceId={giving.id} onSubmit={allocate} />}
        </PreviewPathContext.Provider>
    )
}
