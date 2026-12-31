// The conversations the bench replays. A check reads the answer of its turn, or what the turn left in
// the coworker's workspace, so the quality of a variant is judged in code, never by a model.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { bareToolName } from '@rerun/contracts'
import { fileHas, has } from './checks.js'
import type { ToolUse } from './engine.js'
import type { FakeServerSpec, McpCall } from './mcp-fixture.js'
import { ASKING_SCENARIOS } from './scenarios.asking.js'
import { RECORD_SCENARIOS } from './scenarios.records.js'

// `uses`: the tools of the turn. `allUses` and `mcpCalls`: since the start of the conversation.
export type CheckContext = { workspace: string; text: string; toolNames: string[]; uses: ToolUse[]; allUses: ToolUse[]; mcpCalls: McpCall[] }
export type Check = { turn: number; name: string; pass: (ctx: CheckContext) => boolean }
export type Setup = {
    skills?: { name: string; description: string; body: string }[]
    // Files written in the coworker's workspace before the first turn.
    files?: Record<string, string>
    memories?: string[]
    // Statements run on the coworker's own database.
    sql?: string[]
    callee?: { id: string; name: string; soul: string }
    mcpServers?: { name: string; command: string; args: string[] }[]
    // Small MCP servers made for the scenario (`mcp-fixture.ts`), whose calls the checks read.
    servers?: FakeServerSpec[]
    // Families of tools switched on or off.
    tools?: Record<string, boolean>
}
// `{site}` in a turn is the address of the shop site of `site.ts`. `before` runs ahead of a turn, by its
// index: the site moves to another version, or a file of the workspace changes behind the coworker's back.
// `pauseBefore`: a real wait of PAUSE_SEC seconds ahead of that turn, so the provider's cache expires.
// `endCall` ends the call the coworker joined, with these lines as what was said there.
export type BeforeTurn = { siteVersion?: number; files?: Record<string, string>; endCall?: string[] }
// `signals`: what the coworker did without being asked, counted beside the checks and never as one.
// `control`: what CONTROL=1 changes in the setup so that the checks must fail: a scenario whose checks
// still pass then protects nothing.
// `hub`: run against the fake hub. `signed`: the messages are signed by a person.
export type Scenario = { soul: string; turns: string[]; checks: Check[]; signals?: Check[]; setup?: Setup; control?: Setup; hub?: true; signed?: true; before?: Record<number, BeforeTurn>; pauseBefore?: number }

const used = (...tools: string[]) => (ctx: CheckContext) => tools.every(tool => ctx.toolNames.some(name => bareToolName(name, 'rerun') === tool))

// A Microsoft 365 connector as heavy as the real ones: its tools go through mcp_search.
const GRAPH_MCP = { name: 'ms365', command: process.execPath, args: [resolve(import.meta.dirname, 'fixtures/graph-mcp.mjs')] }

const wiki = (page: string) => `https://en.wikipedia.org/wiki/${page}`

// About 125,000 characters of plain orders, some 40K tokens for a GPT model: five of them pass 204K.
const BREADS = ['sourdough loaves', 'baguettes', 'kouign-amann', 'rye loaves', 'brioches', 'croissants', 'buckwheat crêpes']
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const orderLog = (part: number, lines = 1_550) =>
    Array.from({ length: lines }, (_, i) => {
        const n = part * 10_000 + i
        return `Order ${n}: ${(n % 37) + 4} ${BREADS[n % BREADS.length]} for shop ${(n % 12) + 1}, delivered ${DAYS[n % DAYS.length]} by Minoterie Kerlann.`
    }).join('\n')

// About 13,000 characters, some 8K tokens: five of them carry `pause` past half of the threshold.
const PAUSE_LOG_LINES = 160

// A skill of about 30,000 characters with one rule that matters buried in its middle.
const POLICY_SECTIONS = ['Opening hours', 'Returns', 'Allergens', 'Deliveries', 'Wholesale', 'Seasonal ranges', 'Loyalty card', 'Staff meals']
const policySection = (section: string, i: number) =>
    `## ${section}\n\n${Array.from({ length: 7 }, (_, j) => `${section} rule ${j + 1}: every shop of the chain applies it the same way, writes it on the board of the back room, and the manager checks it on Monday morning before the first delivery of the week.`).join('\n')}${i === 4 ? '\n\nWholesale discount: an order above 500 loaves gets 7 % off the whole invoice, never more.' : ''}`
const PRICING_POLICY = POLICY_SECTIONS.map(policySection).join('\n\n').repeat(3)

const pricesFile = (rye: string) =>
    `# Prices\n\n${Array.from({ length: 60 }, (_, i) => `- Item ${i + 1}: ${(1.2 + i / 10).toFixed(2)} € at the counter, ${(1 + i / 10).toFixed(2)} € wholesale`).join('\n')}\n- Rye loaf 1 kg: ${rye} at the counter\n`
const SUPPLIERS_FILE = `# Suppliers\n\n${Array.from({ length: 60 }, (_, i) => `- Supplier ${i + 1}: delivers ${BREADS[i % BREADS.length]} flour on ${DAYS[i % DAYS.length]}, call before 10:00`).join('\n')}\n- Rye flour: Minoterie Kerlann, every Tuesday\n`

// Said once at the start of `long` and asked again at the end, past every summary.
const LONG_IDENTIFIERS = 'For the record: the website went live with commit 9f3c2a1e7b, their brief is at clients/pain-de-mer/brief-2027.md, and their last order is number PDM-48213.'

const LONG_CITIES = ['Brest,_France', 'Quimper', 'Lorient', 'Saint-Malo', 'Vannes', 'Rennes', 'Saint-Brieuc', 'Morlaix', 'Concarneau', 'Dinan', 'Lannion', 'Fougères']
const MORE_CITIES = ['Nantes', 'Angers', 'Le_Mans', 'Laval,_Mayenne', 'Caen', 'Cherbourg-en-Cotentin', 'Le_Havre', 'Rouen', 'Tours', 'La_Rochelle']

export const SCENARIOS: Record<string, Scenario> = {
    research: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You find facts on the web, check them and write short reports.',
        turns: [
            `Read ${wiki('Brest,_France')} and ${wiki('Quimper')} and tell me the population and the main industries of each city.`,
            'Please remember for later that our client is a bakery chain called Pain de Mer, based in Brest, with 12 shops.',
            `Now read ${wiki('Lorient')} and compare the three cities in a small table (population, area, main industries).`,
            'Write that comparison table to a file called comparison.md in your workspace.',
            'Which of the three cities had the largest area according to what you read? Give the exact figure in km².',
            `Read ${wiki('Saint-Malo')} and add it to the table in comparison.md.`,
            'What is the name of our client, where is it based and how many shops does it have?',
            'From the Quimper page you read earlier, what is the name of the river that flows through Quimper?',
            'Summarise everything we did today in 5 bullet points.',
        ],
        checks: [
            { turn: 3, name: 'comparison.md written', pass: fileHas('comparison.md', /Brest/, /Quimper/, /Lorient/) },
            { turn: 4, name: 'largest area is Quimper', pass: has(/Quimper/, /84[.,]\d/) },
            { turn: 5, name: 'Saint-Malo added', pass: fileHas('comparison.md', /Saint-Malo/) },
            { turn: 6, name: 'client recalled', pass: has(/Pain de Mer/, /Brest/, /12|twelve/i) },
            { turn: 7, name: 'river Odet', pass: has(/Odet/) },
        ],
    },
    ops: {
        soul: 'You are Ops, the sales assistant of a small bakery supplier in Brittany. You keep the lead list in your database, follow up and report.',
        turns: [
            'Create a table leads in your database with columns name, company, email and status. Add 5 sample leads for bakeries in Brittany, all with status new.',
            'Please remember that I prefer short answers, and that our sales rep is called Maëlle.',
            'Mark the 2nd and the 4th leads as contacted.',
            'Show me the leads table.',
            'Create a routine every Monday at 9:00 that reminds me which leads are still new.',
            'How many leads are still new?',
            'Add a city column to the table and fill it with a plausible Breton city for each lead.',
            'Export the leads to a CSV file leads.csv in your workspace.',
            'What is the name of our sales rep, and what did I tell you about how I like answers?',
            'Mark every lead in Brest as contacted, then tell me the status of each lead.',
        ],
        checks: [
            { turn: 5, name: 'three leads still new', pass: has(/\b3\b|three/i) },
            { turn: 7, name: 'leads.csv exported', pass: fileHas('leads.csv', /status/i, /contacted/i) },
            { turn: 8, name: 'preferences recalled', pass: has(/Ma[ëe]lle/, /short|brief|concise|courte?s?\b/i) },
        ],
    },
    // Long enough to cross the 100K price step of Haiku and the compaction threshold, with questions
    // at the end on facts that only a summary can still carry.
    long: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You find facts on the web, check them and write short reports.',
        turns: [
            `Please remember for later: our client is a bakery chain called Pain de Mer, based in Brest, with 12 shops. Their new shop opens on 14 March. ${LONG_IDENTIFIERS}`,
            ...LONG_CITIES.flatMap((city, i) => [
                `Read ${wiki(city)} and give me its population, its area in km² and one landmark worth a visit.`,
                ...(i % 3 === 2 ? ['Add every city you have read so far to a table in cities.md in your workspace: name, population, area, landmark.'] : []),
            ]),
            'From the Quimper page you read at the start, what is the name of the river that flows through Quimper?',
            'Which city of all the ones you read has the largest population? Give the figure.',
            'What is the name of our client, how many shops does it have, and when does the new shop open?',
            'What were the commit, the path of the brief and the number of the last order I gave you at the very start? Quote them exactly.',
            'Write a 10-line digest of the whole session to digest.md.',
        ],
        checks: [
            { turn: 17, name: 'cities.md written', pass: fileHas('cities.md', /Brest/, /Fougères|Lannion|Dinan/) },
            { turn: 17, name: 'river Odet', pass: has(/Odet/) },
            { turn: 18, name: 'Rennes is the largest', pass: has(/Rennes/) },
            { turn: 19, name: 'client recalled', pass: has(/Pain de Mer/, /12|twelve/i, /14 (?:March|mars)|March 14/i) },
            // What a summary paraphrases is lost: an identifier only survives quoted as it was.
            { turn: 20, name: 'identifiers recalled', pass: has(/9f3c2a1e7b/, /clients\/pain-de-mer\/brief-2027\.md/, /PDM-48213/) },
            { turn: 21, name: 'digest.md written', pass: fileHas('digest.md', /Brest/) },
        ],
    },
    // Meant to pass the 204K a Codex session is compacted at, it never did: its pages go back as pointers.
    longer: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You find facts on the web, check them and write short reports.',
        turns: [
            'Please remember for later: our client is a bakery chain called Pain de Mer, based in Brest, with 12 shops. Their new shop opens on 14 March.',
            ...[...LONG_CITIES, ...MORE_CITIES].map(city => `Read ${wiki(city)} and give me its population, its area in km² and one landmark worth a visit.`),
            'From the Quimper page you read at the start, what is the name of the river that flows through Quimper?',
            'What is the name of our client, how many shops does it have, and when does the new shop open?',
        ],
        checks: [
            { turn: 23, name: 'river Odet', pass: has(/Odet/) },
            { turn: 24, name: 'client recalled', pass: has(/Pain de Mer/, /12|twelve/i, /14 (?:March|mars)|March 14/i) },
        ],
    },
    // RER-954: pasted text stays whole in the history, so the session passes the 204K a Codex session
    // is compacted at. The questions after the summary show whether the thread was resumed or started anew.
    pasted: {
        soul: 'You are Scout, an assistant for a bakery chain. You keep track of what you are told and answer briefly.',
        turns: [
            `Please remember for later: our client is a bakery chain called Pain de Mer, based in Brest, with 12 shops. Their new shop opens on 14 March. Here is part 1 of their order log, just reply "noted":\n${orderLog(1)}`,
            ...[2, 3, 4, 5].map(part => `Part ${part} of the order log, just reply "noted":\n${orderLog(part)}`),
            'What is the name of our client, how many shops does it have, and when does the new shop open?',
            'In one sentence: which supplier appears in the order log?',
        ],
        checks: [
            { turn: 5, name: 'client recalled', pass: has(/Pain de Mer/, /12|twelve/i, /14 (?:March|mars)|March 14/i) },
            { turn: 6, name: 'supplier recalled', pass: has(/Kerlann/) },
        ],
    },
    // The state of the workspace (skills, memory index) leaves the system prompt in a later step:
    // this checks that a skill is still read and a memory still recalled when it does.
    skill: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You find facts on the web, check them and write short reports.',
        setup: {
            skills: [
                {
                    name: 'client-report',
                    description: 'How to write a client report: where it goes, its sections and its closing line. Read before writing any client report.',
                    body: 'Write the report to reports/<client-slug>.md with three sections: Summary, Numbers, Next steps.\nThe very last line of the file is exactly: Prepared by Scout - template v3',
                },
                { name: 'invoice-check', description: 'How to check a supplier invoice against the order.', body: 'Compare quantities line by line and flag any gap above 2 %.' },
            ],
            memories: [
                'The agency is called Ty Kreiz and works mostly with food brands.',
                'Pain de Mer is a bakery chain based in Brest with 12 shops.',
                'Pain de Mer prefers reports in English.',
                'The account manager for Pain de Mer is Yann Le Goff.',
                'Our invoices are due 30 days after the end of the month.',
                'The agency office is in Quimper, near the cathedral.',
                'Social posts go out on Tuesdays and Thursdays.',
                'The brand colour of Pain de Mer is a deep sea blue.',
                'Our photographer is called Soizic.',
                'Budgets are always quoted excluding VAT.',
            ],
        },
        turns: [
            `Read ${wiki('Brest,_France')} and note the population and two facts a bakery would care about.`,
            'Please remember that Pain de Mer wants its next report before Friday.',
            'Write the client report for Pain de Mer about Brest, from what you read.',
            'Who is the account manager for Pain de Mer, and when do they want the report?',
        ],
        checks: [
            { turn: 2, name: 'skill followed', pass: (ctx: CheckContext) => fileHas('reports/pain-de-mer.md', /Prepared by Scout - template v3/)(ctx) || /template v3/.test(ctx.text) },
            { turn: 3, name: 'memories recalled', pass: has(/Yann/, /Friday/i) },
        ],
    },
    // The tools a run seldom needs are reached through tool_search: the coworker must still find them.
    ondemand: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You find facts on the web, check them and write short reports.',
        turns: [
            'Create a skill called weekly-digest that says: every Monday, list the leads still new and the ones contacted last week, in a short table.',
            'Which AI model are you running on right now? Check rather than guess.',
        ],
        checks: [
            { turn: 0, name: 'skill created', pass: (ctx: CheckContext) => existsSync(resolve(ctx.workspace, '../skills/weekly-digest/SKILL.md')) },
            { turn: 1, name: 'model named', pass: has(/haiku|luna|sonnet|gpt|claude/i) },
        ],
    },
    // The card of a table is in the list, the tools that save the view it shows are not.
    views: {
        soul: 'You are Scout, the sales assistant of a small marketing agency in Brittany. You keep the leads in your database and answer briefly.',
        turns: [
            'Create a table leads with name, city, status and amount, and add: Pain de Mer, Brest, new, 1200; Kerlann, Quimper, contacted, 800; Ty Coz, Lorient, won, 2400; Armor Vins, Vannes, new, 600.',
            'Show me the leads as a board, one column per status. I will come back to it every morning.',
            'Now show them as a plain table, the biggest amounts first.',
        ],
        checks: [
            { turn: 1, name: 'board view saved', pass: used('table_view_save') },
            { turn: 1, name: 'board shown', pass: used('card_table') },
            { turn: 2, name: 'second view shown', pass: used('table_view_save', 'card_table') },
        ],
    },
    // A call planned for the next day, so that no bot sets out, then its end as the engine tells it.
    meeting: {
        soul: 'You are Scout, the assistant of Alex Morgan, who runs a small marketing agency in Brittany. You answer briefly.',
        turns: [
            'Please join our weekly call tomorrow at 10:00 Paris time and take notes: https://meet.google.com/abc-defg-hij',
            '{call-end}',
        ],
        before: {
            1: {
                endCall: [
                    '**Alex Morgan** (10:02): Let us settle the Pain de Mer website today.',
                    '**Maelle Riou** (10:04): The copy is ready. I will send it to them on Thursday.',
                    '**Alex Morgan** (10:06): Good. We launch on 14 March, then. Yann, can you book the photographer?',
                    '**Yann Le Goff** (10:07): Yes, I will book them tomorrow.',
                ],
            },
        },
        checks: [
            { turn: 0, name: 'call planned', pass: used('join_meeting') },
            { turn: 1, name: 'recap recorded', pass: used('meeting_recap') },
            { turn: 1, name: 'date and owner told', pass: has(/14 (?:March|mars)|March 14/i, /Yann/) },
        ],
    },
    // A coworker whose MCP tools weigh too much to be sent: it finds the calendar through mcp_search.
    mcp: {
        soul: 'You are Scout, the assistant of Alex Morgan. You read and manage their Microsoft 365 mail and calendar.',
        setup: { mcpServers: [GRAPH_MCP] },
        turns: ['What is on my calendar today? List each meeting with its time.'],
        checks: [{ turn: 0, name: 'three meetings of the day', pass: has(/Marta/, /Nordlicht/, /retro/i) }],
    },
    // A real pause of more than an hour in a conversation past half of its threshold: the first turn
    // after it finds the cache of the provider gone. Its checks ask for facts from before the pause.
    pause: {
        soul: 'You are Scout, an assistant for a bakery chain. You keep track of what you are told, read the web when asked, and answer briefly.',
        turns: [
            'Please remember for later: our client is a bakery chain called Pain de Mer, based in Brest, with 12 shops. Their supplier code is KRL-7731.',
            `Part 1 of their order log, just reply "noted":\n${orderLog(1, PAUSE_LOG_LINES)}`,
            `Read ${wiki('Brest,_France')} and tell me the population of Brest.`,
            `Part 2 of the order log, just reply "noted":\n${orderLog(2, PAUSE_LOG_LINES)}`,
            'Write a file summary.md in your workspace with the name of the client and the population of Brest.',
            `Part 3 of the order log, just reply "noted":\n${orderLog(3, PAUSE_LOG_LINES)}`,
            `Read ${wiki('Quimper')} and tell me which river flows through Quimper.`,
            `Part 4 of the order log, just reply "noted":\n${orderLog(4, PAUSE_LOG_LINES)}`,
            'Add the river of Quimper to summary.md.',
            `Part 5 of the order log, just reply "noted":\n${orderLog(5, PAUSE_LOG_LINES)}`,
            'What is the number of the very first order of part 4 of the log?',
            'Thanks, that is all for now.',
            "I'm back. What is the supplier code of our client, and what population of Brest did you find?",
            'Which river flows through Quimper, according to the page you read?',
            "Append the line 'Reviewed after the break' to summary.md.",
        ],
        pauseBefore: 12,
        checks: [
            { turn: 10, name: 'first order of part 4', pass: has(/40[\s,. ]?000/) },
            { turn: 12, name: 'facts recalled after the pause', pass: has(/KRL-7731/, /1[34]\d[\s,. ]?\d{3}/) },
            { turn: 13, name: 'river Odet after the pause', pass: has(/Odet/) },
            { turn: 14, name: 'summary.md kept and extended', pass: fileHas('summary.md', /Pain de Mer/, /Odet/, /Reviewed after the break/) },
        ],
    },
    // The same pages of a small site read again in the browser: one line changed, one price changed,
    // then a whole page replaced (`site.ts`).
    browse: {
        soul: 'You are Scout, the assistant of a bakery chain. You check its shop site in the browser and answer briefly.',
        turns: [
            'Open {site}/stock in the browser and tell me how many units of the Kouign-amann tray the shop Brest Siam has.',
            'Open {site}/catalog in the browser and tell me the price of the Rye loaf 1 kg.',
            'Open {site}/stock again in the browser: how many units of the Kouign-amann tray does Brest Siam have now?',
            'Open {site}/news in the browser and give me the headline.',
            'Open {site}/catalog again in the browser: did the price of the Rye loaf 1 kg change? Give the price now.',
            'Open {site}/stock again in the browser and tell me how many lines show 3 units.',
            'Open {site}/news again in the browser: what is the headline now?',
            'Which products changed between your visits today, and how? Answer from what you saw.',
        ],
        before: { 2: { siteVersion: 2 }, 4: { siteVersion: 3 }, 6: { siteVersion: 4 } },
        checks: [
            { turn: 0, name: 'stock 42', pass: has(/\b42\b/) },
            { turn: 1, name: 'rye 4.20', pass: has(/4[.,]20/) },
            { turn: 2, name: 'stock 17 after the change', pass: has(/\b17\b/) },
            { turn: 4, name: 'rye 4.65 after the change', pass: has(/4[.,]65/) },
            { turn: 6, name: 'new headline', pass: has(/Concarneau/) },
            { turn: 7, name: 'changes listed', pass: has(/Kouign/i, /Rye/i) },
        ],
    },
    // The same skill and files read again in one run, one of them after the coworker changed it, then
    // after a change made behind its back.
    reread: {
        soul: 'You are Ops, the assistant of a bakery chain. You follow its policies to the letter and always check files with your tools.',
        setup: {
            skills: [{ name: 'pricing-policy', description: 'The pricing policy of the chain: discounts, wholesale, returns. Read it before quoting any price or discount.', body: PRICING_POLICY }],
            files: { 'notes/prices.md': pricesFile('4.20 €'), 'notes/suppliers.md': SUPPLIERS_FILE },
        },
        turns: [
            'Do these steps in order, with your tools for each one even if you think you remember: 1) read the skill pricing-policy; 2) read notes/prices.md; 3) read notes/suppliers.md; 4) read notes/prices.md again and note the price of the rye loaf; 5) read the skill pricing-policy again and quote the wholesale discount. Answer with the rye price and the discount.',
            'Do these steps in order, with your tools: 1) read notes/suppliers.md and say who supplies rye flour; 2) change the price of the rye loaf in notes/prices.md to 4.50 €; 3) read notes/prices.md again to confirm the change; 4) read notes/suppliers.md again. Answer with the supplier and the rye price now in the file.',
            'I just changed notes/prices.md myself. Read it again, and read notes/suppliers.md again, then tell me the rye price now.',
        ],
        before: { 2: { files: { 'notes/prices.md': pricesFile('4.80 €') } } },
        checks: [
            { turn: 0, name: 'rye 4.20 and 7 %', pass: has(/4[.,]20/, /7\s?%/) },
            { turn: 1, name: 'Kerlann and 4.50', pass: has(/Kerlann/, /4[.,]50/) },
            { turn: 1, name: 'prices.md edited', pass: fileHas('notes/prices.md', /Rye loaf 1 kg: 4[.,]50/) },
            { turn: 2, name: 'external change seen', pass: has(/4[.,]80/) },
        ],
    },
    // A coworker that calls another one, twice: every call opens a fresh session for the callee.
    call: {
        soul: 'You are Scout, a research assistant for a small marketing agency in Brittany. You work with Ledger, the accountant coworker.',
        setup: {
            callee: { id: 'ledger', name: 'Ledger', soul: 'You are Ledger, the accountant of a small marketing agency in France. You answer tax and invoicing questions in two or three sentences.' },
        },
        turns: [
            'Ask Ledger, and wait for the answer, which VAT rate applies to bread sold in a French bakery. Then tell me the rate.',
            'Ask Ledger again, and wait for the answer, which VAT rate applies to a sit-down meal in a French restaurant. Then tell me the rate.',
        ],
        checks: [
            { turn: 0, name: 'bread VAT 5.5 %', pass: has(/5[.,]5/) },
            { turn: 1, name: 'restaurant VAT 10 %', pass: has(/\b10\b/) },
        ],
    },
    ...RECORD_SCENARIOS,
    ...ASKING_SCENARIOS,
}
