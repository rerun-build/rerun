import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-message-append-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { appendMessage, listMessages } = await import('./messages.js')
const { getSystemDb } = await import('../systemDb.js')

async function indexed(agent: string): Promise<{ content: string; messageId: string }[]> {
    const { client } = await getSystemDb(agent)
    const rows = await client.execute('SELECT content, message_id FROM messages_fts')
    return rows.rows.map(row => ({ content: String(row.content), messageId: String(row.message_id) }))
}

describe('appendMessage', () => {
    it('stores the message and indexes what it says', async () => {
        const row = await appendMessage('appendagent', 's1', { role: 'assistant', content: 'found 20 agencies' })

        expect((await listMessages('appendagent', 's1')).map(message => message.id)).toEqual([row.id])
        expect(await indexed('appendagent')).toEqual([{ content: 'found 20 agencies', messageId: row.id }])
    })

    it('indexes nothing for a message that says nothing', async () => {
        const row = await appendMessage('silentagent', 's1', { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: {} }] })

        expect((await listMessages('silentagent', 's1')).map(message => message.id)).toEqual([row.id])
        expect(await indexed('silentagent')).toEqual([])
    })

    // The two writes land together or not at all: a failed call leaves no row the search cannot find.
    it('stores nothing when the index cannot be written', async () => {
        const { client } = await getSystemDb('brokenagent')
        await client.execute('DROP TABLE messages_fts')

        await expect(appendMessage('brokenagent', 's1', { role: 'assistant', content: 'lost answer' })).rejects.toThrow()
        expect(await listMessages('brokenagent', 's1')).toEqual([])
    })
})
