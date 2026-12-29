import {
    DEFAULT_AI_DATA,
    DEFAULT_ROLE_KEYS,
    DEFAULT_ROLE_PERMISSIONS,
    WEBHOOK_DELIVERY_HEADER,
    WEBHOOK_EVENT_HEADER,
    WEBHOOK_SECRET_PREFIX,
    WEBHOOK_SIGNATURE_HEADER,
    type AuditEvent,
    type MachineStorageView,
    type MemberProfile,
    type StoragePlace,
    type WebhookEventType,
} from '@rerun/contracts'

import { getAccountDeletionStatusAction, getSignInMethodsAction } from '@/app/api/_actions/account.actions'
import { loadAiDataAction, loadOffRegionAction, saveAiDataAction } from '@/app/api/_actions/ai-data.actions'
import { createApiKeyAction, listApiKeysAction, revokeApiKeyAction } from '@/app/api/_actions/api-keys.actions'
import { readWorkspaceAuditAction } from '@/app/api/_actions/audit.actions'
import { listMemberProfilesAction, listWorkspaceMembersAction } from '@/app/api/_actions/members.actions'
import { getPublishSettingsAction, updatePublishPolicyAction } from '@/app/api/_actions/publish.actions'
import { listRolesAction } from '@/app/api/_actions/roles.actions'
import { estimateRunAlertAction, loadRunAlertsAction, saveRunAlertsAction } from '@/app/api/_actions/run-alerts.actions'
import { freeMachineStorageAction, readMachineStorageAction } from '@/app/api/_actions/storage.actions'
import { getSecurityAction } from '@/app/api/_actions/two-step.actions'
import { readWorkspaceUsageAction } from '@/app/api/_actions/usage.actions'
import { creditSoldAppsAction } from '@/app/api/_actions/vault.actions'
import {
    createWebhookAction,
    deleteWebhookAction,
    getWebhookAction,
    listWebhooksAction,
    redeliverWebhookAction,
    rotateWebhookSecretAction,
    sendTestWebhookAction,
    setWebhookEnabledAction,
    updateWebhookAction,
    type WebhookDeliveryView,
    type WebhookDetail,
    type WebhookView,
} from '@/app/api/_actions/webhooks.actions'
import { getWorkspaceDeletionStatusAction, updateWorkspaceAction } from '@/app/api/_actions/workspace.actions'
import type { WorkspaceRoleEntry } from '@/app/api/_services/roles.service'
import type { WorkspaceUsageRun } from '@/app/api/_services/usage.service'
import { graphWindow, streaks, type AccountYearView, type ActivityDay } from '@/lib/account/year'
import { answering, type DemoBackend } from '@/lib/demo/backend'
import { browserMcpAccountUrl } from '@/lib/mcp/connect'

import { AGENTS, ago, FOREMAN_ID, FOREMAN_ROW, USER_EMAIL, USER_ID, USER_NAME, WORKSPACE } from './northwind'

const DAY_MS = 86_400_000

const ROLES: WorkspaceRoleEntry[] = [
    { id: 'role-admin', kind: 'admin', defaultKey: null, name: null, permissions: [], templateId: null },
    ...DEFAULT_ROLE_KEYS.map(key => ({ id: `role-${key}`, kind: 'default' as const, defaultKey: key, name: null, permissions: [...DEFAULT_ROLE_PERMISSIONS[key]], templateId: null })),
]

const TEAMMATES = [
    { userId: USER_ID, email: USER_EMAIL, name: USER_NAME, role: 'admin', roleId: 'role-admin' },
    { userId: '00000000-0000-4000-8000-00000000a1e2', email: 'sam@northwind.example', name: 'Sam Lee', role: 'member', roleId: 'role-manager' },
    { userId: '00000000-0000-4000-8000-00000000a1e3', email: 'priya@northwind.example', name: 'Priya Shah', role: 'member', roleId: 'role-member' },
    { userId: '00000000-0000-4000-8000-00000000a1e4', email: 'jordan@northwind.example', name: 'Jordan Kim', role: 'member', roleId: 'role-billing' },
] as const

const PROFILES: MemberProfile[] = TEAMMATES.map(teammate => ({ id: teammate.userId, name: teammate.name, avatarUrl: null, role: teammate.role }))

// A fixed pseudo-random number per key, so the same day draws the same runs on every visit.
function draw(key: string, max: number): number {
    let hash = 2166136261
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
    return Math.abs(hash) % (max + 1)
}

const WEEKEND = new Set([0, 6])
const COWORKERS = [{ id: FOREMAN_ID, name: FOREMAN_ROW.name, kind: FOREMAN_ROW.kind }, ...AGENTS.map(agent => ({ id: agent.id, name: agent.name, kind: agent.kind }))]

// The runs of the span the page asks for, at most its last 92 days: a few a working day per coworker,
// each started by Alex or by a routine. Refreshing (`since`) brings nothing new.
function usageRuns(from: string, to: string): WorkspaceUsageRun[] {
    const end = Math.min(Date.parse(to), Date.now())
    const start = Math.max(Date.parse(from), end - 92 * DAY_MS)
    const runs: WorkspaceUsageRun[] = []
    for (let day = Math.floor(start / DAY_MS) * DAY_MS; day <= end; day += DAY_MS) {
        const quiet = WEEKEND.has(new Date(day).getUTCDay())
        for (const coworker of COWORKERS) {
            const count = draw(`${coworker.id}:${day}`, quiet ? 1 : 4)
            for (let index = 0; index < count; index++) {
                const startedAt = day + (8 + draw(`${coworker.id}:${day}:${index}:h`, 9)) * 3_600_000 + draw(`${coworker.id}:${day}:${index}:m`, 59) * 60_000
                if (startedAt < start || startedAt > end) continue
                const inputTokens = 18_000 + draw(`${coworker.id}:${day}:${index}:in`, 60_000)
                const outputTokens = 900 + draw(`${coworker.id}:${day}:${index}:out`, 4_000)
                const byRoutine = draw(`${coworker.id}:${day}:${index}:who`, 2) === 0
                runs.push({
                    id: `run-${coworker.id.slice(-4)}-${day}-${index}`,
                    coworkerId: coworker.id,
                    status: 'done',
                    startedAt: new Date(startedAt).toISOString(),
                    finishedAt: new Date(startedAt + (40 + draw(`${coworker.id}:${day}:${index}:d`, 400)) * 1000).toISOString(),
                    provider: 'anthropic',
                    model: 'claude-sonnet-5-6',
                    inputTokens,
                    outputTokens,
                    cachedInputTokens: Math.round(inputTokens * 0.6),
                    costMicros: Math.round(inputTokens * 1.2 + outputTokens * 15),
                    starterKind: byRoutine ? 'schedule' : 'person',
                    starterId: byRoutine ? null : USER_ID,
                    starterName: byRoutine ? 'Daily routine' : USER_NAME,
                })
            }
        }
    }
    return runs
}

function accountYear(): AccountYearView {
    const { dates } = graphWindow(WORKSPACE.timezone)
    const days: ActivityDay[] = dates.map((date, index) => {
        const quiet = WEEKEND.has(new Date(`${date}T12:00:00Z`).getUTCDay())
        const recent = index > dates.length - 120
        const runs = recent ? draw(date, quiet ? 4 : 38) : draw(date, quiet ? 0 : 6)
        return { date, runs, here: runs > 0 && !quiet }
    })
    const { current, longest } = streaks(days)
    const crew = AGENTS.slice(0, 5).map((agent, index) => ({ id: agent.id, name: agent.name, runs: 420 - index * 63 }))
    const runs = days.reduce((total, day) => total + day.runs, 0)
    return { year: { days, runs, hoursWorked: Math.round(runs * 0.18), activeDays: days.filter(day => day.here).length, currentStreak: current, longestStreak: longest, crew }, referral: null, cardLink: null }
}

const HOUR_MS = 3_600_000
const gib = (count: number) => Math.round(count * 2 ** 30)

const SAM = TEAMMATES[1]
const PRIYA = TEAMMATES[2]
const ALEX = { kind: 'member' as const, id: USER_ID, name: USER_NAME, email: USER_EMAIL, photo: null }
const coworkerNamed = (name: string) => AGENTS.find(agent => agent.name === name) ?? AGENTS[0]

// A week of the log, newest first: who joined, what was approved, what went public.
function auditEvents(): AuditEvent[] {
    const sales = coworkerNamed('B2B Sales Rep')
    const content = coworkerNamed('Content Marketer')
    const lines: Omit<AuditEvent, 'id'>[] = [
        { at: ago(2 * HOUR_MS), action: 'actionApproved', actor: ALEX, target: 'the follow-up email to Brume', box: 'Sales', source: 'app' },
        { at: ago(5 * HOUR_MS), action: 'pagePublished', actor: { kind: 'coworker', id: content.id, name: content.name }, target: 'December newsletter', box: 'Marketing', source: 'run' },
        { at: ago(26 * HOUR_MS), action: 'actionDenied', actor: { kind: 'member', id: SAM.userId, name: SAM.name, email: SAM.email, photo: null }, target: 'a $240 refund to Brume', box: 'Support', source: 'mobile' },
        { at: ago(2 * DAY_MS), action: 'vaultAppAdded', actor: ALEX, target: 'HubSpot', source: 'app' },
        { at: ago(3 * DAY_MS), action: 'roleChanged', actor: ALEX, target: PRIYA.name, before: 'Viewer', after: 'Member', source: 'app' },
        { at: ago(4 * DAY_MS), action: 'memberJoined', actor: { kind: 'member', id: PRIYA.userId, name: PRIYA.name, email: PRIYA.email, photo: null }, target: PRIYA.name, after: 'Viewer', source: 'app' },
        { at: ago(4 * DAY_MS + 3 * HOUR_MS), action: 'memberInvited', actor: ALEX, target: PRIYA.email, source: 'app' },
        { at: ago(6 * DAY_MS), action: 'soulChanged', actor: ALEX, target: sales.name, box: 'Sales', source: 'app' },
    ]
    return lines.map((line, index) => ({ ...line, id: `audit-${index + 1}` }))
}

const coworkerPlace = (name: string, bytes: number, grewBytes: number): StoragePlace => {
    const agent = coworkerNamed(name)
    return { id: `coworker:${agent.id}`, kind: 'coworker', bytes, grewBytes, coworker: { id: agent.id, name: agent.name }, largest: [], clearable: false }
}

const STORAGE: MachineStorageView = {
    state: 'ready',
    measuring: false,
    canFree: true,
    addStorage: null,
    storage: {
        diskBytes: gib(80),
        usedBytes: gib(31),
        measuredAt: ago(20 * 60_000),
        places: [
            coworkerPlace('Content Marketer', gib(4.2), gib(0.6)),
            coworkerPlace('SEO Consultant', gib(2.8), gib(0.2)),
            coworkerPlace('Recruiter', gib(1.9), gib(0.4)),
            coworkerPlace('Bookkeeper', gib(1.1), 0),
            { id: 'uploads', kind: 'uploads', bytes: gib(3.4), grewBytes: gib(0.3), largest: [], clearable: false },
            { id: 'shared', kind: 'shared', bytes: gib(6.5), grewBytes: gib(0.8), largest: [], clearable: false },
            { id: 'brain', kind: 'brain', bytes: gib(0.4), grewBytes: 0, largest: [], clearable: false },
            { id: 'caches', kind: 'caches', bytes: gib(2.7), grewBytes: gib(0.5), largest: [], clearable: true },
            { id: 'logs', kind: 'logs', bytes: gib(0.6), grewBytes: 0, largest: [], clearable: true },
            { id: 'system', kind: 'system', bytes: gib(7.4), grewBytes: 0, largest: [], clearable: false },
        ],
    },
}

const DONE = { ok: true as const }

const CRM_WEBHOOK: WebhookView = {
    id: 'webhook-crm',
    name: 'CRM sync',
    url: 'https://hooks.northwind.example/rerun',
    events: ['run.completed', 'approval.approved'],
    agentIds: null,
    enabled: true,
    health: 'ok',
    lastDelivery: { status: 'delivered', code: 200, attemptedAt: ago(2 * HOUR_MS), nextAttemptAt: null },
}

function delivery(index: number, type: WebhookEventType, coworker: string, at: string, status: 'delivered' | 'failed', code: number): WebhookDeliveryView {
    const id = `delivery-${index}`
    const eventId = `event-${index}`
    const payload = { id: eventId, type, createdAt: at, workspace: { id: String(WORKSPACE.id), name: WORKSPACE.name }, coworker: { id: coworkerNamed(coworker).id, name: coworker } }
    const headers = ['POST /rerun', 'Content-Type: application/json', `${WEBHOOK_EVENT_HEADER}: ${type}`, `${WEBHOOK_DELIVERY_HEADER}: ${id}`, `${WEBHOOK_SIGNATURE_HEADER}: t=…,v1=4f1c0a…9e2b`].join('\n')
    return { id, eventId, type, coworkerName: coworker, status, code, attempt: 1, durationMs: status === 'delivered' ? 180 : 2_400, nextAttemptAt: null, createdAt: at, headers, payload: JSON.stringify(payload, null, 2) }
}

const CRM_SECRET = `${WEBHOOK_SECRET_PREFIX}northwindDemoSigningSecret`

const CRM_WEBHOOK_DETAIL: WebhookDetail = {
    ...CRM_WEBHOOK,
    secret: CRM_SECRET,
    deliveries: [
        delivery(3, 'run.completed', 'B2B Sales Rep', ago(2 * HOUR_MS), 'delivered', 200),
        delivery(2, 'approval.approved', 'Customer Support', ago(26 * HOUR_MS), 'delivered', 200),
        delivery(1, 'run.completed', 'Bookkeeper', ago(3 * DAY_MS), 'failed', 500),
    ],
}

// The demo answers what a page reads as it opens; a write answers that it went through and changes nothing.
const PAGE_ACTIONS: DemoBackend['actions'] = [
    answering(getPublishSettingsAction, () => ({ policy: 'people' as const, publicLinks: 3, invitesAvailable: true })),
    answering(getWorkspaceDeletionStatusAction, () => ({ ok: true as const, blocked: null, lifetime: false })),
    answering(loadAiDataAction, () => ({
        ok: true as const,
        view: { settings: DEFAULT_AI_DATA, lockedBy: null, machine: { id: 'de', country: 'DE', city: 'Falkenstein', timeZone: 'Europe/Berlin', continent: 'europe' as const } },
    })),
    answering(loadOffRegionAction, () => ({})),
    answering(readMachineStorageAction, () => STORAGE),
    answering(freeMachineStorageAction, () => STORAGE),
    answering(listApiKeysAction, () => ({
        ok: true as const,
        keys: [
            { id: 'key-zapier', name: 'Zapier', keyPrefix: 'rk_4fQ2', type: 'full' as const, createdBy: USER_NAME, lastUsedAt: ago(3 * HOUR_MS), createdAt: ago(21 * DAY_MS) },
            { id: 'key-dashboard', name: 'Reporting dashboard', keyPrefix: 'rk_9xLm', type: 'read_only' as const, createdBy: SAM.name, lastUsedAt: ago(2 * DAY_MS), createdAt: ago(35 * DAY_MS) },
        ],
        mcpUrl: browserMcpAccountUrl(),
        entitled: true,
    })),
    answering(listWebhooksAction, () => ({ ok: true as const, webhooks: [CRM_WEBHOOK] })),
    answering(getWebhookAction, () => ({ ok: true as const, webhook: CRM_WEBHOOK_DETAIL })),
    answering(loadRunAlertsAction, () => ({
        ok: true as const,
        alerts: [
            { id: 'alert-failures', kind: 'failures' as const, agentIds: [], threshold: 3, windowHours: 24 as const, enabled: true, email: true },
            { id: 'alert-approvals', kind: 'approvals' as const, agentIds: [], threshold: 4, windowHours: 24 as const, enabled: true, email: false },
        ],
        fired: {},
    })),
    answering(estimateRunAlertAction, () => ({ count: 1 })),
    answering(readWorkspaceAuditAction, ({ from, to }) => ({ ok: true as const, events: auditEvents().filter(event => event.at >= from && event.at <= to), truncated: false })),
    answering(getSecurityAction, () => ({
        ok: true as const,
        security: {
            app: null,
            passkeys: [],
            backupCodesLeft: null,
            sessions: [{ id: 'session-mac', device: { app: 'browser' as const, browser: 'Chrome' as const, os: 'macOS' as const, phone: false }, signedInAt: ago(9 * DAY_MS), lastActiveAt: ago(60_000), activeNow: true, current: true }],
        },
        codes: null,
    })),
    answering(creditSoldAppsAction, () => ({ ok: true as const, result: [] })),
    answering(updateWorkspaceAction, () => DONE),
    answering(updatePublishPolicyAction, () => ({ ok: true as const, closed: 0 })),
    answering(saveAiDataAction, () => DONE),
    answering(saveRunAlertsAction, () => DONE),
    answering(createApiKeyAction, () => ({ ok: true as const, key: 'rk_demo_northwind' })),
    answering(revokeApiKeyAction, () => DONE),
    answering(createWebhookAction, () => ({ ok: true as const, id: CRM_WEBHOOK.id })),
    answering(updateWebhookAction, () => DONE),
    answering(setWebhookEnabledAction, () => DONE),
    answering(deleteWebhookAction, () => DONE),
    answering(rotateWebhookSecretAction, () => ({ ok: true as const, secret: CRM_SECRET })),
    answering(sendTestWebhookAction, () => DONE),
    answering(redeliverWebhookAction, () => DONE),
]

export const SETTINGS_ROUTES: DemoBackend['routes'] = {
    '/api/account/year': accountYear,
}

export const SETTINGS_ACTIONS: DemoBackend['actions'] = [
    answering(readWorkspaceUsageAction, query => ({ ok: true as const, usage: { runs: query.since ? [] : usageRuns(query.from, query.to), coworkers: COWORKERS, people: PROFILES.map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl })), truncated: false } })),
    answering(listWorkspaceMembersAction, () => ({
        ok: true as const,
        members: TEAMMATES.map(teammate => ({ ...teammate, boxScope: 'all' as const })),
        invites: [{ id: 'invite-1', email: 'casey@northwind.example', status: 'pending', createdAt: new Date(Date.now() - 2 * DAY_MS).toISOString(), boxScope: 'all' as const, roleId: 'role-member' }],
        currentUserId: USER_ID,
        currentRole: 'admin' as const,
    })),
    answering(listRolesAction, () => ({ ok: true as const, roles: ROLES })),
    answering(listMemberProfilesAction, () => PROFILES),
    answering(getSignInMethodsAction, () => ({ ok: true as const, methods: { email: USER_EMAIL, oauth: { google: { email: USER_EMAIL, canDisconnect: true }, apple: null }, phone: null } })),
    answering(getAccountDeletionStatusAction, () => ({ ok: true as const, blockers: [] })),
    ...PAGE_ACTIONS,
]
