import { LOCALES, type Locale } from '@rerun/i18n'
import { messagesFor } from '@/i18n/messages'

// Jest runs this test in Node, but the app's TypeScript program has no Node types.
type FontFile = { readUInt16BE(offset: number): number; readUInt32BE(offset: number): number; toString(encoding: 'latin1', start: number, end: number): string }
declare const require: (id: 'node:fs' | 'node:path') => {
    readdirSync(path: string): string[]
    readFileSync(path: string): FontFile
    join(...parts: string[]): string
}
declare const __dirname: string

const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const FONTS = join(__dirname, '../../assets/fonts')

function tableOffset(font: FontFile, tag: string): number {
    const records = Array.from({ length: font.readUInt16BE(4) }, (_, index) => 12 + index * 16)
    return font.readUInt32BE(records.find(record => font.toString('latin1', record, record + 4) === tag)! + 8)
}

// The segments of a format 4 `cmap` subtable, the one every TrueType font carries for the basic plane.
function characterRanges(font: FontFile): [number, number][] {
    const cmap = tableOffset(font, 'cmap')
    const subtables = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, index) => cmap + font.readUInt32BE(cmap + 8 + index * 8))
    const segments = subtables.find(offset => font.readUInt16BE(offset) === 4)!
    const size = font.readUInt16BE(segments + 6)
    return Array.from({ length: size / 2 }, (_, index) => [font.readUInt16BE(segments + 16 + size + index * 2), font.readUInt16BE(segments + 14 + index * 2)])
}

function substitutionFeatures(font: FontFile): string[] {
    const table = tableOffset(font, 'GSUB')
    const list = table + font.readUInt16BE(table + 6)
    return Array.from({ length: font.readUInt16BE(list) }, (_, index) => font.toString('latin1', list + 2 + index * 6, list + 6 + index * 6))
}

// The phone draws a letter its font lacks in the system font, in the middle of the word.
function lettersOf(locale: Locale): string[] {
    return [...new Set(JSON.stringify(messagesFor(locale)).match(/[\p{Script=Latin}\p{Script=Cyrillic}]/gu))]
}

describe.each(readdirSync(FONTS).filter(file => file.startsWith('Inter-')))('%s', file => {
    const font = readFileSync(join(FONTS, file))

    it('draws every Latin and Cyrillic letter of the packs', () => {
        const ranges = characterRanges(font)
        const drawn = (letter: string) => ranges.some(([first, last]) => letter.codePointAt(0)! >= first && letter.codePointAt(0)! <= last)
        const missing = LOCALES.flatMap(locale => lettersOf(locale).filter(letter => !drawn(letter)).map(letter => `${locale} ${letter}`))
        expect(missing).toEqual([])
    })

    // Without it `tabular-nums` does nothing, and a timer or a counter shifts at every digit.
    it('keeps its fixed-width digits', () => {
        expect(substitutionFeatures(font)).toContain('tnum')
    })
})
