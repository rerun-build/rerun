import { urlHost } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('urlHost', () => {
    it('names the host of a URL, port and www. kept', () => {
        expect(urlHost('https://hooks.example.com/rerun?x=1')).toBe('hooks.example.com')
        expect(urlHost('http://localhost:11434/v1')).toBe('localhost:11434')
        expect(urlHost('https://www.example.com')).toBe('www.example.com')
    })

    it('is null for what does not parse, so a caller can show the text as typed', () => {
        expect(urlHost('not a url')).toBeNull()
        expect(urlHost('')).toBeNull()
        expect(urlHost(undefined)).toBeNull()
        expect(urlHost(null)).toBeNull()
    })
})
