import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// These tests read a workspace the hub offers paid data to.
vi.mock('../paid-data/price.js', async importOriginal => ({ ...(await importOriginal<typeof import('../paid-data/price.js')>()), paidDataOffered: async () => true }))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-system-prompt-capabilities-off-'))

const { describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('@rerun/contracts')
const { buildSystemPrompt, promptAgent } = await import('./__fixtures__/prompt-agent.js')

// Every switch at its default but the ones the test turns: the note names what differs from them.
const agentWith = (overrides: Record<string, unknown> = {}) => ({ ...promptAgent, config: agentConfigSchema.parse({ name: 'Prompt test', provider: 'rerun', ...overrides }) })

describe('buildSystemPrompt capabilities a person switched off', () => {
    const offSection = (prompt: string) => prompt.match(/<capabilities_off>[\s\S]*?<\/capabilities_off>/)?.[0] ?? ''

    it('names the shell, and says where to switch it back on', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ tools: { shell: false } })))

        expect(off).toContain('so their tools are not in this run: shell.')
        expect(off).toContain('switch it back on in your Capabilities')
        expect(off).toContain('Never report it as an outage or a bug')
    })

    // Read only, then one switch turned back on: read only is gone, the families it took stay off.
    it('names every family the read only preset left off once a switch brought the coworker out of it', async () => {
        const left = { shell: false, sharedDb: false, schedule: false, trigger: false, delegate: false, callAgent: false, hub: false, computer: false, remoteComputers: false, paidData: false }
        const prompt = await buildSystemPrompt(agentWith({ tools: left, readOnly: false }))

        expect(prompt).not.toContain('<read_only>')
        expect(offSection(prompt)).toMatch(/not in this run: shell, sharedDb, schedule, trigger, delegate, callAgent, .*hub/)
    })

    it('says nothing of createAgent, off until a person switches it on', async () => {
        expect(await buildSystemPrompt(agentWith())).not.toContain('<capabilities_off>')
    })

    it('leaves a read-only coworker to its own note', async () => {
        const prompt = await buildSystemPrompt(agentWith({ tools: { shell: false }, readOnly: true }))

        expect(prompt).toContain('<read_only>')
        expect(prompt).not.toContain('<capabilities_off>')
    })

    it('names a family switched off on top of read only, and none of those read only takes', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ tools: { shell: false, web: false }, readOnly: true })))

        expect(off).toContain('so their tools are not in this run: web.')
    })

    // The engine takes these away from a delegate itself: nobody switched them off.
    it('says nothing to a delegate', async () => {
        const prompt = await buildSystemPrompt(agentWith({ ephemeral: true, tools: { delegate: false, cards: false, askUser: false, hub: false, schedule: false, callAgent: false }, selfImprovement: { enabled: false } }))

        expect(prompt).not.toContain('<capabilities_off>')
    })

    // call_agent hands the coworker it calls its config with self-improvement off (RER-1449), and says
    // whether it took it or it was already off.
    const calledWith = (heldSelfImprovement: boolean) => ({ source: 'chat' as const, calledBy: { id: 'caller', name: 'Caller', waiting: true, chain: ['caller'], reply: false, heldSelfImprovement } })
    const calledBy = calledWith(true)

    it('never tells a coworker another one called that a person switched its self-improvement off', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ selfImprovement: { enabled: false } }), calledBy))

        expect(off).not.toContain('self-improvement')
        expect(off).not.toContain('switch it back on in your Capabilities')
        expect(off).toContain('Another coworker started this run, so you cannot change your soul')
        expect(off).toContain('the user can ask you for it directly')
    })

    it('still names to a coworker another one called what a person switched off', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ tools: { shell: false }, selfImprovement: { enabled: false } }), calledBy))

        expect(off).toContain('so their tools are not in this run: shell.')
        expect(off).toContain('Another coworker started this run')
    })

    it('sends a read-only coworker another one called to its own note, not to a conversation of its own', async () => {
        const prompt = await buildSystemPrompt(agentWith({ readOnly: true, selfImprovement: { enabled: false } }), calledWith(false))

        expect(prompt).toContain('<read_only>')
        expect(prompt).not.toContain('<capabilities_off>')
    })

    it('still says a person switched self-improvement off when they did, called or not', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ selfImprovement: { enabled: false } }), calledWith(false)))

        expect(off).toContain('so their tools are not in this run: self-improvement.')
        expect(off).not.toContain('Another coworker started this run')
    })

    it('names only what a conversation of its own would give back', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ selfImprovement: { enabled: false, allowSoulEdit: false } }), calledBy))

        expect(off).toContain('so you cannot install tools, change your MCP servers or propose skills in it.')
        expect(off).not.toContain('soul')
    })

    // Sound is a ChatGPT app: off the plan its switch is greyed out, there is nothing to switch back on.
    it('names Sound only to a coworker on a ChatGPT subscription', async () => {
        const soundOff = agentWith({ tools: { sound: false } })

        expect(await buildSystemPrompt(soundOff)).not.toContain('<capabilities_off>')
        expect(offSection(await buildSystemPrompt({ ...soundOff, resolved: { connection: null, provider: 'codex', model: 'gpt-5.5' } }))).toContain('so their tools are not in this run: sound.')
    })

    it('names self-improvement a person switched off in a conversation of its own', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ selfImprovement: { enabled: false } })))

        expect(off).toContain('so their tools are not in this run: self-improvement.')
        expect(off).not.toContain('Another coworker started this run')
    })

    // RER-1631: Skills stays on, its writing half is off.
    it('names skill writing, keeps the skills to read, and drops the proposal of a skill', async () => {
        const prompt = await buildSystemPrompt(agentWith({ skillWriting: false }))
        const off = offSection(prompt)

        expect(off).toContain('so their tools are not in this run: skill writing.')
        expect(off).toContain('You still read your skills and their files with skill_list, skill_read and skill_read_file')
        expect(prompt).not.toContain('skill_propose')
    })

    it('keeps a standing rule in memory, never in a skill nor a proposal, once skill writing is off', async () => {
        const prompt = await buildSystemPrompt(agentWith({ skillWriting: false }))
        const notes = prompt.match(/<operating_notes>[\s\S]*?<\/operating_notes>/)?.[0] ?? ''

        expect(notes).toContain('You only read your skills: a rule the user gives you for how future work should be done is kept with memory_write')
        expect(notes).not.toContain('skill proposal')
        expect(notes).not.toContain('belongs in a skill')
    })

    it('leaves skills out of what a read-only coworker with skill writing off still changes', async () => {
        const prompt = await buildSystemPrompt(agentWith({ readOnly: true, skillWriting: false }))

        expect(prompt).toContain('you change nothing outside your own memory:')
        expect(offSection(prompt)).toContain('not in this run: skill writing.')
    })

    it('does not tell a coworker another one called that it cannot propose skills when it never could', async () => {
        const off = offSection(await buildSystemPrompt(agentWith({ skillWriting: false, selfImprovement: { enabled: false } }), calledBy))

        expect(off).toContain('so you cannot change your soul, install tools or change your MCP servers in it.')
    })
})
