// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'

import { LINEAR_BUDGET_MS, elapsedWarmMs } from '@/test/time-budget'

import type { BusinessCard } from '@/lib/company/explore/synthesize'
import { buildSeedPages } from '@/lib/brain/seed-pages'
import { DIAGRAM_STARTER } from './diagram/extension'
import { brainExtensions, editorMarkdown } from './extensions'

function roundTrip(markdown: string): string {
    const editor = new Editor({ extensions: brainExtensions(), content: markdown })
    const out = editorMarkdown(editor)
    editor.destroy()
    return out
}

const wikilinks = (markdown: string) => [...markdown.matchAll(/\[\[[^\]\n]+\]\]/g)].map(m => m[0])

describe('brain page markdown', () => {
    it('keeps wikilinks as they were written', () => {
        const page = 'Sold to [[acme-corp]] and [[globex|Globex Inc]], see [[pricing#plans]].'
        expect(roundTrip(page)).toBe(page)
    })

    it('keeps a shared file link, with or without spaces in its path', () => {
        expect(roundTrip('Deck: [q3.pdf](shared:reports/q3.pdf)')).toBe('Deck: [q3.pdf](shared:reports/q3.pdf)')
        expect(roundTrip('Deck: [Q3 deck.pdf](<shared:reports/Q3 deck.pdf>)')).toBe('Deck: [Q3 deck.pdf](<shared:reports/Q3 deck.pdf>)')
    })

    it('keeps headings, lists, to-dos, quotes and code', () => {
        const page = [
            '# Title',
            '',
            '## Plans',
            '',
            '- Starter is **49** a month',
            '- Pro links [[offering]]',
            '',
            '1. First',
            '2. Second',
            '',
            '- [ ] Call [[acme-corp]]',
            '- [x] Send the deck',
            '',
            '> A quote',
            '',
            '```',
            'code [[not-a-link]]',
            '```',
            '',
            '---',
            '',
            'Visit [our site](https://example.com).',
        ].join('\n')
        expect(roundTrip(page)).toBe(page)
    })

    // markdown-it keeps the first number of such a list as a number, not a string (RER-1853).
    it('keeps a numbered list that starts past 1', () => {
        expect(roundTrip('8. Upload fails on HEAD\n9. Fetch with GET first')).toBe('8. Upload fails on HEAD\n9. Fetch with GET first')
        const page = ['Files go in [[shared-files|pCloud]].', '', '| Folder | Page |', '| --- | --- |', '| Reports | [[reports]] |', '', '11. Check the model', '12. Link [[policy]]'].join('\n')
        expect(roundTrip(page)).toBe(page)
    })

    it('keeps the links of a page once it has been edited', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: 'Sold to [[acme-corp]], deck in [q3.pdf](shared:reports/q3.pdf).' })
        editor.commands.focus('end')
        editor.commands.insertContent(' Renewed in [[q4-plan|Q4]].')
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe('Sold to [[acme-corp]], deck in [q3.pdf](shared:reports/q3.pdf). Renewed in [[q4-plan|Q4]].')
    })

    it('leaves brackets inside inline code alone', () => {
        expect(roundTrip('Type `[[slug]]` to link.')).toBe('Type `[[slug]]` to link.')
    })

    it('reads the seeded pages without losing a link, and settles after one pass', () => {
        const card = {
            company: { name: 'Acme', legalName: '', oneLiner: 'Coffee for offices.', description: 'We roast.', industry: 'Food', founded: '2019', headcount: '', headquarters: 'Lyon', siren: '' },
            person: { name: 'Marie', role: 'Founder', headline: '', location: '', linkedinUrl: '', background: '', photoUrl: null },
            offering: { products: ['Office Subscription'], pricing: 'From 49 EUR', businessModel: 'B2B' },
            market: { audience: 'Offices', idealCustomer: 'Tech', notableCustomers: ['Doctolib'], competitors: ['Nespresso Pro'] },
            presence: { channels: [], reputation: '' },
            stack: ['Shopify'],
            voice: { tone: 'Warm', language: 'French' },
            unknowns: [],
            branding: { logo: null, colors: [], fonts: [] },
        } as unknown as BusinessCard
        const pages = buildSeedPages({ card, brief: '', foreman: null })
        expect(pages.length).toBeGreaterThan(0)
        for (const page of pages) {
            const once = roundTrip(page.content)
            expect(wikilinks(once)).toEqual(wikilinks(page.content))
            expect(roundTrip(once)).toBe(once)
        }
    })

    it('keeps a mermaid diagram as the fence an agent wrote, and settles after one pass', () => {
        const page = ['Before.', '', '```mermaid', 'flowchart LR', '    A[[step]] --> B{Done?}', '', '    B -- Yes --> C', '```', '', 'After.'].join('\n')
        const once = roundTrip(page)
        expect(once).toBe(page)
        expect(roundTrip(once)).toBe(once)
    })

    it('reads a mermaid fence as a diagram and any other fence as code', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: '```mermaid\ngraph TD\n```\n\n```ts\nconst a = 1\n```' })
        const types: string[] = []
        editor.state.doc.forEach(node => types.push(node.type.name))
        editor.destroy()
        expect(types).toEqual(['brainDiagram', 'codeBlock'])
    })

    const pricing = ['Our plans:', '', '| Plan | Price | Page |', '| --- | --- | --- |', '| Starter | 49 | [[starter-plan]] |', '| Pro | **99** | [[pro]] |', '', 'Contact sales.'].join('\n')

    const cursorAfter = (editor: Editor, text: string) => {
        let end = -1
        editor.state.doc.descendants((node, pos) => {
            if (node.isText && node.text === text) end = pos + node.nodeSize
        })
        return end
    }

    it('keeps a table as it was written', () => {
        expect(roundTrip(pricing)).toBe(pricing)
    })

    it('keeps a table once another paragraph is edited', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: pricing })
        editor.commands.focus('end')
        editor.commands.insertContent(' Thanks.')
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(`${pricing} Thanks.`)
    })

    it('writes back a cell edited in place', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: pricing })
        editor.commands.insertContentAt(cursorAfter(editor, '49'), '.90')
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(pricing.replace('| 49 |', '| 49.90 |'))
    })

    it('keeps a pipe escaped inside a cell', () => {
        const page = ['| Rule | Example |', '| --- | --- |', '| Either | a \\| b |'].join('\n')
        expect(roundTrip(roundTrip(page))).toBe(page)
    })

    it('keeps the alignment of each column', () => {
        const page = ['| Plan | Price | Seats |', '| :--- | ---: | :---: |', '| Pro | 99 | 10 |'].join('\n')
        expect(roundTrip(page)).toBe(page)
    })

    it('writes a labelled link put in a cell by hand as a plain link to its page', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: pricing })
        editor.commands.insertContentAt(cursorAfter(editor, '49'), [{ type: 'text', text: ' ' }, { type: 'wikilink', attrs: { target: 'offer', label: 'Offer' } }])
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(pricing.replace('| 49 |', '| 49 [[offer]] |'))
    })

    it('keeps on one line the two paragraphs of a cell', () => {
        const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
        const doc = {
            type: 'doc',
            content: [
                {
                    type: 'table',
                    content: [
                        { type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph('Steps')] }] },
                        { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph('Call'), paragraph('Send')] }] },
                    ],
                },
            ],
        }
        const editor = new Editor({ extensions: brainExtensions(), content: doc })
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(['| Steps |', '| --- |', '| Call Send |'].join('\n'))
    })

    it('writes a cell of backslashes in one pass', () => {
        const tableOf = (text: string) => ({
            type: 'doc',
            content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }] }] }],
        })
        const editor = new Editor({ extensions: brainExtensions(), content: tableOf('\\'.repeat(50_000)) })
        const small = new Editor({ extensions: brainExtensions(), content: tableOf('a \\| b') })
        expect(elapsedWarmMs(() => editorMarkdown(editor), () => editorMarkdown(small))).toBeLessThan(LINEAR_BUDGET_MS)
        editor.destroy()
        small.destroy()
    })

    it('keeps a line break typed into a cell as a space', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: pricing })
        editor.commands.setTextSelection(cursorAfter(editor, 'Starter'))
        editor.commands.setHardBreak()
        editor.commands.insertContent('plan')
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(pricing.replace('| Starter |', '| Starter plan |'))
    })

    it('puts no list in a cell, which a saved page could not keep', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: pricing })
        editor.commands.setTextSelection(cursorAfter(editor, 'Starter'))
        expect(editor.commands.toggleBulletList()).toBe(false)
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(pricing)
    })

    it('reads a labelled link in a cell without losing the cells after it', () => {
        const page = ['| Plan | Page | Price |', '| --- | --- | --- |', '| Starter | [[starter-plan|Starter plan]] | 49 |', '| Pro | [[pro\\|Pro plan]] | 99 |'].join('\n')
        const editor = new Editor({ extensions: brainExtensions(), content: page })
        const links: unknown[] = []
        editor.state.doc.descendants(node => {
            if (node.type.name === 'wikilink') links.push(node.attrs)
        })
        editor.commands.setTextSelection(cursorAfter(editor, '99'))
        editor.commands.insertContent('.90')
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(links).toEqual([
            { target: 'starter-plan', label: 'Starter plan' },
            { target: 'pro', label: 'Pro plan' },
        ])
        expect(out).toBe(['| Plan | Page | Price |', '| --- | --- | --- |', '| Starter | [[starter-plan]] | 49 |', '| Pro | [[pro]] | 99.90 |'].join('\n'))
    })

    it('keeps the pipe of a link quoted as code', () => {
        const page = 'Write `[[slug|label]]` or `[[slug\\|label]]` in a table.'
        expect(roundTrip(page)).toBe(page)
    })

    it('settles a compact delimiter row after one pass', () => {
        const once = roundTrip(['| A | B |', '|---|---|', '| 1 | 2 |'].join('\n'))
        expect(once).toBe(['| A | B |', '| --- | --- |', '| 1 | 2 |'].join('\n'))
        expect(roundTrip(once)).toBe(once)
    })

    it('writes an inserted diagram as a mermaid fence', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: 'Intro.' })
        editor.commands.focus('end')
        editor.commands.insertContent({ type: 'brainDiagram', content: [{ type: 'text', text: DIAGRAM_STARTER }] })
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(`Intro.\n\n\`\`\`mermaid\n${DIAGRAM_STARTER}\n\`\`\``)
    })
})
