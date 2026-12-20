// @vitest-environment happy-dom
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { CoworkerFace, CoworkerPortraitsProvider } from '@rerun/ui/inbox'
import { BuddyLooksProvider } from '@rerun/ui/iso-grid'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

const FOX = { sticker: { kind: 'emoji' as const, emoji: '🦊' } }
const AMBER = /#f59e0b/i
const RED = /#ef4444/i

const drawn = (element: ReactElement) => renderToStaticMarkup(<BuddyLooksProvider looks={new Map([['scout', FOX]])}>{element}</BuddyLooksProvider>)
const portraits = (element: ReactElement) => <CoworkerPortraitsProvider coworkers={new Map([['scout', { name: 'Scout', imageUrl: null }]])} chiefOfStaff={{ name: 'Chief', imageUrl: null }}>{element}</CoworkerPortraitsProvider>

describe('a coworker\'s one face', () => {
    it('keeps its sticker on its head facing you, from the size the board shows one', () => {
        expect(drawn(<CoworkerFace agentId="scout" size={40} />)).toContain('🦊')
        expect(drawn(<CoworkerFace agentId="scout" size={16} />)).not.toContain('🦊')
    })

    it('keeps its own colour whatever it is doing', () => {
        for (const mood of ['working', 'error'] as const) {
            const face = drawn(<CoworkerFace agentId="scout" size={40} mood={mood} />)
            expect(face).not.toMatch(AMBER)
            expect(face).not.toMatch(RED)
        }
    })

    it('is the orb for the Chief of Staff, and the board buddy in a white label workspace', () => {
        expect(drawn(<CoworkerFace agentId={FOREMAN_AGENT_ID} size={40} />)).not.toContain('🦊')
        expect(drawn(portraits(<CoworkerFace agentId="scout" size={40} />))).not.toBe(drawn(<CoworkerFace agentId="scout" size={40} />))
    })
})
