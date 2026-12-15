import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'

export type MapCoworker = { id: string; name: string; spaceId: string | null }
export type MapThread = { id: string; title: string; agent_id: string; origin_agent_id: string | null }
export type Connection = [string, string]
export type MapNode = SimulationNodeDatum & {
    id: string
    title: string
    agentId: string
    sessionId?: string
    box: string
    adjacent: Set<string>
    radius: number
    x: number
    y: number
}
type Edge = { source: MapNode; target: MapNode }
export type Graph = { nodes: MapNode[]; edges: Edge[] }
const chat = (id: string) => 'chat:' + id
const agent = (id: string) => 'agent:' + id

// Session ids and agent ids are separate namespaces. An origin is a coworker, never
// evidence that one particular thread led to another. Only explicit links join two threads.
export function graphOf(agents: MapCoworker[], sessions: MapThread[], links: Connection[]): Graph {
    const byId = new Map<string, MapNode>()
    const edges: Edge[] = []
    function connect(source: MapNode | undefined, target: MapNode | undefined) {
        if (!source || !target || source === target || source.adjacent.has(target.id)) return
        source.adjacent.add(target.id)
        target.adjacent.add(source.id)
        edges.push({ source, target })
    }
    for (const a of agents) {
        const id = agent(a.id)
        byId.set(id, { id, title: a.name, agentId: a.id, box: a.spaceId ?? '', adjacent: new Set(), radius: 0, x: 0, y: 0 })
    }
    for (const s of sessions) {
        const parent = byId.get(agent(s.agent_id))
        const id = chat(s.id)
        if (!parent || byId.has(id)) continue
        const node: MapNode = { id, sessionId: s.id, title: s.title, agentId: s.agent_id, box: parent.box, adjacent: new Set(), radius: 0, x: 0, y: 0 }
        byId.set(id, node)
        connect(parent, node)
        if (s.origin_agent_id) connect(byId.get(agent(s.origin_agent_id)), node)
    }
    for (const [from, to] of links) connect(byId.get(chat(from)), byId.get(chat(to)))
    const nodes = [...byId.values()].filter(n => n.adjacent.size)
    for (const node of nodes) {
        const degree = node.adjacent.size
        node.radius = node.sessionId ? Math.min(12, 2.7 + 2.6 * (Math.sqrt(degree) - 1)) : Math.min(14, 5 + Math.sqrt(degree) * 1.25)
    }
    return { nodes, edges }
}

export function toggleConnection(links: Connection[], a: string, b: string): Connection[] {
    if (a === b) return links
    const remaining = links.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)))
    return remaining.length < links.length ? remaining : [...links, [a, b]]
}

export function readConnections(key: string): Connection[] {
    try {
        const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
        return Array.isArray(list) ? list.filter(pair => Array.isArray(pair) && pair.length === 2 && pair.every(id => typeof id === 'string')) : []
    } catch {
        return []
    }
}

// Keep the same mental map while filtering. Box centers are gentle attractions, not boundaries.
// D3 mutates only the coordinates of these private copies, never the board or Supabase rows.
function layout(graph: Graph) {
    const nodes = graph.nodes.map(node => ({ ...node }))
    const groups = [...new Set(nodes.map(n => n.box))]
    const radius = groups.length === 1 ? 0 : Math.max(105, 12 * Math.sqrt(nodes.length))
    const centers = new Map(
        groups.map((box, i) => {
            const angle = (2 * Math.PI * i) / groups.length - 2.63
            return [box, { x: Math.cos(angle) * radius * 1.85, y: Math.sin(angle) * radius }]
        })
    )
    const indexed = new Map(
        nodes.map((n, i) => {
            const c = centers.get(n.box)!
            n.x = c.x + 56 * Math.cos(2.4 * i)
            n.y = c.y + 56 * Math.sin(2.4 * i)
            return [n.id, n]
        })
    )
    const edges = graph.edges.map(e => ({ source: indexed.get(e.source.id)!, target: indexed.get(e.target.id)! }))
    const simulation = forceSimulation(nodes)
        .stop()
        .velocityDecay(0.37)
        .force(
            'charge',
            forceManyBody<MapNode>()
                .strength(n => (n.sessionId ? -106 : -590))
                .distanceMax(340)
        )
        .force(
            'links',
            forceLink<MapNode, Edge>(edges)
                .distance(e => (e.source.sessionId ? 55 : 52 + ((e.target.index! * 29) % 96)))
                .strength(e => (e.source.sessionId ? 0.32 : e.source.box === e.target.box ? 0.11 : 0.024))
        )
        .force(
            'spacing',
            forceCollide<MapNode>().radius(n => n.radius + (n.sessionId ? 6 : 23))
        )
        .force('x', forceX<MapNode>(n => centers.get(n.box)!.x).strength(0.031))
        .force('y', forceY<MapNode>(n => centers.get(n.box)!.y).strength(0.052))
    return { simulation, nodes, edges }
}

// Cache a single deterministic starting layout across visits. Only numeric topology
// and coordinates survive the screen, never titles, user keys or conversation ids.
let last: { shape: string; xy: number[] } | undefined

export type Positions = Pick<MapNode, 'id' | 'box' | 'x' | 'y'>[]

// An edit to the links changes the forces but should not move the view under the pointer.
function samePoints(graph: Graph, positions: Positions) {
    return positions.length === graph.nodes.length && graph.nodes.every((node, i) => node.id === positions[i].id && node.box === positions[i].box)
}

export function settledLayout(graph: Graph, previous?: Positions) {
    const model = layout(graph)
    if (previous && samePoints(graph, previous)) {
        for (const [i, node] of model.nodes.entries()) {
            node.x = previous[i].x
            node.y = previous[i].y
        }
        model.simulation.alphaDecay(0.26)
        return { ...model, restored: true }
    }
    const boxes = new Map<string, number>()
    const groups = model.nodes.map(node => {
        if (!boxes.has(node.box)) boxes.set(node.box, boxes.size + 1)
        return boxes.get(node.box)! * (node.sessionId ? -1 : 1)
    })
    const shape = JSON.stringify([groups, model.edges.map(e => [e.source.index, e.target.index])])
    const cached = last?.shape === shape ? last.xy : null
    if (cached) {
        for (let i = 0; i < model.nodes.length; i++) {
            model.nodes[i].x = cached[i * 2]
            model.nodes[i].y = cached[i * 2 + 1]
        }
    } else {
        model.simulation.alphaDecay(0.063).tick(41)
        last = { shape, xy: model.nodes.flatMap(n => [n.x, n.y]) }
    }
    for (const node of model.nodes) node.vx = node.vy = 0
    model.simulation.alphaDecay(0.26)
    return { ...model, restored: false }
}
