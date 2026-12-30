import { describe, expect, it } from 'vitest'
import { LINEAR_BUDGET_MS, elapsedWarmMs } from '@/test/time-budget'
import { markdownToTelegramHtml, telegramMessages } from './html'

describe('markdownToTelegramHtml', () => {
    it('turns emphasis, links and code into the HTML Telegram reads', () => {
        expect(markdownToTelegramHtml('**Done**: see [the report](https://x.test/r?a=1&b=2) and `npm i`, *quickly*')).toBe(
            '<b>Done</b>: see <a href="https://x.test/r?a=1&amp;b=2">the report</a> and <code>npm i</code>, <i>quickly</i>',
        )
    })

    it('escapes what Telegram would read as a tag', () => {
        expect(markdownToTelegramHtml('a < b && c > d')).toBe('a &lt; b &amp;&amp; c &gt; d')
    })

    it('writes headings bold and lists with bullets', () => {
        expect(markdownToTelegramHtml('## Leads\n- Acme\n- Globex')).toBe('<b>Leads</b>\n• Acme\n• Globex')
    })

    it('keeps a code block verbatim, escaped', () => {
        expect(markdownToTelegramHtml('```ts\nconst a = <b>1</b>\n```')).toBe('<pre>const a = &lt;b&gt;1&lt;/b&gt;</pre>')
    })

    it('keeps a table aligned in a code block, without its separator row', () => {
        expect(markdownToTelegramHtml('| Name | Deals |\n| --- | --- |\n| Léa | 3 |\nAfter')).toBe('<pre>| Name | Deals |\n| Léa | 3 |</pre>\nAfter')
    })

    it('joins a quote of several lines in one blockquote', () => {
        expect(markdownToTelegramHtml('> first\n> second')).toBe('<blockquote>first\nsecond</blockquote>')
    })
})

describe('telegramMessages', () => {
    it('sends a short answer as one message', () => {
        expect(telegramMessages('Hello **Mike**')).toEqual(['Hello <b>Mike</b>'])
    })

    it('cuts a long answer under the limit of a message', () => {
        const paragraph = 'word '.repeat(200).trim()
        const messages = telegramMessages(Array.from({ length: 8 }, () => paragraph).join('\n\n'))
        expect(messages.length).toBeGreaterThan(1)
        for (const message of messages) expect(message.length).toBeLessThanOrEqual(4096)
    })

    it('sends nothing for an empty answer', () => {
        expect(telegramMessages('  ')).toEqual([])
    })
})

describe('markdownToTelegramHtml on long lines', () => {
    it('reads a long line of links, headings and emphasis in one pass', () => {
        for (const line of ['['.repeat(100_000) + 'x', '[a](https://'.repeat(9_000), '## a' + ' '.repeat(100_000) + '\u2028b', '#' + ' #'.repeat(50_000) + '\rb', '**a '.repeat(50_000), '__a '.repeat(50_000), '~~a '.repeat(50_000)]) {
            expect(elapsedWarmMs(() => markdownToTelegramHtml(line), () => markdownToTelegramHtml('**Hi** ~~old~~'))).toBeLessThan(LINEAR_BUDGET_MS)
        }
    })

    it('keeps the words of a heading closed by hashes, and an image link', () => {
        expect(markdownToTelegramHtml('### Next steps ###')).toBe('<b>Next steps</b>')
        expect(markdownToTelegramHtml('![chart](https://acme.test/c.png)')).toBe('<a href="https://acme.test/c.png">chart</a>')
    })

    it('keeps reserved control characters out of the output', () => {
        const input = '`real`' + '\u00000\u0000'.repeat(100)
        const out = markdownToTelegramHtml(input)
        expect(out.match(/<code>/g) ?? []).toHaveLength(1)
        expect(out.length).toBeLessThan(input.length)
    })
})
