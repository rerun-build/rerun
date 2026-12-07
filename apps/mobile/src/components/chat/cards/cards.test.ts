import { fileHeadersFor, isHubFileUrl, mediaUrl, rawFileUrl } from '@/api/files'

import { sizeParts } from './cards'

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }))
jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))

describe('files', () => {
    it('streams a file through the hub, from the coworker or the shared folder', () => {
        expect(rawFileUrl({ agentId: 'a1', path: 'out/report 1.pdf' })).toBe('https://hub.test/api/files/raw?agentId=a1&path=out%2Freport%201.pdf')
        expect(rawFileUrl({ agentId: 'a1', path: 'logo.png', scope: 'shared' })).toBe('https://hub.test/api/files/raw?scope=shared&path=logo.png')
    })

    it('loads a card image from the web as is, from the Box through the hub, and never from a made-up scheme', () => {
        expect(mediaUrl('https://cdn.test/a.png', 'a1')).toBe('https://cdn.test/a.png')
        expect(mediaUrl('photos/a.png', 'a1')).toBe('https://hub.test/api/files/raw?agentId=a1&path=photos%2Fa.png')
        expect(mediaUrl('data:image/png;base64,xx', 'a1')).toBeNull()
    })

    it('hands the token to the hub alone, never to an address that merely looks like ours', () => {
        const caller = { accessToken: 'jwt', workspaceId: 7 }
        expect(isHubFileUrl('https://hub.test/api/files/raw?agentId=a1&path=a.png')).toBe(true)
        expect(isHubFileUrl('https://hub.test/api/foreman/files/raw?sessionId=s1&path=a.png')).toBe(true)
        expect(fileHeadersFor(caller, 'https://hub.test/api/files/raw?agentId=a1&path=a.png')).toMatchObject({ Authorization: 'Bearer jwt', 'x-workspace-id': '7' })
        expect(fileHeadersFor(caller, 'https://evil.example/api/files/raw?p=1')).toBeUndefined()
        expect(fileHeadersFor(caller, 'https://hub.test.evil.example/api/files/raw?p=1')).toBeUndefined()
        expect(fileHeadersFor(caller, 'https://evil.example/x?u=https://hub.test/api/files/raw?p=1')).toBeUndefined()
        expect(fileHeadersFor(caller, 'https://hub.test/api/files/rawer?p=1')).toBeUndefined()
        expect(fileHeadersFor(caller, 'https://cdn.test/a.png')).toBeUndefined()
    })

    it('says a size the way a person reads it', () => {
        expect(sizeParts(900)).toEqual({ unit: 'b', value: 900, fractionDigits: 0 })
        expect(sizeParts(2048)).toEqual({ unit: 'kb', value: 2, fractionDigits: 0 })
        expect(sizeParts(3 * 1024 * 1024)).toEqual({ unit: 'mb', value: 3, fractionDigits: 1 })
    })
})
