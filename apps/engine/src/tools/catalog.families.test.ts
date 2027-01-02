import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-catalog-families-'))
process.env.RERUN_API_KEY = ''

const state = vi.hoisted(() => ({ desktop: true, paidData: true, remote: true, meetings: true }))

vi.mock('../config/env.js', async importOriginal => ({ ...(await importOriginal<typeof import('../config/env.js')>()), desktopEnabled: () => state.desktop, remoteComputersEnabled: () => state.remote }))
vi.mock('../paid-data/price.js', () => ({ paidDataOfferedSoFar: () => state.paidData }))
vi.mock('../meetings/bot.js', () => ({ meetingsRunHere: () => state.meetings }))

const { beforeEach, describe, expect, it } = await import('vitest')
const { TOOL_KEYS } = await import('@rerun/contracts')
const { agentToolCatalog, onDemandFamilyNote, switchedOffFamilies, toolCatalog } = await import('./catalog.js')
const { agentConfigSchema } = await import('../agents/types.js')
beforeEach(() => {
    state.desktop = true
    state.paidData = true
    state.remote = true
    state.meetings = true
})

describe('toolCatalog', () => {
    it('leaves the linked computers out of the settings on a box that does not take them', () => {
        state.remote = false
        expect(toolCatalog().map(f => f.family)).not.toContain('remoteComputers')
        state.remote = true
        expect(toolCatalog().find(f => f.family === 'remoteComputers')?.tools.map(t => t.name).sort()).toEqual(['remote_computers', 'remote_exec', 'remote_file_list', 'remote_file_read', 'remote_file_write', 'remote_job', 'remote_screen', 'remote_transfer', 'request_computer_access'])
    })

    it('leaves paid data out of the settings when the hub sells none', () => {
        state.paidData = false
        expect(toolCatalog().map(f => f.family)).not.toContain('paidData')
    })

    it('leaves the meetings out of the settings on a machine with no screen for the bot', () => {
        state.meetings = false
        expect(toolCatalog().map(f => f.family)).not.toContain('meetings')
        state.meetings = true
        expect(toolCatalog().find(f => f.family === 'meetings')?.tools.map(t => t.name).sort()).toEqual(['join_meeting', 'leave_meeting', 'meeting_chat_send', 'meeting_recap'])
    })

    // Measured on a month of tool calls (RER-616): fewer than one run in ten uses one of these.
    it('marks on demand the families few runs use, and no other', () => {
        const onDemand = [...TOOL_KEYS, 'self' as const].filter(family => onDemandFamilyNote(family) !== null)
        expect(onDemand.sort()).toEqual(['aiProviders', 'browser', 'createAgent', 'delegate', 'hub', 'logins', 'meetings', 'notify', 'paidData', 'schedule', 'self', 'trigger', 'vision'])
        expect(onDemandFamilyNote('schedule')).toBe(toolCatalog().find(f => f.family === 'schedule')?.description)
    })

    it('has one family per capability switch plus self', () => {
        expect(toolCatalog().map(f => f.family).sort()).toEqual([...TOOL_KEYS, 'self'].sort())
    })

    // The quick replies are a block of the message the engine reads, not a tool, and Sound is an app
    // of the ChatGPT subscription that Codex holds: each family is the switch alone.
    it('builds every family with described tools, the quick replies and Sound switches aside', () => {
        for (const family of toolCatalog()) {
            expect(family.description.length, family.family).toBeGreaterThan(0)
            if (family.family === 'quickReplies' || family.family === 'sound') expect(family.tools).toEqual([])
            else expect(family.tools.length, family.family).toBeGreaterThan(0)
            for (const tool of family.tools) expect(tool.description.length, tool.name).toBeGreaterThan(0)
        }
    })

    it('keeps every tool description under what the CLI bridges show and the paid data ones under what every provider accepts', () => {
        for (const family of toolCatalog()) {
            const cap = family.family === 'paidData' ? 1024 : 2048
            for (const tool of family.tools) expect(tool.description.length, tool.name).toBeLessThan(cap)
        }
    })

    it('never gives two families the same tool name', () => {
        const names = toolCatalog().flatMap(f => f.tools.map(t => t.name))
        expect(new Set(names).size).toBe(names.length)
    })

    it('lists the skill capture with the skills and the full self family', () => {
        const byFamily = Object.fromEntries(toolCatalog().map(f => [f.family, f.tools.map(t => t.name)]))
        expect(byFamily.skills).toContain('skill_propose')
        expect(byFamily.self).toEqual(['soul_update', 'verbosity_set', 'tool_install', 'mcp_register', 'mcp_remove', 'mcp_login', 'mcp_login_complete', 'mcp_status', 'request_mcp_sign_in'])
        expect(byFamily.hub.every((name: string) => name.startsWith('rerun_hub_'))).toBe(true)
    })

    it('shows neither the computer nor the takeover on a box whose desktop is switched off', () => {
        expect(toolCatalog().find(f => f.family === 'browser')?.tools.map(t => t.name)).toContain('request_takeover')
        state.desktop = false
        expect(toolCatalog().map(f => f.family)).not.toContain('computer')
        expect(toolCatalog().map(f => f.family)).not.toContain('logins')
        expect(toolCatalog().find(f => f.family === 'browser')?.tools.map(t => t.name)).not.toContain('request_takeover')
        expect(agentToolCatalog(agentConfigSchema.parse({ name: 'x' })).map(f => f.family)).not.toContain('computer')
    })
})

describe('agentToolCatalog', () => {
    it('marks each family enabled from the agent config and still lists its tools', () => {
        const config = agentConfigSchema.parse({ name: 'x', tools: { web: false, cards: false }, selfImprovement: { enabled: false } })
        const catalog = agentToolCatalog(config)
        const disabled = catalog.filter(f => !f.enabled).map(f => f.family)
        expect(disabled.sort()).toEqual(['cards', 'createAgent', 'self', 'web'])
        expect(catalog.find(f => f.family === 'web')?.tools.map(t => t.name)).toEqual(['web_fetch', 'web_search', 'download'])
    })

    it('shows a read-only agent as its runs hold it: the families it turns off off, its file tools reading only', () => {
        const catalog = agentToolCatalog(agentConfigSchema.parse({ name: 'x', readOnly: true }))
        const family = (name: string) => catalog.find(f => f.family === name)
        for (const name of ['shell', 'schedule', 'trigger', 'delegate', 'callAgent', 'createAgent', 'logins', 'self']) expect(family(name)?.enabled, name).toBe(false)
        expect(family('filesystem')?.enabled).toBe(true)
        expect(family('filesystem')?.tools.map(t => t.name)).toEqual(['fs_read', 'fs_list', 'fs_search'])
        expect(family('web')?.tools.map(t => t.name)).toEqual(['web_fetch', 'web_search'])
    })

    // Creating coworkers adds to the team and the plan: a person switches it on.
    it('enables everything on a default config but creating coworkers', () => {
        expect(agentToolCatalog(agentConfigSchema.parse({ name: 'x' })).filter(f => !f.enabled).map(f => f.family)).toEqual(['createAgent'])
    })

    it('lists only the tools that read a skill with skill writing off, Skills itself staying on', () => {
        const skills = agentToolCatalog(agentConfigSchema.parse({ name: 'x', skillWriting: false })).find(f => f.family === 'skills')
        expect(skills?.enabled).toBe(true)
        expect(skills?.tools.map(t => t.name).sort()).toEqual(['skill_list', 'skill_read', 'skill_read_file'])
    })

    it('reads skill writing on in a config written before it existed', () => {
        expect(agentConfigSchema.parse({ name: 'x' }).skillWriting).toBe(true)
    })

    it('follows each tool switch one by one', () => {
        const allOn = Object.fromEntries(TOOL_KEYS.map(key => [key, true]))
        for (const key of TOOL_KEYS) {
            const catalog = agentToolCatalog(agentConfigSchema.parse({ name: 'x', tools: { ...allOn, [key]: false } }))
            expect(catalog.filter(f => !f.enabled).map(f => f.family), key).toEqual([key])
        }
    })
})

describe('switchedOffFamilies', () => {
    const config = agentConfigSchema.parse({ name: 'x', tools: { shell: false }, selfImprovement: { enabled: false } })

    it('names self-improvement a person switched off', () => {
        expect(switchedOffFamilies(config).map(f => f.name)).toEqual(['shell', 'self-improvement'])
    })

    // call_agent takes it away itself (RER-1449): nobody switched it off.
    it('leaves out the self-improvement a call held back, and keeps the rest', () => {
        expect(switchedOffFamilies(config, { heldSelfImprovement: true }).map(f => f.name)).toEqual(['shell'])
    })

    it('names self-improvement a person switched off before the call', () => {
        expect(switchedOffFamilies(config, { heldSelfImprovement: false }).map(f => f.name)).toEqual(['shell', 'self-improvement'])
    })
})

describe('switchedOffFamilies with skill writing off', () => {
    it('names skill writing and its tools, never the ones that read a skill', () => {
        const off = switchedOffFamilies(agentConfigSchema.parse({ name: 'x', skillWriting: false }))
        expect(off.map(f => f.name)).toEqual(['skill writing'])
        expect(off[0].tools).toEqual(expect.arrayContaining(['skill_create', 'skill_edit', 'skill_update', 'skill_delete', 'skill_write_file', 'skill_delete_file', 'skill_import', 'skill_share', 'skill_brain_join', 'skill_brain_list', 'skill_propose']))
        expect(off[0].tools).not.toEqual(expect.arrayContaining(['skill_read']))
    })

    it('names Skills alone when the whole family is off', () => {
        expect(switchedOffFamilies(agentConfigSchema.parse({ name: 'x', skillWriting: false, tools: { skills: false } })).map(f => f.name)).toEqual(['skills'])
    })
})
