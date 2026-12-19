import type { WhatsNewEntry } from '@rerun/contracts'

export const whatsNewEntry = (id: string, overrides: Partial<WhatsNewEntry> = {}): WhatsNewEntry => ({
    id,
    title: `Title ${id}`,
    body: `Body ${id}.`,
    imageAlt: null,
    bannerUrl: null,
    bannerDarkUrl: null,
    portraitUrl: null,
    portraitDarkUrl: null,
    publishedAt: '2026-12-15T00:00:00.000Z',
    unread: true,
    ...overrides,
})
