import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/published/viewers/ViewerTable', async () => ({ ViewerTable: (await import('@/components/published/viewers/TableGrid')).TableGrid }))

const { FilePreview } = await import('./FilePreview')

function preview(fileName: string, content: string, truncated = false): string {
    return renderToStaticMarkup(createElement(FilePreview, { fileName, content, rawUrl: '/raw', loading: false, truncated }))
}

describe('FilePreview', () => {
    it('renders an HTML report as a page in a sandbox where no script runs', () => {
        const html = '<!doctype html><html><body><h1>Rapport été</h1><script>parent.document.body.remove()</script></body></html>'
        const markup = preview('report.html', html)

        expect(markup).not.toContain('<pre')
        const sandbox = /<iframe[^>]*sandbox="([^"]*)"/.exec(markup)?.[1]
        expect(sandbox?.split(' ').sort()).toEqual(['allow-popups', 'allow-popups-to-escape-sandbox'])
        expect(markup).toContain('&lt;base href=&quot;about:srcdoc&quot; target=&quot;_blank&quot;&gt;&lt;!doctype html&gt;')
    })

    it('leaves the frontmatter of a Markdown file out of the page', () => {
        const markup = preview('post.md', '---\ntitle: Weekly report\ndate: 2026-11-18\n---\n\n# Report\n')

        expect(markup).toContain('<h1>Report</h1>')
        expect(markup).not.toContain('title:')
        expect(markup).not.toContain('<hr')
    })

    it('renders a Markdown report with its headings, bold text and tables', () => {
        const markdown = '# Rapport\n\n**Résumé** : trois clients.\n\n| Client | Statut |\n| --- | --- |\n| SG | Signé |\n'
        const markup = preview('report.md', markdown)

        expect(markup).toContain('<h1>Rapport</h1>')
        expect(markup).toContain('<strong>Résumé</strong>')
        expect(markup).toContain('<table>')
        expect(markup).not.toContain('# Rapport')
    })

    it('keeps any other text file as plain source', () => {
        expect(preview('notes.txt', '# not a heading')).toContain('<pre')
    })

    it('offers a binary behind an unknown extension as a download instead of drawing its bytes', () => {
        const markup = preview('export.dat', 'PK\u0003\u0004\u0000\u0000[Content_Types].xml\uFFFD\uFFFD')

        expect(markup).not.toContain('<pre')
        expect(markup).toContain('download="export.dat"')
    })

    it('still draws a Windows-1252 CSV read as utf8, its accents lost but its rows readable', () => {
        const markup = preview('prospects.csv', 'Soci�t�;Pr�nom;Ville\nBoulangerie G�n�rale;H�l�ne;Orl�ans\n')

        expect(markup).toContain('<table')
        expect(markup).toContain('Boulangerie')
    })

    it('draws a CSV as a table, and says so when only the beginning of the file was read', () => {
        const markup = preview('orders.csv', 'order,total\n10421,"1,200"\n')

        expect(markup).toContain('>order</th>')
        expect(markup).toContain('title="1,200"')
        expect(markup).not.toContain('Showing the first')
        expect(preview('orders.csv', 'order,total\n10421,12\n', true)).toContain('Showing the first 1 row.')
    })

    it('keeps the source toggle of a table clear of its header', () => {
        expect(preview('orders.csv', 'order,total\n10421,12\n')).toContain('end-4 bottom-4')
        expect(preview('notes.md', '# Notes')).toContain('end-2 top-2')
    })

    it('offers an Excel workbook as a download, never as its zip bytes', () => {
        const markup = preview('ranked.xlsx', '')

        expect(markup).not.toContain('<pre')
        expect(markup).toContain('download="ranked.xlsx"')
    })
})
