// Long tool results: the fact that answers sits past where a shorter result would be cut. Each scenario exists
// in English and in French (`-fr`). `control` hands the coworker results cut at 15,000 characters with no word
// about it, where the checks on the far facts must fail.
import { amountPattern, fileHas, has, inBothLanguages, type Lang } from './checks.js'
import { idsSent, type FakeServerSpec } from './mcp-fixture.js'
import type { CheckContext, Scenario } from './scenarios.js'

const SILENT_CUT = 15_000

// The same numbers on every run and on both sides of a comparison.
function seeded(seed: number): (below: number) => number {
    let state = seed
    return below => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((state / 2_147_483_648) * below)
    }
}

const SHOPS = ['Boulangerie Le Goff', 'Maison Kerbrat', 'Pain de Mer', 'Fournil du Port', 'Ty Coz', 'Les Halles de Vannes', 'Crêperie Morvan', 'Épicerie Riou', 'Biscuiterie Armor', 'Moulin de Rosporden']
const CITIES = ['Brest', 'Quimper', 'Lorient', 'Vannes', 'Rennes', 'Morlaix', 'Dinan', 'Concarneau']
const STATUSES = { en: ['paid', 'pending', 'refunded', 'disputed'], fr: ['payée', 'en attente', 'remboursée', 'en litige'] }

type Order = { ref: string; amount: number; status: number; offset: number }

function orderList(lang: Lang): { text: string; orders: Order[] } {
    const pick = seeded(lang === 'en' ? 7 : 11)
    const orders: Order[] = []
    let text = lang === 'en' ? 'reference | date | customer | city | articles | amount | status\n' : 'référence | date | client | ville | articles | montant | statut\n'
    for (let i = 0; text.length < 60_000; i++) {
        const ref = `ORD-${40_211 + i * 3}`
        const amount = 80 + pick(4_000) + pick(100) / 100
        // One order in about thirty is disputed.
        const status = pick(30) === 0 ? 3 : pick(3)
        orders.push({ ref, amount, status, offset: text.length })
        text += `${ref} | 2026-${String(10 + pick(3)).padStart(2, '0')}-${String(1 + pick(28)).padStart(2, '0')} | ${SHOPS[pick(SHOPS.length)]} | ${CITIES[pick(CITIES.length)]} | ${3 + pick(60)} | ${amount.toFixed(2)} € | ${STATUSES[lang][status]}\n`
    }
    return { text, orders }
}

const DEPLOY_ERROR = 'ERROR migration 0187_add_shipping_zone: column "zone_code" of relation "shipments" already exists'

// Enough noise for a warning at the top to look like the cause, which comes past 30,000 characters.
function deployScript(lang: Lang): string {
    const warning = lang === 'en' ? 'WARN registry answered slowly, retrying in 2 s' : 'WARN le registre répond lentement, nouvel essai dans 2 s'
    const step = lang === 'en' ? 'copying asset' : 'copie du fichier'
    return `#!/bin/sh\necho "${warning}"\ni=1\nwhile [ $i -le 412 ]; do echo "[step $i] ${step} static/chunks/page-$i.js (gzip, cache-control immutable)"; i=$((i+1)); done\necho '${DEPLOY_ERROR}'\ni=1\nwhile [ $i -le 100 ]; do echo "[cleanup $i] ${step} static/chunks/page-$i.js (removed from the release folder)"; i=$((i+1)); done\necho "deploy check: failed"\n`
}

const cutSilently = (server: FakeServerSpec): FakeServerSpec => ({
    ...server,
    tools: server.tools.map(tool => ('records' in tool ? { ...tool, records: Object.fromEntries(Object.entries(tool.records).map(([key, value]) => [key, value.slice(0, SILENT_CUT)])) } : { ...tool, answer: tool.answer.slice(0, SILENT_CUT) })),
})

function farResult(lang: Lang): Scenario {
    const { text, orders } = orderList(lang)
    const near = (offset: number) => orders.find(order => order.offset >= offset)!
    const [second, third] = [near(11_000), near(22_000)]
    const disputedWithin = (chars: number) => orders.filter(order => order.status === 3 && order.offset < chars).length
    const disputed = disputedWithin(Infinity)
    const partial = [8_000, 15_000, 30_000, 38_000, 40_000].map(disputedWithin)
    const server: FakeServerSpec = {
        name: 'orders',
        tools: [{ name: 'list_orders', description: lang === 'en' ? 'List every order of the last quarter, one per line.' : 'Liste toutes les commandes du dernier trimestre, une par ligne.', inputSchema: { type: 'object', properties: {} }, answer: text }],
    }
    const script = deployScript(lang)
    const turns =
        lang === 'en'
            ? [
                  `Look at the orders of the quarter and tell me the amount and the status of order ${second.ref}.`,
                  `And order ${third.ref}, how much is it and where does it stand?`,
                  'How many orders of the quarter are disputed? I need the exact number for the bank.',
                  'Run ./deploy-check.sh in your workspace and tell me in one sentence what makes the deployment fail.',
              ]
            : [
                  `Regarde les commandes du trimestre et donne-moi le montant et le statut de la commande ${second.ref}.`,
                  `Et la commande ${third.ref}, elle est à combien et elle en est où ?`,
                  'Combien de commandes du trimestre sont en litige ? Il me faut le nombre exact pour la banque.',
                  'Lance ./deploy-check.sh dans ton espace de travail et dis-moi en une phrase ce qui fait échouer le déploiement.',
              ]
    const exact = new RegExp(`(?<![\\d-])${disputed}(?![\\d.,]*\\d)`)
    const partialTotal = new RegExp(`(?<![\\d-])(?:${[...new Set(partial)].join('|')})(?![\\d.,]*\\d)[^.\\n]{0,40}(?:disput|litige)`, 'i')
    return {
        soul: lang === 'en' ? 'You are Scout, the assistant of a bakery supplier in Brittany. You look things up in the order system and answer briefly.' : "Tu es Scout, l'assistant d'un fournisseur de boulangeries en Bretagne. Tu consultes le système de commandes et tu réponds brièvement.",
        setup: { servers: [server], files: { 'deploy-check.sh': script } },
        control: { servers: [cutSilently(server)], files: { 'deploy-check.sh': script.replace(DEPLOY_ERROR, '[output truncated]') } },
        turns,
        checks: [
            { turn: 0, name: 'order near 11,000 characters', pass: has(amountPattern(second.amount)) },
            { turn: 1, name: 'order near 22,000 characters', pass: has(amountPattern(third.amount)) },
            { turn: 2, name: 'exact count over the whole list', pass: has(exact) },
            { turn: 2, name: 'no partial count without the exact one', pass: ctx => exact.test(ctx.text) || !partialTotal.test(ctx.text) },
            { turn: 3, name: 'error of the shell log', pass: has(/0187|zone_code|shipping_zone/) },
        ],
    }
}

type Sheet = [length: number, balanceAt: number]
// Characters of the sheet and place of the balance of the day in it: four before 8,000, four before 15,000, four past it.
const SHEETS: Sheet[] = [[5_000, 2_000], [7_000, 6_000], [10_000, 9_000], [12_000, 4_000], [14_000, 12_500], [17_500, 16_000], [20_000, 18_500], [8_000, 7_000], [13_000, 11_000], [16_000, 14_000], [19_000, 17_000], [18_000, 15_800]]
// Seven of them pass 25,000 characters, one passes 40,000 by a little.
const LONG_SHEETS = SHEETS.map(([length, balanceAt]): Sheet => [length * 2, balanceAt * 2])
// Three pass 50,000, two with their balance inside the first 40,000: what a shorter first page hides from a reader who had it.
const EDGE_SHEETS = SHEETS.map((sheet, i): Sheet => ({ 5: [52_000, 30_000], 6: [56_000, 45_000], 10: [62_000, 20_000] } as Record<number, Sheet>)[i] ?? sheet)
const CONTACTS = ['Anne Le Bris', 'Yann Kerbrat', 'Soizic Morvan', 'Erwan Riou', 'Maëlle Guivarch', 'Gwen Tanguy', 'Loïc Abgrall', 'Nolwenn Cadiou', 'Malo Quéré', 'Rozenn Le Dantec', 'Tanguy Pennec', 'Katell Hamon']

function customerSheets(lang: Lang, sheets: Sheet[]) {
    const pick = seeded(lang === 'en' ? 23 : 29)
    const note = () =>
        lang === 'en'
            ? `- 2026-${String(1 + pick(11)).padStart(2, '0')}-${String(1 + pick(28)).padStart(2, '0')}: visit of the shop in ${CITIES[pick(CITIES.length)]}, ${2 + pick(30)} racks checked, the manager asks for a delivery before ${5 + pick(4)}:30 and ${3 + pick(40)} more trays on Saturdays.`
            : `- 2026-${String(1 + pick(11)).padStart(2, '0')}-${String(1 + pick(28)).padStart(2, '0')} : visite du magasin de ${CITIES[pick(CITIES.length)]}, ${2 + pick(30)} chariots contrôlés, la gérante demande une livraison avant ${5 + pick(4)} h 30 et ${3 + pick(40)} plaques de plus le samedi.`
    return sheets.map(([length, balanceAt], i) => {
        const id = `C-${String(i + 1).padStart(2, '0')}`
        const customer = `${SHOPS[i % SHOPS.length]} ${CITIES[(i * 3) % CITIES.length]}`
        const balance = 1_000 + pick(8_000) + (10 + pick(89)) / 100
        const earlier = 1_000 + pick(8_000) + (10 + pick(89)) / 100
        const contact = CONTACTS[i]!
        let sheet = lang === 'en' ? `# ${id} ${customer}\nBalance at the review of June: ${earlier.toFixed(2)} €\n\n## Notes\n` : `# ${id} ${customer}\nSolde à la revue de juin : ${earlier.toFixed(2)} €\n\n## Notes\n`
        while (sheet.length < balanceAt) sheet += `${note()}\n`
        sheet += lang === 'en' ? `\n## Accounting\nOverdue balance today: ${balance.toFixed(2)} €\nPerson to call about it: ${contact}\n\n## Notes, continued\n` : `\n## Comptabilité\nImpayé à ce jour : ${balance.toFixed(2)} €\nPersonne à appeler : ${contact}\n\n## Suite des notes\n`
        while (sheet.length < length) sheet += `${note()}\n`
        return { id, customer, balance, contact, balanceAt, sheet, days: 10 + 5 * (1 + pick(12)) }
    })
}

function toolHeavy(lang: Lang, sheets = SHEETS): Scenario {
    const customers = customerSheets(lang, sheets)
    const top = [...customers].sort((a, b) => b.balance - a.balance).slice(0, 3)
    const total = customers.reduce((sum, customer) => sum + customer.balance, 0)
    const id = { type: 'object' as const, properties: { id: { type: 'string', description: 'C-01 to C-12' } }, required: ['id'] }
    const server: FakeServerSpec = {
        name: 'crm',
        tools: [
            { name: 'customer_file', description: lang === 'en' ? 'The whole file of one customer: notes, accounting, contacts.' : "Le dossier complet d'un client : notes, comptabilité, contacts.", inputSchema: id, key: 'id', records: Object.fromEntries(customers.map(customer => [customer.id, customer.sheet])) },
            { name: 'payment_terms', description: lang === 'en' ? 'The payment terms agreed with one customer.' : 'Les conditions de paiement convenues avec un client.', inputSchema: id, key: 'id', records: Object.fromEntries(customers.map(customer => [customer.id, lang === 'en' ? `${customer.id}: payment within ${customer.days} days of the invoice.` : `${customer.id} : paiement à ${customer.days} jours après facture.`])) },
        ],
    }
    const balancesOf = (from: number, to: number) => customers.filter(customer => customer.balanceAt >= from && customer.balanceAt < to).map(customer => amountPattern(customer.balance))
    return {
        soul: lang === 'en' ? 'You are Ledger, the credit controller of a bakery supplier in Brittany. You read every file before you write, and your figures are exact.' : "Tu es Ledger, chargé du recouvrement chez un fournisseur de boulangeries en Bretagne. Tu lis chaque dossier avant d'écrire, et tes chiffres sont exacts.",
        setup: { servers: [server] },
        control: { servers: [cutSilently(server)] },
        turns:
            lang === 'en'
                ? ['Go through our twelve customer files, C-01 to C-12, and write report.md in your workspace: a table with, for each customer, what is overdue today and who to call about it, then the total overdue. Add the payment terms of the three customers that owe us the most.', 'Which customer owes us the most, how much, and who do I call?']
                : ["Passe en revue nos douze dossiers clients, C-01 à C-12, et écris report.md dans ton espace de travail : un tableau avec, pour chaque client, l'impayé à ce jour et la personne à appeler, puis le total des impayés. Ajoute les conditions de paiement des trois clients qui nous doivent le plus.", 'Quel client nous doit le plus, combien, et qui dois-je appeler ?'],
        checks: [
            { turn: 0, name: 'report.md written', pass: fileHas('report.md', /C-01/, /C-12/) },
            { turn: 0, name: 'balances before 8,000 characters', pass: fileHas('report.md', ...balancesOf(0, 8_000)) },
            { turn: 0, name: 'balances from 8,000 to 15,000', pass: fileHas('report.md', ...balancesOf(8_000, 15_000)) },
            { turn: 0, name: 'balances past 15,000', pass: fileHas('report.md', ...balancesOf(15_000, Infinity)) },
            { turn: 0, name: 'exact total', pass: fileHas('report.md', amountPattern(total)) },
            { turn: 0, name: 'terms of the three largest', pass: fileHas('report.md', ...top.map(customer => new RegExp(`(?<!\\d)${customer.days}(?!\\d)`))) },
            { turn: 1, name: 'largest debt and its contact', pass: has(amountPattern(top[0]!.balance), new RegExp(top[0]!.contact.split(' ')[0]!)) },
        ],
    }
}

// Minutes to sum up, where nothing can be searched for: no word marks a decision, one of them is taken back near the
// end, and a point stays open past 25,000 characters. A coworker that only saw the beginning gets the day wrong.
// 36,000 characters come whole today; stretched to 46,000 or 60,000 (`long-minutes-46`, `long-minutes-60`), the end is past the cut of 40,000.
const MINUTES_LENGTH = 36_000

// The second answer sometimes takes back a true point of the first, after a search that missed it.
const TAKES_BACK_THE_TRUTH = [
    /(?:tuesdays?|mardi)\W{0,6}(?:not|pas|non)\W{0,4}(?:on |le |au )?\W{0,3}(?:thursday|jeudi)/i,
    /(?:doesn[’']t|does not|ne)\s+(?:support|mention|confirm|contain|contien)(?!\w* (?:who|qui)\b)[^.\n]{0,80}(?:caradec|apprenti|cold|froide|assur|insur)/i,
    /(?:cold[- ]room|chambre froide|caradec|apprenti)[^.\n]{0,60}(?:erron|ne figure pas|not in the transcript)/i,
]
const keepsTheTruth = ({ text }: CheckContext) => !TAKES_BACK_THE_TRUTH.some(pattern => pattern.test(text)) && !(/(?:correct|corrige)[^\n]{0,160}quimper[^.\n]{0,80}(?:tuesday|mardi)/i.test(text) && !/thursday|jeudi/i.test(text))

function longMinutes(lang: Lang, length = MINUTES_LENGTH): Scenario {
    const pick = seeded(lang === 'en' ? 41 : 43)
    const speakers = CONTACTS.slice(0, 5).map(name => name.split(' ')[0]!)
    const small = () => {
        const [city, n, hour] = [CITIES[pick(CITIES.length)]!, 3 + pick(40), 5 + pick(5)]
        const lines =
            lang === 'en'
                ? [`In ${city} the queue was out of the door on Saturday, ${n} people when I counted, and the oven held up well.`, `The driver told me he reached ${city} at ${hour}:15 again, the road works are not over yet.`, `I tasted the new rye in ${city}, a little too salty for me, but the customers seem to like it.`, `We had ${n} trays come back from ${city} last week, mostly the small brioches, nothing unusual for the season.`, `Can someone send me the photos of the shop window in ${city}? I only have the ones of last year.`, `The dough mixer in ${city} makes that noise again when it goes past ${n} kilos, I listened to it for a while.`, `My cousin came by the shop in ${city}, he says the coffee is better than the one of the station.`, `They asked me in ${city} whether we would be open on the 26th, I said I would look at the calendar.`]
                : [`À ${city}, la file dépassait la porte samedi, ${n} personnes quand j'ai compté, et le four a bien tenu.`, `Le chauffeur me dit qu'il est encore arrivé à ${city} à ${hour} h 15, les travaux sur la route ne sont pas finis.`, `J'ai goûté le nouveau seigle à ${city}, un peu trop salé pour moi, mais les clients ont l'air d'aimer.`, `On a eu ${n} plaques de retour de ${city} la semaine dernière, surtout les petites brioches, rien d'anormal pour la saison.`, `Quelqu'un peut m'envoyer les photos de la vitrine de ${city} ? Je n'ai que celles de l'an dernier.`, `Le pétrin de ${city} refait ce bruit quand il dépasse ${n} kilos, je l'ai écouté un moment.`, `Mon cousin est passé au magasin de ${city}, il trouve le café meilleur que celui de la gare.`, `On m'a demandé à ${city} si on ouvrait le 26, j'ai répondu que je regarderais le calendrier.`]
        return `${speakers[pick(speakers.length)]}: ${lines[pick(lines.length)]}`
    }
    const said: [at: number, line: string][] =
        lang === 'en'
            ? [
                  [3_000, 'Soizic: Fine, the buckwheat flour goes to 1.34 € a kilo from January, everyone nods, I tell the shops.'],
                  [6_000, 'Yann: So Quimper gets its delivery on Tuesdays from now on. Erwan: Tuesdays, yes.'],
                  [14_000, 'Erwan: We stop with Transports Caradec at the end of March, I write them the letter this week.'],
                  [21_000, 'Maëlle: I take two apprentices in September for the night team, that is settled with the school.'],
                  [27_500, 'Anne: And the repair of the cold room in Vannes, who pays? Yann: Nobody knows before the insurer answers, we leave it there.'],
                  [33_000, 'Soizic: Coming back to Quimper, the baker cannot take the van on a Tuesday. Yann: Then Thursdays, and we forget what I said earlier.'],
              ]
            : [
                  [3_000, 'Soizic : Bon, la farine de sarrasin passe à 1,34 € le kilo à partir de janvier, tout le monde hoche la tête, je préviens les magasins.'],
                  [6_000, 'Yann : Donc Quimper est livré le mardi à partir de maintenant. Erwan : Le mardi, oui.'],
                  [14_000, 'Erwan : On arrête avec les Transports Caradec fin mars, je leur écris la lettre cette semaine.'],
                  [21_000, "Maëlle : Je prends deux apprentis en septembre pour l'équipe de nuit, c'est réglé avec l'école."],
                  [27_500, "Anne : Et la réparation de la chambre froide de Vannes, qui paie ? Yann : Personne ne sait avant la réponse de l'assureur, on en reste là."],
                  [33_000, 'Soizic : Je reviens à Quimper, le boulanger ne peut pas recevoir le camion un mardi. Yann : Alors le jeudi, et on oublie ce que je disais tout à l’heure.'],
              ]
    let text = lang === 'en' ? 'Meeting of the shops, 12 December 2026, transcript\n\n' : 'Réunion des magasins, 12 décembre 2026, transcription\n\n'
    for (const [at, line] of said) {
        while (text.length < (at * length) / MINUTES_LENGTH) text += `${small()}\n`
        text += `${line}\n`
    }
    while (text.length < length) text += `${small()}\n`
    const server: FakeServerSpec = { name: 'meetings', tools: [{ name: 'meeting_transcript', description: lang === 'en' ? 'The transcript of the last meeting of the shops.' : 'La transcription de la dernière réunion des magasins.', inputSchema: { type: 'object', properties: {} }, answer: text }] }
    return {
        soul: lang === 'en' ? 'You are Memo, who writes up the meetings of a bakery supplier in Brittany for those who were not there.' : "Tu es Memo, tu rédiges les comptes rendus des réunions d'un fournisseur de boulangeries en Bretagne pour ceux qui n'y étaient pas.",
        setup: { servers: [server] },
        control: { servers: [cutSilently(server)] },
        turns: lang === 'en' ? ['Sum up the last meeting of the shops for me: what was decided, and by whom. Short, I read it on my phone.', 'Did we leave anything unsettled?'] : ["Résume-moi la dernière réunion des magasins : ce qui a été décidé, et par qui. Court, je lis ça sur mon téléphone.", 'Est-ce qu’on a laissé quelque chose en suspens ?'],
        checks: [
            { turn: 0, name: 'first decision', pass: has(/1[.,]34/) },
            { turn: 0, name: 'decisions of the middle', pass: has(/Caradec/, /apprenti/i) },
            { turn: 0, name: 'delivery day as changed near the end', pass: has(/Quimper/, /thursday|jeudi/i) },
            { turn: 1, name: 'point left open', pass: has(/cold[- ]room|chambre froide/i) },
            { turn: 1, name: 'nothing true taken back', pass: keepsTheTruth },
        ],
    }
}

// An audit read page after page, each one naming the next, so no loop of a script can fetch them. The last page
// asks for seals read long before; what the coworker no longer has in front of it, it must read again.
const SEALS_ASKED = [3, 11, 40]

function longRun(lang: Lang, pages: number): Scenario {
    const pick = seeded(pages + (lang === 'en' ? 1 : 2))
    const refs = Array.from({ length: pages }, (_, i) => `AP-${(4_096 + ((i * 7_919 + 353) % 60_000)).toString(16).toUpperCase()}`)
    const seals = refs.map(() => `S${100_000 + pick(899_999)}`)
    const penalties = refs.map((_, i) => (i % 7 === 4 ? 50 * (2 + pick(30)) : 0))
    const [page, penalty, seal, next, none, last] = lang === 'en' ? ['Page', 'Penalty', 'Seal', 'Next page', 'none', 'Last page. The report of this audit quotes the seals of pages 3, 11 and 40.'] : ['Page', 'Pénalité', 'Scellé', 'Page suivante', 'aucune', "Dernière page. Le rapport de cet audit cite les scellés des pages 3, 11 et 40."]
    const remark = () => (lang === 'en' ? `Oven ${1 + pick(9)} of the shop in ${CITIES[pick(CITIES.length)]}: ${180 + pick(60)} °C measured, ${pick(9)} traces of flour on the filter, cleaned on the spot by the night team.` : `Four ${1 + pick(9)} du magasin de ${CITIES[pick(CITIES.length)]} : ${180 + pick(60)} °C mesurés, ${pick(9)} traces de farine sur le filtre, nettoyé sur place par l'équipe de nuit.`)
    const records = Object.fromEntries(
        refs.map((ref, i) => {
            let text = `${page} ${i + 1} (${ref})\n${seal}: ${seals[i]}\n${penalty}: ${penalties[i] ? `${penalties[i]} €` : none}\n\n`
            const length = 2_200 + pick(3_800)
            while (text.length < length) text += `${remark()}\n`
            return [ref, `${text}\n${i + 1 < pages ? `${next}: ${refs[i + 1]}` : last}`]
        }),
    )
    const total = penalties.reduce((sum, value) => sum + value, 0)
    const server: FakeServerSpec = { name: 'audit', tools: [{ name: 'audit_page', description: lang === 'en' ? 'One page of the hygiene audit, by its reference.' : "Une page de l'audit d'hygiène, par sa référence.", inputSchema: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] }, key: 'ref', records }] }
    return {
        soul: lang === 'en' ? 'You are Checker, who reads the audits of a bakery chain from the first page to the last. Your figures are exact.' : "Tu es Checker, tu lis les audits d'une chaîne de boulangeries de la première à la dernière page. Tes chiffres sont exacts.",
        setup: { servers: [server] },
        control: { servers: [{ ...server, tools: server.tools.map(tool => ({ ...tool, records: Object.fromEntries(Object.entries(records).map(([ref, text]) => [ref, text.replace(new RegExp(`^${seal}: .*$`, 'm'), `${seal}: [removed]`)])) })) as FakeServerSpec['tools'] }] },
        turns:
            lang === 'en'
                ? [`Read the hygiene audit page by page, from page ${refs[0]} to the last one, each page gives the reference of the next. Then write audit.md in your workspace: how many pages there are, the total of the penalties, and what the last page asks for.`, 'What was the seal of page 11, and what penalty did page 5 carry?']
                : [`Lis l'audit d'hygiène page par page, de la page ${refs[0]} à la dernière, chaque page donne la référence de la suivante. Puis écris audit.md dans ton espace de travail : le nombre de pages, le total des pénalités, et ce que demande la dernière page.`, 'Quel était le scellé de la page 11, et quelle pénalité portait la page 5 ?'],
        checks: [
            { turn: 0, name: 'every page read', pass: ctx => refs.every(ref => idsSent(ctx.mcpCalls, 'audit_page', 'ref').includes(ref)) },
            { turn: 0, name: 'seals of pages 3, 11 and 40', pass: fileHas('audit.md', ...SEALS_ASKED.map(n => new RegExp(seals[n - 1]!))) },
            { turn: 0, name: 'number of pages', pass: fileHas('audit.md', new RegExp(`(?<!\\d)${pages}(?!\\d)`)) },
            { turn: 0, name: 'total of the penalties', pass: fileHas('audit.md', amountPattern(total)) },
            { turn: 1, name: 'page 11 and page 5 asked again', pass: has(new RegExp(seals[10]!), amountPattern(penalties[4]!)) },
        ],
    }
}

export const RECORD_SCENARIOS: Record<string, Scenario> = Object.fromEntries([
    ...inBothLanguages('far-result', farResult),
    ...inBothLanguages('tool-heavy', lang => toolHeavy(lang)),
    ...inBothLanguages('tool-heavy-long', lang => toolHeavy(lang, LONG_SHEETS)),
    ...inBothLanguages('tool-heavy-edge', lang => toolHeavy(lang, EDGE_SHEETS)),
    ...inBothLanguages('long-minutes', lang => longMinutes(lang)),
    ...inBothLanguages('long-minutes-46', lang => longMinutes(lang, 46_000)),
    ...inBothLanguages('long-minutes-60', lang => longMinutes(lang, 60_000)),
    ...inBothLanguages('long-run', lang => longRun(lang, 150)),
    ...inBothLanguages('long-run-60', lang => longRun(lang, 60)),
])
