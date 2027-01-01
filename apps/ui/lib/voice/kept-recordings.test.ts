// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KeptRecording } from './kept-recordings'
import { fakeRecordingsDb } from '@/test/fake-recordings-db'

const recording = (id: string, change: Partial<KeptRecording> = {}): KeptRecording => ({ id, userId: 'u1', workspaceId: 1, conversation: 's1', createdAt: Number(id), blob: new Blob([id]), format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' }, durationMs: 1200, peaks: [0.5], keepsAudio: true, attachments: [], quote: null, ...change })

let db: ReturnType<typeof fakeRecordingsDb>
const freshPage = async () => {
    vi.resetModules()
    const page = await import('./kept-recordings')
    page.subscribeKeptRecordings(() => {})
    return page
}
const ids = (page: Awaited<ReturnType<typeof freshPage>>) => page.keptRecordings().kept.map(({ id }) => id)

beforeEach(() => {
    vi.stubGlobal('BroadcastChannel', undefined)
    db = fakeRecordingsDb()
})
afterEach(() => vi.unstubAllGlobals())

describe('the recordings kept on this device', () => {
    it('are still there after a reload, oldest first', async () => {
        const page = await freshPage()
        await page.keepRecording(recording('2'))
        await page.keepRecording(recording('1'))
        const reloaded = await freshPage()
        await vi.waitFor(() => expect(ids(reloaded)).toEqual(['1', '2']))
        expect(reloaded.keptRecording('1')?.blob.size).toBe(1)
    })

    it('keep the path and the words that landed at the same moment', async () => {
        const page = await freshPage()
        await page.keepRecording(recording('1'))
        await Promise.all([page.updateKeptRecording('1', { path: 'chat-uploads/a.webm' }), page.updateKeptRecording('1', { transcript: 'hello' })])
        expect(db.rows.get('1')).toMatchObject({ path: 'chat-uploads/a.webm', transcript: 'hello' })
    })

    it('stay gone once dropped, whatever lands afterwards', async () => {
        const page = await freshPage()
        await page.keepRecording(recording('1'))
        const late = page.updateKeptRecording('1', { transcript: 'too late' })
        await page.dropKeptRecordings(({ id }) => id === '1')
        await late
        await page.updateKeptRecording('1', { path: 'later still' })
        expect(db.rows.size).toBe(0)
        expect(ids(page)).toEqual([])
    })

    it('are dropped for one account only', async () => {
        const page = await freshPage()
        await page.keepRecording(recording('1'))
        await page.keepRecording(recording('2', { userId: 'u2' }))
        await page.dropKeptRecordings(({ userId }) => userId === 'u1')
        expect([...db.rows.keys()]).toEqual(['2'])
    })

    it('live as long as the page when the browser refuses to store them', async () => {
        db.open.mockImplementation(() => {
            throw new Error('refused')
        })
        const page = await freshPage()
        await page.keepRecording(recording('1'))
        await page.updateKeptRecording('1', { transcript: 'hello' })
        expect(page.keptRecording('1')?.transcript).toBe('hello')
        await page.dropKeptRecordings(() => true)
        expect(ids(page)).toEqual([])
    })
})
