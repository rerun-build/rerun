import { ENGLISH_MESSAGES } from '@rerun/i18n/messages/en'
import { TOOL_KEYS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { SET_ON_ADDONS } from '@/components/agent/capability-presets'
import { WrenchIcon } from '@/lib/icons'

import { CAPABILITY_ICONS } from './capability-icons'
import { byTheme, isWeighty } from './capability-themes'
import type { Capability } from './types'

const FAMILIES = [...TOOL_KEYS.filter(family => !SET_ON_ADDONS.includes(family)), 'self']
const messages = ENGLISH_MESSAGES.agent.agentPanelTools
const capability = (id: string): Capability => ({ id, icon: WrenchIcon, label: id, blurb: '', help: '', tools: [], on: true, settings: [], onChange: () => {} })

describe('the themes of the capabilities', () => {
    it.each(FAMILIES)('gives %s a theme, an icon and its words', family => {
        const [theme, ...rest] = byTheme([capability(family)])
        expect(rest).toEqual([])
        expect(theme.id).not.toBe('other')
        expect(messages.themes).toHaveProperty(theme.id)
        expect(CAPABILITY_ICONS).toHaveProperty(family)
        expect(messages.capabilities[family as keyof typeof messages.capabilities]).toEqual({ label: expect.any(String), blurb: expect.any(String), help: expect.any(String) })
        if (isWeighty(family)) expect(messages.consequences).toHaveProperty(family)
    })

    it('shows what a newer engine adds under Other, after the rest', () => {
        const themes = byTheme([capability('telepathy'), capability('web')])
        expect(themes.map(theme => [theme.id, theme.capabilities.map(entry => entry.id)])).toEqual([
            ['web', ['web']],
            ['other', ['telepathy']],
        ])
    })
})
