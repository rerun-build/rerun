import { englishTranslator } from '@/lib/i18n/english-translator'
import { STREAM_DROPPED } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle, classifyChatError, friendlyError, resumesByItself } from './chat-error'

const english = englishTranslator('chatErrors')

describe('a reply the network cut (RER-1648)', () => {
    it('says the connection was lost, not that the model failed', () => {
        expect(classifyChatError(STREAM_DROPPED)).toBe('connection_lost')
        expect(chatErrorTitle('connection_lost', STREAM_DROPPED, english)).toBe('Connection lost')
        expect(friendlyError(STREAM_DROPPED, english)).toBe('Check your connection, then try again.')
    })

    it('keeps its card under a limit pause', () => {
        expect(resumesByItself('connection_lost')).toBe(false)
    })

    it('leaves a provider message that merely names a dropped stream to its own kind', () => {
        expect(classifyChatError('Provider returned error: stream_dropped upstream')).toBe('provider_error')
    })
})
