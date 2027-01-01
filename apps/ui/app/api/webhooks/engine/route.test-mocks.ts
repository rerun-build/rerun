import { vi } from 'vitest'

// The modules the engine webhook reaches, mocked for every test file of the route. A test file imports
// this first, so the mocks are in place before the route loads.

vi.mock('@trigger.dev/sdk/v3', async () => (await import('@/test/trigger-sdk')).triggerSdkMock())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/analytics/server', () => ({ captureServer: vi.fn(), deterministicUuid: vi.fn((seed: string) => seed) }))
vi.mock('@/app/api/_services/workspace-owner.service', () => ({ resolveWorkspaceOwner: vi.fn().mockResolvedValue(null), resolveWorkspaceMemberEmail: vi.fn().mockResolvedValue(null) }))
vi.mock('@rerun/cloud/billing.server', () => ({ extendTrial: vi.fn(), subscriptionHasCard: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ ensureSessionRow: vi.fn() }))
vi.mock('@/app/api/_services/presence.service', () => ({ loadPresence: vi.fn().mockResolvedValue([]) }))
vi.mock('@rerun/cloud/email', () => ({ sendNotificationEmail: vi.fn(), BANNER_WARM_INLINE_MS: 0, alertBanner: vi.fn(async () => undefined), emailPortrait: vi.fn(async () => undefined), buildUnsubscribeUrl: (userId: string) => `https://app.rerun.build/unsubscribe?u=${userId}`, pushNotification: vi.fn() }))
vi.mock('@/lib/og/alert-crew', () => ({ coworkerAlertBoard: vi.fn(async () => null) }))
vi.mock('@/app/api/_services/vault-alert.service', () => ({ alertLostVaultEntry: vi.fn() }))
vi.mock('@/app/api/_services/ai-account-alert.service', () => ({ alertEndingSignIn: vi.fn(), alertSignedOutAccounts: vi.fn(), closeReconnectedAccounts: vi.fn(), releaseSignedOutSessions: vi.fn() }))
vi.mock('@rerun/cloud/engines', () => ({ claimPoolEngine: vi.fn() }))
const afterTasks: Promise<unknown>[] = []
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: (task: () => Promise<unknown>) => void afterTasks.push(task()) }))
vi.mock('@/lib/ai/generate-run-title', () => ({ generateRunTitle: vi.fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'eu'), aiHelperOn: vi.fn(async () => true) }))
// The session is retitled after the response, so a test reads it once those tasks settled.
export const afterResponse = () => Promise.all(afterTasks.splice(0))
vi.mock('@/app/api/_services/capacity.service', () => ({ assertEngineEntitlement: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ listConnections: vi.fn(), listSchedules: vi.fn() }))
