import { afterEach, describe, expect, it, vi } from 'vitest'

import { createScramble } from './scramble'

function play(from: string, to: string): string[] {
    const step = createScramble(from, to)
    const frames: string[] = []
    for (let i = 0; i < 1000; i++) {
        const { text, done } = step()
        frames.push(text)
        if (done) return frames
    }
    throw new Error(`« ${from} » never became « ${to} »`)
}

afterEach(() => vi.unstubAllGlobals())

describe('createScramble', () => {
    it.each([
        ['New conversation', 'Bakeries in Lyon'],
        ['Quarterly review of every open account', 'Q4'],
        ['Q4', 'Quarterly review of every open account'],
        ['', 'Q4'],
        ['Launch', 'Launch plan 🚀'],
        ['Team', 'Familles 👨‍👩‍👧 et cafés'],
        ['New conversation', 'اجتماع الفريق'],
        ['東京', '東京の売上レポート'],
    ])('turns « %s » into « %s », to the letter', (from, to) => {
        for (let run = 0; run < 20; run++) expect(play(from, to).at(-1)).toBe(to)
    })

    it('settles from the first character to the last', () => {
        const to = 'abcdefghijklmnopqrstuvwxyz0123456789'
        const halfway = play('?'.repeat(to.length), to)[Math.floor(to.length / 2)]
        expect(halfway.startsWith(to.slice(0, 8))).toBe(true)
        expect(halfway.endsWith(to.slice(-8))).toBe(false)
    })

    it('never cuts an emoji', () => {
        for (const frame of play('Team 👨‍👩‍👧 one', 'Launch 🚀 day')) expect(frame.replaceAll('👨‍👩‍👧', '').replaceAll('🚀', '')).toMatch(/^[\p{L}\p{N}\p{P} ]*$/u)
    })

    it('still ends on the title in a browser without Intl.Segmenter', () => {
        vi.stubGlobal('Intl', {})
        expect(play('Team', 'Launch plan 🚀').at(-1)).toBe('Launch plan 🚀')
    })

    it('spins another script through its own letters, never through a to z', () => {
        for (const frame of play('اجتماع', 'تقرير المبيعات الأسبوعي')) expect(frame).not.toMatch(/[a-z]/)
    })

    it('spins a Latin title through a to z', () => {
        const frames = play('AAAA', 'BBBB').join('')
        expect(frames).toMatch(/[a-z]/)
        expect(frames).toMatch(/^[a-zAB]*$/)
    })
})
