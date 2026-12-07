import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { InsertSkillProposal } from './skill-proposals.js'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-proposal-repo-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it } = await import('vitest')
const { insertSkillProposal, transitionSkillProposal, getSkillProposal, openSkillProposalForSession } = await import('./skill-proposals.js')

const id = 'repo-agent'

let seq = 0
async function proposal() {
    seq += 1
    return insertSkillProposal(id, {
        sessionId: `session-${seq}`,
        runId: null,
        toolCallId: `call-${seq}`,
        mode: 'create',
        slug: null,
        title: 'Publishing checklist',
        summary: 'Always end a post with a CTA',
        instruction: 'Every post ends with a call to action.',
        fingerprint: `fp-${seq}`,
    } as InsertSkillProposal)
}

describe('transitionSkillProposal', () => {
    it('lets exactly one of two concurrent clicks through', async () => {
        const row = await proposal()
        const [first, second] = await Promise.all([
            transitionSkillProposal(id, row.id, ['proposed'], 'accepted'),
            transitionSkillProposal(id, row.id, ['proposed'], 'accepted'),
        ])
        expect([first, second].filter(Boolean)).toHaveLength(1)
        expect((await getSkillProposal(id, row.id))?.status).toBe('accepted')
    })

    it('refuses a transition from a status that already moved on', async () => {
        const row = await proposal()
        await transitionSkillProposal(id, row.id, ['proposed'], 'dismissed')
        expect(await transitionSkillProposal(id, row.id, ['proposed'], 'accepted')).toBe(false)
    })

    it('takes a decided proposal out of the way of the next one', async () => {
        const row = await proposal()
        expect((await openSkillProposalForSession(id, row.sessionId))?.id).toBe(row.id)
        await transitionSkillProposal(id, row.id, ['proposed'], 'dismissed')
        expect(await openSkillProposalForSession(id, row.sessionId)).toBeUndefined()
    })
})
