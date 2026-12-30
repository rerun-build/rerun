// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Database } from '@/app/api/database.types'

type NotificationRow = Database['public']['Tables']['notifications']['Row']

const { ME, realtime, showBrowserNotification, playNotificationSoundOnce, prefs } = vi.hoisted(() => ({
    ME: '7d1f3f0e-0000-4000-8000-000000000001',
    realtime: { insert: null as ((row: unknown) => void) | null },
    showBrowserNotification: vi.fn(),
    playNotificationSoundOnce: vi.fn(),
    prefs: { toast: true },
}))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/supabase/useRealtimeSubscription', () => ({
    useRealtimeSubscription: (_table: string, options: { onInsert: (row: unknown) => void }) => {
        realtime.insert = options.onInsert
    },
}))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: ME }, memberNotificationPrefs: null }) }))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({}) }))
vi.mock('@/lib/brand/icons', () => ({ appIconUrl: () => '/icon.png' }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeature: () => true }))
vi.mock('@/lib/notifications/web-push', () => ({ syncWebPush: vi.fn() }))
vi.mock('@/lib/notifications/browser', () => ({ answerPushesOf: () => undefined, playNotificationSoundOnce, showBrowserNotification }))
vi.mock('@/lib/notifications/open-conversation', () => ({ openConversationFromNotification: vi.fn() }))
vi.mock('@/lib/notifications/open-inbox-item', () => ({ openMention: vi.fn() }))
vi.mock('@/lib/notifications/open-run-alert', () => ({ openRunAlert: vi.fn() }))
vi.mock('@/hooks/useChatErrorCopy', () => ({ useChatErrorCopy: () => (key: string) => key }))
vi.mock('@/hooks/useNotificationPrefs', () => ({ storedNotificationPrefs: () => prefs }))
vi.mock('@/app/api/_actions/system-messages.actions', () => ({ markSystemMessagesReadAction: vi.fn(async () => undefined) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { useNotificationsStore } = await import('@/stores/notifications.store')
const { useSystemMessagesStore } = await import('@/stores/system-messages.store')
const { useNotificationsRealtime } = await import('./useNotificationsRealtime')

let root: Root | null = null
const announce = vi.fn()

function Probe() {
    useNotificationsRealtime(1)
    return null
}

const systemRow = (recipient: string): Partial<NotificationRow> => ({
    id: 'message-1',
    event: 'system.message',
    kind: 'info',
    message: 'Switch your coworkers to another connection.',
    metadata: { key: 'google-ai', title: 'Google is suspending some accounts', action: null },
    recipients: { [recipient]: 'workspace' },
    created_at: '2026-12-30T10:00:00.000Z',
})

describe('useNotificationsRealtime, a message of the team', () => {
    beforeEach(async () => {
        prefs.toast = true
        vi.clearAllMocks()
        useNotificationsStore.setState({ announce })
        useSystemMessagesStore.setState({ workspaceId: 1, userId: ME, messages: [], opened: null })
        root = createRoot(document.createElement('div'))
        await act(async () => root!.render(createElement(Probe)))
    })
    afterEach(() => {
        act(() => root?.unmount())
        root = null
    })

    it('waits in the inbox, is announced and notifies the browser under the name of Rerun, without a sound', () => {
        realtime.insert!(systemRow(ME))

        expect(useSystemMessagesStore.getState().messages.map(message => message.id)).toEqual(['message-1'])
        expect(announce).toHaveBeenCalledWith(expect.objectContaining({ id: 'message-1', status: 'system', headline: 'Google is suspending some accounts' }))
        expect(showBrowserNotification).toHaveBeenCalledWith(expect.objectContaining({ title: 'Rerun', body: 'Google is suspending some accounts' }))
        expect(playNotificationSoundOnce).not.toHaveBeenCalled()

        showBrowserNotification.mock.lastCall![0].onClick()
        expect(useSystemMessagesStore.getState().opened?.id).toBe('message-1')
    })

    it('only waits in the inbox once announcements are off', () => {
        prefs.toast = false
        realtime.insert!(systemRow(ME))

        expect(useSystemMessagesStore.getState().messages).toHaveLength(1)
        expect(announce).not.toHaveBeenCalled()
        expect(showBrowserNotification).not.toHaveBeenCalled()
    })

    it('ignores the message of someone else', () => {
        realtime.insert!(systemRow('someone-else'))

        expect(useSystemMessagesStore.getState().messages).toHaveLength(0)
        expect(announce).not.toHaveBeenCalled()
        expect(showBrowserNotification).not.toHaveBeenCalled()
    })
})
