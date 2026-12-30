import { gzipSync } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import { drawVector } from './draw-vector'
import { safeSharp } from './safe-sharp'

// Drawing an SVG is one call nothing can interrupt, `sharp().timeout()` included, so a hostile one must die
// with the process that draws it (RER-1996). Each vector below ran far past its limit when it was drawn in
// this process. `fetch-logo.dos.test.ts` holds the same line from the logo a person sends.
const SIZE = 'width="24" height="24"'
const svg = (body: string, attributes = SIZE) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${body}</svg>`

const LONG_TEXT = `<text>${'A'.repeat(200_000)}</text>`
const NESTED_USE = [
    '<defs><g id="g0"><rect width="2" height="2"/></g>',
    ...Array.from({ length: 7 }, (_, level) => `<g id="g${level + 1}">${`<use xlink:href="#g${level}"/>`.repeat(10)}</g>`),
    '</defs><use xlink:href="#g7"/>',
].join('')
const ENTITY_BOMB = [
    '<!DOCTYPE svg [<!ENTITY a "AAAAAAAAAA">',
    ...['ab', 'bc', 'cd', 'de'].map(([from, to]) => `<!ENTITY ${to} "${`&${from};`.repeat(10)}">`),
    `]>${svg('<text>&e;</text>')}`,
].join('')
const STACKED_BLURS = svg(
    `<filter id="f" x="-1" y="-1" width="3" height="3">${'<feGaussianBlur stdDeviation="900"/>'.repeat(40)}</filter><rect width="4000" height="4000" filter="url(#f)"/>`,
    'width="4000" height="4000"',
)

const LIMIT_MS = 2_500
// What starting, killing and collecting the process may add on a busy machine.
const MARGIN_MS = 4_000

async function elapsed(work: () => Promise<unknown>): Promise<number> {
    const started = performance.now()
    await work()
    return performance.now() - started
}

describe('drawing an untrusted SVG (RER-1996)', () => {
    it.each([
        ['a long text, with no entity', Buffer.from(svg(LONG_TEXT))],
        ['a long text in a file that declares no size', Buffer.from(svg(LONG_TEXT, ''))],
        ['a long text behind a byte order mark', Buffer.from(`\ufeff${svg(LONG_TEXT)}`)],
        ['a long text behind spaces', Buffer.from(' '.repeat(300) + svg(LONG_TEXT))],
        ['a long text behind a comment that reads like an AVIF', Buffer.from(`<!--ftypavif-->${svg(LONG_TEXT)}`)],
        ['a long text, gzipped', gzipSync(svg(LONG_TEXT))],
        ['entities that expand into a long text', Buffer.from(ENTITY_BOMB)],
        ['nested <use>', Buffer.from(svg(NESTED_USE))],
    ])('kills %s when its time is up', async (_, bytes) => {
        const ms = await elapsed(() => expect(drawVector(bytes, 64, { timeoutMs: LIMIT_MS })).rejects.toThrow('too heavy to draw'))
        expect(ms).toBeLessThan(LIMIT_MS + MARGIN_MS)
    }, 20_000)

    it('is done with stacked blurs in time, drawn or not', async () => {
        const ms = await elapsed(() => drawVector(Buffer.from(STACKED_BLURS), 512, { timeoutMs: LIMIT_MS }).catch(() => null))
        expect(ms).toBeLessThan(LIMIT_MS + MARGIN_MS)
    }, 20_000)

    it('gives its place back once a drawing was killed', async () => {
        const killed = Array.from({ length: 3 }, () => drawVector(Buffer.from(svg(LONG_TEXT)), 64, { timeoutMs: 500 }).catch(() => null))
        await expect(Promise.all(killed)).resolves.toEqual([null, null, null])
        await expect(drawVector(Buffer.from(svg('<rect width="24" height="24"/>')), 64)).resolves.toBeInstanceOf(Buffer)
    }, 30_000)

    it('refuses past a queue, instead of drawing them all', async () => {
        const drawn = await Promise.allSettled(Array.from({ length: 30 }, () => drawVector(Buffer.from('<svg'), 64)))
        expect(drawn.filter(result => result.status === 'rejected' && /Too many/.test(String(result.reason)))).toHaveLength(8)
    }, 60_000)

    it('stops a picture given to any pipeline, before its size is even read', async () => {
        const ms = await elapsed(() => expect(safeSharp(Buffer.from(svg(LONG_TEXT, '')))).rejects.toThrow('too heavy to draw'))
        expect(ms).toBeLessThan(8_000 + MARGIN_MS)
    }, 30_000)
})

it('hands a vector to any pipeline as a sharp picture', async () => {
    const { data, info } = await (await safeSharp(Buffer.from(svg('<rect width="24" height="24" fill="red"/>')))).resize(80, 80).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 80, height: 80 })
    expect([...data.subarray(0, 3)]).toEqual([255, 0, 0])
})
