import { SANTA_HAT_RED, SANTA_SUIT } from '@rerun/contracts'
import { act, render, renderHook } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { processColor } from 'react-native'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { FrontBuddy } from '@/components/buddy/FrontBuddy'
import { ForemanOrb } from '@/components/orb/ForemanOrb'

import { FestiveProvider } from './festive'
import { useHolidayThemeChoice } from './holiday-theme'

// A phone on which the person switched the theme off on an earlier launch.
jest.mock('expo-secure-store', () => ({ getItem: jest.fn(() => 'off'), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }))

const store = jest.requireMock<{ setItemAsync: jest.Mock; deleteItemAsync: jest.Mock }>('expo-secure-store')

// react-native-svg hands the native views its colours as numbers, signed or not depending on where
// they go: a colour is looked for as both.
function drawnColor(tree: string, color: string) {
    const value = processColor(color) as number
    return [value, value | 0].some(number => tree.includes(String(number)))
}

async function drawn(element: ReactElement, dressed?: boolean) {
    const screen = await render(dressed === undefined ? element : <FestiveProvider dressed={dressed}>{element}</FestiveProvider>)
    const tree = JSON.stringify(screen.toJSON())
    return {
        hat: tree.includes('-hat-red') || drawnColor(tree, SANTA_HAT_RED.flat),
        beard: tree.includes('-beard'),
        suit: drawnColor(tree, SANTA_SUIT.aura),
    }
}

describe('the holidays on the phone', () => {
    it('leaves every mascot as it is outside the season or once switched off', async () => {
        for (const dressed of [undefined, false]) {
            expect((await drawn(<AgentBuddy agentId="scout" size={64} animated={false} />, dressed)).hat).toBe(false)
            expect(await drawn(<ForemanOrb size={64} animated={false} />, dressed)).toEqual({ hat: false, beard: false, suit: false })
        }
    })

    it('puts a Santa hat on every coworker, still or moving, large or small', async () => {
        expect((await drawn(<AgentBuddy agentId="scout" size={64} animated={false} />, true)).hat).toBe(true)
        expect((await drawn(<AgentBuddy agentId="scout" size={20} animated={false} />, true)).hat).toBe(true)
        expect((await drawn(<AgentBuddy agentId="scout" size={64} mood="working" />, true)).hat).toBe(true)
        expect((await drawn(<FrontBuddy agentId="scout" size={48} animated={false} />, true)).hat).toBe(true)
    })

    // The hat sits on the top of the block, where a sticker is printed (RER-1268).
    it('leaves the hat off a coworker wearing a sticker, so its sticker shows', async () => {
        const look = { sticker: { kind: 'emoji' as const, emoji: '🦊' } }
        expect((await drawn(<AgentBuddy agentId="scout" look={look} size={64} animated={false} />, true)).hat).toBe(false)
        expect((await drawn(<AgentBuddy agentId="scout" look={look} size={12} animated={false} />, true)).hat).toBe(false)
        expect((await drawn(<FrontBuddy agentId="scout" look={look} size={48} animated={false} />, true)).hat).toBe(false)
    })

    it('dresses the Chief of Staff as Santa: red suit, hat and beard', async () => {
        expect(await drawn(<ForemanOrb size={64} animated={false} />, true)).toEqual({ hat: true, beard: true, suit: true })
    })

    it('starts switched off on a phone that switched it off, from the very first render, and remembers a change', async () => {
        const seen: boolean[] = []
        const { result } = await renderHook(() => {
            const choice = useHolidayThemeChoice()
            seen.push(choice[0])
            return choice
        })
        expect(seen).not.toContain(true)

        await act(async () => result.current[1](true))
        expect(result.current[0]).toBe(true)
        expect(store.deleteItemAsync).toHaveBeenCalledWith('rerun.holiday-theme')

        await act(async () => result.current[1](false))
        expect(result.current[0]).toBe(false)
        expect(store.setItemAsync).toHaveBeenCalledWith('rerun.holiday-theme', 'off')
    })
})
