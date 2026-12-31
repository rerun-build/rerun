import { existsSync, mkdtempSync } from 'node:fs'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The real helper, built by `scripts/build-native.mjs` on a Mac, on a made-up Messages database.
const HELPER = resolve(import.meta.dirname, '../native/mac/build/rerun-apps-helper')

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, chat_identifier TEXT, display_name TEXT, style INTEGER, account_login TEXT);
CREATE TABLE message (ROWID INTEGER PRIMARY KEY, guid TEXT, text TEXT, attributedBody BLOB, date INTEGER, handle_id INTEGER, service TEXT, is_from_me INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, associated_message_type INTEGER DEFAULT 0);
CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY, transfer_name TEXT, mime_type TEXT);
CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
CREATE TABLE message_attachment_join (message_id INTEGER, attachment_id INTEGER);
INSERT INTO handle VALUES (1, '+15550100'), (2, 'lee@example.com'), (3, 'me@example.com');
INSERT INTO chat VALUES (1, '+15550100', '', 45, 'E:me@example.com'), (2, '+15550100', '', 45, 'E:me@example.com'), (3, 'chat777', 'Launch', 43, 'E:me@example.com'), (4, 'chat888', '', 43, 'E:me@example.com'), (5, 'me@example.com', NULL, 45, 'E:me@example.com');
INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (3, 1), (3, 2), (4, 1), (4, 2), (5, 3);
`

let child: ChildProcessWithoutNullStreams
let db: DatabaseSync
let events: string[]
let answers: Map<number, Record<string, unknown>>
let nextId = 1

async function ask(cmd: string, fields: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = nextId++
    child.stdin.write(`${JSON.stringify({ ...fields, id, cmd })}\n`)
    await vi.waitFor(() => expect(answers.has(id)).toBe(true), { timeout: 10_000 })
    return answers.get(id)!
}

const nanoseconds = (iso: string) => BigInt(Date.parse(iso) - Date.parse('2001-01-01T00:00:00Z')) * 1_000_000n

function receive(row: number, chat: number | null, handle: number, text: string | null, over: { service?: string; fromMe?: number; item?: number; associated?: number; body?: Uint8Array } = {}): void {
    db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(row, `guid-${row}`, text, over.body ?? null, nanoseconds(`2026-12-31T12:00:${String(row % 60).padStart(2, '0')}Z`), handle, over.service ?? 'iMessage', over.fromMe ?? 0, over.item ?? 0, over.associated ?? 0)
    if (chat !== null) db.prepare('INSERT INTO chat_message_join VALUES (?, ?)').run(chat, row)
}

describe.skipIf(process.platform !== 'darwin' || !existsSync(HELPER))('the apps helper on the Messages database', () => {
    beforeEach(() => {
        const path = join(mkdtempSync(join(tmpdir(), 'rerun-messages-')), 'chat.db')
        db = new DatabaseSync(path)
        db.exec(SCHEMA)
        events = []
        answers = new Map()
        child = spawn(HELPER, [String(process.pid), path], { stdio: ['pipe', 'pipe', 'pipe'] })
        createInterface({ input: child.stdout }).on('line', line => {
            const message = JSON.parse(line) as { id?: number; event?: string }
            if (message.event) events.push(message.event)
            else if (message.id) answers.set(message.id, message)
        })
    })
    afterEach(() => {
        child.kill()
        db.close()
    })

    it('lists each conversation once, a group by its name or its members', async () => {
        receive(1, 1, 1, 'Hi')
        receive(2, 2, 1, 'By text', { service: 'SMS' })
        receive(3, 3, 2, 'Ship it')
        receive(4, 4, 2, 'Lunch?')
        expect((await ask('messages.chats')).chats).toEqual([
            { id: 'chat888', name: '+15550100, lee@example.com', group: true },
            { id: 'chat777', name: 'Launch', group: true },
            { id: '+15550100', name: '+15550100', group: false },
        ])
    })

    it('reads what arrived after a row, and nothing else', async () => {
        receive(1, 1, 1, 'Before')
        expect(await ask('messages.since')).toMatchObject({ last: 1, items: [] })
        const long = 'x'.repeat(300)
        receive(2, 1, 1, 'Hello')
        receive(3, 1, 0, 'My own answer', { fromMe: 1 })
        receive(4, 1, 1, 'Loved “Hello”', { associated: 2000 })
        receive(5, 3, 1, null, { item: 2 })
        receive(6, 3, 2, null, { body: Buffer.concat([Buffer.from('streamtyped NSString'), Buffer.from([1, 2, 3, 4, 5, 0x81, 300 & 0xff, 300 >> 8]), Buffer.from(long)]) })
        receive(7, 1, 1, '\u{FFFC}')
        db.exec("INSERT INTO attachment VALUES (1, 'photo.heic', 'image/heic'); INSERT INTO message_attachment_join VALUES (7, 1)")
        receive(8, 5, 3, 'Note to self')
        receive(9, null, 1, 'Not filed yet')
        const answer = await ask('messages.since', { after: 1 })
        expect(answer.last).toBe(9)
        expect(answer.items).toEqual([
            expect.objectContaining({ row: 2, id: 'guid-2', text: 'Hello', at: '2026-12-31T12:00:02Z', handle: '+15550100', chat: '+15550100', group: false, own: false, service: 'iMessage', attachments: [] }),
            expect.objectContaining({ row: 6, text: long, chat: 'chat777', chatName: 'Launch', group: true, handle: 'lee@example.com' }),
            expect.objectContaining({ row: 7, text: '', attachments: ['photo.heic'] }),
            expect.objectContaining({ row: 8, own: true }),
            expect.objectContaining({ row: 9, chat: '' }),
        ])
    })

    it('says when the database changes while it is watched, and reading it says nothing', async () => {
        await ask('messages.since')
        await new Promise(done => setTimeout(done, 1500))
        const quiet = events.filter(event => event === 'messages.changed').length
        await ask('messages.since', { after: 0 })
        await new Promise(done => setTimeout(done, 1500))
        expect(events.filter(event => event === 'messages.changed')).toHaveLength(quiet)
        receive(1, 1, 1, 'Hi')
        await vi.waitFor(() => expect(events.filter(event => event === 'messages.changed').length).toBeGreaterThan(quiet), { timeout: 5_000 })
        await ask('messages.unwatch')
    }, 15_000)
})
