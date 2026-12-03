import { describe, expect, it } from 'vitest'

import { csvCell } from './csv'

describe('csvCell', () => {
    it('reads a formula as text, so a spreadsheet never runs it', () => {
        expect(csvCell('=HYPERLINK("https://evil.test","Open")')).toBe(`"'=HYPERLINK(""https://evil.test"",""Open"")"`)
        expect(csvCell('+1 555')).toBe("'+1 555")
        expect(csvCell('@sarah')).toBe("'@sarah")
    })

    it('quotes a cell with a comma or a line break, and leaves the rest as it is', () => {
        expect(csvCell('Nova, Atlas')).toBe('"Nova, Atlas"')
        expect(csvCell('Pricing page')).toBe('Pricing page')
        expect(csvCell(12)).toBe('12')
        expect(csvCell(null)).toBe('')
    })
})
