import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Markdown } from './markdown'

const render = (content: string) => renderToStaticMarkup(createElement(Markdown, { content }))
const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0

describe('Markdown tables', () => {
    it('writes a full table cell by cell, aligned', () => {
        const html = render('|a|b|\n|:-|-:|\n|1|**2**|')
        expect(html).toContain('<th style="text-align:left">a</th><th style="text-align:right">b</th>')
        expect(html).toContain('<td style="text-align:left">1</td><td style="text-align:right"><strong>2</strong></td>')
        expect(html).not.toContain('colSpan')
    })

    it('fills a short row with one cell and drops what a row has too many', () => {
        const html = render('|a|b|c|\n|-|-|-|\n|1|\n|1|2|3|extra|')
        expect(html).toContain('<td>1</td><td colSpan="2"></td>')
        expect(html).toContain('<td>1</td><td>2</td><td>3</td></tr>')
        expect(html).not.toContain('extra')
    })

    it('grows with what is written, not with its widest row', () => {
        const size = 300
        const html = render(`|${'a|'.repeat(size)}\n|${'-|'.repeat(size)}\n${'|x|\n'.repeat(size)}`)
        expect(count(html, /<t[hd][ >]/g)).toBe(size * 3)
    })
})

describe('Markdown references', () => {
    it('writes links and images by reference', () => {
        const html = render('[Rerun][site] and [site], ![logo][pic]\n\n[site]: https://rerun.test "Home"\n[pic]: https://rerun.test/logo.png')
        expect(count(html, /<a href="https:\/\/rerun\.test"/g)).toBe(2)
        expect(html).toContain('<img src="https://rerun.test/logo.png" alt="logo"/>')
    })

    it.each([
        ['links', '[a] ', /<a /g],
        ['images', '![a] ', /<img /g],
    ])('keeps %s that repeat a long address within a multiple of the text', (_name, reference, tag) => {
        const content = `[a]: https://rerun.test/${'u'.repeat(4000)}\n\n${reference.repeat(1000)}`
        const html = render(content)
        expect(count(html, tag)).toBeGreaterThan(0)
        expect(count(html, tag)).toBeLessThan(1000)
        expect(html.length).toBeLessThan(content.length * 12)
    })
})
