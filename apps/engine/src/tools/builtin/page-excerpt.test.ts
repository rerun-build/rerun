import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-page-excerpt-'))

const { describe, expect, it } = await import('vitest')
const { workspaceDir } = await import('../../config/paths.js')
const { PAGE_TEXT_LIMIT, pageExcerpt } = await import('./page-excerpt.js')

const AGENT = 'excerpt-agent'

describe('the excerpt of a page', () => {
    it('leaves a page of 15,000 characters or less whole', async () => {
        const page = 'p'.repeat(PAGE_TEXT_LIMIT)
        expect(await pageExcerpt(AGENT, 'web_fetch', page)).toBe(page)
    })

    it('keeps the start, the titles left out and the end of a longer page, and where to read on in its text', async () => {
        const middle = Array.from({ length: 40 }, (_, i) => `## Section ${i}\n${'m'.repeat(1_000)}`).join('\n')
        const page = `${'s'.repeat(11_000)}${middle}\n${'e'.repeat(3_000)}`
        const excerpt = await pageExcerpt(AGENT, 'web_fetch', page)
        expect(excerpt.startsWith('s'.repeat(11_000))).toBe(true)
        expect(excerpt.endsWith('e'.repeat(3_000))).toBe(true)
        expect(excerpt).toContain(`[… ${page.length - 14_000} characters of the middle of the page left out. Its sections there: Section 0; Section 1;`)
        const saved = /The whole text is saved at (\.rerun\/tool-results\/web_fetch-[\w.-]+\.txt): read on with tool_result_read from offset 11000\./.exec(excerpt)?.[1]
        expect(saved).toBeDefined()
        expect(await readFile(join(workspaceDir(AGENT), saved!), 'utf8')).toBe(page)
        expect(excerpt.length).toBeLessThan(PAGE_TEXT_LIMIT + 1_500)
    })
})
