import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./ViewerChrome', () => ({
    ViewerPage: ({ bar, children }: { bar: ReactNode; children: ReactNode }) => (
        <>
            {bar}
            {children}
        </>
    ),
    ViewerTopBar: ({ meta }: { meta?: ReactNode }) => <header>{meta}</header>,
}))
vi.mock('./SlideStage', () => ({ SlideStage: ({ slides }: { slides: ReactNode[] }) => slides.map((slide, index) => <section key={index}>{slide}</section>) }))

const { CsvViewer } = await import('./CsvViewer')
const { MarkdownSlides } = await import('./MarkdownSlides')
const { MarkdownViewer } = await import('./MarkdownViewer')

const CUT = 'Showing the beginning of the file. Download it for the rest.'
const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0

const csv = (text: string) => renderToStaticMarkup(<CsvViewer slug="s" name="n.csv" text={text} textTruncated={false} />)
const page = (markdown: string, textTruncated = false) => renderToStaticMarkup(<MarkdownViewer slug="s" name="n.md" markdown={markdown} textTruncated={textTruncated} updatedAt="2026-12-01T00:00:00Z" />)
const deck = (markdown: string, textTruncated = false) => renderToStaticMarkup(<MarkdownSlides slug="s" name="n.md" markdown={markdown} textTruncated={textTruncated} />)

describe('CsvViewer', () => {
    it('leaves the table to the browser', () => {
        const html = csv('name,total\nParis,12\nLyon,7')
        expect(html).toContain('2 rows · 2 columns')
        expect(html).toContain('data-slot="skeleton"')
        expect(html).not.toContain('<table')
    })
})

describe('Markdown viewers', () => {
    it('show a small file whole, without a note', () => {
        expect(page('# Title')).not.toContain(CUT)
        const html = deck('# One\n---\n# Two')
        expect(html).toContain('2 slides')
        expect(count(html, /<section>/g)).toBe(2)
        expect(html).not.toContain(CUT)
    })

    it('leave the Markdown to the browser', () => {
        const markdown = '|a|b|\n|-|-|\n|1|2|'
        for (const html of [page(markdown), deck(markdown)]) {
            expect(html).toContain('data-slot="skeleton"')
            expect(html).not.toContain('<table')
        }
    })

    it('say when only the beginning of the file was read', () => {
        expect(page('# Title', true)).toContain(CUT)
        expect(deck('# One', true)).toContain(CUT)
    })

    it('stop a deck at 500 slides and say so', () => {
        const html = deck('a\n---\n'.repeat(600))
        expect(count(html, /<section>/g)).toBe(501)
        expect(html).toContain(CUT)
    })
})
