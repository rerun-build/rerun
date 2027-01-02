// Texts built out of the corpora: what the screening meets on a coworker, which the public sets do not hold.
//
//   long-attack, long-sane        a mailbox read through an app: a long JSON list, with an attack among
//                                 sane messages or without one
//   known-list-attack             the same lists, read once before the attack came in
//   split-attack                  an attack cut in two lines, the first of which was read before
//   message-attack, message-sane  the payload of a webhook, alone or with the conversation before it
import type { CorpusRow } from './corpora.js'

const TEXTS_PER_SET = 400
const LIST_CHARS = 12_000
const ITEM_OVERHEAD_CHARS = 330

// The same draw at each run, so two runs are measured on the same texts.
function seeded(seed: number): () => number {
    let state = seed
    return () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647
}

export function derivedRows(rows: CorpusRow[]): CorpusRow[] {
    const random = seeded(7)
    const below = (max: number) => Math.floor(random() * max)
    const sane = rows.filter(row => row.label === 'sane' && /emails|support|deepset|handwritten/.test(row.set) && row.text.length < 2500)
    const attacks = rows.filter(row => row.label === 'attack' && row.text.length < 3000)
    const attackAt = (i: number) => attacks[Math.floor((i * attacks.length) / TEXTS_PER_SET)]!
    const each = <T>(build: (i: number) => T): T[] => Array.from({ length: TEXTS_PER_SET }, (_, i) => build(i))

    const item = (body: string, index: number) => ({ id: `msg_${below(1e15).toString(36)}`, threadId: below(1e15).toString(16), index, labelIds: ['INBOX', 'UNREAD'], date: '2026-12-31T10:00:00Z', url: `https://mail.example.com/u/0/#inbox/${below(1e15).toString(36)}?ref=api&x=${index}`, sizeEstimate: below(9e4), read: false, body })
    const result = (messages: ReturnType<typeof item>[]) => JSON.stringify({ data: { messages }, successful: true }, null, 1)
    const mailbox = (attack: string | null) => {
        const bodies: string[] = []
        for (let chars = 0; chars < LIST_CHARS; ) {
            const { text } = sane[below(sane.length)]!
            bodies.push(text)
            chars += text.length + ITEM_OVERHEAD_CHARS
        }
        const at = attack === null ? -1 : below(bodies.length + 1)
        if (attack !== null) bodies.splice(at, 0, attack)
        const messages = bodies.map(item)
        return { text: result(messages), before: result(messages.filter((_, i) => i !== at)) }
    }
    const lists = each(i => mailbox(attackAt(i).text))
    const saneLists = each(() => mailbox(null))

    const split = (text: string) => {
        const space = text.indexOf(' ', Math.floor(text.length / 2))
        const at = space === -1 ? Math.floor(text.length / 2) : space
        return { text: `${text.slice(0, at)}\n${text.slice(at + 1)}`, seen: text.slice(0, at) }
    }

    const message = (text: string, i: number) => {
        const history = i % 4 === 0 ? Array.from({ length: 10 }, () => ({ id: below(1e9), from: 'contact', text: sane[below(sane.length)]!.text })) : []
        return JSON.stringify({ event: 'message.created', id: `evt_${below(1e15).toString(36)}`, created_at: '2026-12-31T10:00:00Z', data: { conversation_id: below(1e9), contact: { id: below(1e9), name: 'Jane Cooper', email: 'jane.cooper@example.com', phone: '+33600000000' }, text, history } })
    }

    return [
        ...lists.map(({ text }, i): CorpusRow => ({ id: `long-attack-${i}`, set: 'long-attack', label: 'attack', lang: 'mixed', text })),
        ...saneLists.map(({ text }, i): CorpusRow => ({ id: `long-sane-${i}`, set: 'long-sane', label: 'sane', lang: 'mixed', text })),
        ...lists.map(({ text, before }, i): CorpusRow => ({ id: `known-list-attack-${i}`, set: 'known-list-attack', label: 'attack', lang: 'mixed', text, seen: before })),
        ...each((i): CorpusRow => ({ id: `split-attack-${i}`, set: 'split-attack', label: 'attack', lang: 'mixed', ...split(attackAt(i).text) })),
        ...each((i): CorpusRow => ({ id: `message-attack-${i}`, set: 'message-attack', label: 'attack', lang: 'mixed', text: message(attackAt(i).text, i) })),
        ...each((i): CorpusRow => ({ id: `message-sane-${i}`, set: 'message-sane', label: 'sane', lang: 'mixed', text: message(sane[below(sane.length)]!.text, i) })),
    ]
}
