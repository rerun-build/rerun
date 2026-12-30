import { describe, expect, it } from 'vitest'
import { isNumericCell, numericColumns, parseCsv, sniffDelimiter } from './csv'

describe('parseCsv', () => {
    it('splits plain records on LF and CRLF', () => {
        expect(parseCsv('a,b\r\n1,2\n3,4').rows).toEqual([
            ['a', 'b'],
            ['1', '2'],
            ['3', '4'],
        ])
    })

    it('keeps delimiters, line breaks and doubled quotes inside quoted fields', () => {
        expect(parseCsv('name,note\n"Doe, Jane","said ""hi""\nthen left"').rows).toEqual([
            ['name', 'note'],
            ['Doe, Jane', 'said "hi"\nthen left'],
        ])
    })

    it('ignores a trailing line break and a byte order mark', () => {
        expect(parseCsv('﻿a,b\n1,2\n').rows).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ])
    })

    it('keeps empty fields', () => {
        expect(parseCsv('a,,c\n,,').rows).toEqual([
            ['a', '', 'c'],
            ['', '', ''],
        ])
    })

    it('stops at maxRows and says the rest was cut', () => {
        expect(parseCsv('h\n1\n2\n3', { maxRows: 2 })).toEqual({ rows: [['h'], ['1']], truncated: true, columnsTruncated: false })
        expect(parseCsv('h\n1\n', { maxRows: 2 })).toEqual({ rows: [['h'], ['1']], truncated: false, columnsTruncated: false })
    })

    it('handles a lone CR as a record end', () => {
        expect(parseCsv('a,b\r1,2').rows).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ])
    })
})

describe('sniffDelimiter', () => {
    it('picks the delimiter that splits the header most', () => {
        expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';')
        expect(sniffDelimiter('a\tb\tc')).toBe('\t')
        expect(sniffDelimiter('a,b')).toBe(',')
    })

    it('ignores delimiters inside quotes', () => {
        expect(sniffDelimiter('"a;b;c",d,e\n')).toBe(',')
    })

    it('parses with the sniffed delimiter', () => {
        expect(parseCsv('a;b\n"1,5";2').rows).toEqual([
            ['a', 'b'],
            ['1,5', '2'],
        ])
    })
})

describe('numericColumns', () => {
    it('flags columns whose every filled cell is a number', () => {
        expect(numericColumns([
            ['Northwind', '$24,000', '12%'],
            ['Globex', '58500', ''],
            ['Initech', '1 200,50', 'n/a'],
        ])).toEqual([false, true, false])
    })

    it('reads money, percents and grouped thousands as numbers', () => {
        for (const cell of ['$24,000', '-3.5', '12%', '1.234,56', '€12', '4k']) expect(isNumericCell(cell)).toBe(true)
        for (const cell of ['', 'Q3', '2024-10-01', 'abc']) expect(isNumericCell(cell)).toBe(false)
    })
})

describe('parseCsv cell budget', () => {
    it('counts every row as wide as the widest one', () => {
        const parsed = parseCsv(`a,b,c,d\n${'\n'.repeat(50)}`, { maxCells: 40 })
        expect(parsed.rows).toHaveLength(10)
        expect(parsed.truncated).toBe(true)
    })

    it('stops before a wide row and keeps the rows read so far', () => {
        const parsed = parseCsv('a,b\n1,2\n3,4\n1,2,3,4,5,6,7,8,9', { maxColumns: 5, maxCells: 12 })
        expect(parsed).toEqual({
            rows: [
                ['a', 'b'],
                ['1', '2'],
                ['3', '4'],
            ],
            truncated: true,
            columnsTruncated: false,
        })
    })

    it('leaves a table that just fits whole', () => {
        expect(parseCsv('a,b\n1,2\n3,4', { maxCells: 6 })).toMatchObject({ rows: { length: 3 }, truncated: false })
    })
})

describe('parseCsv column cap', () => {
    it('caps a row at maxColumns cells and flags the cut', () => {
        const wide = Array.from({ length: 1000 }, () => 'a').join(',')
        const parsed = parseCsv(`h\n${wide}`, { maxColumns: 4 })
        expect(parsed.rows[0]).toHaveLength(1)
        expect(parsed.rows[1]).toHaveLength(4)
        expect(parsed.columnsTruncated).toBe(true)
    })

    it('leaves a row within the cap whole', () => {
        const parsed = parseCsv('a,b,c\n1,2,3', { maxColumns: 256 })
        expect(parsed.rows).toEqual([
            ['a', 'b', 'c'],
            ['1', '2', '3'],
        ])
        expect(parsed.columnsTruncated).toBe(false)
    })
})
