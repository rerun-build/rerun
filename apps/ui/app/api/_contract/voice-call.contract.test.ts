import { mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { forgetMachine } from '@/lib/engine/engine-memory'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

type Tables = Database['public']['Tables']
type Row<T extends keyof Tables> = Partial<Tables[T]['Row']>

// A call from the phone: it starts, it asks to hear each sentence, it hangs up. The engine and
// ElevenLabs are what is replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const sessions = vi.hoisted(() => ({ endCall: vi.fn<typeof import('@/lib/engine/client/sessions').endCall>() }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/session/getServerSession', async importOriginal => (await import('@/test/mobile-contract')).workspaceSessionMock(state, importOriginal))
vi.mock('@/lib/engine/client/sessions', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client/sessions')>()), ...sessions }))

type AgentRow = Row<'agents'> & { space: Pick<Tables['spaces']['Row'], 'visibility'> }

const agents: AgentRow[] = [{ id: 'agent-scout', name: 'Scout', workspace_id: 7, space_id: 'space-sales', engine_agent_id: 'eng-scout', disabled_at: null, disabled_reason: null, space: { visibility: 'workspace' } }]
const engine_pool: Row<'engine_pool'>[] = [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }]
const spaces: Row<'spaces'>[] = [{ id: 'space-sales', workspace_id: 7, visibility: 'workspace' }]

const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00])

beforeEach(() => {
    forgetMachine(7)
    const db = fakeSupabase(tableResolver({ agents, engine_pool, spaces, space_members: [] }))
    state.db = db
    state.ctx = contractContext(db)
    sessions.endCall.mockReset().mockResolvedValue(true)
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
    vi.stubEnv('ELEVENLABS_API_KEY', 'xi-test')
})

afterEach(() => {
    vi.unstubAllEnvs()
})

async function startCall(): Promise<{ token: string | null; speech: boolean }> {
    const { POST } = await import('@/app/api/voice/call/route')
    const res = await callRoute(POST, mobileApi.startCall, { body: { agentId: 'agent-scout', callId: 'call-1' } })
    return (await expectContract(mobileApi.startCall, res)) as { token: string | null; speech: boolean }
}

describe('a voice call', () => {
    let elevenLabs: MockInstance<typeof fetch>

    beforeEach(() => {
        elevenLabs = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(mp3, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }))
    })

    afterEach(() => {
        elevenLabs.mockRestore()
    })

    it('starts with a signed token and the voice of the hub', async () => {
        const started = await startCall()
        expect(started.speech).toBe(true)
        expect(started.token).toEqual(expect.any(String))
    })

    it('says a sentence in the voice picked, in the language of the app, once for both reads of the player', async () => {
        const { token } = await startCall()
        const { GET } = await import('@/app/api/voice/speak/route')
        const query = { token: token!, text: 'Sarah a répondu ce matin.', voice: 'fr-lucie', lang: 'fr', prev: 'Oui.' }
        const first = await callRoute(GET, mobileApi.speakSentence, { query })
        expect(await expectContract(mobileApi.speakSentence, first)).toEqual(mp3)
        const again = await callRoute(GET, mobileApi.speakSentence, { query })
        expect(await expectContract(mobileApi.speakSentence, again)).toEqual(mp3)
        expect(elevenLabs).toHaveBeenCalledOnce()
        const [url, init] = elevenLabs.mock.calls[0]!
        expect(String(url)).toContain('/text-to-speech/YxrwjAKoUKULGd0g8K9Y/stream')
        expect(JSON.parse(String(init?.body))).toMatchObject({ text: 'Sarah a répondu ce matin.', language_code: 'fr', previous_text: 'Oui.', model_id: 'eleven_flash_v2_5' })
    })

    it('refuses a voice that is not in the list', async () => {
        const { token } = await startCall()
        const { GET } = await import('@/app/api/voice/speak/route')
        const res = await callRoute(GET, mobileApi.speakSentence, { query: { token: token!, text: 'Hello.', voice: 'clement', lang: 'en' } })
        expect(res.status).toBe(400)
    })

    it('refuses a sentence longer than a sentence', async () => {
        const { token } = await startCall()
        const { GET } = await import('@/app/api/voice/speak/route')
        const res = await callRoute(GET, mobileApi.speakSentence, { query: { token: token!, text: 'a'.repeat(601), voice: 'en-hope', lang: 'en' } })
        expect(res.status).toBe(400)
    })

    it('answers 501 on a hub with no voice, so the phone speaks with its own', async () => {
        vi.stubEnv('ELEVENLABS_API_KEY', '')
        const started = await startCall()
        expect(started.speech).toBe(false)
        const { GET } = await import('@/app/api/voice/speak/route')
        const res = await callRoute(GET, mobileApi.speakSentence, { query: { token: started.token!, text: 'Hello.', voice: 'en-hope', lang: 'en' } })
        expect(await expectContract(mobileApi.speakSentence, res, 501)).toMatchObject({ error: expect.any(String) })
    })

    it('hangs up, and the engine lets go of the CLI it kept open', async () => {
        const { POST } = await import('@/app/api/voice/call/end/route')
        const res = await callRoute(POST, mobileApi.endCall, { body: { agentId: 'agent-scout', callId: 'call-1' } })
        expect(await expectContract(mobileApi.endCall, res)).toEqual({ closed: true })
        expect(sessions.endCall).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'eng-scout', 'call-1')
    })
})
