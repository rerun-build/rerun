import { CALL_PICK_UP_MARKER } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import type { RunTrigger } from '../../../runtime/context.js'
import type { PromptContext } from '../context.js'
import { phoneCallSection } from './phone-call.js'

const render = (trigger: RunTrigger) => phoneCallSection({ trigger } as unknown as PromptContext)

describe('phoneCallSection', () => {
    it('is left out of a turn typed in the chat', () => {
        expect(render({ source: 'chat' })).toBe('')
        expect(render({ source: 'schedule', slug: 'daily', name: 'Daily' })).toBe('')
    })

    it('asks a call for short spoken answers, and says a tool before using it', () => {
        const note = render({ source: 'chat', call: { id: 'call-1' } })
        expect(note).toMatch(/^<phone_call>\n/)
        expect(note).toContain('one to three short spoken sentences')
        expect(note).toContain('Before you use a tool, say in one short sentence what you are about to do')
    })

    it('speaks before it loads a tool, and hears the name of an app in a word that does not fit', () => {
        const note = render({ source: 'chat', call: { id: 'call-1' } })
        expect(note).toContain('searching for a tool or loading it included')
        expect(note).toContain('a word that does not fit is often one of your apps')
    })

    it('picks up in the language of the app', () => {
        const note = render({ source: 'chat', call: { id: 'call-1', language: 'fr' } })
        expect(note).toContain(`A message that reads ${CALL_PICK_UP_MARKER} was sent by the app`)
        expect(note).toContain('in the language of the app (fr)')
    })
})
