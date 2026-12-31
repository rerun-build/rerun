import type { ReceivedMessage } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageWatcher } from '../src/main/remote-computer/message-watch'

const NOW = Date.parse('2026-12-31T12:00:00Z')
const ANY = { imessage: true, chats: [] }

type Row = { row: number; id: string; text: string; at: string; handle: string; service: string; chat: string; chatName: string; group: boolean; own: boolean; attachments: string[] }

const row = (number: number, over: Partial<Row> = {}): Row => ({ row: number, id: `guid-${number}`, text: `Message ${number}`, at: new Date(NOW).toISOString().replace('.000', ''), handle: '+15550100', service: 'iMessage', chat: '+15550100', chatName: 'Sam', group: false, own: false, attachments: [], ...over })

let rows: Row[] = []
let cursors: Record<string, number> = {}
let sent: { computerId: string; message: ReceivedMessage }[] = []
let commands: string[] = []
let listed: { id: string; name: string; group: boolean }[] = []

function watcher() {
    return new MessageWatcher({
        request: async (cmd, fields = {}) => {
            commands.push(cmd)
            if (cmd === 'messages.chats') return { chats: listed }
            if (cmd !== 'messages.since') return {}
            const last = Math.max(0, ...rows.map(item => item.row))
            return { last, items: fields.after === undefined ? [] : rows.filter(item => item.row > (fields.after as number)) }
        },
        cursors: () => cursors,
        saveCursors: next => (cursors = next),
        namesAllowed: () => false,
        send: (computerId, message) => void sent.push({ computerId, message }),
    })
}

const settle = () => vi.advanceTimersByTimeAsync(0)
const ids = () => sent.map(item => item.message.id)

beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    rows = [row(1), row(2)]
    cursors = {}
    sent = []
    commands = []
})
afterEach(() => vi.useRealTimers())

describe('the conversations of this Mac', () => {
    it('are all listed, a group named after a long list of members too', async () => {
        const members = Array.from({ length: 30 }, (_, index) => `+1555010${String(index).padStart(4, '0')}`).join(', ')
        listed = [{ id: 'chat888', name: members, group: true }, { id: '+15550100', name: 'Sam', group: false }]
        expect(await watcher().chats()).toEqual({ chats: [{ ...listed[0], name: members.slice(0, 300) }, listed[1]] })
    })
})

describe('the messages this Mac receives', () => {
    it('starts from now: nothing that was there before is told', async () => {
        const messages = watcher()
        expect(messages.watch('c1', ANY)).toEqual({ watching: true })
        await settle()
        expect(ids()).toEqual([])
        expect(cursors).toEqual({ c1: 2 })
        rows.push(row(3, { attachments: ['photo.heic'] }))
        messages.changed()
        await settle()
        expect(sent).toEqual([{ computerId: 'c1', message: { id: 'guid-3', chat: { id: '+15550100', name: 'Sam', group: false }, from: { handle: '+15550100' }, service: 'iMessage', text: 'Message 3', attachments: ['photo.heic'], at: '2026-12-31T12:00:00Z' } }])
        messages.stop()
    })

    it('tells one message at a time, and the next once the engine heard the first', async () => {
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        rows.push(row(3), row(4))
        messages.changed()
        await settle()
        messages.changed()
        await settle()
        expect(ids()).toEqual(['guid-3'])
        expect(cursors.c1).toBe(2)
        messages.acknowledged('c1', 'guid-3')
        await settle()
        expect(ids()).toEqual(['guid-3', 'guid-4'])
        expect(cursors.c1).toBe(3)
        messages.stop()
    })

    it('tells a message again until it is acknowledged, and after a restart of the app', async () => {
        const before = watcher()
        before.watch('c1', ANY)
        await settle()
        rows.push(row(3))
        before.changed()
        await settle()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(ids()).toEqual(['guid-3', 'guid-3'])
        before.stop()
        const after = watcher()
        after.watch('c1', ANY)
        await settle()
        expect(ids()).toEqual(['guid-3', 'guid-3', 'guid-3'])
        after.acknowledged('c1', 'guid-3')
        await settle()
        expect(cursors.c1).toBe(3)
        after.stop()
    })

    it('takes any iMessage but a text message only from a conversation that was chosen', async () => {
        const messages = watcher()
        messages.watch('c1', { imessage: true, chats: ['+15550200'] })
        messages.watch('c2', { imessage: false, chats: ['+15550200'] })
        await settle()
        rows.push(row(3, { service: 'SMS', chat: 'BANK' }), row(4, { service: 'RCS', chat: '+15550200' }), row(5))
        messages.changed()
        await settle()
        expect(sent.map(item => [item.computerId, item.message.id])).toEqual([
            ['c1', 'guid-4'],
            ['c2', 'guid-4'],
        ])
        messages.acknowledged('c1', 'guid-4')
        messages.acknowledged('c2', 'guid-4')
        await settle()
        expect(sent.map(item => [item.computerId, item.message.id]).slice(2)).toEqual([['c1', 'guid-5']])
        expect(cursors.c2).toBe(5)
        messages.stop()
    })

    it('leaves out a message older than a day and one with nothing in it', async () => {
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        rows.push(row(3, { at: '2026-12-30T11:00:00Z' }), row(4, { text: '' }), row(5, { text: '', attachments: ['voice.caf'] }))
        messages.changed()
        await settle()
        expect(ids()).toEqual(['guid-5'])
        messages.stop()
    })

    it('leaves out the copy of a text Rerun sent to the owner, not what the owner writes from another device', async () => {
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        messages.rememberSent('Done: 3 invoices filed ')
        rows.push(row(3, { own: true, text: 'Done: 3 invoices filed' }), row(4, { text: 'Done: 3 invoices filed' }), row(5, { own: true, text: 'And the fourth?' }))
        messages.changed()
        await settle()
        expect(ids()).toEqual(['guid-4'])
        messages.acknowledged('c1', 'guid-4')
        await settle()
        expect(ids()).toEqual(['guid-4', 'guid-5'])
        messages.stop()
    })

    it('waits for the conversation of a message that was just written', async () => {
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        rows.push(row(3, { chat: '' }))
        messages.changed()
        await settle()
        expect(ids()).toEqual([])
        rows = [row(1), row(2), row(3)]
        await vi.advanceTimersByTimeAsync(2_000)
        expect(ids()).toEqual(['guid-3'])
        messages.stop()
    })

    it('forgets its place when paused or watched by nothing any more, so nothing is caught up', async () => {
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        messages.forgetAll()
        expect(cursors).toEqual({})
        expect(commands.at(-1)).toBe('messages.unwatch')
        rows.push(row(3))
        messages.watch('c1', ANY)
        await settle()
        expect(ids()).toEqual([])
        expect(cursors).toEqual({ c1: 3 })
        expect(messages.watch('c1', { imessage: false, chats: [] })).toEqual({ watching: false })
        expect(cursors).toEqual({})
    })

    it('starts over when the database was replaced, and reads it every minute whatever macOS says', async () => {
        cursors = { c1: 900 }
        const messages = watcher()
        messages.watch('c1', ANY)
        await settle()
        expect(cursors).toEqual({ c1: 2 })
        rows.push(row(3))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(ids()).toContain('guid-3')
        messages.stop()
    })
})
