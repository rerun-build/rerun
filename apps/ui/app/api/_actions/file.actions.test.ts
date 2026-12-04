import { resolveRunTarget } from '@/app/api/_services/chat.service'
import * as engine from '@/lib/engine/client'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listFilesAction, readFileAction } from './file.actions'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: vi.fn(), resolveAgentTarget: vi.fn(async () => ({ engineAgentId: 'engine-agent', conn: { baseUrl: 'https://engine.test', apiKey: null } })) }))
vi.mock('@/lib/engine/client', () => ({ readFileText: vi.fn(), listFiles: vi.fn(async () => []) }))
vi.mock('@/lib/workspace/features.server', () => ({ requireFeatureContext: vi.fn(async () => {}) }))

describe('readFileAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveRunTarget).mockResolvedValue({
            engineAgentId: 'engine-agent',
            conn: { baseUrl: 'https://engine.test', apiKey: null },
        })
    })

    it('returns the file content', async () => {
        vi.mocked(engine.readFileText).mockResolvedValue({ path: 'notes.txt', content: 'real workspace file' })

        const result = await readFileAction('agent', 'notes.txt')

        expect(result).toEqual({ content: 'real workspace file', truncated: false })
        expect(engine.readFileText).toHaveBeenCalledWith(
            { baseUrl: 'https://engine.test', apiKey: null },
            '/agents/engine-agent/files',
            'notes.txt',
        )
    })

    it('keeps the existing truncation signal for large text files', async () => {
        vi.mocked(engine.readFileText).mockResolvedValue({ path: 'large.txt', content: 'x'.repeat(100_000) })

        await expect(readFileAction('agent', 'large.txt')).resolves.toMatchObject({ truncated: true })
    })
})

describe('what an organization closes with the computer', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveRunTarget).mockResolvedValue({ engineAgentId: 'engine-agent', conn: { baseUrl: 'https://engine.test', apiKey: null } })
        vi.mocked(engine.readFileText).mockResolvedValue({ path: 'report.md', content: '# Report' })
    })

    it('still opens a file a coworker handed over in a conversation', async () => {
        await readFileAction('agent', 'report.md')

        expect(requireFeatureContext).not.toHaveBeenCalled()
    })

    it('keeps the folder itself behind it', async () => {
        await listFilesAction('agent')

        expect(requireFeatureContext).toHaveBeenCalledWith('computer')
    })
})
