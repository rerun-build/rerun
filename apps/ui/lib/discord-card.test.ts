import { DAY_MS } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { closeDiscordCard, discordCardAway, joinDiscordCard } from './discord-card'

const NOW = new Date('2026-12-19T10:00:00.000Z')
const later = (days: number) => new Date(NOW.getTime() + days * DAY_MS)

let storage: Map<string, string>

beforeEach(() => {
    storage = new Map()
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => void storage.set(key, value),
    })
})

afterEach(() => vi.unstubAllGlobals())

describe('the Discord card of the corner', () => {
    it('shows until it is closed or joined', () => {
        expect(discordCardAway(NOW)).toBe(false)
    })

    it('comes back two weeks after the cross, and again after each cross', () => {
        closeDiscordCard(NOW)
        expect(storage.get('rerun_discord_card_until')).toBe('2027-01-02T10:00:00.000Z')
        expect(discordCardAway(later(13))).toBe(true)
        expect(discordCardAway(later(14))).toBe(false)
        closeDiscordCard(later(14))
        expect(discordCardAway(later(27))).toBe(true)
        expect(discordCardAway(later(28))).toBe(false)
    })

    it('never comes back once joined', () => {
        joinDiscordCard()
        expect(discordCardAway(later(365))).toBe(true)
    })

    it('stays joined even after a cross whose snooze is over', () => {
        closeDiscordCard(NOW)
        joinDiscordCard()
        expect(discordCardAway(later(30))).toBe(true)
    })

    it('reads a card closed before the snooze existed as closed on its first read', () => {
        storage.set('rerun_discord_card_closed', '1')
        expect(discordCardAway(NOW)).toBe(true)
        expect(storage.get('rerun_discord_card_until')).toBe('2027-01-02T10:00:00.000Z')
        expect(discordCardAway(later(13))).toBe(true)
        expect(discordCardAway(later(14))).toBe(false)
    })

    it('shows when the stored date cannot be read', () => {
        storage.set('rerun_discord_card_until', 'soon')
        expect(discordCardAway(NOW)).toBe(false)
    })

    it('shows when the storage refuses', () => {
        vi.stubGlobal('localStorage', {
            getItem: () => {
                throw new Error('denied')
            },
            setItem: () => {
                throw new Error('denied')
            },
        })
        expect(discordCardAway(NOW)).toBe(false)
        expect(() => closeDiscordCard(NOW)).not.toThrow()
    })
})
