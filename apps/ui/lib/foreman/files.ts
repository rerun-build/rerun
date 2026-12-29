import { FOREMAN_AGENT_ID } from '@rerun/contracts'

// Every client names a foreman conversation with a UUID.
const FOREMAN_SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/

// The Chief of Staff's own file routes, which app builds already installed still call with the
// conversation a file was sent in. The conversation no longer decides where the file lives: it is
// in the Chief of Staff's folder on the workspace's machine, the one `agentId=foreman` names.
export function chiefOfStaffFolderUrl(url: URL): URL | Response {
    const sessionId = url.searchParams.get('sessionId') ?? ''
    if (!FOREMAN_SESSION_ID.test(sessionId)) return Response.json({ error: 'Invalid session id' }, { status: 400 })
    const folder = new URL(url)
    folder.searchParams.delete('sessionId')
    folder.searchParams.delete('scope')
    folder.searchParams.set('agentId', FOREMAN_AGENT_ID)
    return folder
}

export function assertForemanSessionId(sessionId: string): void {
    if (!FOREMAN_SESSION_ID.test(sessionId)) throw new Error('Invalid foreman session id')
}
