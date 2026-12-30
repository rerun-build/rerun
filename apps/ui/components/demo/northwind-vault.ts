import { DAY_MS, remoteComputerSettingsSchema, vaultItemSummarySchema, type RemoteJob, type VaultCoworker, type VaultEntryView, type VaultItemSummary } from '@rerun/contracts'

import { listAcademyGuidesAction } from '@/app/api/_actions/academy.actions'
import { requestConnectorAction } from '@/app/api/_actions/connector-requests.actions'
import { computerJobsAction, listComputersAction, removeMcpLaunchAction, removeScreenGrantAction, stopComputerJobAction, unlinkComputerAction, updateComputerSettingsAction } from '@/app/api/_actions/remote-computers.actions'
import { getCatalogServicesBySlugsAction } from '@/app/api/_actions/services.actions'
import {
    addVaultApiAction,
    addVaultMcpAction,
    addVaultSecretAction,
    addVaultServiceAction,
    attachVaultEntryAction,
    deleteVaultEntryAction,
    detachVaultEntryAction,
    editVaultMcpAction,
    markVaultEntryAuthorizedAction,
    reconfigureVaultServiceAction,
    renameVaultEntryAction,
    replaceVaultSecretAction,
    setVaultEntryAskBeforeWritingAction,
    setVaultEntryCoworkersAction,
    shareVaultEntryAction,
    testVaultEntryAction,
    vaultCatalogAction,
    vaultEntryUsageAction,
} from '@/app/api/_actions/vault.actions'
import type { BootParts } from '@/app/api/bootstrap/parts'
import type { ComputerItem } from '@/lib/computers/types'
import { answering, type DemoBackend } from '@/lib/demo/backend'
import type { ServiceSearchResult } from '@/lib/services/types'
import { landingUrl } from '@/lib/site'
import type { VaultAddResult, VaultCatalogApp } from '@/lib/vault/types'

import { AGENTS, ago, coworkerNamed, HOUR, USER_EMAIL, USER_ID, USER_NAME } from './northwind'
import { DONE } from './northwind-settings'

type App = { slug: string; name: string; logo: string; category: string; summary: string; featured?: boolean }

const APPS: App[] = [
    { slug: 'hubspot', name: 'HubSpot', logo: 'hubspot.svg', category: 'crm', summary: 'Read and update contacts, companies and deals.', featured: true },
    { slug: 'gmail', name: 'Gmail', logo: 'gmail.svg', category: 'productivity', summary: 'Read, draft and send emails.', featured: true },
    { slug: 'linkedin', name: 'LinkedIn', logo: 'linkedin.svg', category: 'marketing', summary: 'Publish posts and answer comments.', featured: true },
    { slug: 'google-calendar', name: 'Google Calendar', logo: 'google-calendar.svg', category: 'productivity', summary: 'Read the agenda, book and move meetings.', featured: true },
    { slug: 'xero', name: 'Xero', logo: 'xero.png', category: 'payments', summary: 'Read invoices, payments and the books.' },
    { slug: 'google-search-console', name: 'Google Search Console', logo: 'google-search-console.svg', category: 'seo', summary: 'Follow rankings, clicks and indexed pages.' },
    { slug: 'slack', name: 'Slack', logo: 'slack.png', category: 'productivity', summary: 'Read channels and post messages.', featured: true },
    { slug: 'notion', name: 'Notion', logo: 'notion.svg', category: 'productivity', summary: 'Read and write pages and databases.', featured: true },
    { slug: 'stripe', name: 'Stripe', logo: 'stripe.svg', category: 'payments', summary: 'Look up customers, payments and invoices.', featured: true },
    { slug: 'shopify', name: 'Shopify', logo: 'shopify.svg', category: 'ecommerce', summary: 'Manage products, orders and customers.' },
    { slug: 'airtable', name: 'Airtable', logo: 'airtable.svg', category: 'productivity', summary: 'Read and update bases, tables and records.' },
    { slug: 'asana', name: 'Asana', logo: 'asana.svg', category: 'productivity', summary: 'Create tasks and follow projects.' },
    { slug: 'calendly', name: 'Calendly', logo: 'calendly.svg', category: 'productivity', summary: 'See bookings and share scheduling links.' },
    { slug: 'mailchimp', name: 'Mailchimp', logo: 'mailchimp.svg', category: 'marketing', summary: 'Prepare campaigns and manage audiences.' },
    { slug: 'google-analytics', name: 'Google Analytics', logo: 'google-analytics.svg', category: 'analytics', summary: 'Read traffic, sources and conversions.' },
    { slug: 'semrush', name: 'Semrush', logo: 'semrush.svg', category: 'seo', summary: 'Research keywords, backlinks and competitors.' },
    { slug: 'github', name: 'GitHub', logo: 'github.svg', category: 'dev', summary: 'Read code, issues and pull requests.' },
]

const appOf = (slug: string) => APPS.find(app => app.slug === slug) ?? APPS[0]
const iconOf = (app: App) => `/services/${app.logo}`

const catalogAppOf = (app: App, index: number): VaultCatalogApp => ({
    slug: app.slug,
    name: app.name,
    icon: iconOf(app),
    category: app.category,
    summary: app.summary,
    multiInstance: true,
    thirdParty: true,
    authMethods: [{ id: 'sign-in', label: `Sign in with ${app.name}`, kind: 'composio', recommended: true, inputs: [], requiresSecrets: false }],
    featuredRank: app.featured ? index : null,
})

const serviceOf = (app: App): ServiceSearchResult => {
    const installed = CONNECTED.some(connected => connected.slug === app.slug)
    return {
        slug: app.slug,
        name: app.name,
        category: app.category,
        summary: app.summary,
        icon: iconOf(app),
        requiresSecrets: false,
        setup: 'needs_auth',
        setupReason: '',
        installed,
        installStatus: installed ? 'active' : null,
        verified: true,
        thirdParty: true,
        multiInstance: true,
    }
}

type Tool = [name: string, title: string, access: 'reads' | 'writes']
type Connected = { slug: string; account: string; coworkers: string[]; days: number; tools: Tool[] }

const CONNECTED: Connected[] = [
    {
        slug: 'hubspot',
        account: 'Northwind',
        coworkers: ['B2B Sales Rep', 'Customer Support', 'Accounts Receivable'],
        days: 2,
        tools: [
            ['search_contacts', 'Search contacts', 'reads'],
            ['get_deal', 'Read a deal', 'reads'],
            ['list_companies', 'List companies', 'reads'],
            ['update_contact', 'Update a contact', 'writes'],
            ['move_deal', 'Move a deal', 'writes'],
        ],
    },
    {
        slug: 'gmail',
        account: USER_EMAIL,
        coworkers: ['Executive Assistant', 'B2B Sales Rep', 'Customer Support', 'Accounts Receivable'],
        days: 34,
        tools: [
            ['search_emails', 'Search emails', 'reads'],
            ['read_thread', 'Read a thread', 'reads'],
            ['create_draft', 'Create a draft', 'writes'],
            ['send_email', 'Send an email', 'writes'],
        ],
    },
    {
        slug: 'linkedin',
        account: USER_NAME,
        coworkers: ['Content Marketer', 'Social Media Manager', 'Recruiter'],
        days: 27,
        tools: [
            ['list_comments', 'Read comments', 'reads'],
            ['get_post_stats', 'Read the stats of a post', 'reads'],
            ['create_post', 'Publish a post', 'writes'],
            ['reply_to_comment', 'Answer a comment', 'writes'],
        ],
    },
    {
        slug: 'google-calendar',
        account: USER_EMAIL,
        coworkers: ['Executive Assistant', 'Recruiter'],
        days: 34,
        tools: [
            ['list_events', 'Read the agenda', 'reads'],
            ['find_free_slots', 'Find free slots', 'reads'],
            ['create_event', 'Book a meeting', 'writes'],
            ['move_event', 'Move a meeting', 'writes'],
        ],
    },
    {
        slug: 'xero',
        account: 'Northwind Ltd',
        coworkers: ['Bookkeeper', 'Accounts Receivable'],
        days: 30,
        tools: [
            ['list_invoices', 'List invoices', 'reads'],
            ['list_payments', 'List payments', 'reads'],
            ['reconcile_payment', 'Reconcile a payment', 'writes'],
        ],
    },
    {
        slug: 'google-search-console',
        account: 'northwind.example',
        coworkers: ['SEO Consultant'],
        days: 21,
        tools: [
            ['query_rankings', 'Read rankings', 'reads'],
            ['inspect_url', 'Inspect a page', 'reads'],
        ],
    },
]

const COWORKERS: VaultCoworker[] = AGENTS.map(agent => ({ id: agent.id, engineAgentId: agent.id, name: agent.name, spaceId: agent.space_id ?? '' }))

const itemIdOf = (slug: string) => `vault-${slug}`
const targetOf = (slug: string) => ({ toolkit: slug.replaceAll('-', ''), serverName: slug })

function itemOf({ slug, account, coworkers, days, tools }: Connected): VaultItemSummary {
    return vaultItemSummarySchema.parse({
        id: itemIdOf(slug),
        kind: 'service',
        slug,
        name: appOf(slug).name,
        label: account,
        authMethodId: 'sign-in',
        mcpServers: [{ name: slug, transport: 'http', url: `https://mcp.northwind.example/${slug}` }],
        composio: { ...targetOf(slug), accountLabel: account },
        agentIds: coworkers.map(name => coworkerNamed(name).id),
        createdBy: USER_ID,
        createdAt: ago(days * DAY_MS),
        updatedAt: ago(days * DAY_MS),
        health: {
            signedInAt: ago(days * DAY_MS),
            testedAt: ago(3 * HOUR),
            passedAt: ago(3 * HOUR),
            toolCount: tools.length,
            tools: tools.map(([name, title, access]) => ({ name, title, reads: access === 'reads' })),
        },
        envKeys: [],
        tokens: [],
    })
}

const viewOf = (item: VaultItemSummary): VaultEntryView => ({ ...item, coworkers: COWORKERS.filter(coworker => item.agentIds.includes(coworker.id)), hiddenCoworkers: 0, canChange: true })

const FIRST_ENTRY = viewOf(itemOf(CONNECTED[0]))

// What a visitor changes in the Vault and on the computers is kept until a reload.
let entries: VaultEntryView[] = CONNECTED.map(connected => viewOf(itemOf(connected)))

const entryOf = (itemId: string) => entries.find(entry => entry.id === itemId) ?? FIRST_ENTRY

function changeEntry(itemId: string, change: (entry: VaultEntryView) => Partial<VaultItemSummary> = () => ({})): { ok: true; result: VaultItemSummary } {
    entries = entries.map(entry => (entry.id === itemId ? viewOf({ ...entry, ...change(entry) }) : entry))
    return { ...DONE, result: entryOf(itemId) }
}

const lendEntry = (itemId: string, agentIds: string[], on: boolean) => changeEntry(itemId, entry => ({ agentIds: [...entry.agentIds.filter(id => !agentIds.includes(id)), ...(on ? agentIds : [])] }))

function deleteEntry(itemId: string) {
    const detached = entries.find(entry => entry.id === itemId)?.coworkers ?? []
    entries = entries.filter(entry => entry.id !== itemId)
    return { ...DONE, result: { detached } }
}

// An app being added waits for a sign-in the demo refuses, so it never joins the list.
function waitingForSignIn(slug: string): { ok: true; result: VaultAddResult } {
    const now = ago(0)
    const composio = targetOf(slug)
    const item = vaultItemSummarySchema.parse({ id: itemIdOf(slug), kind: 'service', slug, name: appOf(slug).name, status: 'needs_auth', authMethodId: 'sign-in', composio, createdBy: USER_ID, createdAt: now, updatedAt: now, envKeys: [], tokens: [] })
    return { ok: true, result: { status: 'needs_auth', item, composio } }
}

const signInRefused = () => Response.json({ error: 'Sign-ins are off in this demo.' }, { status: 403 })

export const VAULT_ROUTES: DemoBackend['routes'] = {
    'POST /api/oauth/composio/start': signInRefused,
    'POST /api/oauth/managed/:provider/start': signInRefused,
}

const catalog = () => ({ ...DONE, result: APPS.map(catalogAppOf) })

export const VAULT_BOOT = {
    vaultListing: () => ({ ...DONE, result: { entries, coworkers: COWORKERS.map(coworker => ({ ...coworker, canManage: true })), canAdd: true, isAdmin: true, canRename: true } }),
    vaultPaidAccounts: () => ({ ...DONE, result: [] }),
    vaultCatalog: catalog,
} satisfies Partial<{ [K in keyof BootParts]: () => BootParts[K] }>

const VIDEO_MAC_ID = 'computer-studio'

const computerOf = (computer: Pick<ComputerItem, 'id' | 'name' | 'handle' | 'hostname' | 'status' | 'facts' | 'runningJobs'> & { linkedDays: number; programs: string[]; folders: string[] }): ComputerItem => {
    const { linkedDays, programs, folders, ...shown } = computer
    return {
        ...shown,
        os: 'mac',
        arch: 'arm64',
        appVersion: '1.9.0',
        linkedBy: { id: USER_ID, name: USER_NAME },
        linkedAt: ago(linkedDays * DAY_MS),
        lastSeenAt: ago(0),
        capabilities: ['shell', 'files', 'jobs', 'screen'],
        settings: remoteComputerSettingsSchema.parse({ allowedPrograms: programs, allowedFolders: folders }),
        canManage: true,
    }
}

let computers: ComputerItem[] = [
    computerOf({
        id: VIDEO_MAC_ID,
        name: 'Studio Mac',
        handle: 'studio-mac',
        hostname: 'studio-mac.local',
        status: 'busy',
        runningJobs: 1,
        linkedDays: 24,
        programs: ['ffmpeg', 'python3'],
        folders: ['/Users/studio/Webinars'],
        facts: {
            hostname: 'studio-mac.local',
            os: 'mac',
            osVersion: '26.2',
            arch: 'arm64',
            cpu: 'Apple M4 Max',
            cores: 16,
            memoryBytes: 64 * 2 ** 30,
            gpus: ['Apple M4 Max'],
            shell: 'zsh',
            homeDir: '/Users/studio',
            workDir: '/Users/studio/Rerun',
            software: ['ffmpeg', 'git', 'node', 'python3'],
            screen: { width: 2560, height: 1440 },
        },
    }),
    computerOf({
        id: 'computer-alex',
        name: 'Alex’s MacBook',
        handle: 'alex-macbook',
        hostname: 'alex-macbook.local',
        status: 'online',
        runningJobs: 0,
        linkedDays: 38,
        programs: ['git'],
        folders: ['/Users/alex/Documents/Northwind'],
        facts: {
            hostname: 'alex-macbook.local',
            os: 'mac',
            osVersion: '26.2',
            arch: 'arm64',
            cpu: 'Apple M3',
            cores: 8,
            memoryBytes: 16 * 2 ** 30,
            shell: 'zsh',
            homeDir: '/Users/alex',
            workDir: '/Users/alex/Rerun',
            software: ['git', 'node'],
            screen: { width: 1512, height: 982 },
        },
    }),
]

let jobs: RemoteJob[] = [
    { id: 'job-3', command: 'ffmpeg -i webinar.mov -vf subtitles=webinar.srt clip-3.mp4', label: 'Cut the third webinar clip', cwd: '/Users/studio/Webinars', state: 'running', exitCode: null, startedAt: ago(0.1 * HOUR), endedAt: null, author: 'Content Marketer' },
    { id: 'job-2', command: 'ffmpeg -i webinar.mov -vf subtitles=webinar.srt clip-2.mp4', label: 'Cut the second webinar clip', cwd: '/Users/studio/Webinars', state: 'succeeded', exitCode: 0, startedAt: ago(0.4 * HOUR), endedAt: ago(0.2 * HOUR), author: 'Content Marketer' },
    { id: 'job-1', command: 'python3 transcribe.py webinar.mov', label: 'Transcribe Tuesday’s webinar', cwd: '/Users/studio/Webinars', state: 'succeeded', exitCode: 0, startedAt: ago(5 * HOUR), endedAt: ago(4.6 * HOUR), author: 'Content Marketer' },
]

function changeComputer(computerId: string, change: (computer: ComputerItem) => Partial<ComputerItem>) {
    computers = computers.map(computer => (computer.id === computerId ? { ...computer, ...change(computer) } : computer))
    return DONE
}

function unlinkComputer(computerId: string) {
    computers = computers.filter(computer => computer.id !== computerId)
    return DONE
}

function stopJob(jobId: string) {
    const running = jobs.find(job => job.id === jobId && job.state === 'running')
    if (running) {
        jobs = jobs.map(job => (job === running ? { ...job, state: 'stopped', endedAt: ago(0) } : job))
        changeComputer(VIDEO_MAC_ID, () => ({ status: 'online', runningJobs: 0 }))
    }
    return { ...DONE, job: jobs.find(job => job.id === jobId) ?? null }
}

// The guides published on rerun.build/academy, with their real videos.
const GUIDES = [
    {
        slug: 'build-an-outreach-coworker',
        title: 'Build an Outreach coworker',
        summary: 'Set up a coworker that finds leads and writes to them for you, then copy it into your own workspace.',
        topic: 'Coworkers',
        videoUrl: 'https://www.youtube.com/watch?v=QjsCTyKBfSk',
        durationSeconds: 248,
    },
    {
        slug: 'build-your-first-ai-agent',
        title: 'Build your first AI agent in 5 minutes',
        summary: 'Hire your first coworker, give it a job and watch it run, from an empty workspace to its first result.',
        topic: 'Get started',
        videoUrl: 'https://www.youtube.com/watch?v=4xhNC4LXwNw',
        durationSeconds: 343,
    },
].map(guide => ({ ...guide, pageUrl: landingUrl(`/academy/${guide.slug}`) }))

export const VAULT_ACTIONS: DemoBackend['actions'] = [
    answering(getCatalogServicesBySlugsAction, slugs => slugs.flatMap(slug => APPS.filter(app => app.slug === slug).map(serviceOf))),
    answering(vaultCatalogAction, catalog),
    answering(addVaultServiceAction, ({ slug }) => waitingForSignIn(slug)),
    answering(reconfigureVaultServiceAction, itemId => waitingForSignIn(APPS.find(app => itemIdOf(app.slug) === itemId)?.slug ?? APPS[0].slug)),
    answering(attachVaultEntryAction, (itemId, agentId) => lendEntry(itemId, [agentId], true)),
    answering(detachVaultEntryAction, (itemId, agentId) => lendEntry(itemId, [agentId], false)),
    answering(setVaultEntryCoworkersAction, lendEntry),
    answering(shareVaultEntryAction, (itemId, sharedWithAll) => changeEntry(itemId, () => ({ sharedWithAll }))),
    answering(renameVaultEntryAction, (itemId, name) => changeEntry(itemId, () => ({ customLabel: name?.trim() || undefined }))),
    answering(replaceVaultSecretAction, itemId => changeEntry(itemId)),
    answering(setVaultEntryAskBeforeWritingAction, (itemId, askBeforeWriting) => changeEntry(itemId, ({ mcpServers }) => ({ mcpServers: mcpServers.map(server => ({ ...server, askBeforeWriting })) }))),
    answering(markVaultEntryAuthorizedAction, itemId => changeEntry(itemId)),
    answering(vaultEntryUsageAction, itemId => ({ ...DONE, result: { coworkers: entryOf(itemId).coworkers, hidden: 0 } })),
    answering(testVaultEntryAction, itemId => ({ ...DONE, result: entryOf(itemId).health! })),
    answering(deleteVaultEntryAction, deleteEntry),
    answering(addVaultMcpAction, () => ({ ...DONE, result: { item: FIRST_ENTRY, test: null } })),
    answering(editVaultMcpAction, itemId => ({ ...DONE, result: { item: entryOf(itemId), test: null } })),
    answering(addVaultSecretAction, () => ({ ...DONE, result: FIRST_ENTRY })),
    answering(addVaultApiAction, () => ({ ...DONE, result: FIRST_ENTRY })),
    answering(requestConnectorAction, () => DONE),
    answering(listComputersAction, () => ({ ...DONE, computers, engine: 'ok' as const })),
    answering(computerJobsAction, computerId => ({ ...DONE, jobs: computerId === VIDEO_MAC_ID ? jobs : [] })),
    answering(updateComputerSettingsAction, (computerId, patch) => changeComputer(computerId, ({ settings }) => ({ settings: remoteComputerSettingsSchema.parse({ ...settings, ...patch }) }))),
    answering(unlinkComputerAction, unlinkComputer),
    answering(removeScreenGrantAction, () => DONE),
    answering(removeMcpLaunchAction, () => DONE),
    answering(stopComputerJobAction, (_computer, jobId) => stopJob(jobId)),
    answering(listAcademyGuidesAction, () => GUIDES),
]
