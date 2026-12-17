import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-approver-'))

const { beforeAll, describe, expect, it } = await import('vitest')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { createSession } = await import('../../db/repos/sessions.js')
const { appendMessage } = await import('../../db/repos/messages.js')
const { claimSession, releaseSession } = await import('../../runtime/run-control.js')
const { mkdir } = await import('node:fs/promises')
const { agentDir } = await import('../../config/paths.js')

const can = { id: 'user-can', name: 'Can Demir' }
const eylul = { id: 'user-eylul', name: 'Eylül' }

async function agentWith(id: string, approver: typeof can | null) {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: id, approver }))
}

// A conversation stopped on an approval card, held by a run so that a message the guard lets through
// meets the 409 of the run in flight instead of starting a real run.
async function waitingOnCard(agentId: string, approverId: string | undefined) {
    const session = await createSession(agentId, 'migration')
    await appendMessage(agentId, session.id, { role: 'user', content: 'Run the migration' }, eylul)
    const input = { approvals: [{ action: 'Run the migration on the production database' }], ...(approverId ? { approverId } : {}) }
    await appendMessage(agentId, session.id, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'request_approval', input }] } as never)
    claimSession(session.id, `held-${session.id}`)
    return session.id
}

function send(agentId: string, sessionId: string, author: { id: string; name: string }) {
    return createServer().request(`/agents/${agentId}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, message: 'Here are my approval decisions: 1. **APPROVED**', author }),
    })
}

describe('an approval card addressed to one member', () => {
    beforeAll(async () => {
        await agentWith('addressed', can)
        await agentWith('open', null)
    })

    it('refuses the answer of anyone else, naming the approver', async () => {
        const sessionId = await waitingOnCard('addressed', can.id)
        const res = await send('addressed', sessionId, eylul)
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ code: 'approver_only', approver: can })
        releaseSession(`held-${sessionId}`)
    })

    it('lets the approver answer', async () => {
        const sessionId = await waitingOnCard('addressed', can.id)
        expect((await send('addressed', sessionId, can)).status).toBe(409)
        releaseSession(`held-${sessionId}`)
    })

    it('leaves a card without an approver to whoever is in the chat', async () => {
        const sessionId = await waitingOnCard('addressed', undefined)
        expect((await send('addressed', sessionId, eylul)).status).toBe(409)
        releaseSession(`held-${sessionId}`)
    })

    it('frees the cards of an approver the coworker no longer has', async () => {
        const sessionId = await waitingOnCard('open', can.id)
        expect((await send('open', sessionId, eylul)).status).toBe(409)
        releaseSession(`held-${sessionId}`)
    })

    it('lets a message through once the card was answered', async () => {
        const sessionId = await waitingOnCard('addressed', can.id)
        await appendMessage('addressed', sessionId, { role: 'user', content: 'Approved' }, can)
        expect((await send('addressed', sessionId, eylul)).status).toBe(409)
        releaseSession(`held-${sessionId}`)
    })
})
