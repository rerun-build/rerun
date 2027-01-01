import { describe, expect, it } from 'vitest'
import { publishCardOf } from './chat-tool-cards.js'
import { coworkerMessageIndex, toolGestureOf } from './coworker-act.js'

describe('toolGestureOf', () => {
    it.each([
        ['web_search', 'searching'],
        ['WebSearch', 'searching'],
        ['google_serp', 'searching'],
        ['leads_email_find', 'searching'],
        ['paid_data', 'searching'],
        ['fs_read', 'reading'],
        ['web_fetch', 'reading'],
        ['conversation_read', 'reading'],
        ['team_list_runs', 'reading'],
        ['fs_write', 'writing'],
        ['skill_edit', 'writing'],
        ['image_generation', 'writing'],
        ['shell_exec', 'running'],
        ['remote_exec', 'running'],
        ['browser_navigate', 'clicking'],
        ['browser_read_fields', 'reading'],
        ['browser_fill', 'writing'],
        ['task_run', 'running'],
        ['computer', 'clicking'],
        ['remote_screen', 'clicking'],
        ['send_message', 'sending'],
        ['call_agent', 'sending'],
        ['delegate_tasks', 'sending'],
        ['rerun_hub_email_send', 'sending'],
        ['cancel_run', 'using'],
        ['rerun_hub_service_install', 'using'],
    ])('plays %s as %s', (toolName, gesture) => {
        expect(toolGestureOf(toolName)).toBe(gesture)
    })

    it('reads the verb of a tool of an app, whatever its server is called', () => {
        expect(toolGestureOf('mcp__rerun__web_search')).toBe('searching')
        expect(toolGestureOf('mcp__search-console__get_sites')).toBe('reading')
        expect(toolGestureOf('mcp__gmail__GMAIL_SEND_EMAIL')).toBe('sending')
        expect(toolGestureOf('mcp__hubspot__updateContact')).toBe('writing')
        expect(toolGestureOf('mcp__stripe__frobnicate')).toBe('using')
    })

    it('prefers the verb to the thing it acts on', () => {
        expect(toolGestureOf('mcp__mailchimp__mailing_list_create')).toBe('writing')
        expect(toolGestureOf('mcp__github__get_browser_run')).toBe('reading')
        expect(toolGestureOf('mcp__linkedin__delete_post')).toBe('using')
    })

    it('plays the tool an app step ran, not the call that ran it', () => {
        expect(toolGestureOf('mcp__apify__run_tool', { tool: 'search_actors' })).toBe('searching')
        expect(toolGestureOf('mcp__apify__run_tool', {})).toBe('running')
    })

    it('plays the action asked of an app of the Mac', () => {
        expect(toolGestureOf('remote_mac_app', { action: 'mail.send' })).toBe('sending')
        expect(toolGestureOf('remote_mac_app', undefined)).toBe('using')
    })
})

describe('coworkerMessageIndex', () => {
    const user = { role: 'user', parts: [{ type: 'text', text: 'Go' }] }
    const step = (type: string, state = 'output-available') => ({ role: 'assistant', parts: [{ type, state }] })
    const words = { role: 'assistant', parts: [{ type: 'text', text: 'Approve this?', state: 'done' }, { type: 'tool-request_approval', state: 'approval-requested' }] }

    it('stands in the last message when it holds steps', () => {
        expect(coworkerMessageIndex([user, step('tool-fs_read'), step('tool-shell_exec', 'input-available')])).toBe(2)
    })

    it('goes back to the last steps of the turn when the thread keeps a message per step', () => {
        expect(coworkerMessageIndex([user, step('tool-fs_search'), step('tool-shell_exec'), words])).toBe(2)
    })

    it('never leaves the turn, and stays on its last message when no step was taken', () => {
        expect(coworkerMessageIndex([user, step('tool-fs_read'), user, words])).toBe(3)
        expect(coworkerMessageIndex([user])).toBe(-1)
    })

    it('passes over a message whose tool the app draws as a card of its own', () => {
        const published = { role: 'assistant', parts: [{ type: 'tool-rerun_hub_publish_file', state: 'output-available', output: { status: 'published', slug: 'notes-1' } }] }
        expect(coworkerMessageIndex([user, step('tool-fs_write'), published, words])).toBe(2)
        expect(coworkerMessageIndex([user, step('tool-fs_write'), published, words], part => !!publishCardOf(part))).toBe(1)
    })

    it('counts neither a question to answer nor an empty thought as a step', () => {
        expect(coworkerMessageIndex([user, step('reasoning'), step('tool-ask_user', 'input-available'), words])).toBe(3)
    })
})
