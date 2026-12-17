// A screen of the organization console under test: its fixtures, the console around it, and the mocks of
// `console-mocks.ts` put back before each test. Import it from a test file under
// `// @vitest-environment happy-dom` that mocks the modules with `console-mocks.ts`.
import { DEFAULT_WORKSPACE_SETTINGS, MICROS_PER_CREDIT, RERUN_BRAND, RERUN_CATALOG_ENTRIES } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { Suspense, type ReactNode } from 'react'
import { afterEach, beforeEach, vi } from 'vitest'

import { ConsoleProvider } from '@/ee/components/organization/ConsoleProvider'
import { WorkspaceDetailScreen } from '@/ee/components/organization/WorkspaceDetailScreen'
import type { CreditMovement, OrganizationCredit } from '@/ee/services/organization-credit.service'
import type { OrganizationWorkspaceDetail } from '@/ee/services/organization-workspaces.service'
import { click, item, menu, render } from '@/ee/test/console-dom'
import { actions, enterActiveWorkspace, place, replayActions, router, toast } from '@/ee/test/console-mocks'

// The copied tick and the region picker animate; happy-dom cancels each animation with an AbortError.
MotionGlobalConfig.skipAnimations = true

const ME = '00000000-0000-4000-8000-000000000001'
export const LEA = '00000000-0000-4000-8000-000000000002'
export const REFUSED = { ok: false as const, error: 'Not enough', code: 'organizationCreditInsufficient' as const }

export const workspace = (overrides: Partial<OrganizationWorkspaceDetail> = {}): OrganizationWorkspaceDetail => ({ id: 7, name: 'Acme', iconUrl: null, status: 'active', createdAt: '2026-11-01T00:00:00Z', lastActiveAt: null, memberCount: 1, coworkerCount: 1, coworkers: [{ id: 'c1', name: 'Nova', look: null, status: 'idle' }], pendingAdmin: null, spentPerDayMicros: 0, diskPercent: null, usedMicros: 0, leftMicros: 50 * MICROS_PER_CREDIT, creditGiven: true, machine: 'running', locale: 'en', hardware: null, sizing: { size: 'small', storagePacks: 0, giftedStorageGib: 0, resizing: false, reading: null, saturation: null }, region: null, ...overrides })
export const overview = (workspaces = [workspace()], reserve = 1000) => ({ workspaces, maxWorkspaces: 3, reserveMicros: reserve * MICROS_PER_CREDIT })
export const people = () => ({
    members: [
        { userId: LEA, email: 'lea@acme.test', name: null, role: 'admin' as const, roleId: null, boxScope: 'all' as const },
        { userId: 'jo', email: 'jo@acme.test', name: null, role: 'member' as const, roleId: null, boxScope: 'all' as const },
    ],
    invites: [], roles: [],
})
export const movement = (seq: number): CreditMovement => ({ id: String(seq), seq, kind: 'purchase', micros: MICROS_PER_CREDIT, balanceAfter: 0, workspaceId: null, workspaceName: null, actorName: null, note: null, reversed: false, reversalOf: null, createdAt: '2026-11-01T00:00:00Z' })
export const credit = (overrides: Partial<OrganizationCredit> = {}): OrganizationCredit => ({ balanceMicros: 1000 * MICROS_PER_CREDIT, movements: [movement(1)], nextBeforeSeq: null, ...overrides })
export const team = () => ({
    members: [
        { userId: ME, email: 'me@nordlys.test', name: 'Me', avatarUrl: null, role: 'owner' as const },
        { userId: LEA, email: 'lea@nordlys.test', name: 'Lea', avatarUrl: null, role: 'admin' as const },
    ],
    invitations: [],
})

beforeEach(() => {
    for (const action of Object.values(actions)) action.mockReset().mockResolvedValue({ ok: true })
    replayActions.loadWorkspaceReplaysAction.mockReset().mockResolvedValue({ ok: true, replays: true })
    for (const mock of [...Object.values(router), ...Object.values(toast), enterActiveWorkspace]) mock.mockReset()
    actions.loadOrganizationWorkspaceAction.mockImplementation(async () => ({ ok: true, workspace: workspace() }))
    actions.loadOrganizationOverviewAction.mockImplementation(async () => ({ ok: true, ...overview() }))
    actions.listOrganizationWorkspaceMembersAction.mockImplementation(async () => ({ ok: true, ...people() }))
    actions.loadOrganizationCreditAction.mockImplementation(async () => ({ ok: true, ...credit() }))
    actions.listOrganizationTeamAction.mockImplementation(async () => ({ ok: true, ...team() }))
    actions.loadWorkspaceAccessAction.mockImplementation(async () => ({ ok: true, access: { followsDefaults: true, settings: DEFAULT_WORKSPACE_SETTINGS } }))
    actions.loadWorkspaceModelsAction.mockImplementation(async () => ({
        ok: true,
        models: { settings: null, keyHint: null, keyError: null, spentThisMonthUsd: 0, catalog: RERUN_CATALOG_ENTRIES, defaultCapUsd: null, onKey: false },
        rerunModels: { fast: 'openai/fast', balanced: 'anthropic/balanced', smart: 'openai/smart' },
    }))
    actions.loadWorkspaceProAppsAction.mockImplementation(async () => ({
        ok: true,
        proApps: {
            apps: [
                { slug: 'whatsapp', slots: 0, accounts: 0, slotCents: 900 },
                { slug: 'linkedin', slots: 0, accounts: 0, slotCents: 900 },
                { slug: 'slack', slots: 0, accounts: 0, slotCents: 300 },
            ],
            manual: false,
        },
    }))
    place.pathname = '/organization'
    place.search = new URLSearchParams()
    sessionStorage.clear()
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

export type Console = { role?: 'owner' | 'admin'; suspended?: boolean; shown?: ReturnType<typeof overview> }

export const inConsole = (node: ReactNode, { role = 'owner', suspended = false, shown = overview() }: Console = {}) => {
    const read = Promise.resolve(shown)
    actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...shown })
    return render(
        <Suspense>
            <ConsoleProvider userId={ME} role={role} suspended={suspended} viewer={{ name: 'Me', email: null, photo: null }} brand={{ ...RERUN_BRAND, organizationId: 'o1', name: 'Nordlys' }} overview={read}>
                {node}
            </ConsoleProvider>
        </Suspense>,
    )
}

const USAGE = Promise.resolve(null)
export const detail = (overrides: Partial<OrganizationWorkspaceDetail> = {}, options: Console = {}) => inConsole(<WorkspaceDetailScreen initial={{ workspace: workspace(overrides) }} initialPeople={people()} usage={USAGE} templates={[]} />, options)

export async function pick(name: string, trigger = 'More') {
    await menu(trigger)
    await click(item(name))
}

export function held<Answer>() {
    let answer!: (value: Answer) => void
    const promise = new Promise<Answer>(resolve => (answer = resolve))
    return { promise, answer }
}
