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
vi.mock('./ViewerTable', async () => ({ ViewerTable: (await import('./TableGrid')).TableGrid }))

const { CsvViewer } = await import('./CsvViewer')

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0
const drawn = (text: string) => renderToStaticMarkup(<CsvViewer slug="s" name="n.csv" text={text} textTruncated={false} />)

describe('the table a visitor sees', () => {
    it('shows a small table whole, without a note', () => {
        const html = drawn('name,total\nParis,12\nLyon,7')
        expect(html).toContain('2 rows · 2 columns')
        expect(count(html, /<td/g)).toBe(6)
        expect(html).not.toContain('Showing the first')
    })

    it('keeps 5000 rows of a table of usual width', () => {
        const html = drawn('a,b\n' + '1,2\n'.repeat(5000))
        expect(html).toContain('5,000 rows · 2 columns')
        expect(count(html, /<td/g)).toBe(15_000)
        expect(html).not.toContain('Showing the first')
    })

    it('draws a bounded number of cells when one row is wide, and says so', () => {
        const html = drawn(','.repeat(400) + '\n'.repeat(5001))
        expect(count(html, /<t[hd][ >]/g)).toBeLessThan(101_000)
        expect(html).toContain('Showing the first 256 columns')
        expect(html).toMatch(/Showing the first \d+ rows/)
    })
})
