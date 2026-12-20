// @vitest-environment happy-dom
import { FestiveProvider } from '@rerun/ui/festive'
import { Orb } from '@rerun/ui/foreman'
import { AgentBuddy, FrontBuddy, TileBuddy } from '@rerun/ui/iso-grid'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const SANTA_RED = '#e0262b'
const HAT = /hat-red|#dc2626/
const BEARD = /-beard"/

const drawn = (element: ReactElement, dressed?: boolean) => renderToStaticMarkup(dressed === undefined ? element : <FestiveProvider dressed={dressed}>{element}</FestiveProvider>)
const tile = (ghost: boolean) => <TileBuddy id="scout" style={{ color: '#6366f1' }} width={120} height={120} floorOffset={0} ghost={ghost ? { valid: true } : undefined} reducedMotion paused />

describe('the festive dress of the kit', () => {
    it('leaves every mascot as it is outside a provider, or in one that is switched off', () => {
        for (const dressed of [undefined, false]) {
            expect(drawn(<AgentBuddy agentId="scout" size={64} />, dressed)).not.toMatch(HAT)
            expect(drawn(<FrontBuddy agentId="scout" size={96} />, dressed)).not.toMatch(HAT)
            expect(drawn(tile(false), dressed)).not.toMatch(HAT)
            const orb = drawn(<Orb size={64} />, dressed)
            expect(orb).not.toMatch(HAT)
            expect(orb).not.toMatch(BEARD)
            expect(orb).not.toContain(SANTA_RED)
        }
    })

    it('puts a Santa hat on every coworker, at every size and from the front', () => {
        expect(drawn(<AgentBuddy agentId="scout" size={64} />, true)).toMatch(HAT)
        expect(drawn(<AgentBuddy agentId="scout" size={20} />, true)).toMatch(HAT)
        expect(drawn(<FrontBuddy agentId="scout" size={96} />, true)).toMatch(HAT)
        expect(drawn(tile(false), true)).toMatch(HAT)
    })

    // The hat sits on the top of the block, where a sticker is printed (RER-1268).
    it('leaves the hat off a coworker wearing a sticker, so its sticker shows', () => {
        const look = { sticker: { kind: 'emoji' as const, emoji: '🦊' } }
        expect(drawn(<AgentBuddy agentId="scout" look={look} size={64} />, true)).not.toMatch(HAT)
        expect(drawn(<AgentBuddy agentId="scout" look={look} size={12} />, true)).not.toMatch(HAT)
        expect(drawn(<FrontBuddy agentId="scout" look={look} size={96} />, true)).not.toMatch(HAT)
        expect(drawn(<AgentBuddy agentId="scout" look={look} size={64} />, true)).toContain('🦊')
        expect(drawn(<FrontBuddy agentId="scout" look={look} size={96} />, true)).toContain('🦊')
        const stickered = drawn(<TileBuddy id="scout" style={{ color: '#6366f1', buddy: look }} width={120} height={120} floorOffset={0} reducedMotion paused />, true)
        expect(stickered).not.toMatch(HAT)
        expect(stickered).toContain('🦊')
    })

    it('never dresses the ghost of a coworker being placed', () => {
        expect(drawn(tile(true), true)).not.toMatch(HAT)
    })

    it('dresses the Chief of Staff as Santa: red suit, hat and beard', () => {
        const orb = drawn(<Orb size={64} />, true)
        expect(orb).toContain(SANTA_RED)
        expect(orb).toMatch(HAT)
        expect(orb).toMatch(BEARD)
    })

    it("keeps the Chief of Staff's beard inside his ball when he turns", () => {
        const host = document.createElement('div')
        host.innerHTML = drawn(<Orb size={64} />, true)
        const beard = host.querySelector('[id$="-beard"]')
        expect(beard?.closest('g[clip-path$="-clip)"]')).not.toBeNull()
    })
})
