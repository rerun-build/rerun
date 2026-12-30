import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { memberActor } from '@/app/api/_auth/access'
import { callableFromChannel } from '@/app/api/_services/channel-turn.service'
import { replyAs } from '@/app/api/_services/reply.service'
import { wakeIfAsleep } from '@/app/api/_services/workspace-sleep.service'
import { answerCallbackQuery } from '@/lib/apps/telegram/client'
import { sealBotToken } from '@/lib/apps/telegram/connections'
import { fakeSupabase, keeps } from '@/test/supabase-fake'
import { handleTelegramCallback } from './telegram-callback.service'

vi.mock('@/app/api/_auth/access', () => ({ memberActor: vi.fn() }))
vi.mock('@/app/api/_services/reply.service', () => ({ replyAs: vi.fn(async () => ({ runId: 'run-2' })) }))
vi.mock('@/app/api/_services/channel-turn.service', () => ({ callableFromChannel: vi.fn(async () => ['eng-lea', 'foreman']) }))
vi.mock('@/app/api/_services/workspace-sleep.service', () => ({ wakeIfAsleep: vi.fn(async () => false), WORKSPACE_WAKING: 'getting ready' }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })) }))
vi.mock('@/lib/apps/telegram/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/telegram/client')>()), answerCallbackQuery: vi.fn(async () => true), editMessageReplyMarkup: vi.fn(async () => true) }))

beforeAll(() => {
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'telegram-callback-test-key')
})

type Row = Record<string, unknown>
let tables: Record<string, Row[]>

function database() {
    return fakeSupabase((table, calls) => {
        const filters = calls.filter(call => !['from', 'select', 'update', 'maybeSingle', 'limit'].includes(call.method))
        const matching = (tables[table] ?? []).filter(row => filters.every(call => keeps(row, call)))
        return { data: calls.some(call => call.method === 'maybeSingle') ? (matching[0] ?? null) : matching }
    }).client
}

const admin = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as const
const connection = () => ({ id: 'c1', workspace_id: 7, provider_account_id: '555', provider_credentials: sealBotToken('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'), connected_by: 'user-1' })
const chat = { id: 42, type: 'private' as const, first_name: 'Stranger' }
const click = { id: 'cb-1', from: { id: 99, is_bot: false, first_name: 'Stranger' }, data: 'q:1', message: { message_id: 30, chat, date: 1765000000 } }

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(memberActor).mockResolvedValue(admin as never)
    tables = {
        app_connection_chats: [{ connection_id: 'c1', chat_id: '42', topic_id: 0, pending_question: { messageId: 30, conversationId: 'row-1', toolCallId: 'call-1', options: ['Monday', 'Tuesday'] } }],
        app_connection_agents: [{ connection_id: 'c1', agent_id: 'agent-1' }],
        agents: [{ id: 'agent-1', space_id: 'box-1' }],
        sessions: [{ id: 'row-1', agent_id: 'agent-1', channel: 'telegram:555:42:0:10' }],
    }
})

describe('handleTelegramCallback', () => {
    it('answers with the rights of the coworker’s Box, never those of the member who gave it its bot', async () => {
        await handleTelegramCallback(database(), connection(), click)
        expect(callableFromChannel).toHaveBeenCalledWith(expect.anything(), 7, 'box-1')
        const [actor, author, sessionId, reply, run] = vi.mocked(replyAs).mock.calls[0]
        expect(actor).toBe(admin)
        expect(author).toEqual({ id: 'user-1', name: 'Stranger (Telegram)' })
        expect(sessionId).toBe('row-1')
        expect(reply).toEqual({ action: 'reply', toolCallId: 'call-1', text: 'Tuesday' })
        expect(run).toEqual({ person: { callableAgentIds: ['eng-lea', 'foreman'] }, privateSetup: true })
    })

    it('does nothing for a button of a question already answered', async () => {
        tables.app_connection_chats[0].pending_question = null
        await handleTelegramCallback(database(), connection(), click)
        expect(replyAs).not.toHaveBeenCalled()
    })

    it('wakes a workspace asleep and leaves the question open', async () => {
        vi.mocked(wakeIfAsleep).mockResolvedValueOnce(true)
        await handleTelegramCallback(database(), connection(), click)
        expect(replyAs).not.toHaveBeenCalled()
        expect(vi.mocked(answerCallbackQuery).mock.calls[0]).toContain('getting ready')
    })
})
