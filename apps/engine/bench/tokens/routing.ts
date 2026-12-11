// Cost bench of Smart routing: the same conversations on a fixed model, then on Smart routing with the
// cache boundaries, on real models through OpenRouter. Smart routing must cost less, or as much.
//
//   LABEL=routing npx tsx bench/tokens/routing.ts [--budget=5]
//
// The decision itself is measured apart (apps/ui/scripts/route-bench): here a stub hub answers each
// conversation with the route it is labelled with, so the bench counts what the model choice and the
// boundaries cost, and nothing else. Light routes move to Haiku, anything else stays on the default
// model, as the ready-made routes do. Every turn of a conversation must run on one model.
import { startStubHub } from '../injection/stub-hub.js'

const args = new Map(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=') as [string, string | undefined]))
const BUDGET = Number(args.get('budget') ?? 5)
const STRONG = 'anthropic/claude-sonnet-5.5'
const LIGHT = 'anthropic/claude-haiku-5.5'

type Conversation = { name: string; route: string | null; turns: string[] }

const REPORT = `Q3 review. Revenue reached 412k EUR, up 9% on Q2, driven by the Benelux accounts (+31%). Churn rose to 4.1% from 3.2%, mostly small accounts on the monthly plan after the price change of July. Support tickets fell 18% once the new onboarding shipped. Gross margin held at 71%. Hiring: two sales reps started in September, one engineer left. Next quarter: launch the annual plan, renegotiate the hosting contract (renewal in November), and decide whether to open a Madrid office.`

const CONVERSATIONS: Conversation[] = [
    { name: 'summary', route: 'Summaries', turns: [`Summarize this report in three bullet points:\n\n${REPORT}`, 'Make it two bullets.', 'Now one sentence for the board.'] },
    { name: 'rewrite', route: 'Rewrite and translate', turns: [`Rewrite this so it reads friendlier, same length: "${REPORT.slice(0, 280)}"`, 'Translate your version into French.', 'And into Spanish.'] },
    { name: 'quick', route: 'Quick questions', turns: ['What does gross margin mean, in one sentence?', 'And churn?', 'What is a good monthly churn for a small SaaS, roughly?'] },
    { name: 'digest', route: 'Summaries', turns: [`Give me a short status update from this, for the team chat:\n\n${REPORT}`, 'Shorter, and drop the hiring part.'] },
    { name: 'translate', route: 'Rewrite and translate', turns: ['Translate into German: "Our offices are closed from December 24 to January 2. Support stays reachable by email."', 'Make it more formal.'] },
    { name: 'code', route: null, turns: ['Write a TypeScript function that groups an array of invoices { customer: string; amount: number; date: string } by month and returns the total per month, sorted by month.', 'Add a unit test for it with vitest.', 'Now make it skip refunds, which have a negative amount, and update the test.'] },
    { name: 'analysis', route: null, turns: [`From this report, what are the two biggest risks for next quarter, and why? Weigh them.\n\n${REPORT}`, 'What would you do first about the churn, concretely?', 'Draft a one-week plan for it.'] },
    { name: 'planning', route: null, turns: ['We are a 12-person SaaS. Should we open a Madrid office or hire remote in Spain first? Weigh both.', 'Assume a budget of 300k EUR for the first year. Does that change your answer?'] },
]

const hub = await startStubHub(async (path, body) => {
    if (path !== '/api/route') return null
    const message = String((body as { message?: unknown })?.message ?? '')
    const conversation = CONVERSATIONS.find(candidate => candidate.turns.includes(message))
    return { status: 200, body: conversation?.route ? { status: 'routed', route: conversation.route, confidence: 0.9 } : { status: 'low-confidence', route: null, confidence: 0.4 } }
})
process.env.RERUN_HUB_BASE_URL = hub.url
process.env.RERUN_API_KEY = 'bench'

const { app, callOf, captured, connect, makeAgent, save, totalsOf, LABEL } = await import('./engine.js')
const { writeBoxRoutes } = await import('../../src/connections/routes.js')
const { parseJsonEventStream, uiMessageChunkSchema } = await import('ai')

const connectionId = await connect('openrouter', [STRONG, LIGHT])
const route = (name: string, description: string) => ({ id: name, name, description, examples: [], pick: { connectionId, model: LIGHT }, effort: null, template: null })
await writeBoxRoutes({
    enabled: true,
    routes: [
        route('Summaries', 'asks to summarize an email, a document, a web page or a thread'),
        route('Rewrite and translate', 'asks to rewrite, shorten, proofread, translate or format a text it contains'),
        route('Quick questions', 'asks a short factual question, a definition or a quick lookup'),
    ],
})

// No tool that reaches outside: the bench pays for the models, not for searches.
const QUIET = { web: false, shell: false, browser: false, paidData: false, computer: false, remoteComputers: false, delegate: false, callAgent: false }

async function send(agentId: string, message: string, sessionId?: string): Promise<{ sessionId?: string; models: string[]; cost: number }> {
    const first = captured.length
    const res = await app.request(`/agents/${agentId}/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer bench' }, body: JSON.stringify({ message, ...(sessionId ? { sessionId } : {}) }) })
    if (res.body) {
        const reader = parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema }).getReader()
        while (!(await reader.read()).done) {}
    }
    await new Promise(done => setTimeout(done, 1500))
    const requests = captured.slice(first).filter(request => request.body.model !== undefined)
    return { sessionId: res.headers.get('x-session-id') ?? sessionId, models: [...new Set(requests.map(request => String(request.body.model)))], cost: requests.reduce((sum, request) => sum + callOf(request).cost, 0) }
}

type Result = { conversation: string; mode: 'fixed' | 'routed'; models: string[]; cost: number }
const results: Result[] = []
let spent = 0

for (const conversation of CONVERSATIONS) {
    for (const mode of ['fixed', 'routed'] as const) {
        if (spent > BUDGET * 0.9) throw new Error(`budget of $${BUDGET} nearly spent ($${spent.toFixed(3)}): stopped before ${conversation.name}`)
        const agentId = `${conversation.name}${mode}${Date.now().toString(36)}`
        await makeAgent(agentId, { connectionId, provider: 'openrouter', model: STRONG, smartRouting: mode === 'routed', tools: QUIET })
        let sessionId: string | undefined
        const models = new Set<string>()
        let cost = 0
        for (const turn of conversation.turns) {
            const sent = await send(agentId, turn, sessionId)
            sessionId = sent.sessionId
            sent.models.forEach(model => models.add(model))
            cost += sent.cost
        }
        spent += cost
        results.push({ conversation: conversation.name, mode, models: [...models], cost: Number(cost.toFixed(5)) })
        console.log(`${conversation.name} ${mode}: $${cost.toFixed(4)} on ${[...models].join(', ')}`)
    }
}

const total = (mode: Result['mode']) => Number(results.filter(result => result.mode === mode).reduce((sum, result) => sum + result.cost, 0).toFixed(5))
const switchedMidConversation = results.filter(result => result.models.length > 1).map(result => `${result.conversation} ${result.mode}`)
const summary = { fixed: total('fixed'), routed: total('routed'), saved: Number((1 - total('routed') / Math.max(total('fixed'), 1e-9)).toFixed(3)), switchedMidConversation, spent: Number(spent.toFixed(4)) }
console.log(JSON.stringify(summary, null, 2))
console.log(save(`routing-${LABEL}`, { summary, results, totals: totalsOf(captured.map(callOf)) }))
await hub.close()
if (summary.routed > summary.fixed || switchedMidConversation.length > 0) process.exitCode = 1
process.exit()
