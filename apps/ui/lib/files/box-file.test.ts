import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchRawFile } from '@/lib/engine/client'
import { BoxFileRefusal, findBoxFile } from './box-file'

vi.mock('@/lib/engine/client', () => ({ fetchRawFile: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: 'k' }

async function placesLookedIn(requested: string): Promise<[string, string][]> {
    vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 404 }))
    await findBoxFile(conn, 'xg97', requested).catch(() => null)
    return vi.mocked(fetchRawFile).mock.calls.map(([, base, path]) => [base, path])
}

describe('findBoxFile', () => {
    afterEach(() => vi.mocked(fetchRawFile).mockReset())

    it('looks for a relative path in the coworker files, then in the shared space', async () => {
        expect(await placesLookedIn('verified-kit/kit.pdf')).toEqual([
            ['/agents/xg97/files', 'verified-kit/kit.pdf'],
            ['/shared/files', 'verified-kit/kit.pdf'],
        ])
    })

    it('reads an absolute path of the coworker workspace in its files only', async () => {
        expect(await placesLookedIn('/home/rerun/rerun/agents/xg97/workspace/verified-kit/kit.pdf')).toEqual([['/agents/xg97/files', 'verified-kit/kit.pdf']])
    })

    it('reads an absolute path of the shared space in the shared files only', async () => {
        expect(await placesLookedIn('/home/rerun/rerun/shared/content/media-kit.pdf')).toEqual([['/shared/files', 'content/media-kit.pdf']])
    })

    it('refuses the workspace of another coworker and any other absolute path without asking the box', async () => {
        await expect(findBoxFile(conn, 'xg97', '/home/rerun/rerun/agents/other/workspace/kit.pdf')).rejects.toThrow(new BoxFileRefusal('Give the path of a file in your workspace or in the shared space, not /home/rerun/rerun/agents/other/workspace/kit.pdf.'))
        await expect(findBoxFile(conn, 'xg97', '/etc/passwd')).rejects.toBeInstanceOf(BoxFileRefusal)
        expect(fetchRawFile).not.toHaveBeenCalled()
    })

    it('answers the first place the file is found', async () => {
        vi.mocked(fetchRawFile).mockImplementation(async (_conn, base) => (base === '/shared/files' ? new Response('pdf') : new Response('', { status: 404 })))
        const found = await findBoxFile(conn, 'xg97', 'quotes/q4.pdf')
        expect(found.location).toEqual({ base: '/shared/files', path: 'quotes/q4.pdf' })
        expect(vi.mocked(fetchRawFile).mock.calls.map(([, base]) => base)).toEqual(['/agents/xg97/files', '/shared/files'])
    })

    it('tells the coworker when the path leads nowhere', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 404 }))
        await expect(findBoxFile(conn, 'xg97', 'missing.pdf')).rejects.toThrow(new BoxFileRefusal('No file at missing.pdf in your files or the shared space.'))
        await expect(findBoxFile(conn, 'xg97', '/etc/passwd')).rejects.toBeInstanceOf(BoxFileRefusal)
    })

    it('fails as the box when the box fails', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 500 }))
        await expect(findBoxFile(conn, 'xg97', 'q4.pdf')).rejects.not.toBeInstanceOf(BoxFileRefusal)
    })
})
