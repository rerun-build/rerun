import { COWORKER_EYES, COWORKER_MOUTHS, COWORKER_QUICK_COLORS, type CoworkerLook } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { SPACE_PITCH, SPACE_SIZE } from '@/lib/board/space-layout'
import type { BOARD_AGENT_COLUMNS } from '@/lib/board/types'

// Northwind, the workspace the hero of rerun.build shows: a 12-person agency, made up from top to
// bottom. Every date is counted back from the visit, so nothing ever reads « 39d ».

type Tables = Database['public']['Tables']
type Row<T extends keyof Tables> = Tables[T]['Row']
// What the workspace reads of a coworker: the board's columns, its kind and the status the demo's health poll answers.
export type AgentRow = Pick<Row<'agents'>, (typeof BOARD_AGENT_COLUMNS)[number] | 'kind' | 'status'>

const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

// Far above any real workspace, so nothing the browser kept for a real one ever matches it.
export const WORKSPACE_ID = 2_000_000_000
export const USER_ID = '00000000-0000-4000-8000-00000000a1e1'
export const USER_EMAIL = 'alex@northwind.example'
export const USER_NAME = 'Alex Rivera'

export const TEAMMATES = [
    { userId: USER_ID, email: USER_EMAIL, name: USER_NAME, role: 'admin', roleId: 'role-admin' },
    { userId: '00000000-0000-4000-8000-00000000a1e2', email: 'sam@northwind.example', name: 'Sam Lee', role: 'member', roleId: 'role-manager' },
    { userId: '00000000-0000-4000-8000-00000000a1e3', email: 'priya@northwind.example', name: 'Priya Shah', role: 'member', roleId: 'role-member' },
    { userId: '00000000-0000-4000-8000-00000000a1e4', email: 'jordan@northwind.example', name: 'Jordan Kim', role: 'member', roleId: 'role-billing' },
] as const

const MARKETING_BOX = '00000000-0000-4000-8000-0000000b0001'
const OPERATIONS_BOX = '00000000-0000-4000-8000-0000000b0002'
const SALES_BOX = '00000000-0000-4000-8000-0000000b0003'
const SUPPORT_BOX = '00000000-0000-4000-8000-0000000b0004'

type Status = 'idle' | 'working' | 'waiting_human' | 'offline'

type Seed = { name: string; status: Status; title: string; last: string; since: number; box: string }

const SEEDS: Seed[] = [
    { name: 'Content Marketer', status: 'waiting_human', title: 'LinkedIn post ready to publish', last: 'Draft ready', since: 0.2 * MINUTE, box: MARKETING_BOX },
    { name: 'Customer Support', status: 'waiting_human', title: 'Refund request from Brume, $240', last: 'Refund to approve', since: 4 * MINUTE, box: SUPPORT_BOX },
    { name: 'Executive Assistant', status: 'waiting_human', title: 'Thursday: 2 meetings overlap', last: 'Pick one', since: HOUR, box: SUPPORT_BOX },
    { name: 'SEO Consultant', status: 'waiting_human', title: '3 pages dropped in rankings this week', last: 'Fixes ready', since: 8 * MINUTE, box: MARKETING_BOX },
    { name: 'B2B Sales Rep', status: 'waiting_human', title: 'Approve the follow-up for Brume', last: 'Approve', since: HOUR, box: SALES_BOX },
    { name: 'Recruiter', status: 'waiting_human', title: 'React developer: 8 profiles shortlisted', last: 'Shortlist ready', since: 3 * MINUTE, box: OPERATIONS_BOX },
    { name: 'Social Media Manager', status: 'working', title: 'Scheduling this week’s posts', last: 'Posting', since: 12 * MINUTE, box: MARKETING_BOX },
    { name: 'Accounts Receivable', status: 'idle', title: 'December invoices', last: '6 unpaid invoices chased, 2 already paid.', since: 12 * HOUR, box: OPERATIONS_BOX },
    { name: 'Bookkeeper', status: 'idle', title: 'November close', last: 'The books for November are closed.', since: 5 * HOUR, box: OPERATIONS_BOX },
    { name: 'Market Watcher', status: 'idle', title: 'Competitor prices', last: 'Acme cut its Pro plan by 20%.', since: 40 * MINUTE, box: SALES_BOX },
    { name: 'Office Manager', status: 'idle', title: 'Office supplies', last: 'Order placed, delivery on Monday.', since: 26 * HOUR, box: OPERATIONS_BOX },
]

const idOf = (index: number) => `00000000-0000-4000-8000-${String(index + 101).padStart(12, '0')}`
const sessionIdOf = (agentIndex: number, thread: number) => `00000000-0000-4000-9000-${String(agentIndex * 100 + thread + 1).padStart(12, '0')}`

// One face and one colour per coworker, the same in the list, the card and the thread.
const lookOf = (index: number): CoworkerLook => ({
    eyes: COWORKER_EYES[(index * 5) % COWORKER_EYES.length],
    mouth: COWORKER_MOUTHS[(index * 3) % COWORKER_MOUTHS.length],
    color: COWORKER_QUICK_COLORS[index % COWORKER_QUICK_COLORS.length],
    material: 'classic',
})

// A 2 by 2 lattice of Boxes, one empty cell between them, as the board lays out the Boxes it creates.
const BOXES = [
    { id: MARKETING_BOX, name: 'Marketing', col: 0, row: 0 },
    { id: SALES_BOX, name: 'Sales', col: 1, row: 0 },
    { id: SUPPORT_BOX, name: 'Support', col: 0, row: 1 },
    { id: OPERATIONS_BOX, name: 'Operations', col: 1, row: 1 },
]

// A coworker covers 2 by 2 cells: up to four of them per Box, one cell from its edge and two apart.
const SLOTS = [
    { col: 1, row: 1 },
    { col: 5, row: 1 },
    { col: 1, row: 5 },
    { col: 5, row: 5 },
]

const originOf = (boxId: string) => {
    const box = BOXES.find(candidate => candidate.id === boxId) ?? BOXES[0]
    return { col: box.col * SPACE_PITCH, row: box.row * SPACE_PITCH }
}

export const SPACES: Row<'spaces'>[] = BOXES.map((box, index) => {
    const origin = originOf(box.id)
    return {
        id: box.id,
        name: box.name,
        col_start: origin.col,
        row_start: origin.row,
        col_end: origin.col + SPACE_SIZE - 1,
        row_end: origin.row + SPACE_SIZE - 1,
        sidebar_order: index,
        workspace_id: WORKSPACE_ID,
        created_at: ago(40 * 24 * HOUR),
        visibility: 'workspace',
    } as Row<'spaces'>
})

export const SPACE_IDS = BOXES.map(box => box.id)

export const AGENTS: AgentRow[] = SEEDS.map((seed, index) => {
    const inBox = SEEDS.slice(0, index).filter(other => other.box === seed.box).length
    const origin = originOf(seed.box)
    return {
        id: idOf(index),
        name: seed.name,
        handle: seed.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        description: `${seed.name} of Northwind`,
        template_id: null,
        status: seed.status,
        col: origin.col + SLOTS[inBox].col,
        row: origin.row + SLOTS[inBox].row,
        workspace_id: WORKSPACE_ID,
        space_id: seed.box,
        created_at: ago(40 * 24 * HOUR),
        disabled_at: null,
        disabled_reason: null,
        sidebar_order: inBox,
        look: lookOf(index),
        kind: 'coworker',
    }
})

export const coworkerNamed = (name: string) => AGENTS.find(agent => agent.name === name) ?? AGENTS[0]

type ThreadSeed = { title: string; source: 'dashboard' | 'schedule' | 'agent'; firstMessage: string | null; automationName: string | null; hours: number; status?: Status }

const asked = (title: string, firstMessage: string, hours: number): ThreadSeed => ({ title, source: 'dashboard', firstMessage, automationName: null, hours })
const scheduled = (title: string, automationName: string, hours: number): ThreadSeed => ({ title, source: 'schedule', firstMessage: null, automationName, hours })
const waiting = (title: string, hours: number): ThreadSeed => ({ title, source: 'dashboard', firstMessage: null, automationName: null, hours, status: 'waiting_human' })
const running = (title: string, hours: number): ThreadSeed => ({ title, source: 'dashboard', firstMessage: null, automationName: null, hours, status: 'working' })

const THREADS: ThreadSeed[][] = [
    [scheduled('Blog post: “How agencies price retainers”, draft ready', 'Weekly article', 26), asked('Repurpose the webinar into 3 posts', 'Turn Tuesday’s webinar into three LinkedIn posts, one per key idea. Keep my tone.', 5), waiting('LinkedIn post ready to publish', 0.01)],
    [scheduled('Inbox triage: 23 tickets answered, 2 escalated', 'Support inbox', 9), asked('Update the refund policy article', 'Our refund window is now 30 days. Update the help article and the saved replies.', 4), waiting('Refund request from Brume, $240', 0.07)],
    [scheduled('Morning brief: 4 meetings, 2 decisions', 'Daily brief', 22), asked('Book the team offsite', 'Find a venue near Lisbon for 12 people, March 12 to 14, under $6k. Three options.', 6), waiting('Thursday: 2 meetings overlap', 1)],
    [scheduled('Ranking report: 41 keywords up, 3 pages down', 'Weekly rankings', 30), asked('Brief for the pricing page', 'Write the SEO brief for our new pricing page: target keyword, outline, and the questions people ask.', 8), waiting('3 pages dropped in rankings this week', 0.15)],
    [
        scheduled('Weekly prospecting: 12 new leads in fintech', 'Monday prospecting', 20),
        { title: 'Halden is paid up, open to an upsell', source: 'agent', firstMessage: null, automationName: null, hours: 20 },
        scheduled('CRM sync: 48 contacts updated, 6 deals moved', 'CRM hygiene', 8),
        scheduled('Pipeline review: $84k open, 3 deals at risk', 'Pipeline review', 7),
        asked('Prepare the call with Nordic Labs', 'I have a call with Nordic Labs tomorrow at 10. Can you pull their last emails, the deal history and three questions I should ask?', 3),
        asked('Follow-up for the webinar leads', 'Write a 3-step follow-up for the 40 people who joined Tuesday’s webinar. Short, no hard sell, and send me the first one to approve.', 1),
        waiting('Approve the follow-up for Brume', 1),
    ],
    [scheduled('New applicants: 14 for the React role', 'Daily screening', 21), asked('Write the job post for a designer', 'We need a senior product designer, remote in Europe. Write the job post and publish it on LinkedIn.', 7), waiting('React developer: 8 profiles shortlisted', 0.05)],
    [scheduled('Weekly calendar: 9 posts across LinkedIn and X', 'Content calendar', 28), asked('Answer the comments on yesterday’s post', 'Reply to the comments on yesterday’s LinkedIn post. Thank people, answer the questions, skip the spam.', 2), running('Scheduling this week’s posts', 0.2)],
    [scheduled('Overdue invoices: 6 reminders sent', 'Invoice chasing', 12), scheduled('Payments received: Halden and Brume, $9,400', 'Payment check', 12), asked('Statement for Nordic Labs', 'Send Nordic Labs a statement of their open invoices, with a polite note.', 13)],
    [scheduled('November close: books closed, 2 receipts missing', 'Month-end close', 5)],
    [scheduled('Competitor prices: Acme cut its Pro plan by 20%', 'Daily watch', 0.7), scheduled('New feature at a competitor of Halden', 'Daily watch', 25)],
    [asked('Order office supplies', 'We’re out of printer paper and coffee. Order the usual for next week.', 26)],
]

export const SESSIONS: Row<'sessions'>[] = THREADS.flatMap((threads, agentIndex) =>
    threads.map((thread, index) => {
        const last = index === threads.length - 1
        const seed = SEEDS[agentIndex]
        return {
            id: sessionIdOf(agentIndex, index),
            agent_id: idOf(agentIndex),
            engine_session_id: `demo-${agentIndex}-${index}`,
            title: thread.title,
            status: thread.status ?? 'idle',
            source: thread.source,
            kind: 'thread',
            first_message: thread.firstMessage,
            automation_name: thread.automationName,
            origin_agent_id: thread.source === 'agent' ? idOf(7) : null,
            owner_user_id: USER_ID,
            outcome: 'done',
            last_message: last ? seed.last : null,
            last_message_from: 'agent',
            last_message_author_id: null,
            last_message_at: ago(thread.hours * HOUR),
            created_at: ago(thread.hours * HOUR + 5 * MINUTE),
            updated_at: ago(thread.hours * HOUR),
            archived_at: null,
            channel: null,
            channel_run_id: null,
            general_reset_at: null,
            limit_resumes_at: null,
        } as Row<'sessions'>
    }),
)

export const sessionsOf = (agentId: string) => SESSIONS.filter(session => session.agent_id === agentId)

export type DemoMessage = { from: 'user' | 'assistant'; text: string }

// What a few threads say when they are opened. The others open on their first message and its answer.
const CONVERSATIONS: Record<string, DemoMessage[]> = {
    'Approve the follow-up for Brume': [
        { from: 'assistant', text: 'Brume hasn’t answered the proposal in 9 days. I drafted a short follow-up with the case study they asked about. Shall I send it?' },
        { from: 'user', text: 'Yes, and offer a call on Thursday.' },
        { from: 'assistant', text: 'Sent, with two slots on Thursday. I’ll tell you as soon as they answer.' },
    ],
    'Prepare the call with Nordic Labs': [
        { from: 'user', text: 'Prepare the call with Nordic Labs: their last emails, the deal history and three questions.' },
        { from: 'assistant', text: 'The brief is in the shared folder. Their main worry is onboarding time, so I put that question first.' },
    ],
    'Pipeline review: $84k open, 3 deals at risk': [
        { from: 'assistant', text: '$84k is open across 11 deals. Three haven’t moved in two weeks: Brume, Halden and Fjord.' },
        { from: 'user', text: 'Draft a follow-up for each.' },
        { from: 'assistant', text: 'Done, they’re waiting for your approval in each conversation.' },
    ],
    'Weekly prospecting: 12 new leads in fintech': [
        { from: 'assistant', text: '12 new leads in fintech this week, all with a verified email. 4 match your best clients.' },
        { from: 'user', text: 'Start with those 4.' },
    ],
}

export function conversationOf(session: Row<'sessions'>): DemoMessage[] {
    const known = CONVERSATIONS[session.title]
    if (known) return known
    const opening = session.first_message ?? session.title
    return [
        { from: 'user', text: opening },
        { from: 'assistant', text: session.last_message ?? 'Done. Everything is in the shared folder.' },
    ]
}

export const WORKSPACE = {
    id: WORKSPACE_ID,
    name: 'Northwind',
    icon_url: null,
    plan: 'pro',
    stripe_customer_id: null,
    billing_currency: 'usd',
    max_agents: 25,
    max_seats: 12,
    model_access: 'all',
    custom_integrations: true,
    subscription_status: 'active',
    current_period_end: ago(-18 * 24 * HOUR),
    trial_ends_at: null,
    rerun_used_micros: 41_200_000,
    rerun_budget_micros: 100_000_000,
    rerun_topup_micros: 0,
    rerun_period_anchor: ago(12 * 24 * HOUR),
    rerun_credit_paused_at: null,
    onboarded_at: ago(40 * 24 * HOUR),
    boxes_archived_at: null,
    asleep_at: null,
    pause_starts_at: null,
    pause_ends_at: null,
    locale: 'en',
    timezone: 'Europe/London',
    organization_id: null,
    billing_provider: 'stripe',
    subscription_cancel_at: null,
    session_replays: true,
} as const

export const USER = {
    id: USER_ID,
    created_at: ago(40 * 24 * HOUR),
    workspace_id: WORKSPACE_ID,
    email_notification_prefs: null,
    signed_up_at: ago(40 * 24 * HOUR),
    locale: 'en',
} as const

export const FOREMAN_ID = '00000000-0000-4000-8000-0000000f0001'

export const FOREMAN_ROW = {
    ...AGENTS[0],
    id: FOREMAN_ID,
    name: 'Chief of Staff',
    handle: 'chief_of_staff',
    description: 'Runs Northwind with you',
    kind: 'foreman',
    space_id: null,
    look: null,
} satisfies AgentRow

const FOREMAN_THREADS: { title: string; hours: number; messages: DemoMessage[] }[] = [
    {
        title: 'Morning check-in',
        hours: 0.5,
        messages: [
            { from: 'assistant', text: 'Good morning Alex. Six coworkers are waiting on you: a LinkedIn post, a $240 refund, two meetings that overlap on Thursday, SEO fixes, the follow-up for Brume and a React shortlist.' },
            { from: 'user', text: 'Start with the refund.' },
            { from: 'assistant', text: 'Brume asks for $240 back on the December retainer: two deliverables slipped by a week. Customer Support suggests approving it with a note. It’s in Customer Support’s conversation.' },
        ],
    },
    {
        title: 'Plan the January launch',
        hours: 20,
        messages: [
            { from: 'user', text: 'We launch the new retainer offer on January 12. Who does what?' },
            { from: 'assistant', text: 'Content Marketer writes the announcement and three posts, SEO Consultant ships the landing page brief, B2B Sales Rep emails the 40 warmest leads the same morning. I’ll check in with each of them on the 8th.' },
        ],
    },
    {
        title: 'Weekly recap: 31 tasks done',
        hours: 46,
        messages: [{ from: 'assistant', text: 'Your coworkers closed 31 tasks this week. Highlights: $9,400 collected, 12 qualified leads, and the November books closed two days early.' }],
    },
]

export const FOREMAN_GENERAL_ID = '00000000-0000-4000-9000-0000000f0000'

export const FOREMAN_SESSIONS: { row: Row<'sessions'>; messages: DemoMessage[] }[] = FOREMAN_THREADS.map((thread, index) => ({
    messages: thread.messages,
    row: {
        ...SESSIONS[0],
        id: `00000000-0000-4000-9000-0000000f${String(index + 1).padStart(4, '0')}`,
        agent_id: FOREMAN_ID,
        engine_session_id: `demo-foreman-${index}`,
        title: thread.title,
        status: 'idle',
        source: index === 0 ? 'schedule' : 'dashboard',
        automation_name: index === 0 ? 'Morning check-in' : null,
        first_message: thread.messages[0].from === 'user' ? thread.messages[0].text : null,
        last_message: thread.messages.at(-1)?.text ?? null,
        last_message_at: ago(thread.hours * HOUR),
        created_at: ago(thread.hours * HOUR + 5 * MINUTE),
        updated_at: ago(thread.hours * HOUR),
    } as Row<'sessions'>,
}))

// Each coworker's General: where its latest thread was handed over.
export const GENERALS: Row<'sessions'>[] = AGENTS.map((agent, index) => {
    const latest = sessionsOf(agent.id).at(-1)!
    return { ...latest, id: `00000000-0000-4000-9100-${String(index + 1).padStart(12, '0')}`, engine_session_id: `demo-general-${index}`, kind: 'general', title: 'General', status: 'idle' } as Row<'sessions'>
})
