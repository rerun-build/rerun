import { describe, expect, it } from 'vitest'

import { MAX_CHIPS_PER_ROW, toolLabel, toolRows } from './VaultAppBand'

describe('toolLabel', () => {
    it('reads a tool the way a person would, without the app in front of it', () => {
        expect(toolLabel('linear_search_issues', 'linear')).toBe('Search issues')
        expect(toolLabel('GMAIL_SEND_EMAIL', 'gmail')).toBe('Send email')
        expect(toolLabel('createPaymentLink', 'stripe')).toBe('Create payment link')
        expect(toolLabel('GOOGLE_CALENDAR_LIST_EVENTS', 'google-calendar')).toBe('List events')
    })

    it('keeps a name that is only the app, and a server with no app', () => {
        expect(toolLabel('notion', 'notion')).toBe('Notion')
        expect(toolLabel('read_wiki_structure', '')).toBe('Read wiki structure')
    })
})

describe('toolRows', () => {
    it('keeps a row short enough to go by at the pace of the design, however many tools there are', () => {
        const tools = Array.from({ length: 200 }, (_, at) => ({ name: `tool_${at}`, reads: at % 2 === 0 }))
        const rows = toolRows(tools)
        expect(rows).toHaveLength(2)
        expect(rows.every(row => row.length === MAX_CHIPS_PER_ROW)).toBe(true)
        expect(toolRows(tools.slice(0, 3)).map(row => row.length)).toEqual([2, 1])
    })
})
