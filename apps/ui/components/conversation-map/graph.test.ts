import { describe, expect, it } from 'vitest'
import { graphOf, settledLayout, toggleConnection, type MapCoworker, type MapThread } from './graph'
import { closestTarget, fit, Occupancy, zoomAt } from './paint'

const agents: MapCoworker[] = [
    { id: 'a', name: 'Editor', spaceId: 'one' },
    { id: 'b', name: 'Designer', spaceId: 'two' },
]
const threads: MapThread[] = [
    { id: 'a', agent_id: 'a', title: 'Bridge', origin_agent_id: null },
    { id: 'b', agent_id: 'b', title: 'Bridge', origin_agent_id: 'a' },
]

describe('conversation map', () => {
    it('keeps sessions separate from agents, even for equal ids and titles', () => {
        const graph = graphOf(agents, threads, [])
        expect(graph.nodes).toHaveLength(4)
        expect(graph.edges.map(e => [e.source.id, e.target.id])).toEqual([
            ['agent:a', 'chat:a'],
            ['agent:b', 'chat:b'],
            ['agent:a', 'chat:b'],
        ])
        expect(graph.nodes.find(n => n.id === 'chat:b')?.box).toBe('two')
    })

    it('cannot reveal inaccessible nodes through origin ids or saved links', () => {
        const graph = graphOf([agents[1]], threads, [
            ['a', 'b'],
            ['b', 'removed'],
        ])
        expect(graph.nodes.map(n => n.id)).toEqual(['agent:b', 'chat:b'])
        expect(graph.edges).toHaveLength(1)
        expect(graphOf(agents, [], [['a', 'b']]).nodes).toEqual([])
    })

    it('toggles undirected links, rejects self-links and deduplicates repeated rows', () => {
        const links = toggleConnection([], 'a', 'b')
        expect(toggleConnection(links, 'b', 'a')).toEqual([])
        expect(toggleConnection(links, 'a', 'a')).toBe(links)
        const graph = graphOf(agents, [...threads, ...threads], [...links, ['b', 'a'], ['a', 'a']])
        expect(graph.edges).toHaveLength(4)
        const chats = graph.nodes.filter(n => n.sessionId)
        expect(chats[1].radius).toBeGreaterThan(chats[0].radius)
    })

    it('lays out a busy workspace deterministically without mutating the graph', () => {
        const graph = graphOf(
            agents,
            Array.from({ length: 350 }, (_, index) => ({ ...threads[index % 2], id: String(index) })),
            []
        )
        function positions() {
            const model = settledLayout(graph)
            return model.nodes.map(n => [n.x, n.y])
        }
        const result = positions()
        expect(result).toEqual(positions())
        expect(result.flat().every(Number.isFinite)).toBe(true)
        expect(new Set(result.map(pair => pair.join(','))).size).toBe(352)
        expect(graph.nodes.every(n => !n.x && !n.y)).toBe(true)
    })
})

describe('conversation map interaction', () => {
    it('keeps the current layout when links change but rebuilds neighbours and labels', () => {
        const first = settledLayout(graphOf(agents, threads, []))
        first.nodes[0].x += 90
        const renamed = threads.map(t => ({ ...t, title: 'Edited' }))
        const linked = settledLayout(graphOf(agents, renamed, [['a', 'b']]), first.nodes)
        expect(linked.restored).toBe(true)
        expect(linked.nodes.map(n => [n.x, n.y])).toEqual(first.nodes.map(n => [n.x, n.y]))
        const chat = linked.nodes.find(n => n.id === 'chat:a')!
        expect(chat.title).toBe('Edited')
        expect(chat.adjacent.has('chat:b')).toBe(true)
        expect(first.nodes.find(n => n.id === 'chat:a')!.adjacent.has('chat:b')).toBe(false)
        const regrouped = agents.map(a => ({ ...a, spaceId: 'another-box' }))
        expect(settledLayout(graphOf(regrouped, threads, []), first.nodes).restored).toBe(false)
        expect(settledLayout(graphOf(agents, [threads[0]], []), first.nodes).restored).toBe(false)
    })

    it('selects the nearest visible circle, then printed titles, then the closest hit margin', () => {
        const a = { x: 10, y: 10, r: 5, labelX: 28, labelY: 10, half: 7 }
        const b = { ...a, x: 17, labelY: NaN }
        for (const dots of [
            [a, b],
            [b, a],
        ]) {
            expect(closestTarget(dots, 13, 10, 7)).toBe(a)
            expect(closestTarget(dots, 14, 10, 7)).toBe(b)
            expect(closestTarget(dots, 22, 10, 7)).toBe(b)
            expect(closestTarget(dots, 25, 10, 7)).toBe(a)
            expect(closestTarget(dots, 15, 18, 7)).toBe(b)
            expect(closestTarget(dots, 80, 10, 7)).toBeUndefined()
        }
    })

    it('reuses only geometry, without leaking a previous drag or title', () => {
        const first = settledLayout(graphOf(agents, threads, []))
        const x = first.nodes[0].x
        first.nodes[0].x += 200
        const next = settledLayout(
            graphOf(
                agents.map(a => ({ ...a, name: 'Another workspace' })),
                threads,
                []
            )
        )
        expect(next.nodes[0]).toMatchObject({ x, title: 'Another workspace', vx: 0, vy: 0 })
        const linked = settledLayout(graphOf(agents, threads, [['a', 'b']]))
        expect(linked.edges.length).toBe(next.edges.length + 1)
        expect(linked.nodes.map(n => n.x)).not.toEqual(next.nodes.map(n => n.x))
    })

    it('keeps the point beneath the pointer fixed, including at the zoom limits', () => {
        const view = { x: 90, y: -31, k: 0.8 }
        for (const factor of [0.001, 0.85, 1.32, 90]) {
            const next = zoomAt(view, factor, 83, 740, 1)
            expect(next.k).toBeGreaterThanOrEqual(0.35)
            expect(next.k).toBeLessThanOrEqual(7)
            expect((83 - next.x) / next.k).toBeCloseTo((83 - view.x) / view.k)
            expect((740 - next.y) / next.k).toBeCloseTo((740 - view.y) / view.k)
        }
    })

    it('centers an isolated search result, even for a workspace with no other chats', () => {
        const [only] = settledLayout(graphOf(agents, threads, [])).nodes
        const { x, y, k } = fit([only], 700, 500)
        expect(only.x * k + x).toBeCloseTo(350)
        expect(only.y * k + y).toBeCloseTo(250)
        expect(fit([], 700, 500)).toEqual({ x: 350, y: 250, k: 1 })
    })

    it('tests label collisions across adjacent rows and removes stale bounds every frame', () => {
        const index = new Occupancy()
        index.add(63, 19, 40, 7)
        expect(index.free(115, 34, 15, 10)).toBe(false)
        expect(index.free(119, 34, 15, 10)).toBe(true)
        expect(index.free(63, 38, 15, 10)).toBe(true)
        index.clear()
        expect(index.free(63, 19, 40, 7)).toBe(true)
    })
})
