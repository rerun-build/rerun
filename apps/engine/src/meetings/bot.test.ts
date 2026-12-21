import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-meet-bot-'))
process.env.RERUN_MEET_PATH = fileURLToPath(new URL('./fixtures/fake-meet-bot.mjs', import.meta.url))

const { describe, expect, it, vi } = await import('vitest')
vi.doMock('../tools/virtual-display.js', () => ({ holdDisplay: async () => ({ display: null, startedByEngine: false, release: () => {} }), displayEnv: () => ({}) }))
const { meetBotsRunning, startMeetBot } = await import('./bot.js')
import type { MeetBotEvent } from './events.js'

describe('the bot of a call', () => {
    it('tells what happens in the call, writes in its chat, and leaves when asked', async () => {
        const events: MeetBotEvent[] = []
        const exited = new Promise<void>(done => {
            void startMeetBot({ botId: 'b1', meetingId: 'm1', agentId: 'ava', url: 'https://meet.google.com/abc-defg-hij', name: 'Ava Martin', onEvent: event => events.push(event), onExit: () => done() }).then(async bot => {
                expect(meetBotsRunning()).toBe(1)
                await vi.waitFor(() => expect(events.some(event => event.type === 'chat')).toBe(true))
                bot.send({ action: 'chat_send', text: 'Hello' })
                await vi.waitFor(() => expect(events.some(event => event.type === 'chat_sent')).toBe(true))
                bot.leave()
            })
        })
        await exited
        expect(events.map(event => (event.type === 'state' ? event.status : event.type))).toEqual(['joining', 'awaiting_admission', 'active', 'transcript', 'chat', 'chat_sent', 'completed'])
        expect(events.find(event => event.type === 'transcript')).toMatchObject({ speaker: 'Sam', text: 'Ava, where is the Q4 sheet?', completed: true })
        expect(meetBotsRunning()).toBe(0)
    })
})
