import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// The paid data rules go to a coworker the hub offers it to; these tests read a workspace that has it.
const paidData = vi.hoisted(() => ({ offered: true }))
vi.mock('../paid-data/price.js', async importOriginal => ({ ...(await importOriginal<typeof import('../paid-data/price.js')>()), paidDataOffered: async () => paidData.offered }))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-system-prompt-paid-data-'))

const { describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('@rerun/contracts')
const { agentWith, buildSystemPrompt, promptAgent: agent } = await import('./__fixtures__/prompt-agent.js')

describe('paid data section', () => {
    const paidDataSection = async () => {
        const prompt = await buildSystemPrompt(agentWith({ paidData: true }), { source: 'chat' })
        return prompt.slice(prompt.indexOf('<paid_data>'), prompt.indexOf('</paid_data>'))
    }

    // 6,000 characters every call pays: never for a coworker that has no paid_data tool to read them for.
    it('is left out when the hub offers no paid data', async () => {
        paidData.offered = false
        try {
            const prompt = await buildSystemPrompt(agentWith({ paidData: true, askUser: true, requestApproval: true }), { source: 'chat' })
            expect(prompt).not.toContain('<paid_data>')
            expect(prompt).toContain('request_approval')
            expect(prompt).not.toContain('request_spend')
        } finally {
            paidData.offered = true
        }
    })

    it('points the coworker at the catalog tool instead of an index in the description', async () => {
        const section = await paidDataSection()
        expect(section).toContain('paid_data_catalog reads that catalog for free')
        expect(section).not.toContain('indexed in its description')
    })

    it('asks with a priced spend card before the first paid call of a task, and offers a declined spend only once', async () => {
        const section = await paidDataSection()
        expect(section).toContain('call request_spend once for the batch')
        expect(section).toContain('your turn ends on that card')
        expect(section).toContain('call request_spend again for what is left, with soFar')
        expect(section).toContain('do not propose the same spend again in that conversation unless they ask')
        expect(section).not.toContain('without asking first')
    })

    it('asks the same way when nobody typed the run, a routine or a webhook: the card waits in the inbox', async () => {
        for (const trigger of [
            { source: 'schedule', slug: 'weekly', name: 'Weekly' },
            { source: 'trigger', slug: 'hook', name: 'Hook' },
        ] as const) {
            const prompt = await buildSystemPrompt(agentWith({ paidData: true, askUser: true }), trigger)
            expect(prompt).toContain('call request_spend once for the batch')
        }
    })

    it('buys without asking once the user allowed it, and says what the spend got and cost', async () => {
        const allowed = { ...agent, config: agentConfigSchema.parse({ name: 'Prompt test agent', provider: 'rerun', paidDataAlwaysAllow: true, tools: { paidData: true } }) }
        const prompt = await buildSystemPrompt(allowed, { source: 'chat' })
        expect(prompt).toContain('The user allowed you to use it without asking first, so call it directly')
        expect(prompt).not.toContain('request_spend')
    })

    it('names the settings that unlock paid data where nobody can approve a spend', async () => {
        const prompt = await buildSystemPrompt(agentWith({ paidData: true, requestApproval: false }), { source: 'chat' })
        expect(prompt).toContain('switch on Request approval for you, or to switch on Spend without asking')
        expect(prompt).not.toContain('request_spend')
    })

    it('sizes a spend to the plan unless the user asked for a volume, and keeps the data off the screen', async () => {
        const section = await paidDataSection()
        expect(section).toContain('when the user asks for a volume (1,000 leads), plan that volume')
        expect(section).toContain('never gather this data by hand on your computer')
    })

    it('routes people, contact, company, social and SEO data to paid_data from the first step, not after a round of web searches', async () => {
        const section = await paidDataSection()
        expect(section).toContain('Pick the tool by the shape of what you need')
        expect(section).toContain('paid_data is the tool from the first step')
        expect(section).not.toContain('prefer web_search and web_fetch, which are free')
    })

    it('reads with a connected app on the user account before buying the same data, and buys it only past what the app reads or its daily limit', async () => {
        const section = await paidDataSection()
        expect(section).toContain('posts or metrics that no connected app reads, paid_data is the tool from the first step')
        expect(section).toContain("A connected app that reads the same platform on the user's own account (LinkedIn Pro for LinkedIn profiles, posts, comments and people search) comes first")
        expect(section).toContain('once it says the account is past its recommended daily pace, telling the user why')
        expect(section).not.toContain("never touches the user's own accounts")
    })

    it('checks the rows it bought against every criterion, and the signals none of their fields carry on each site, before delivering', async () => {
        const section = await paidDataSection()
        expect(section).toContain('Rows paid_data returns are candidates, not your answer')
        expect(section).toContain('any filter the answer says the provider ignored')
        expect(section).toContain("check them on each candidate's own site or profile with web_fetch or browser_navigate in the same turn")
        expect(section).toContain('never a count you do not hold')
    })

    it('completes a partial result with the paid step in the same turn instead of offering it', async () => {
        const section = await paidDataSection()
        expect(section).toContain('companies but no decision-maker')
        expect(section).toContain('complete it with paid_data in the same turn')
        expect(section).not.toContain('offer the paid step')
    })

    it('closes a capability for the task once a call cost far more than the catalog said or bought nothing usable', async () => {
        const section = await paidDataSection()
        expect(section).toContain('billed well above what the catalog said')
        expect(section).toContain('that capability is closed for the rest of the task')
        expect(section).toContain('never try it again with other inputs')
    })

    it('calls it paid data to the user', async () => {
        expect(await paidDataSection()).toContain('never paid_data, a capability id or a catalog')
    })
})
