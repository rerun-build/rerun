import { ApiError } from '@/api/client'

import { uploadChatFile } from './uploads'

const mockUpload = jest.fn()
const mockOpened: string[] = []

jest.mock('expo-file-system', () => ({
    File: class {
        size = 84_000_000
        constructor(uri: string) {
            mockOpened.push(uri)
        }
        upload(...args: unknown[]) {
            return mockUpload(...args)
        }
    },
}))
jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://app.rerun.build' } }))

const caller = { accessToken: 'jwt', workspaceId: 7 }

describe('uploadChatFile', () => {
    beforeEach(() => {
        mockUpload.mockReset()
        mockOpened.length = 0
    })

    it('streams the file from the phone to the coworker’s chat uploads, and returns its path', async () => {
        mockUpload.mockResolvedValue({ status: 201, body: '{"path":"chat-uploads/abc-clip.mp4"}', headers: {} })
        await expect(uploadChatFile(caller, 'agent-1', 'file:///cache/clip.mp4', 'clip.mp4')).resolves.toBe('chat-uploads/abc-clip.mp4')
        expect(mockOpened).toEqual(['file:///cache/clip.mp4'])
        const [url, options] = mockUpload.mock.calls[0]
        const query = new URL(url).searchParams
        expect(url).toMatch(/^https:\/\/app\.rerun\.build\/api\/files\/stream\?/)
        expect([query.get('agentId'), query.get('size'), query.get('dir')]).toEqual(['agent-1', '84000000', 'chat-uploads'])
        expect(query.get('name')).toMatch(/clip\.mp4$/)
        expect(options).toMatchObject({ sessionType: 'foreground', headers: { Authorization: 'Bearer jwt', 'x-workspace-id': '7', 'Content-Type': 'application/octet-stream' } })
    })

    it('says what the hub refused, in its words', async () => {
        mockUpload.mockResolvedValue({ status: 413, body: '{"error":"clip.mp4 is over 100 MB."}', headers: {} })
        const failure = uploadChatFile(caller, 'agent-1', 'file:///cache/clip.mp4', 'clip.mp4')
        await expect(failure).rejects.toBeInstanceOf(ApiError)
        await expect(failure).rejects.toMatchObject({ status: 413, message: 'clip.mp4 is over 100 MB.' })
    })

    it('names the status when a proxy answered without words', async () => {
        mockUpload.mockResolvedValue({ status: 502, body: '<html>Bad gateway</html>', headers: {} })
        await expect(uploadChatFile(caller, 'agent-1', 'file:///cache/clip.mp4', 'clip.mp4')).rejects.toMatchObject({ status: 502 })
    })

    it('lets a dropped connection through, for the composer to say so', async () => {
        const dropped = new Error('The network connection was lost.')
        mockUpload.mockRejectedValue(dropped)
        await expect(uploadChatFile(caller, 'agent-1', 'file:///cache/clip.mp4', 'clip.mp4')).rejects.toBe(dropped)
    })
})
