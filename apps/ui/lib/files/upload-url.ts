import { withTabWorkspace } from '@/lib/workspace/tab-workspace'

// Where a picked file is sent, through the engine proxy: a coworker's folder (the Chief of Staff's
// included, addressed as the agent it is on the machine) or the shared one.
export type UploadTarget = { kind: 'agent'; agentId: string } | { kind: 'shared' }

// Shared by the attachment uploader and the voice recorder, which used to each spell the query out.
export function uploadUrl(target: UploadTarget, dir: string, name: string, size: number): string {
    const query = new URLSearchParams({ name, size: String(size) })
    if (dir) query.set('dir', dir)
    if (target.kind === 'agent') query.set('agentId', target.agentId)
    else query.set('scope', 'shared')
    return withTabWorkspace(`/api/files/stream?${query}`)
}
