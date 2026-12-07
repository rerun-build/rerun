import { toolIconOf } from './toolSymbols'

describe('toolIconOf', () => {
    it('draws the tools the web draws, the ones added since the app copied its list included', () => {
        expect(toolIconOf('team_status')).toBe('activity')
        expect(toolIconOf('team_list_runs')).toBe('history')
        expect(toolIconOf('team_list_triggers')).toBe('webhook')
        expect(toolIconOf('offer_subscription')).toBe('circle-dollar-sign')
        expect(toolIconOf('remote_screen')).toBe('mouse-pointer')
        expect(toolIconOf('ai_status')).toBe('activity')
    })

    it('borrows the closest icon the app has for a symbol it cannot draw', () => {
        expect(toolIconOf('mcp_register')).toBe('link')
        expect(toolIconOf('detach_vault_entry')).toBe('link')
        expect(toolIconOf('get_agent')).toBe('circle-user')
    })

    it('falls back on a puzzle for a server tool and a wrench for any other', () => {
        expect(toolIconOf('mcp__notion__search_pages')).toBe('puzzle')
        expect(toolIconOf('gmail_search_threads')).toBe('wrench')
        expect(toolIconOf('constructor')).toBe('wrench')
    })
})
