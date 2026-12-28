import { describe, expect, it } from 'vitest'
import { buildAttachmentsRef, parseAttachments, stripAttachmentsRef } from './chat-attachments.js'
import { isOpenaiApiCredits } from './chat-error.js'
import { describeSubscriptionLimit, friendlyError, type ChatErrorCopy } from './chat-error-copy.js'
import { parseHitlReply } from './chat-hitl.js'
import { quickReplyDraft } from './chat-quick-replies.js'
import { parseTriggerPayload } from './chat-run-origin.js'
import { decodeEntities, htmlToText, stripHtml } from './html-text.js'
import { messagePreview } from './message-preview.js'
import { buildVoiceMarker, decodePeaks, parseVoiceMessage, stripVoiceMarker } from './voice.js'

const t = ((key: string) => key) as unknown as ChatErrorCopy

const LONG = 100_000
const BUDGET_MS = 200

const newlines = 'hi' + '\n'.repeat(LONG) + 'x'
// A repeated marker costs less per character: a longer text keeps the gap with a linear read as wide.
const repeated = (unit: string) => unit.repeat(Math.ceil((4 * LONG) / unit.length))

const ORDINARY = Array.from({ length: 64 }, (_, index) => `Can you look at report ${index} and send it to Sam? Thanks.`)
const WARM_UP_STEPS = [0, 300, 700, 1000, 2000]

// Measured again as the reader warms up on ordinary text: once optimised, a reader can lose what kept it
// linear (a search the compiler moves into its loop), and a single cold call never shows it.
function slowestWhileWarming(read: (text: string) => unknown, payload: string): number {
    let slowest = 0
    let calls = 0
    for (const step of WARM_UP_STEPS) {
        for (let index = 0; index < step; index++) read(ORDINARY[calls++ % ORDINARY.length])
        const start = performance.now()
        read(payload)
        slowest = Math.max(slowest, performance.now() - start)
        if (slowest >= BUDGET_MS) break
    }
    return slowest
}

const tags = (unit: string) => unit.repeat(LONG)
// The line breaks cost the former patterns their square, the run of < a reader that looks for its tag again at every character.
const newlinesThenTags = 'hi' + '\n'.repeat(LONG) + tags('<')
const errorCopy = (message: string) => friendlyError(message, t)
const spelledOut = (html: string) => htmlToText(html, { links: true })

// Every helper reads text of any length (a message, a provider's error, a mail): its cost grows with the text, never with its square.
describe('helpers that read a whole message stay fast on long text', () => {
    it.each<[string, (text: string) => unknown, string]>([
        ['stripAttachmentsRef on a run of line breaks', stripAttachmentsRef, newlines],
        ['parseAttachments on a run of line breaks', parseAttachments, newlines],
        ['parseAttachments on an unclosed marker over and over', parseAttachments, repeated('[Attachments added to your workspace: ')],
        ['messagePreview on a run of line breaks', messagePreview, newlines],
        ['messagePreview on line breaks then a run of <', messagePreview, newlinesThenTags],
        ['parseHitlReply on a run of line breaks', parseHitlReply, newlines],
        ['stripVoiceMarker on a run of line breaks', stripVoiceMarker, newlines],
        ['stripVoiceMarker on line breaks then a run of <', stripVoiceMarker, newlinesThenTags],
        ['parseVoiceMessage on line breaks then a run of <', parseVoiceMessage, newlinesThenTags],
        ['parseVoiceMessage on an unclosed tag over and over', parseVoiceMessage, repeated('<voice src="a" ') + '>x'],
        ['parseVoiceMessage on a long tag without attributes', parseVoiceMessage, 'hi <voice ' + 'a'.repeat(LONG) + '>'],
        ['parseTriggerPayload on a run of line breaks', parseTriggerPayload, newlines],
        ['parseTriggerPayload on line breaks then a run of <', parseTriggerPayload, newlinesThenTags + '</trigger_payload>'],
        ['parseTriggerPayload on a long tag without attributes', parseTriggerPayload, '<trigger_payload ' + 'a'.repeat(LONG) + '>\n</trigger_payload>'],
        ['parseTriggerPayload on an unclosed tag over and over', parseTriggerPayload, repeated('<trigger_payload a="') + '</trigger_payload>'],
        ['quickReplyDraft on a run of spaces', quickReplyDraft, 'a' + ' '.repeat(LONG) + 'b'],
        ['describeSubscriptionLimit on a long model name', describeSubscriptionLimit, 'a'.repeat(LONG) + '! requires usage credits'],
        ['describeSubscriptionLimit on a long unknown model', describeSubscriptionLimit, 'does not exist or you do not have access ' + 'a'.repeat(LONG) + '!'],
        ['describeSubscriptionLimit on a reset time over and over', describeSubscriptionLimit, 'hit your usage limit ' + repeated('try again at x') + '\nz'],
        ['describeSubscriptionLimit on credits that run out over and over', describeSubscriptionLimit, repeated('no credits remaining ')],
        ['friendlyError on a long model name', errorCopy, 'a'.repeat(LONG) + '! requires usage credits'],
        ['friendlyError on credits that run out over and over', errorCopy, repeated('no credits remaining ')],
        ['htmlToText on a run of <', htmlToText, tags('<')],
        ['htmlToText on unclosed scripts over and over', htmlToText, repeated('<script>')],
        ['htmlToText on unclosed list items over and over', htmlToText, repeated('<li')],
        ['htmlToText on links that never close', spelledOut, repeated('<a href="x">')],
        ['htmlToText on links with an unclosed address', spelledOut, repeated('<a href="x ')],
        ['stripHtml on a run of <', stripHtml, tags('<')],
        ['stripHtml on unclosed scripts over and over', stripHtml, repeated('<script')],
    ])('%s', (_name, read, payload) => {
        expect(slowestWhileWarming(read, payload)).toBeLessThan(BUDGET_MS)
    })
})

// The patterns these helpers read with before, kept as the reference of what a normal message gives.
const FORMER_ATTACHMENTS = /\n*\[Attachments added to your workspace: ([^\]\n]+)\]\s*$/
const FORMER_VOICE = /\n*<voice ((?:[^>"]|"[^"]*")*)>\s*$/
const FORMER_TRIGGER = /\n*<trigger_payload ((?:[^>"]|"[^"]*")*)>\n?([\s\S]*?)\n?<\/trigger_payload>\s*$/
const FORMER_AWAITS_VALUE = /\s*(?:…|\.{3}|:)$/
const FORMER_MODEL_LABEL = /([\w.\- ]+?) requires usage credits/i
const FORMER_RESET = (message: string) => /· resets ([^·]+)/i.exec(message)?.[1] ?? /try again at (.+?)\.?$/i.exec(message)?.[1]

function attributesOf(raw: string): Map<string, string> {
    return new Map([...raw.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value.replaceAll('&quot;', '"')]))
}

function formerVoiceMessage(text: string) {
    const match = FORMER_VOICE.exec(text)
    if (!match) return null
    const attributes = attributesOf(match[1])
    const src = attributes.get('src')
    if (!src) return null
    return { transcript: text.slice(0, match.index).trim(), src, durationMs: Number(attributes.get('ms') ?? 0) || 0, peaks: decodePeaks(attributes.get('peaks') ?? '') }
}

function formerTriggerPayload(text: string) {
    const match = FORMER_TRIGGER.exec(text)
    if (!match) return null
    const attributes = attributesOf(match[1])
    const slug = attributes.get('trigger')
    const method = attributes.get('method')
    if (!slug || !method) return null
    const contentType = attributes.get('content-type')
    return {
        prompt: text.slice(0, match.index).trim(),
        slug,
        method,
        receivedAt: attributes.get('received') ?? '',
        query: attributes.get('query') || undefined,
        contentType: contentType || undefined,
        bytes: Number(attributes.get('bytes') ?? 0) || 0,
        truncated: attributes.get('truncated') === 'true',
        body: match[2] === '(no payload)' ? '' : match[2].replaceAll('<\\/trigger_payload>', '</trigger_payload>'),
        isJson: !!contentType?.includes('json'),
    }
}

const FORMER_OPENAI_API_CREDITS = /openai api credits used up|no credits remaining.*platform\.openai\.com/i

function formerSpellOutLink(_anchor: string, _quote: string, href: string, inner: string): string {
    const label = inner.replace(/<[^>]+>/g, '').trim()
    if (!/^https?:\/\//i.test(href)) return inner
    return !label || label === href ? href : `${inner} (${href})`
}

function formerHtmlToText(html: string, links: boolean): string {
    const withLinks = links ? html.replace(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, formerSpellOutLink) : html
    const text = withLinks
        .replace(/<(head|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<\/t[dh]>/gi, ' ')
        .replace(/<\/(p|div|ul|ol|h[1-6]|tr|table|section)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
    return decodeEntities(text).replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

function formerStripHtml(html: string): string {
    return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

// Tag soup from a fixed seed: the same 2000 pages on every run.
function tagSoups(count: number): string[] {
    const pieces = ['<', '>', '<a', '<A ', ' href="', " HREF='", 'href=', '"', "'", 'https://x.y', '</a>', '</A>', '<b>', '</b>', '<script>', '<SCRIPT x>', '</script>', '<style', '</style>', '<head>', '</head>', '<header>', '<br>', '<br />', '<li>', '<LI x>', '<link>', '</td>', '</p>', 'text', ' ', '\n', '\r', '\t', '\u00a0', '&amp;', '<>', '<ab', 'mailto:z']
    let seed = 4242
    const next = (bound: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return seed % bound
    }
    return Array.from({ length: count }, () => Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]).join(''))
}

const attachments = buildAttachmentsRef(['chat-uploads/mf1-abcdef-report.pdf', 'chat-uploads/mf2-ghijkl-a, b.png'])
const voice = buildVoiceMarker({ src: 'chat-uploads/a"b>c.webm', durationMs: 4200, levels: [0, 0.5, 1] })
const triggerAttrs = 'trigger="github-push" method="POST" received="2026-08-10T09:12:44.113Z" query="a=&quot;x>y&quot;" bytes="25"'

describe('a normal message reads as it did', () => {
    it.each([
        attachments,
        `Look at these\n\n${attachments}`,
        `Look at these\n\n${attachments}  \n `,
        `Look at these ${attachments}`,
        `${attachments}\n\nand a line after`,
        `First ${buildAttachmentsRef(['a.txt'])}\n\n${attachments}`,
        `Two in one: [Attachments added to your workspace: a [Attachments added to your workspace: b]`,
        '[Attachments added to your workspace: ]',
        '[Attachments added to your workspace: a\nb]',
        'no marker at all',
        '',
    ])('attachments: %j', text => {
        const former = FORMER_ATTACHMENTS.exec(text)
        const paths = former?.[1].split(', ').map(path => path.trim()).filter(Boolean) ?? []
        expect(parseAttachments(text)).toEqual(former && paths.length > 0 ? { text: text.slice(0, former.index).trim(), paths } : null)
        expect(stripAttachmentsRef(text)).toBe(text.replace(FORMER_ATTACHMENTS, '').trim())
    })

    it.each([
        voice,
        `What I said\n\n${voice}`,
        `What I said\n\n${voice} \n`,
        `${voice} then words`,
        `<voice src="a.webm" ms="1" peaks=""> and <voice src="b.webm" ms="2" peaks="">`,
        `<voice src="a.webm" ms="1" note="<voice src=&quot;x&quot;>" peaks="">`,
        '<voice data-src="x" xsrc="y" src="a.webm" ms="1" peaks="">',
        '<voice src= "a.webm" ms="1">',
        '<voice src="unclosed>',
        '<voice>',
        'no marker',
    ])('voice: %j', text => {
        expect(stripVoiceMarker(text)).toBe(text.replace(FORMER_VOICE, '').trim())
        expect(parseVoiceMessage(text)).toEqual(formerVoiceMessage(text))
    })

    it.each([
        `Review it.\n\n<trigger_payload ${triggerAttrs}>\n{\n  "ref": "main"\n}\n</trigger_payload>`,
        `Do it.\n\n<trigger_payload ${triggerAttrs}>(no payload)</trigger_payload>`,
        `Do it.\n\n<trigger_payload ${triggerAttrs}>\n\nbody with <trigger_payload trigger="x" method="GET"> inside\n\n</trigger_payload>  \n`,
        `Do it.\n\n<trigger_payload ${triggerAttrs}>\nbody\n</trigger_payload>\nafter`,
        '<trigger_payload trigger="a" method="GET">\n</trigger_payload>',
        '<trigger_payload trigger="a" method="GET"></trigger_payload>',
        '<trigger_payload trigger="a>',
        'no block',
    ])('trigger: %j', text => {
        expect(parseTriggerPayload(text)).toEqual(formerTriggerPayload(text))
    })

    it.each(['Here is the repo URL', 'The URL is:', 'The URL is :', 'Send me the key…', 'Wait...', 'Wait....', 'All set!', ':', '...'])('quick reply: %j', reply => {
        const trimmed = reply.trim()
        const lead = trimmed.replace(FORMER_AWAITS_VALUE, '')
        const expected = FORMER_AWAITS_VALUE.test(trimmed) || /^(?:here(?:'s|’s| is| are)|voici|ci-joint)\s[^,;.!?]*$/i.test(trimmed) ? (lead ? `${lead}: ` : null) : null
        expect(quickReplyDraft(reply)).toBe(expected)
    })

    it.each([
        'Fable 5.1 requires usage credits',
        'Claude: Fable 5.1 requires usage credits. Upgrade.',
        'FABLE-5.1 REQUIRES USAGE CREDITS',
        '! requires usage credits, then Opus 5 requires usage credits',
        'İstanbul Sonnet requires usage credits',
        '(x) requires usage credits',
    ])('model not in plan: %j', message => {
        expect(describeSubscriptionLimit(message).modelName).toBe(FORMER_MODEL_LABEL.exec(message)?.[1].trim())
    })

    it.each([
        "You've hit your usage limit, or try again at 4:44 PM.",
        "You've hit your usage limit. Try again at 4:44 PM",
        "You've hit your usage limit, try again at .",
        "You've hit your usage limit, try again at x.\nThen try again at 5 PM.",
        "You've hit your usage limit, try again at 4 PM.\nnothing after",
        'Session limit reached · resets 6:50pm (UTC)',
    ])('reset time: %j', message => {
        expect(describeSubscriptionLimit(message).resetsAt).toBe(FORMER_RESET(message)?.trim() || undefined)
    })

    it.each([
        'You have no credits remaining. Add credits at https://platform.openai.com/account/billing.',
        'OpenAI API credits used up: You exceeded your current quota.',
        'NO CREDITS REMAINING — PLATFORM.OPENAI.COM',
        'no credits remaining\nplatform.openai.com',
        'no credits remaining\r\nplatform.openai.com',
        'no credits remaining\u2028platform.openai.com',
        'platform.openai.com: no credits remaining',
        'You have no credits remaining.',
    ])('OpenAI credits: %j', message => {
        expect(isOpenaiApiCredits(message)).toBe(FORMER_OPENAI_API_CREDITS.test(message))
    })

    const pages = [
        '<p>Coussin <strong>anti-chute</strong>&nbsp;pour b&eacute;b&eacute;</p><ul><li>Doux</li><li>L&#233;ger &amp; lavable</li></ul><script>track()</script>',
        '<html><head><title>Status</title><style>td{}</style></head><body><header><h1>All sites up</h1></header><table><tr><td>acme.com</td><td>&#10003; up</td></tr></table></body></html>',
        '<p>Down. <a href="https://status.acme.com/i/42?a=1&amp;b=2"><b>See the incident</b></a></p><p><a HREF=\'https://acme.com\'>https://acme.com</a> <a href="mailto:ops@acme.com">Write to us</a></p>',
        '<SCRIPT type="x">bad()</SCRIPT>ok <script>never closed',
        '<a href="https://a.b/?q=x>y">label</a> <a href="https://c.d">no closing tag',
        '<link rel="x"><li class="y">item<>a < b > c',
        '<a href="x\ny">split address</a>',
    ]
    const readsAsBefore = (html: string) => {
        expect(htmlToText(html)).toBe(formerHtmlToText(html, false))
        expect(htmlToText(html, { links: true })).toBe(formerHtmlToText(html, true))
        expect(stripHtml(html)).toBe(formerStripHtml(html))
    }

    it.each(pages)('html: %j', readsAsBefore)

    it('html: 2000 pages of tag soup', () => {
        for (const html of tagSoups(2000)) readsAsBefore(html)
    })
})
