import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { rasterizeVectorLogo } from './fetch-logo'

// A logo is user-supplied bytes, and ten kilobytes of SVG can hold a thread for minutes (RER-1996). Only the
// door a logo comes through is used here: how the drawing is stopped is `draw-vector.test.ts`'s business.
const SIZE = 'width="24" height="24"'
const svg = (body: string, attributes = SIZE) => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`
const encode = (markup: string) => new TextEncoder().encode(markup)

const LONG_TEXT = `<text>${'A'.repeat(200_000)}</text>`
const LIMIT_MS = 12_000

describe('the SVG of a hostile logo (RER-1996)', () => {
    it.each([
        ['a long text', svg(LONG_TEXT)],
        ['a long text in a file that declares no size', svg(LONG_TEXT, '')],
    ])('is given up in time: %s', async (_, markup) => {
        const started = performance.now()
        await expect(rasterizeVectorLogo(encode(markup), 512)).rejects.toMatchObject({ code: 'imageUnreadable' })
        expect(performance.now() - started).toBeLessThan(LIMIT_MS)
    }, 20_000)
})

describe('the SVG of a real logo', () => {
    const RED = '<rect width="24" height="24" fill="red"/>'

    it.each([
        ['a plain one', svg(RED)],
        ['one behind a byte order mark', `\ufeff${svg(RED)}`],
        ['one Illustrator exported, with its entities', `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/"><!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">]>${svg(RED, `xmlns:x="&ns_extend;" xmlns:i="&ns_ai;" ${SIZE}`)}`],
    ])('is drawn: %s', async (_, markup) => {
        const { dominant } = await sharp(await rasterizeVectorLogo(encode(markup), 64)).stats()
        expect(dominant.r).toBeGreaterThan(200)
        expect(dominant.g).toBeLessThan(50)
    })
})
