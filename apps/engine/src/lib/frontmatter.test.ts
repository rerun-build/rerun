import matter from 'gray-matter'
import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from './frontmatter.js'

describe('parseFrontmatter: normal use', () => {
    it('parses valid yaml frontmatter', () => {
        const { data, body } = parseFrontmatter('---\nname: viral-hooks\ndescription: Write the opening line\n---\n\n# Body\n')
        expect(data.name).toBe('viral-hooks')
        expect(data.description).toBe('Write the opening line')
        expect(body.trim()).toBe('# Body')
    })

    it('accepts an unquoted description containing a colon', () => {
        const content = '---\nname: viral-post\ndescription: Write the full X post from a settled angle and hook: body, proof, payoff, close, and the first comment. Use when a post reads flat.\n---\n\n# viral-post\n'
        const { data, body } = parseFrontmatter(content, { tolerant: true })
        expect(data.name).toBe('viral-post')
        expect(data.description).toBe('Write the full X post from a settled angle and hook: body, proof, payoff, close, and the first comment. Use when a post reads flat.')
        expect(body.trim()).toBe('# viral-post')
    })

    it('keeps quoted values unwrapped and folds continuation lines', () => {
        const { data } = parseFrontmatter('---\nname: "quoted: name"\ndescription: first part: broken\n  second part\n---\nBody\n', { tolerant: true })
        expect(data.name).toBe('quoted: name')
        expect(data.description).toBe('first part: broken second part')
    })

    it('throws on invalid YAML unless the reader is tolerant, so a flag is never read back as a string', () => {
        const content = '---\nname: Daily: report\nenabled: false\n---\nBody\n'
        expect(() => parseFrontmatter(content)).toThrow()
        expect(parseFrontmatter(content, { tolerant: true }).data.enabled).toBe('false')
    })

    it('reads a front matter behind a byte order mark', () => {
        expect(parseFrontmatter('\uFEFF---\nname: bom\n---\nBody\n').data.name).toBe('bom')
    })

    it('returns empty data when there is no frontmatter', () => {
        const { data, body } = parseFrontmatter('# Just a body\n')
        expect(data).toEqual({})
        expect(body.trim()).toBe('# Just a body')
    })

    it('leaves a thematic break (----) alone rather than reading it as a language', () => {
        const { data, body } = parseFrontmatter('------\nnot front matter\n')
        expect(data).toEqual({})
        expect(body).toContain('not front matter')
    })
})

// RER-1783: gray-matter's built-in `javascript` engine runs the front matter through `eval`. A file
// whose author is not the one installing it must not run code in the engine. Every opener that would
// reach a non-YAML engine is refused before anything is evaluated, and `globalThis` is left untouched.
describe('parseFrontmatter: refuses a non-YAML front matter language (RER-1783)', () => {
    const REFUSED = 'front matter language not allowed'
    const openers = ['---js', '---JS', '---javascript', '--- js  ', '---json', '---coffee', '---toml', '\uFEFF---js', '\uFEFF---json']

    for (const opener of openers) {
        it(`refuses ${JSON.stringify(opener)} without running it`, () => {
            const marker = `__RER1783_${opener.replace(/\W/g, '')}${opener.startsWith('\uFEFF') ? '_bom' : ''}`
            const content = `${opener}\n(() => { globalThis[${JSON.stringify(marker)}] = true; return {} })()\n---\n\nBody.\n`
            expect(() => parseFrontmatter(content)).toThrow(REFUSED)
            expect((globalThis as Record<string, unknown>)[marker]).toBeUndefined()
        })
    }

    it('refuses a CRLF `---js` opener too', () => {
        const marker = '__RER1783_crlf'
        const content = `---js\r\n(() => { globalThis[${JSON.stringify(marker)}] = true; return {} })()\r\n---\r\n`
        expect(() => parseFrontmatter(content)).toThrow(REFUSED)
        expect((globalThis as Record<string, unknown>)[marker]).toBeUndefined()
    })

    // The second guard alone: gray-matter called the way a frozen data-dir step and `matter.stringify`
    // call it, past the language check of `parseFrontmatter`.
    it('takes `eval` away from every other call to gray-matter', () => {
        const opener = (marker: string) => `---js\n(() => { globalThis[${JSON.stringify(marker)}] = true; return {} })()\n---\nBody\n`
        expect(() => matter(opener('__RER1783_direct'), { engines: { yaml: () => ({}) } })).toThrow(REFUSED)
        expect(() => matter.stringify(opener('__RER1783_stringify'), {})).toThrow(REFUSED)
        expect((globalThis as Record<string, unknown>).__RER1783_direct).toBeUndefined()
        expect((globalThis as Record<string, unknown>).__RER1783_stringify).toBeUndefined()
    })
})
