import { describe, expect, it } from 'vitest'

import { CreditCardIcon, PlugIcon, UsersIcon } from '@/lib/icons'

import { serviceIconProps } from './icons'

describe('serviceIconProps', () => {
    it('draws the logo of a Storage URL and of a path the app serves', () => {
        expect(serviceIconProps('https://storage.example/services/slack.png', 'productivity')).toEqual({ src: 'https://storage.example/services/slack.png' })
        expect(serviceIconProps('/services/slack.png', 'productivity')).toEqual({ src: '/services/slack.png' })
        expect(serviceIconProps('/services/adobe.png?tone=light')).toEqual({ src: '/services/adobe.png?tone=light' })
    })

    it('falls back on a glyph for a glyph name, no icon or another host', () => {
        expect(serviceIconProps('stripe', 'crm')).toEqual({ icon: CreditCardIcon })
        expect(serviceIconProps(null, 'crm')).toEqual({ icon: UsersIcon })
        expect(serviceIconProps('//evil.example/x.png', 'crm')).toEqual({ icon: UsersIcon })
        expect(serviceIconProps('/\\evil.example/x.png', 'crm')).toEqual({ icon: UsersIcon })
        expect(serviceIconProps(null)).toEqual({ icon: PlugIcon })
    })
})
