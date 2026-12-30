import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { isRasterImage } from './raster-image.js'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'

describe('isRasterImage', () => {
    it.each([
        ['PNG', '\x89PNG\r\n\x1a\n'],
        ['JPEG', '\xff\xd8\xff\xe0'],
        ['GIF87a', 'GIF87a'],
        ['GIF89a', 'GIF89a'],
        ['TIFF, little endian', 'II*\0'],
        ['TIFF, big endian', 'MM\0*'],
        ['WebP', 'RIFF\x24\0\0\0WEBPVP8 '],
        ['AVIF', '\0\0\0\x20ftypavif'],
        ['HEIC', '\0\0\0\x18ftypheic'],
    ])('recognises a %s', (_, head) => {
        expect(isRasterImage(Buffer.from(head, 'latin1'))).toBe(true)
    })

    it.each([
        ['as it is', Buffer.from(SVG)],
        ['behind a byte order mark', Buffer.from(`\ufeff${SVG}`)],
        ['behind spaces', Buffer.from(' '.repeat(300) + SVG)],
        ['gzipped', gzipSync(SVG)],
        ['in UTF-16', Buffer.from(`\ufeff${SVG}`, 'utf16le')],
        ['behind a comment that reads like an AVIF', Buffer.from(`<!--ftypavif-->${SVG}`)],
        ['behind an XML declaration', Buffer.from(`<?xml version="1.0"?>${SVG}`)],
    ])('never takes an SVG for a raster image, %s', (_, bytes) => {
        expect(isRasterImage(bytes)).toBe(false)
    })

    it('says no to bytes too short to tell', () => {
        expect(isRasterImage(new Uint8Array())).toBe(false)
        expect(isRasterImage(Buffer.from('RIFF'))).toBe(false)
    })
})
