import { describe, expect, it } from 'vitest'
import { changesSinceLastRead, forgetPageReads } from './page-reads.js'

const page = (stock: number, rows = 120) => Array.from({ length: rows }, (_, i) => (i === 7 ? `Kouign-amann tray | Brest Siam | ${stock}` : `Bread ${i} | Shop ${i % 6} | ${20 + i}`)).join('\n')

describe('a page the browser reads again in a conversation', () => {
    it('goes whole the first time, then as the lines that changed', () => {
        expect(changesSinceLastRead('a', 's1', 'http://x/stock', page(42))).toBeNull()
        const again = changesSinceLastRead('a', 's1', 'http://x/stock', page(17))
        expect(again).toContain('1 line gone (-) and 1 new (+)')
        expect(again).toContain('- Kouign-amann tray | Brest Siam | 42')
        expect(again).toContain('+ Kouign-amann tray | Brest Siam | 17')
        expect(changesSinceLastRead('a', 's1', 'http://x/stock', page(17))).toContain('nothing changed')
    })

    it('goes whole when most of it changed, in another conversation, and after a summary', () => {
        const news = (word: string) => Array.from({ length: 80 }, (_, i) => `${word} paragraph ${i} of the news page`).join('\n')
        changesSinceLastRead('a', 's2', 'http://x/news', news('old'))
        expect(changesSinceLastRead('a', 's2', 'http://x/news', news('new'))).toBeNull()
        expect(changesSinceLastRead('a', 's3', 'http://x/news', news('new'))).toBeNull()
        forgetPageReads('a', 's2')
        expect(changesSinceLastRead('a', 's2', 'http://x/news', news('new'))).toBeNull()
        changesSinceLastRead('a', 's4', 'http://x/short', 'short page')
        expect(changesSinceLastRead('a', 's4', 'http://x/short', 'short page')).toBeNull()
    })
})
