import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { foremanEngineBrief, foremanTurnSurface } from './engine-brief'
import type { ForemanState } from './phase'

// The engine measures the floor of a Chief of Staff call (its floor budget, its prefix test, its token
// bench) on the brief this hub sends, never on a hand-written one: these files are what
// foremanEngineBrief returns for a few typical turns. `pnpm --filter rerun foreman:brief-fixtures`
// writes them again after a change of the brief, and this test fails until it has.

const FIXTURES_DIR = resolve(import.meta.dirname, '../../../engine/src/runtime/__fixtures__')

const SALES_BOX = { id: '0b5c1e2a-3f4d-4e6a-8b7c-9d0e1f2a3b4c', name: 'Ops', col_start: 0, row_start: 0, col_end: 3, row_end: 3 }
const LEA = { id: '7f9d2c1e-5a3b-4c8d-9e0f-1a2b3c4d5e6f', name: 'Léa', handle: 'lea', description: 'Sorts the support inbox and drafts the replies.', space_id: SALES_BOX.id, col: 1, row: 1, disabled_at: null }
const NOAH = { id: '3c2b1a0f-9e8d-4c7b-a6f5-e4d3c2b1a0f9', name: 'Noah', handle: 'noah', description: 'Watches competitors and writes a weekly digest.', space_id: SALES_BOX.id, col: 2, row: 1, disabled_at: null }

// A workspace that is set up: the Chief of Staff has a name, the company website is saved, two
// coworkers sit in one Box.
const SET_UP = {
    phase: 'companion',
    answers: { company_url: 'https://acme.test', onboarding: { greetPending: false } },
    foreman: { name: 'Max', profileAt: '2026-11-02T08:00:00Z' },
    onboardingCompletedAt: '2026-11-02T08:30:00Z',
    firstName: 'Ada',
    language: 'fr',
    entitled: true,
    trialSpent: false,
    trialNeedsCard: false,
    client: 'web',
    workspaceName: 'Acme',
    workspacePlan: 'pro',
    userEmail: 'ada@acme.test',
    spaces: [SALES_BOX],
    agents: [LEA, NOAH],
    gettingStarted: null,
} as unknown as ForemanState

// A workspace whose Chief of Staff has no name yet and whose website was never given.
const FRESH = { ...SET_UP, answers: { onboarding: { greetPending: false } }, foreman: { profileAt: '2026-11-02T08:00:00Z' } } as unknown as ForemanState

const ON_THE_PHONE = { ...SET_UP, client: 'ios' } as ForemanState

// What a box of today takes, as engine-turn.ts asks it.
const BOX = { brainSkills: true, serviceTarget: true, toolRules: true, variableMove: true, mcpSignIn: true, threadNote: true }

const FOREMAN_BRIEF_VARIANTS = {
    // The web app or the desktop app, on a box with the Vault: the most common turn.
    'web-vault': foremanEngineBrief(SET_UP, { ...BOX, vault: true, planCard: true, surface: foremanTurnSurface(SET_UP, 'dashboard') }),
    // The same, on a box without the Vault.
    web: foremanEngineBrief(SET_UP, { ...BOX, planCard: true, surface: foremanTurnSurface(SET_UP, 'dashboard') }),
    // The iOS app: no plan card, no Vault gesture.
    ios: foremanEngineBrief(ON_THE_PHONE, { ...BOX, vault: true, surface: foremanTurnSurface(ON_THE_PHONE, 'dashboard') }),
    // A message sent from an outside assistant through the account MCP server (member-turn.ts).
    mcp: foremanEngineBrief(SET_UP, { ...BOX, vault: true, typed: true, surface: foremanTurnSurface(SET_UP, 'api') }),
    // The web app, on a workspace the Chief of Staff has not got a name nor a website for.
    'web-fresh': foremanEngineBrief(FRESH, { ...BOX, vault: true, planCard: true, surface: foremanTurnSurface(FRESH, 'dashboard') }),
}

const fixturePath = (variant: string) => resolve(FIXTURES_DIR, `foreman-brief.${variant}.json`)

describe('the brief fixtures of the engine', () => {
    for (const [variant, brief] of Object.entries(FOREMAN_BRIEF_VARIANTS)) {
        it(`foreman-brief.${variant}.json is what the hub sends`, () => {
            const text = `${JSON.stringify(brief, null, 4)}\n`
            if (process.env.UPDATE_FOREMAN_BRIEF_FIXTURES) writeFileSync(fixturePath(variant), text)
            expect(readFileSync(fixturePath(variant), 'utf8')).toBe(text)
        })
    }
})
