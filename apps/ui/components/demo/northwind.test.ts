import { describe, expect, it } from 'vitest'

import { AGENT_SPAN } from '@/lib/board/iso'
import { agentAnchorRange, spaceBounds } from '@/lib/board/space-layout'

import { AGENTS, SPACES } from './northwind'

const cellsOf = (agent: (typeof AGENTS)[number]) => Array.from({ length: AGENT_SPAN * AGENT_SPAN }, (_, index) => `${agent.col + (index % AGENT_SPAN)}:${agent.row + Math.floor(index / AGENT_SPAN)}`)

describe('the Northwind board', () => {
    it('keeps every coworker whole inside its own Box', () => {
        for (const agent of AGENTS) {
            const space = SPACES.find(candidate => candidate.id === agent.space_id)
            if (!space) throw new Error(`${agent.name} has no Box`)
            const range = agentAnchorRange(spaceBounds(space))
            expect(agent.col, agent.name).toBeGreaterThanOrEqual(range.colMin)
            expect(agent.col, agent.name).toBeLessThanOrEqual(range.colMax)
            expect(agent.row, agent.name).toBeGreaterThanOrEqual(range.rowMin)
            expect(agent.row, agent.name).toBeLessThanOrEqual(range.rowMax)
        }
    })

    it('never lays a coworker over another', () => {
        const cells = AGENTS.flatMap(cellsOf)
        expect(new Set(cells).size).toBe(cells.length)
    })

    it('leaves an empty cell between its Boxes', () => {
        const bounds = SPACES.map(spaceBounds)
        const near = (a: (typeof bounds)[number], b: (typeof bounds)[number]) => a.colStart <= b.colEnd + 1 && b.colStart <= a.colEnd + 1 && a.rowStart <= b.rowEnd + 1 && b.rowStart <= a.rowEnd + 1
        const touching = bounds.flatMap((a, i) => bounds.slice(i + 1).filter(b => near(a, b)))
        expect(touching).toEqual([])
    })
})
