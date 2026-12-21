import { COWORKER_STATE_COLOR } from '@rerun/contracts'
import { render } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { processColor } from 'react-native'

import { FrontBuddy } from './FrontBuddy'

const FOX = { sticker: { kind: 'emoji' as const, emoji: '🦊' } }

// react-native-svg hands the native views its colours as numbers, signed or not.
function paints(tree: string, color: string) {
    const value = processColor(color) as number
    return [value, value | 0].some(number => tree.includes(String(number)))
}

async function drawn(element: ReactElement) {
    return JSON.stringify((await render(element)).toJSON())
}

describe('a coworker facing you', () => {
    it('keeps its own colour whatever it is doing: only its eyes say it', async () => {
        for (const mood of ['working', 'error'] as const) {
            const tree = await drawn(<FrontBuddy agentId="scout" look={{ color: '#6366f1' }} size={48} mood={mood} animated={false} />)
            expect(paints(tree, COWORKER_STATE_COLOR[mood])).toBe(false)
        }
    })

    it('wears its sticker on its head, from the size the board shows one', async () => {
        expect(await drawn(<FrontBuddy agentId="scout" look={FOX} size={48} animated={false} />)).toContain('🦊')
        expect(await drawn(<FrontBuddy agentId="scout" look={FOX} size={16} animated={false} />)).not.toContain('🦊')
    })
})
