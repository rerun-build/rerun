import { cachedFile } from './files'

const mockCreateDownloadTask = jest.fn()
const mockDownloadFileAsync = jest.fn()

jest.mock('expo-file-system', () => {
    class MockDirectory {
        uri: string
        constructor(...parts: (string | { uri: string })[]) {
            this.uri = parts.map(part => (typeof part === 'string' ? part : part.uri)).join('/')
        }
        create() {}
    }
    class MockFile {
        uri: string
        constructor(folder: { uri: string }, name: string) {
            this.uri = `${folder.uri}/${name}`
        }
        static createDownloadTask = (...args: unknown[]) => mockCreateDownloadTask(...args)
        static downloadFileAsync = (...args: unknown[]) => mockDownloadFileAsync(...args)
    }
    return { Directory: MockDirectory, File: MockFile, Paths: { cache: { uri: 'file:///cache' } } }
})
jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://app.rerun.build' } }))

const caller = { accessToken: 'jwt', workspaceId: 7 }
const hubUrl = 'https://app.rerun.build/api/files/raw?agentId=agent-1&path=clip.mp4'

function taskResolving(file: { uri: string } | null) {
    return { downloadAsync: jest.fn().mockResolvedValue(file) }
}

describe('cachedFile', () => {
    beforeEach(() => {
        mockCreateDownloadTask.mockReset()
        mockDownloadFileAsync.mockReset()
    })

    // File.downloadFileAsync runs on Android through an OkHttpClient left at its 10 s read timeout: a file
    // slow to start, or a network that stalls for 10 s, failed there while iOS waited 60 s.
    it('downloads through a foreground task, which waits as long on Android as on iOS', async () => {
        mockCreateDownloadTask.mockImplementation((_url: string, destination: { uri: string }) => taskResolving({ uri: destination.uri }))
        const uri = await cachedFile(caller, hubUrl, 'clip.mp4')
        expect(uri).toMatch(/^file:\/\/\/cache\/files\/\d+-\d+\/clip\.mp4$/)
        expect(mockDownloadFileAsync).not.toHaveBeenCalled()
        const [url, , options] = mockCreateDownloadTask.mock.calls[0]
        expect(url).toBe(hubUrl)
        expect(options).toMatchObject({ sessionType: 'foreground', headers: { Authorization: 'Bearer jwt', 'x-workspace-id': '7' } })
    })

    it('never sends the person’s token to a web address', async () => {
        mockCreateDownloadTask.mockImplementation((_url: string, destination: { uri: string }) => taskResolving({ uri: destination.uri }))
        await cachedFile(caller, 'https://example.com/clip.mp4', 'clip.mp4')
        expect(mockCreateDownloadTask.mock.calls[0][2].headers).toBeUndefined()
    })

    it('fails when the task ends without a file', async () => {
        mockCreateDownloadTask.mockReturnValue(taskResolving(null))
        await expect(cachedFile(caller, hubUrl, 'clip.mp4')).rejects.toThrow('Download of clip.mp4 ended without a file')
        expect(mockCreateDownloadTask).toHaveBeenCalledTimes(1)
    })
})
