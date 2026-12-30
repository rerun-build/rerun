import { describe, expect, it } from 'vitest'
import { markdownToMrkdwn, splitForSlack, stripBroadcasts } from './mrkdwn'
import { samplesOf } from '@/test/samples'
import { LINEAR_BUDGET_MS, elapsedWarmMs } from '@/test/time-budget'

describe('markdownToMrkdwn', () => {
    it('turns Markdown emphasis, links and headings into Slack mrkdwn', () => {
        expect(markdownToMrkdwn('## Leads of the week\n**6 opened** the follow-up, *call them first*. ~~Old list~~ is [here](https://acme.test/a?b=1&c=2).')).toBe(
            '*Leads of the week*\n*6 opened* the follow-up, _call them first_. ~Old list~ is <https://acme.test/a?b=1&amp;c=2|here>.',
        )
    })

    it('makes lists Slack bullets and keeps numbered ones', () => {
        expect(markdownToMrkdwn('- one\n* two\n  - nested\n1. first')).toBe('• one\n• two\n  • nested\n1. first')
    })

    it('escapes what Slack would read as markup, outside code too', () => {
        expect(markdownToMrkdwn('a < b & c > d, not <!channel>')).toBe('a &lt; b &amp; c &gt; d, not &lt;!channel&gt;')
    })

    it('keeps a person or a channel named the way Slack writes them', () => {
        expect(markdownToMrkdwn('**Heads up** <@U0CPHTHM4V6>, see <#C0123ABCD|sales> and <#C0123ABCD>.')).toBe('*Heads up* <@U0CPHTHM4V6>, see <#C0123ABCD|sales> and <#C0123ABCD>.')
        expect(markdownToMrkdwn('<@everyone> <script> <!subteam^S123>')).toBe('&lt;@everyone&gt; &lt;script&gt; &lt;!subteam^S123&gt;')
    })

    it('leaves code alone', () => {
        expect(markdownToMrkdwn('Run `pnpm **build**` then:\n```ts\nconst a = 1 < 2\n```')).toBe('Run `pnpm **build**` then:\n```\nconst a = 1 &lt; 2\n```')
    })

    it('keeps a table aligned in a code block, without its separator row', () => {
        expect(markdownToMrkdwn('Results:\n| Name | Score |\n|---|---:|\n| Ada | 9 |\nDone.')).toBe('Results:\n```\n| Name | Score |\n| Ada | 9 |\n```\nDone.')
    })

    it('drops the attachments marker of a message', () => {
        expect(markdownToMrkdwn('Here you go')).toBe('Here you go')
    })
})

describe('splitForSlack', () => {
    it('keeps a short answer whole', () => {
        expect(splitForSlack('hello')).toEqual(['hello'])
        expect(splitForSlack('')).toEqual([])
    })

    it('cuts between lines, every chunk under the limit', () => {
        const text = Array.from({ length: 40 }, (_v, i) => `line ${i} ${'x'.repeat(30)}`).join('\n')
        const chunks = splitForSlack(text, 200)
        expect(chunks.length).toBeGreaterThan(5)
        for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(200)
        expect(chunks.join('\n')).toBe(text)
    })

    it('closes and reopens a code block cut in two', () => {
        const code = ['```', ...Array.from({ length: 30 }, (_v, i) => `const v${i} = ${i}`), '```'].join('\n')
        const chunks = splitForSlack(code, 150)
        for (const chunk of chunks) {
            expect(chunk.startsWith('```')).toBe(true)
            expect(chunk.endsWith('```')).toBe(true)
            expect(chunk.length).toBeLessThanOrEqual(150)
        }
    })

    it('cuts a single line longer than a message', () => {
        const chunks = splitForSlack('y'.repeat(500), 100)
        for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(100)
        expect(chunks.join('')).toBe('y'.repeat(500))
    })
})

describe('markdownToMrkdwn on long lines', () => {
    it('reads a long line of links, headings, emphasis and broadcasts in one pass', () => {
        for (const line of ['['.repeat(100_000) + 'x', '[a](https://'.repeat(9_000), '## a' + ' '.repeat(100_000) + '\u2028b', '#' + ' #'.repeat(50_000) + '\rb', '**a '.repeat(50_000), '__a '.repeat(50_000), '~~a '.repeat(50_000), '<!here|a'.repeat(25_000)]) {
            expect(elapsedWarmMs(() => markdownToMrkdwn(stripBroadcasts(line)), () => markdownToMrkdwn(stripBroadcasts('**Hi** <!here> ~~old~~')))).toBeLessThan(LINEAR_BUDGET_MS)
        }
    })

    it('keeps the words of a heading closed by hashes, and an image link', () => {
        expect(markdownToMrkdwn('### Next steps ###')).toBe('*Next steps*')
        expect(markdownToMrkdwn('![chart](https://acme.test/c.png) [a [b](https://acme.test)')).toBe('<https://acme.test/c.png|chart> <https://acme.test|a [b>')
    })

    it('keeps reserved control characters out of the output', () => {
        const input = '`real`' + '\u00000\u0000'.repeat(100)
        const out = markdownToMrkdwn(input)
        expect(out.match(/`real`/g) ?? []).toHaveLength(1)
        expect(out.length).toBeLessThan(input.length)
    })

    it.each([
        ['a link', '[site](https://acme.test)', '\u00010\u0001', '<https://acme.test|site>'],
        ['a mention', '<#C123|sales>', '\u00030\u0003', '<#C123|sales>'],
    ])('writes %s once when reserved control characters follow it', (_name, source, reserved, written) => {
        const out = markdownToMrkdwn(source + reserved.repeat(100))
        expect(out.split(written)).toHaveLength(2)
        expect(out).not.toMatch(/[\u0000-\u0003]/)
    })
})

describe('stripBroadcasts', () => {
    // The pattern it replaces, kept as the reference of what it returns.
    const before = (text: string) => text.replace(/<!(channel|here|everyone)(\|[^>]*)?>/g, '@$1').replace(/(^|\s)@(channel|here|everyone)\b/g, '$1$2')

    it('turns every broadcast token into a plain word, as the pattern did', () => {
        for (const text of samplesOf(['<!here', '<!channel', '<!everyone', '|', '>', '<', 'a', ' ', '@here', '\n'], 20_000, 10)) {
            expect(stripBroadcasts(text), text).toBe(before(text))
        }
        expect(stripBroadcasts('Hi <!here|team<b> and <!channel>')).toBe('Hi here and channel')
    })

    it('reads a broadcast written around a reserved control character', () => {
        for (const text of ['Hi @chan\u0000nel', 'Hi <!chan\u0001nel>', 'Hi \u0003@channel']) expect(markdownToMrkdwn(stripBroadcasts(text))).toBe('Hi channel')
    })
})
