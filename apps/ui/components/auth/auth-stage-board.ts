import { AGENT_SPAN, GRID_SIZE, TILE_H, TILE_W, agentTileStyle, connectorTileStyle, hashUnit } from '@rerun/ui/iso-grid'
import type { Container, GridPosition, Tile, TileLink } from '@rerun/ui/iso-grid'

import { containerFromSpace } from '@/lib/board/iso-adapter'
import { CABLE_DRAW_MS, routeBetween, routeHitsBox, routesCross, tileAxisBox } from '@/lib/board/iso-route'
import type { AxisRoute } from '@/lib/board/iso-route'
import type { SpacePublic } from '@/lib/board/types'

// The auth backdrop board: four boxes spread across the frame, their agents, the tools each one is
// plugged into, and the scenario they replay in a loop.
//
// The two kinds of links do not tell the same story. A `cable` is plumbing: it connects an agent to a
// connector and nothing else (two agents are never wired to each other by a cable). It is laid once
// and stays there, lit or not.
//
// A `beam` is an event, not an installation: AuthStageBoard mounts it only while it happens. It links
// two agents (a handoff, or a collaboration that lasts) but also an agent to one of its connectors,
// and then it sits exactly on the cable: the cable is the pipe, the beam is the call going through it.
// That is what tells an agent opening Stripe apart from an agent thinking.
//
// What happens is not random. The backdrop plays a SCRIPT: hand-written threads of work, each a small
// plausible chain (a lead comes in, a ticket becomes an article, an invoice gets stuck) that crosses
// several agents and sometimes several boxes. This module compiles the threads into a series of dated
// frames, and useStageScript only replays them. A random draw gave tiles that blink; a written chain
// gives something the eye can follow while the form is being filled.

// Served by the app itself, from apps/ui/public/services, filled by scripts/public-export/refresh-catalog.mjs.
const ICON_BASE = '/services'

// URLs taken as they are from `services.icon` in prod, as the /brand/ui/foundations board and the OG
// stages already do. `?tone=dark` marks an icon that would get lost on a dark background:
// connectorTileStyle reads it and turns the icon into a white silhouette.
//
// The catalog is exactly what the script uses, and each tool appears only once on the whole board:
// two Gmail tiles at two corners of the frame looked like a backdrop looped over three logos, while
// the number of different tools is precisely what tells the product.
const CONNECTORS = {
    ahrefs: { name: 'Ahrefs', icon: `${ICON_BASE}/ahrefs.png?v=1783946921645` },
    apollo: { name: 'Apollo', icon: `${ICON_BASE}/apollo.png?v=1781628422981&tone=dark` },
    clay: { name: 'Clay', icon: `${ICON_BASE}/clay.png?v=1781628421249` },
    gmail: { name: 'Gmail', icon: `${ICON_BASE}/gmail.svg?v=1784542934049` },
    'google-calendar': { name: 'Google Calendar', icon: `${ICON_BASE}/google-calendar.svg?v=1785513263907` },
    'google-docs': { name: 'Google Docs', icon: `${ICON_BASE}/google-docs.svg?v=1785513264564` },
    'google-sheets': { name: 'Google Sheets', icon: `${ICON_BASE}/google-sheets.svg?v=1785513263623` },
    hubspot: { name: 'HubSpot', icon: `${ICON_BASE}/hubspot.svg?v=1781610001204` },
    instagram: { name: 'Instagram', icon: `${ICON_BASE}/instagram.svg?v=1788341143609` },
    intercom: { name: 'Intercom', icon: `${ICON_BASE}/intercom.svg?v=1787908747442&tone=dark` },
    linear: { name: 'Linear', icon: `${ICON_BASE}/linear.svg?v=1784279892420` },
    linkedin: { name: 'LinkedIn', icon: `${ICON_BASE}/linkedin.svg?v=1787241159350` },
    notion: { name: 'Notion', icon: `${ICON_BASE}/notion.svg?v=1782197362992&tone=dark` },
    slack: { name: 'Slack', icon: `${ICON_BASE}/slack.png?v=1784305607775` },
    stripe: { name: 'Stripe', icon: `${ICON_BASE}/stripe.svg?v=1781006680237` },
    tiktok: { name: 'TikTok', icon: `${ICON_BASE}/tiktok.svg?v=1788341143888&tone=dark` },
    wordpress: { name: 'WordPress', icon: `${ICON_BASE}/wordpress.svg?v=1783956619179` },
    x: { name: 'X', icon: `${ICON_BASE}/x.svg?v=1784008396096&tone=dark` },
} satisfies Record<string, { name: string; icon: string; highlight?: boolean }>

// Slugs are closed over the catalog above: a typo is a compile error, not a tile without an icon
// found on the signup page.
type ConnectorSlug = keyof typeof CONNECTORS

// Only the center of a box is written in screen pixels: it is the one unit in which "leave the form
// column free" and "fill the four corners" can be reasoned about. Everything else (the box square, its
// agents, its connectors) is placed in cells, because the grid decides what is square, what overlaps
// and what is aligned.
const HALF_W = TILE_W / 2
const HALF_H = TILE_H / 2
// IsoGrid anchors the world on the cell at the center of the grid (see WORLD_OFFSET).
const WORLD_TOP = (GRID_SIZE / 2) * TILE_H

// A box is a square of cells, not the rectangle tight around its agents: that is the shape a space
// has in the product, and it leaves room to place the agents somewhere other than in single file.
const BOX_SPAN = 5
// A connector sits exactly two steps from the square, so there is always an empty cell between the
// box and it. One step away it touches the edge and reads as a piece of the box.
const CONNECTOR_RING = 2
// A connector stays within reach of its agent. At the other end of the square its cable would cross
// the box from side to side and pass under the other agents.
const CONNECTOR_REACH = 5
// Two connectors one cell apart read as a single tile.
const CONNECTOR_SPACING = 2
// The form column: a tile placed there would be entirely eaten by the central veil, gaining only a
// ghost icon behind the "email" field.
const CENTER_KEEPOUT = 150

// The frame deliberately overflows the viewport (see OVERSCAN in AuthStageBoard): the edges of the
// content are cropped, which allows zooming enough to read the tiles. A square leaving the frame reads
// as a backdrop that goes on; a service icon cut in two reads as a bug. So connectors stay in the band
// the framing guarantees visible.
//
// That band is derived from the rest: the content width is set by the squares alone (the connectors,
// bounded here, never exceed it), fitToContent brings it back into the overflowing frame, and only
// 1/OVERSCAN of it is left on screen. With 4 squares in the corners, a bit more than 430 px remain on
// each side of the center, from which half a tile width is subtracted.
const CONNECTOR_KEEP_IN = { x: 400, y: 264 }

// Anchor of the cell whose block is drawn closest to being centered on the point (x, y). The visual
// center of a tile with footprint `span` placed at (col,row) falls at x = (col-row) * 28 + 28 and
// y = (col+row) * 14 - 168 + span * 14. Since col and row are integers, (col-row) and (col+row) have
// the same parity: not every point is reachable, so the nearest one is taken.
function at(x: number, y: number, span: number): GridPosition {
    const u = Math.round(x / HALF_W - 1)
    const exact = (y + WORLD_TOP - span * HALF_H) / HALF_H
    let w = Math.round(exact)
    if ((u + w) % 2 !== 0) w += exact > w ? 1 : -1
    return { col: (u + w) / 2, row: (w - u) / 2 }
}

// Screen center of a one-cell block, to keep it out of the form column and inside the visible band.
const cellScreenX = (cell: GridPosition) => (cell.col - cell.row) * HALF_W + HALF_W
const cellScreenY = (cell: GridPosition) => (cell.col + cell.row) * HALF_H - WORLD_TOP + HALF_H

// Chebyshev distance from a cell to the footprint of a block: 0 inside, 1 touching the edge. It holds
// for a box square as for the 2x2 of an agent, and it is what makes neighborhood symmetric: measured
// from the anchor alone, a cell to the south-east would look farther than it is.
function blockDistance(anchor: GridPosition, span: number, cell: GridPosition) {
    const dc = Math.max(anchor.col - cell.col, 0, cell.col - (anchor.col + span - 1))
    const dr = Math.max(anchor.row - cell.row, 0, cell.row - (anchor.row + span - 1))
    return Math.max(dc, dr)
}

const chebyshev = (a: GridPosition, b: GridPosition) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row))

// The module is also evaluated during server rendering: nothing in it is random, a Math.random would
// break hydration. The remaining draws (hashUnit) are functions of the name of what is placed, so they
// are identical on both sides.

// Identifiers are constants rather than plain strings: the script cites them about twenty times, and
// a typo there would produce a thread that wakes nobody, silently.

const LEAD_SCRAPER = 'auth-lead-scraper'
const OUTREACH_WRITER = 'auth-outreach-writer'
const MEETING_BOOKER = 'auth-meeting-booker'
const TICKET_ROUTER = 'auth-ticket-router'
const INBOX_TRIAGE = 'auth-inbox-triage'
const SEO_ANALYST = 'auth-seo-analyst'
const BLOG_WRITER = 'auth-blog-writer'
const SOCIAL_EDITOR = 'auth-social-editor'
const INVOICE_CHASER = 'auth-invoice-chaser'
const CRM_ENRICHER = 'auth-crm-enricher'

type StageAgent = { id: string; name: string }
type StageBox = { id: string; name: string; x: number; y: number; layout: AgentLayout; turns: number; agents: StageAgent[] }

// The four squares sit at uneven distances from the center and the edge: at (±320, ±170) they drew a
// 2x2 grid, and the backdrop looked like a table rather than a workspace. Two constraints hold this
// offset:
//
// - |x| - BOX_SPAN * HALF_W stays above CENTER_KEEPOUT, otherwise the form column (max-w-sm, 384px)
//   covers a square;
// - the two pairs of boxes on a screen diagonal stay nearly aligned on an iso axis, because they carry
//   the inter-box handoffs: on the other diagonal a long link makes a giant elbow out to the edge of
//   the frame.
const BOXES: StageBox[] = [
    {
        id: 'auth-box-growth',
        name: 'Growth',
        layout: 'wedge',
        turns: 3,
        x: -344,
        y: -186,
        agents: [
            { id: LEAD_SCRAPER, name: 'Lead Scraper' },
            { id: OUTREACH_WRITER, name: 'Outreach Writer' },
            { id: MEETING_BOOKER, name: 'Meeting Booker' },
        ],
    },
    {
        id: 'auth-box-support',
        name: 'Support',
        layout: 'iso-col',
        turns: 0,
        x: 306,
        y: -150,
        agents: [
            { id: TICKET_ROUTER, name: 'Ticket Router' },
            { id: INBOX_TRIAGE, name: 'Inbox Triage' },
        ],
    },
    {
        id: 'auth-box-content',
        name: 'Content',
        layout: 'stair',
        turns: 1,
        x: -298,
        y: 168,
        agents: [
            { id: SEO_ANALYST, name: 'SEO Analyst' },
            { id: BLOG_WRITER, name: 'Blog Writer' },
            { id: SOCIAL_EDITOR, name: 'Social Editor' },
        ],
    },
    {
        id: 'auth-box-revenue',
        name: 'Revenue',
        layout: 'abreast',
        turns: 1,
        x: 352,
        y: 132,
        agents: [
            { id: INVOICE_CHASER, name: 'Invoice Chaser' },
            { id: CRM_ENRICHER, name: 'CRM Enricher' },
        ],
    },
]

// A thread is a chain of steps: an agent, the tool it opens, the time it spends there. When the next
// step changes agent, the compiler makes a handoff of it, and if the two agents are not in the same
// box, it is an exchange crossing the frame.
//
// A step can also be done by two (`with`): both agents stay lit together, linked by a beam, for ten
// seconds or more. It is the only moment of the cycle where the backdrop asks to be looked at, and
// there is one in each corner of the frame (two cross the screen from one box to the other).
//
// Durations are written by hand rather than drawn: they are what keeps a status long enough to be
// read. They are deliberately uneven from one step to the next, otherwise threads synchronize after
// two rounds and the backdrop starts beating time.
//
// `at` spreads the threads over the cycle. Two threads that share an agent must use it at disjoint
// moments (the only constraint, and auth-stage-board.test.ts checks it).

type ScriptStep = {
    agent: string
    // The tool the agent opens during this step. Without a tool it works with nothing lit: that is what
    // is left when it rereads, summarizes, decides.
    tool?: ConnectorSlug
    hold: number
    // The step ends on an outstretched hand: the agent stops, its tile goes to waiting, and it only
    // resumes once this time has elapsed.
    awaitHuman?: number
    // The agent this step is done with. Both work at the same time and the beam between them stays lit
    // for the whole step, often from one box to another. It is the one thing in the backdrop watched for
    // a long time: it lasts at least COLLAB_MIN_MS, where a handoff only passes by.
    with?: string
}

type ScriptThread = { id: string; at: number; steps: ScriptStep[] }

const THREADS: ScriptThread[] = [
    {
        // A lead comes in: Growth finds it, checks it, writes, has the mail reviewed, sets the meeting, and
        // Revenue picks it up on the other side of the frame.
        id: 'lead',
        at: 0,
        steps: [
            { agent: LEAD_SCRAPER, tool: 'apollo', hold: 4200 },
            { agent: LEAD_SCRAPER, tool: 'linkedin', hold: 3600 },
            { agent: OUTREACH_WRITER, tool: 'gmail', hold: 4400, awaitHuman: 4600 },
            // Growth and Revenue set the meeting together, from one end of the frame to the other, before the
            // file moves over to Revenue.
            { agent: MEETING_BOOKER, tool: 'google-calendar', hold: 11500, with: CRM_ENRICHER },
            { agent: CRM_ENRICHER, tool: 'clay', hold: 4000 },
            { agent: CRM_ENRICHER, tool: 'hubspot', hold: 3400 },
        ],
    },
    {
        // The question keeps coming back: Support triages it, looks it up in the docs, opens the ticket,
        // notifies the team, and Content turns it into an article.
        id: 'ticket',
        at: 2600,
        steps: [
            { agent: INBOX_TRIAGE, tool: 'intercom', hold: 3600 },
            { agent: INBOX_TRIAGE, tool: 'notion', hold: 3200 },
            { agent: TICKET_ROUTER, tool: 'linear', hold: 4200 },
            // Support and Content decide together what is written about it: the other diagonal of the frame lights up.
            { agent: TICKET_ROUTER, tool: 'slack', hold: 10500, with: BLOG_WRITER },
            { agent: BLOG_WRITER, tool: 'google-docs', hold: 4400 },
        ],
    },
    {
        // A payment comes in, the CRM updates behind it.
        id: 'paiement',
        at: 3000,
        steps: [
            { agent: INVOICE_CHASER, tool: 'stripe', hold: 4000 },
            { agent: CRM_ENRICHER, tool: 'clay', hold: 3600 },
        ],
    },
    {
        // The morning watch: a keyword moves, the analyst proposes an angle and waits for the person in front
        // of the form to pick it before the post goes out.
        id: 'veille',
        at: 2000,
        steps: [
            { agent: SEO_ANALYST, tool: 'ahrefs', hold: 3800, awaitHuman: 4400 },
            { agent: SOCIAL_EDITOR, tool: 'x', hold: 3200 },
        ],
    },
    {
        // The CRM spots an account to follow up, the invoice goes out again.
        id: 'relance',
        at: 12500,
        steps: [
            { agent: CRM_ENRICHER, tool: 'hubspot', hold: 3600 },
            { agent: INVOICE_CHASER, tool: 'stripe', hold: 3400 },
        ],
    },
    {
        // Content takes the topic, writes it, waits for the green light before publishing, adapts it for the
        // social networks, and Support grabs the link for its replies.
        id: 'article',
        at: 26000,
        steps: [
            { agent: SEO_ANALYST, tool: 'ahrefs', hold: 4200 },
            // The article plan is made by two in the same box: a short-distance collaboration, so the gesture is
            // not reserved for long crossings. The step opens nothing (they decide, and the only line lit is the
            // one linking them).
            { agent: SEO_ANALYST, hold: 10000, with: BLOG_WRITER },
            { agent: BLOG_WRITER, tool: 'wordpress', hold: 4000, awaitHuman: 4200 },
            // The same topic goes out on the three networks. The agent hands off to nobody, it changes tool: its
            // three cables light up one after the other, and it is the only place in the backdrop where an agent
            // is seen holding several connections.
            { agent: SOCIAL_EDITOR, tool: 'x', hold: 3400 },
            { agent: SOCIAL_EDITOR, tool: 'instagram', hold: 3000 },
            { agent: SOCIAL_EDITOR, tool: 'tiktok', hold: 3600 },
            { agent: INBOX_TRIAGE, tool: 'intercom', hold: 3600 },
        ],
    },
    {
        // An invoice gets stuck: Revenue finds it in the unpaid table, waits for approval before chasing,
        // updates the CRM, and Growth reschedules a call.
        id: 'facture',
        at: 29000,
        steps: [
            { agent: INVOICE_CHASER, tool: 'google-sheets', hold: 3200 },
            { agent: INVOICE_CHASER, tool: 'stripe', hold: 4200, awaitHuman: 4000 },
            { agent: CRM_ENRICHER, tool: 'hubspot', hold: 3400 },
            { agent: MEETING_BOOKER, tool: 'google-calendar', hold: 3600 },
        ],
    },
    {
        // Support posts the answer in the channel, the inbox updates the canned reply.
        id: 'doc',
        at: 27000,
        steps: [
            { agent: TICKET_ROUTER, tool: 'slack', hold: 8400 },
            { agent: INBOX_TRIAGE, tool: 'notion', hold: 3600 },
        ],
    },
    {
        // End of day: Support reviews with Content what came up during the week. The thread exists mostly
        // for the end of the cycle, which without it had only two tiles lit for twenty seconds.
        id: 'bilan',
        at: 44000,
        steps: [
            { agent: TICKET_ROUTER, tool: 'linear', hold: 3400 },
            { agent: TICKET_ROUTER, hold: 11000, with: SEO_ANALYST },
            { agent: SEO_ANALYST, tool: 'ahrefs', hold: 3600 },
        ],
    },
    {
        // The sequence goes on: second touch on the leads who did not reply.
        id: 'suite',
        at: 45000,
        steps: [
            { agent: LEAD_SCRAPER, tool: 'linkedin', hold: 9000 },
            { agent: OUTREACH_WRITER, tool: 'gmail', hold: 3400 },
        ],
    },
]

// The handoff stays lit after departure: the recipient starts working while it glows, otherwise a
// line goes out and a second later a tile lights up, and the link between the two is lost.
const HANDOFF_MS = 1500
const HANDOFF_LEAD = 500
// Resuming after a human green light: the agent finishes its step before handing off, otherwise the
// wait ends on a fade and nobody can tell whether someone answered.
const RESUME_MS = 1300
// A collaboration must last long enough to be noticed, to follow the line from one end to the other
// and to understand that these two work together. A handoff is caught out of the corner of the eye; a
// collaboration is watched.
const COLLAB_MIN_MS = 10_000
// The status cycle is deliberately much slower than tool calls: a tile keeps its color for 10 to 30
// seconds while its cables can keep telling the steps of its work. The loop also leaves seven seconds
// of calm after the last link.
const CYCLE_PERIOD = 72_000

// Agents are not drawn at random in the square: each box names its figure and its orientation. That
// is what makes each cluster different without any looking thrown in: a free draw gives glued pairs
// and pairs at both ends, and it shows.
//
// The choice is not free either. It decides two things that cannot be seen by reading it: which
// agent takes the tip of its square, so which one gets cut by the edge of the frame, and how well the
// agents the script makes talk from one box to another stay aligned on an iso axis, so whether their
// handoff is a straight line or an elbow across the screen. auth-stage-board.test.ts holds both.
//
// Offsets are anchors of 2x2 blocks in a BOX_SPAN square, so bounded to BOX_SPAN - 2.
const LAYOUT_MAX = BOX_SPAN - AGENT_SPAN

const AGENT_LAYOUTS = {
    // aligned on the column axis: on screen, a diagonal toward the bottom right
    'iso-col': [{ col: 0, row: 1 }, { col: 3, row: 1 }],
    // aligned on the row axis: the opposite diagonal
    'iso-row': [{ col: 1, row: 0 }, { col: 1, row: 3 }],
    // one above the other on screen
    stacked: [{ col: 0, row: 0 }, { col: 3, row: 3 }],
    // side by side at the same height
    abreast: [{ col: 0, row: 3 }, { col: 3, row: 0 }],
    // three agents in a corner
    wedge: [{ col: 0, row: 0 }, { col: 3, row: 0 }, { col: 0, row: 3 }],
    // three agents in a staircase
    stair: [{ col: 0, row: 0 }, { col: 3, row: 1 }, { col: 0, row: 3 }],
    // two agents side by side, the third set back in the middle
    fork: [{ col: 0, row: 0 }, { col: 2, row: 2 }, { col: 3, row: 0 }],
} satisfies Record<string, GridPosition[]>

type AgentLayout = keyof typeof AGENT_LAYOUTS

// Quarter turn of the square, applied to the anchor of a block: the catalog stays short and each
// figure shows up from four angles.
function turned(offset: GridPosition, turns: number): GridPosition {
    let { col, row } = offset
    for (let i = 0; i < turns; i++) {
        const next = { col: row, row: LAYOUT_MAX - col }
        col = next.col
        row = next.row
    }
    return { col, row }
}

type PlacedAgent = StageAgent & { cell: GridPosition; boxId: string }
type PlacedBox = { box: StageBox; anchor: GridPosition; agents: PlacedAgent[] }
type PlacedConnector = { id: string; agentId: string; slug: ConnectorSlug; cell: GridPosition }

const connectorId = (agent: string, slug: ConnectorSlug) => `${agent}::${slug}`

function placeBox(box: StageBox): PlacedBox {
    const anchor = at(box.x, box.y, BOX_SPAN)
    const layout = AGENT_LAYOUTS[box.layout]
    if (layout.length !== box.agents.length) throw new Error(`[auth-stage-board] la figure « ${box.layout} » ne pose pas ${box.agents.length} coworkers`)

    return {
        box,
        anchor,
        agents: box.agents.map((agent, index) => {
            const offset = turned(layout[index], box.turns)
            return { ...agent, boxId: box.id, cell: { col: anchor.col + offset.col, row: anchor.row + offset.row } }
        }),
    }
}

// An agent's tools are not drawn: they are exactly the ones the script makes it open, in the order it
// opens them. No tile stays unlit for the whole cycle, and the number of tools varies from one box to
// another because their threads are not the same length.
function toolsByAgent(): Map<string, ConnectorSlug[]> {
    const out = new Map<string, ConnectorSlug[]>()
    const seen = new Set<ConnectorSlug>()

    for (const thread of THREADS) {
        for (const step of thread.steps) {
            if (!step.tool || seen.has(step.tool)) continue
            seen.add(step.tool)
            out.set(step.agent, [...(out.get(step.agent) ?? []), step.tool])
        }
    }

    return out
}

// The ring where a box's connectors land: outside, at exactly CONNECTOR_RING steps from the square,
// out of the form column, and in the band the framing leaves visible.
function ringAround(anchor: GridPosition): GridPosition[] {
    const out: GridPosition[] = []
    for (let col = anchor.col - CONNECTOR_RING; col <= anchor.col + BOX_SPAN - 1 + CONNECTOR_RING; col++) {
        for (let row = anchor.row - CONNECTOR_RING; row <= anchor.row + BOX_SPAN - 1 + CONNECTOR_RING; row++) {
            const cell = { col, row }
            if (blockDistance(anchor, BOX_SPAN, cell) !== CONNECTOR_RING) continue
            if (Math.abs(cellScreenX(cell)) < CENTER_KEEPOUT) continue
            if (Math.abs(cellScreenX(cell)) > CONNECTOR_KEEP_IN.x) continue
            if (Math.abs(cellScreenY(cell)) > CONNECTOR_KEEP_IN.y) continue
            out.push(cell)
        }
    }
    return out
}

// What we are ready to sacrifice, in order. A cable passing under a tile is the worst case: it
// disappears, and we no longer understand where it comes from. A crossing between two cables is ugly
// but stays readable. A crossing with a handoff is almost invisible, it is lit only for an instant.
const COST_UNDER_TILE = 1000
const COST_BLOCKS_CABLE = 1000
const COST_CROSSES_CABLE = 100
const COST_CROSSES_BEAM = 10

// A cable keeps the identity of its two ends: it necessarily touches the face of the agent it leaves
// and that of the connector it reaches, and these two contacts are not conflicts.
type CableRoute = AxisRoute & { targetId: string }

type Obstacles = {
    tiles: { id: string; position: GridPosition; span: number }[]
    cables: CableRoute[]
    beams: AxisRoute[]
}

const routeLength = (points: AxisRoute['points']) =>
    points.slice(1).reduce((total, point, index) => total + Math.abs(point.u - points[index].u) + Math.abs(point.v - points[index].v), 0)

// The price of a cell for a connector: what its cable would damage if placed there. The two tile
// tests are symmetric (the candidate cable against the tiles already placed, and the candidate tile
// against the cables already accepted), otherwise the last connector comes and sits right on the
// first one's cable.
function placementCost(route: AxisRoute, cell: GridPosition, agent: PlacedAgent, world: Obstacles) {
    let cost = 0

    for (const tile of world.tiles) {
        if (tile.id === agent.id) continue
        if (routeHitsBox(route.points, tileAxisBox(tile))) cost += COST_UNDER_TILE
    }

    const candidateBox = tileAxisBox({ position: cell, span: 1 })
    for (const cable of world.cables) {
        if (routeHitsBox(cable.points, candidateBox)) cost += COST_BLOCKS_CABLE
        if (routesCross(route, cable)) cost += COST_CROSSES_CABLE
    }

    for (const beam of world.beams) {
        if (routesCross(route, beam)) cost += COST_CROSSES_BEAM
    }

    return cost
}

// A connector lands anywhere on its box's ring, not in the corner its function would suggest: a tool
// plugs in where there is room. `world` is global to the board so that two neighboring boxes never
// fight over the same cell or the same corridor.
function placeConnectors(placed: PlacedBox, tools: Map<string, ConnectorSlug[]>, taken: GridPosition[], world: Obstacles): PlacedConnector[] {
    const ring = ringAround(placed.anchor)
    const out: PlacedConnector[] = []

    for (const agent of placed.agents) {
        for (const slug of tools.get(agent.id) ?? []) {
            const id = connectorId(agent.id, slug)

            // Total, deterministic order: hashUnit has only 10,000 buckets, and among about twenty candidates two
            // keys repeat often enough that we would otherwise depend on the stability of the sort.
            const candidates = ring
                .filter(cell => blockDistance(agent.cell, AGENT_SPAN, cell) <= CONNECTOR_REACH)
                .filter(cell => taken.every(other => chebyshev(other, cell) >= CONNECTOR_SPACING))
                .filter(cell => world.tiles.every(tile => blockDistance(tile.position, tile.span, cell) >= 1))
                .sort((a, b) => {
                    const delta = hashUnit(`${id}@${a.col},${a.row}`, 41) - hashUnit(`${id}@${b.col},${b.row}`, 41)
                    return delta !== 0 ? delta : a.col - b.col || a.row - b.row
                })

            let best: { cell: GridPosition; route: CableRoute; score: number } | null = null

            for (const cell of candidates.length > 0 ? candidates : ring) {
                const route: CableRoute = {
                    points: routeBetween({ position: agent.cell, span: AGENT_SPAN }, { position: cell, span: 1 }),
                    sourceId: agent.id,
                    targetId: id,
                }
                const cost = placementCost(route, cell, agent, world)
                // At equal price, the shortest cable wins.
                const score = cost * 64 + routeLength(route.points)
                if (best === null || score < best.score) best = { cell, route, score }
                // A cell that damages nothing is taken without looking further.
                if (cost === 0) break
            }

            if (best === null) continue

            taken.push(best.cell)
            world.tiles.push({ id, position: best.cell, span: 1 })
            world.cables.push(best.route)
            out.push({ id, agentId: agent.id, slug, cell: best.cell })
        }
    }

    return out
}

// The board lands in two waves: agents one after the other, then connectors, each followed by its
// cable plugging in. Same values as the templates board, so both surfaces arrive at the same pace.
// The jitter is deterministic (hashUnit), not Math.random: the module also runs during server
// rendering.
const AGENT_STEP = 110
const CONNECTOR_GAP = 220
const CONNECTOR_STEP = 80
const CONNECTOR_JITTER = 70
const CABLE_LAG = 380
// The last cable ends just before its connector finishes dropping. So we still leave a real silence
// after it plugs in: the last block has time to touch the ground, then the board breathes before the
// first agent starts working.
const STAGE_SETTLE_MS = 900

// A link's identity as TileLinks rebuilds it, so a caller can designate one.
export function stageLinkId(source: string, target: string) {
    return `${source}->${target}`
}

// A frame: everything that changes at a given instant. Changes are grouped by date so the reader has
// only one render to do when three agents move together.

export type StageStatus = 'working' | 'waiting_human' | 'idle'
// The links the agent lights at this instant, not just one: during a collaboration it holds both the
// call to its tool and the beam to its partner. Status and links are independent: an agent keeps the
// same status while it changes tool.
export type StageChange = { agent: string; status?: StageStatus; links?: string[] }
export type StageFrame = { at: number; changes: StageChange[] }
export type StageScript = {
    frames: StageFrame[]
    // The loop: the whole cycle replayed identically, after a silence.
    period: number
    // The backdrop finishes landing before the scenario starts: an agent cannot light a cable that is
    // still retracted.
    startAt: number
}

// The space is the box's square, as it is: it does not tighten around its agents, otherwise two
// agents drawn side by side would give a box half the size of its neighbor.
const space = (id: string, name: string, anchor: GridPosition): SpacePublic => ({
    id,
    workspace_id: 1,
    name,
    col_start: anchor.col,
    row_start: anchor.row,
    col_end: anchor.col + BOX_SPAN - 1,
    row_end: anchor.row + BOX_SPAN - 1,
    created_at: null,
})

export type AuthStage = {
    tiles: Tile[]
    links: TileLink[]
    containers: Container[]
    agentIds: string[]
    dropDelays: Map<string, number>
    appearDelays: Map<string, number>
    script: StageScript
}

// The agent-to-agent links the script asks for, deduplicated: handoffs and collaborations. Two
// threads making the same relay share the same beam, and a collaboration followed by its handoff
// lights only one, the same one, from the start of their joint work to the end of the relay.
function agentBeamPairs(): { source: string; target: string }[] {
    const seen = new Set<string>()
    const out: { source: string; target: string }[] = []

    const add = (source: string, target: string) => {
        if (source === target) return
        const key = stageLinkId(source, target)
        if (seen.has(key)) return
        seen.add(key)
        out.push({ source, target })
    }

    for (const thread of THREADS) {
        thread.steps.forEach((step, index) => {
            if (step.with) add(step.agent, step.with)
            const next = thread.steps[index + 1]
            if (next) add(step.agent, next.agent)
        })
    }

    return out
}

// What a thread does not say by itself and cannot be seen by rereading it. Like assertNoOverlap,
// these checks depend only on the module: an error breaks at the first import, in tests as in the
// build, never in front of a visitor.
function assertThreadsAreSound(cast: Set<string>) {
    for (const thread of THREADS) {
        for (const step of thread.steps) {
            if (!cast.has(step.agent)) throw new Error(`[auth-stage-board] « ${thread.id} » réveille ${step.agent}, absent du cast`)
            if (!step.with) continue
            if (!cast.has(step.with)) throw new Error(`[auth-stage-board] « ${thread.id} » fait collaborer ${step.agent} avec ${step.with}, absent du cast`)
            if (step.with === step.agent) throw new Error(`[auth-stage-board] « ${thread.id} » fait collaborer ${step.agent} avec lui-même`)
            if (step.hold < COLLAB_MIN_MS)
                throw new Error(`[auth-stage-board] la collaboration ${step.agent} + ${step.with} de « ${thread.id} » ne tient que ${step.hold}ms`)
            // An outstretched hand stops its agent: the partner would stay lit at the end of a beam nobody pulls
            // anymore.
            if (step.awaitHuman) throw new Error(`[auth-stage-board] la collaboration ${step.agent} + ${step.with} de « ${thread.id} » attend aussi un humain`)
        }
    }
}

// The thread unrolled into dated frames. A step lights its agent's tool; an awaited green light puts
// it in `waiting_human` then makes it resume; an agent change lights the handoff, wakes the recipient
// while it glows, and turns the sender off behind.
type DatedChange = StageChange & { at: number }
// The time during which a thread holds an agent, from its first step to the end of its handoff. Two
// threads overlapping on the same agent produce a tile that goes out in the middle of a step, and a
// handoff pulled by someone who no longer works.
type AgentSpan = { thread: string; agent: string; from: number; to: number }

function compileThread(thread: ScriptThread, cableOf: (agent: string, tool: ConnectorSlug) => string | null): { changes: DatedChange[]; spans: AgentSpan[] } {
    const changes: DatedChange[] = []
    const spans: AgentSpan[] = []
    let t = thread.at
    let openedAt = t

    thread.steps.forEach((step, index) => {
        const startedAt = t
        const cable = step.tool ? cableOf(step.agent, step.tool) : null
        const collab = step.with ? stageLinkId(step.agent, step.with) : null
        const lit = [cable, collab].filter((id): id is string => id !== null)
        if (index === 0 || thread.steps[index - 1].agent !== step.agent) openedAt = t

        changes.push({ at: t, agent: step.agent, status: 'working', links: lit })
        // The partner starts working with it, on the same beam: the link carries the collaboration, neither
        // of them holds it alone.
        if (step.with && collab) changes.push({ at: t, agent: step.with, status: 'working', links: [collab] })
        t += step.hold

        if (step.awaitHuman) {
            changes.push({ at: t, agent: step.agent, status: 'waiting_human', links: [] })
            t += step.awaitHuman
            changes.push({ at: t, agent: step.agent, status: 'working', links: lit })
            t += RESUME_MS
        }

        const next = thread.steps[index + 1]

        if (step.with) {
            // A partner who picks up the thread afterwards does not go out: its tile would flicker between the
            // joint work and its own step, half a beat apart.
            if (next?.agent !== step.with) changes.push({ at: t, agent: step.with, status: 'idle', links: [] })
            spans.push({ thread: thread.id, agent: step.with, from: startedAt, to: t })
        }

        if (!next) {
            changes.push({ at: t, agent: step.agent, status: 'idle', links: [] })
            spans.push({ thread: thread.id, agent: step.agent, from: openedAt, to: t })
            return
        }
        if (next.agent === step.agent) return

        // After a collaboration, the handoff happens on the beam already lit: the line does not go out to
        // light up again, it stays taut until the sender lets go.
        changes.push({ at: t, agent: step.agent, status: 'working', links: [stageLinkId(step.agent, next.agent)] })
        changes.push({ at: t + HANDOFF_MS, agent: step.agent, status: 'idle', links: [] })
        spans.push({ thread: thread.id, agent: step.agent, from: openedAt, to: t + HANDOFF_MS })
        t += HANDOFF_LEAD
    })

    return { changes, spans }
}

// Two threads relaying on the same agent do not touch either: to the millisecond, one turns it off
// while the other turns it on, and the writing order of the threads decides which wins. So the next
// thread starts clearly after the previous one.
const SPAN_GAP_MS = 500

// Tool calls keep their own tempo, but tile colors follow this slow score. At the opening, Growth
// starts alone, then Content and Support wake up at irregular intervals; the fourth agent only
// arrives with the first handoff. This avoids the "hop" of several tiles all switching to working on
// the same frame. After that each stretch lasts 10 to 30 seconds, including at the seam between two
// cycles.
const STATUS_CHANGES: DatedChange[] = [
    { at: 2_200, agent: SEO_ANALYST, status: 'working' },
    { at: 12_200, agent: SEO_ANALYST, status: 'waiting_human' },
    { at: 24_200, agent: SEO_ANALYST, status: 'working' },
    { at: 36_200, agent: SEO_ANALYST, status: 'idle' },
    { at: 60_200, agent: SEO_ANALYST, status: 'working' },

    { at: 0, agent: LEAD_SCRAPER, status: 'working' },
    { at: 12_000, agent: LEAD_SCRAPER, status: 'idle' },
    { at: 38_000, agent: LEAD_SCRAPER, status: 'working' },
    { at: 50_000, agent: LEAD_SCRAPER, status: 'idle' },

    { at: 4_800, agent: INBOX_TRIAGE, status: 'working' },
    { at: 16_800, agent: INBOX_TRIAGE, status: 'idle' },
    { at: 37_800, agent: INBOX_TRIAGE, status: 'working' },
    { at: 49_800, agent: INBOX_TRIAGE, status: 'idle' },
    { at: 69_800, agent: INBOX_TRIAGE, status: 'working' },

    { at: 8_000, agent: OUTREACH_WRITER, status: 'working' },
    { at: 20_000, agent: OUTREACH_WRITER, status: 'idle' },
    { at: 32_000, agent: OUTREACH_WRITER, status: 'working' },
    { at: 44_000, agent: OUTREACH_WRITER, status: 'waiting_human' },
    { at: 56_000, agent: OUTREACH_WRITER, status: 'working' },
    { at: 68_000, agent: OUTREACH_WRITER, status: 'idle' },

    { at: 12_000, agent: TICKET_ROUTER, status: 'working' },
    { at: 24_000, agent: TICKET_ROUTER, status: 'idle' },
    { at: 48_000, agent: TICKET_ROUTER, status: 'working' },
    { at: 60_000, agent: TICKET_ROUTER, status: 'idle' },

    { at: 0, agent: INVOICE_CHASER, status: 'idle' },
    { at: 12_000, agent: INVOICE_CHASER, status: 'working' },
    { at: 24_000, agent: INVOICE_CHASER, status: 'idle' },
    { at: 40_000, agent: INVOICE_CHASER, status: 'working' },
    { at: 50_000, agent: INVOICE_CHASER, status: 'waiting_human' },
    { at: 62_000, agent: INVOICE_CHASER, status: 'working' },

    { at: 14_000, agent: CRM_ENRICHER, status: 'working' },
    { at: 26_000, agent: CRM_ENRICHER, status: 'idle' },
    { at: 50_000, agent: CRM_ENRICHER, status: 'working' },
    { at: 62_000, agent: CRM_ENRICHER, status: 'idle' },

    { at: 0, agent: BLOG_WRITER, status: 'idle' },
    { at: 16_000, agent: BLOG_WRITER, status: 'working' },
    { at: 28_000, agent: BLOG_WRITER, status: 'idle' },
    { at: 42_000, agent: BLOG_WRITER, status: 'working' },
    { at: 52_000, agent: BLOG_WRITER, status: 'waiting_human' },
    { at: 62_000, agent: BLOG_WRITER, status: 'working' },

    { at: 18_000, agent: SOCIAL_EDITOR, status: 'working' },
    { at: 30_000, agent: SOCIAL_EDITOR, status: 'idle' },
    { at: 54_000, agent: SOCIAL_EDITOR, status: 'working' },
    { at: 66_000, agent: SOCIAL_EDITOR, status: 'idle' },

    { at: 20_000, agent: MEETING_BOOKER, status: 'working' },
    { at: 34_000, agent: MEETING_BOOKER, status: 'idle' },
    { at: 60_000, agent: MEETING_BOOKER, status: 'working' },
    { at: 70_000, agent: MEETING_BOOKER, status: 'idle' },
]

// The one constraint thread writing must respect, and the one that cannot be seen by rereading:
// two threads never hold the same agent at the same time. The computation depends only on the
// module's constants, so a faulty offset breaks at the first import, in tests as in the build, never
// in front of a visitor.
function assertNoOverlap(spans: AgentSpan[]) {
    const byAgent = new Map<string, AgentSpan[]>()
    for (const span of spans) byAgent.set(span.agent, [...(byAgent.get(span.agent) ?? []), span])

    for (const [agent, own] of byAgent) {
        const sorted = [...own].sort((a, b) => a.from - b.from)
        for (let i = 1; i < sorted.length; i++) {
            if (sorted[i].from >= sorted[i - 1].to + SPAN_GAP_MS) continue
            throw new Error(`[auth-stage-board] ${agent} est tenu par « ${sorted[i - 1].thread} » et « ${sorted[i].thread} » en même temps`)
        }
    }
}

export function buildAuthStage(): AuthStage {
    const tiles: Tile[] = []
    const links: TileLink[] = []
    const containers: Container[] = []
    const agentIds: string[] = []
    const dropDelays = new Map<string, number>()
    const appearDelays = new Map<string, number>()

    const boxes = BOXES.map(placeBox)
    const allAgents = boxes.flatMap(placed => placed.agents)

    // Agents and the links they draw between them are placed first: they are the obstacles the cables
    // will have to avoid, and they are fully determined once the agents have their cell.
    const world: Obstacles = {
        tiles: allAgents.map(agent => ({ id: agent.id, position: agent.cell, span: AGENT_SPAN })),
        cables: [],
        beams: [],
    }

    const cellOf = new Map(allAgents.map(agent => [agent.id, agent.cell]))
    assertThreadsAreSound(new Set(cellOf.keys()))
    const agentBeams = agentBeamPairs()

    for (const beam of agentBeams) {
        world.beams.push({
            points: routeBetween({ position: cellOf.get(beam.source)!, span: AGENT_SPAN }, { position: cellOf.get(beam.target)!, span: AGENT_SPAN }),
            sourceId: beam.source,
        })
    }

    const tools = toolsByAgent()
    const takenCells: GridPosition[] = []
    const connectors = boxes.flatMap(placed => placeConnectors(placed, tools, takenCells, world))
    const connectorWave = allAgents.length * AGENT_STEP + CONNECTOR_GAP
    let connectorIndex = 0

    for (const { box, anchor, agents } of boxes) {
        containers.push(containerFromSpace(space(box.id, box.name, anchor)))

        for (const agent of agents) {
            tiles.push({
                id: agent.id,
                position: agent.cell,
                span: AGENT_SPAN,
                containerId: box.id,
                style: agentTileStyle('idle', agent.name),
                ariaLabel: agent.name,
                // A backdrop is not clickable: otherwise the tile would be a button, and tabbing from the form would
                // wander over twenty diamonds.
                selectable: false,
            })
            const drop = agentIds.length * AGENT_STEP
            agentIds.push(agent.id)
            dropDelays.set(agent.id, drop)
        }
    }

    const placedTools = new Set<string>()
    let boardReady = 0

    for (const connector of connectors) {
        const service = CONNECTORS[connector.slug]

        tiles.push({
            id: connector.id,
            position: connector.cell,
            span: 1,
            style: connectorTileStyle(service.icon),
            // Setting `highlight: true` on a catalog entry is enough to light its halo everywhere the tool
            // appears on the stage.
            highlighted: 'highlight' in service && service.highlight === true,
            ariaLabel: service.name,
            selectable: false,
        })

        const drop = Math.round(connectorWave + connectorIndex * CONNECTOR_STEP + (hashUnit(connector.id, 7) - 0.5) * CONNECTOR_JITTER)
        dropDelays.set(connector.id, drop)

        const appear = drop + CABLE_LAG
        links.push({ source: connector.agentId, target: connector.id, variant: 'cable' })
        appearDelays.set(stageLinkId(connector.agentId, connector.id), appear)
        placedTools.add(connector.id)
        boardReady = Math.max(boardReady, appear + CABLE_DRAW_MS)
        connectorIndex++
    }

    // Each cable also carries its beam: the plumbing stays plugged in, and the call lights up on top of it
    // for as long as the agent holds its tool. Both links share the pair, TileLinks tells them apart by
    // their variant.
    for (const connector of connectors) links.push({ source: connector.agentId, target: connector.id, variant: 'beam' })
    for (const beam of agentBeams) links.push({ source: beam.source, target: beam.target, variant: 'beam' })

    // A tool the greedy placement could not place must not stay cited by the script: the step would work
    // in a void instead of lighting a cable.
    const cableOf = (agent: string, tool: ConnectorSlug) => {
        const id = connectorId(agent, tool)
        return placedTools.has(id) ? stageLinkId(agent, id) : null
    }

    const compiled = THREADS.map(thread => compileThread(thread, cableOf))
    assertNoOverlap(compiled.flatMap(thread => thread.spans))

    const linkChanges = compiled.flatMap(thread => thread.changes).map(({ at, agent, links }) => ({ at, agent, links }))
    const frames: StageFrame[] = []
    for (const change of [...linkChanges, ...STATUS_CHANGES].sort((a, b) => a.at - b.at)) {
        const last = frames[frames.length - 1]
        if (last && last.at === change.at) last.changes.push(change)
        else frames.push({ at: change.at, changes: [change] })
    }

    if (process.env.NODE_ENV !== 'production') warnOnCrossings(world)

    return { tiles, links, containers, agentIds, dropDelays, appearDelays, script: { frames, period: CYCLE_PERIOD, startAt: boardReady + STAGE_SETTLE_MS } }
}

// The backdrop's invariant, rechecked on the finished board: no cable crosses another, none
// disappears under a tile. The greedy placement achieves it on the current cast, but it degrades
// instead of failing: this is what will warn the day someone adds one tool too many.
function warnOnCrossings(world: Obstacles) {
    const problems: string[] = []

    for (let i = 0; i < world.cables.length; i++) {
        for (let j = i + 1; j < world.cables.length; j++) {
            if (routesCross(world.cables[i], world.cables[j])) problems.push(`câbles ${i} et ${j} se croisent`)
        }
        for (const tile of world.tiles) {
            if (tile.id === world.cables[i].sourceId || tile.id === world.cables[i].targetId) continue
            if (routeHitsBox(world.cables[i].points, tileAxisBox(tile))) problems.push(`le câble ${i} passe sous ${tile.id}`)
        }
    }

    if (problems.length > 0) console.warn(`[auth-stage-board] ${problems.length} conflits de tracé:`, problems)
}
