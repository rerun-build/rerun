import { describe, expect, it } from 'vitest'

import { brandIconToneFromUrl, isBrandIconSrc } from './brand-icon'

describe('isBrandIconSrc', () => {
    it('takes a full URL or a path the app serves as an image', () => {
        expect(isBrandIconSrc('https://storage.example/services/slack.png')).toBe(true)
        expect(isBrandIconSrc('HTTP://hub.example/x.svg')).toBe(true)
        expect(isBrandIconSrc('/services/adobe.png?tone=light')).toBe(true)
    })

    it('takes a glyph name, an empty icon or another host behind a bare `//` as no image', () => {
        expect(isBrandIconSrc('slack')).toBe(false)
        expect(isBrandIconSrc('services/slack.png')).toBe(false)
        expect(isBrandIconSrc('//evil.example/x.png')).toBe(false)
        expect(isBrandIconSrc('/\\evil.example/x.png')).toBe(false)
        expect(isBrandIconSrc('')).toBe(false)
        expect(isBrandIconSrc(null)).toBe(false)
        expect(isBrandIconSrc(undefined)).toBe(false)
    })
})

describe('brandIconToneFromUrl', () => {
    it('reads the tone of a logo from its query, a path or a full URL alike', () => {
        expect(brandIconToneFromUrl('/services/adobe.png?tone=light')).toBe('light')
        expect(brandIconToneFromUrl('https://hub.example/services/x.svg?v=2&tone=dark')).toBe('dark')
        expect(brandIconToneFromUrl('/services/gmail.svg')).toBe('color')
        expect(brandIconToneFromUrl('/services/odd.svg?tone=pink')).toBe('color')
        expect(brandIconToneFromUrl('/services/odd.svg?subtone=light')).toBe('color')
    })
})
