import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ARCHIVE_LIMITS, agentArchivePlanSchema } from '@rerun/contracts'
import { fetchAgentArchive, planAgentArchive } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { captureAgentArchive } from './capture-archive'

vi.mock('@/lib/engine/client', () => ({ planAgentArchive: vi.fn(), fetchAgentArchive: vi.fn(async () => new Response(new Uint8Array([1, 2]))) }))

const MB = 1024 * 1024
const conn: EngineConnection = { baseUrl: 'http://engine', apiKey: null }

function planned(files: { path: string; bytes: number }[]) {
    const totalBytes = files.reduce((total, file) => total + file.bytes, 0)
    vi.mocked(planAgentArchive).mockResolvedValueOnce(agentArchivePlanSchema.parse({ agentId: 'e1', name: 'builder', displayName: 'Site Builder', provider: 'anthropic', model: 'claude', files, totalBytes }))
}

const files = (count: number, bytes: number) => Array.from({ length: count }, (_, i) => ({ path: `workspace/part-${i}.bin`, bytes }))

describe('captureAgentArchive', () => {
    beforeEach(() => vi.clearAllMocks())

    it('names the coworker, its weight and the limit before packing anything', async () => {
        planned(files(20, 17.75 * MB))

        await expect(captureAgentArchive(conn, 'e1', [])).rejects.toMatchObject({
            code: 'coworkerTooHeavy',
            params: { name: 'Site Builder', size: 355, max: 150 },
            message: 'Site Builder weighs 355 MB, over the 150 MB limit. Leave its files out, or remove the heaviest ones.',
        })
        expect(fetchAgentArchive).not.toHaveBeenCalled()
    })

    it('names the one file that is too heavy', async () => {
        planned([...files(1, MB), { path: 'workspace/demo.mov', bytes: 30 * MB }])

        await expect(captureAgentArchive(conn, 'e1', [])).rejects.toMatchObject({ code: 'coworkerFileTooHeavy', params: { file: 'workspace/demo.mov', name: 'Site Builder', max: 25 } })
        expect(fetchAgentArchive).not.toHaveBeenCalled()
    })

    it('says to leave the database out when it is what weighs too much', async () => {
        planned([{ path: 'data/agent.db', bytes: 30 * MB }])

        await expect(captureAgentArchive(conn, 'e1', [])).rejects.toMatchObject({
            code: 'coworkerDatabaseTooHeavy',
            params: { name: 'Site Builder', max: 25 },
            message: 'The database of Site Builder is over the 25 MB limit for one file. Leave the database out.',
        })
        expect(fetchAgentArchive).not.toHaveBeenCalled()
    })

    it('packs a coworker that weighs the limit exactly', async () => {
        planned(files(6, ARCHIVE_LIMITS.maxFileBytes))

        await expect(captureAgentArchive(conn, 'e1', ['workspace/left.md'])).resolves.toMatchObject({ bytes: new Uint8Array([1, 2]) })
        expect(fetchAgentArchive).toHaveBeenCalledWith(conn, 'e1', ['workspace/left.md'])
    })
})
