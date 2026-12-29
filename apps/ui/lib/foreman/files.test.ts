import { describe, expect, it } from 'vitest'

import { assertForemanSessionId, chiefOfStaffFolderUrl } from './files'

describe('chiefOfStaffFolderUrl', () => {
    it("points a conversation's attachment at the Chief of Staff's folder", () => {
        const folder = chiefOfStaffFolderUrl(new URL('https://app.rerun.build/api/foreman/files/raw?sessionId=fm-general&path=chat-uploads%2Fnote.m4a&workspaceId=7'))
        expect(folder).toBeInstanceOf(URL)
        const params = (folder as URL).searchParams
        expect(Object.fromEntries(params)).toEqual({ path: 'chat-uploads/note.m4a', workspaceId: '7', agentId: 'foreman' })
    })

    it('never lets the query pick another folder', () => {
        const folder = chiefOfStaffFolderUrl(new URL('https://app.rerun.build/api/foreman/files/stream?sessionId=s1&agentId=agent-scout&scope=shared&name=a.txt')) as URL
        expect(folder.searchParams.getAll('agentId')).toEqual(['foreman'])
        expect(folder.searchParams.has('scope')).toBe(false)
    })

    it.each(['', '../s1', 'a/b', 'a'.repeat(129)])('refuses the session id %j', async sessionId => {
        const res = chiefOfStaffFolderUrl(new URL(`https://app.rerun.build/api/foreman/files/raw?path=a.txt&sessionId=${encodeURIComponent(sessionId)}`))
        expect(res).toBeInstanceOf(Response)
        expect((res as Response).status).toBe(400)
        expect(() => assertForemanSessionId(sessionId)).toThrow()
    })
})
