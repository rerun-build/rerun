import { describe, expect, it } from 'vitest'

import { brandIconToneFromUrl } from './brand-icon'

describe('brandIconToneFromUrl', () => {
    it('reads the tone of a logo from its query, a path or a full URL alike', () => {
        expect(brandIconToneFromUrl('/services/adobe.png?tone=light')).toBe('light')
        expect(brandIconToneFromUrl('https://hub.example/services/x.svg?v=2&tone=dark')).toBe('dark')
        expect(brandIconToneFromUrl('/services/gmail.svg')).toBe('color')
        expect(brandIconToneFromUrl('/services/odd.svg?tone=pink')).toBe('color')
        expect(brandIconToneFromUrl('/services/odd.svg?subtone=light')).toBe('color')
    })
})
