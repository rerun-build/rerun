import { describe, expect, it } from 'vitest'
import { SECTORS } from '@rerun/contracts'
import { cleanWorkTools, firstWorkTool, SECTOR_TOOLS, WORK_TOOLS, workToolName } from './work-tools'

describe('work tools', () => {
    it('keeps only the tools of the list, once each, in its order', () => {
        expect(cleanWorkTools(['linkedin', 'gmail', 'linkedin', 'not-a-tool'])).toEqual(['gmail', 'linkedin'])
    })

    it('guesses tools for every line of work, all from the list', () => {
        const slugs = new Set<string>(WORK_TOOLS.map(tool => tool.slug))
        for (const sector of SECTORS) for (const slug of SECTOR_TOOLS[sector.id]) expect(slugs.has(slug)).toBe(true)
    })

    it('checks for each line of work what Théo listed, and Gmail with Google Calendar for the others', () => {
        expect(SECTOR_TOOLS.agency).toEqual(['notion', 'slack', 'gmail', 'google-drive'])
        expect(SECTOR_TOOLS.saas).toEqual(['slack', 'notion', 'stripe', 'github'])
        expect(SECTOR_TOOLS.legal).toEqual(['gmail', 'google-calendar'])
    })

    it('names a tool by its slug', () => {
        expect(workToolName('google-sheets')).toBe('Google Sheets')
        expect(workToolName('unknown')).toBeNull()
    })

    it('names the first tool of the answers, in the order of the list', () => {
        expect(firstWorkTool({ tools: ['linkedin', 'gmail'] })).toBe('Gmail')
        expect(firstWorkTool({ tools: [] })).toBeNull()
        expect(firstWorkTool(null)).toBeNull()
    })
})
