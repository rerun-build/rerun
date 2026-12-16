import { describe, expect, it } from 'vitest'
import {
    trialConnectAiMessage,
    trialConnectChannelsMessage,
    trialInviteTeamMessage,
    trialMobileAppMessage,
    trialMoreTimeLightMessage,
    trialMoreTimeMessage,
    WHATSAPP_TEMPLATES,
    WHATSAPP_TEMPLATE_KEYS,
    templateLanguage,
    whatsappLanguage,
} from './templates'

const IMAGE = 'https://app.rerun.build/og/board?scene=x'

describe('WhatsApp template builders', () => {
    it('fills the header image, the named body variables and the button path', () => {
        const message = trialMoreTimeMessage({ imageUrl: IMAGE, firstName: 'Lucien', coworker: 'Lead Scout', path: '/go/token' })

        expect(message).toEqual({
            key: 'trial_more_time',
            slug: 'rerun_trial_more_time',
            category: 'marketing',
            language: 'en',
            components: [
                { type: 'header', parameters: [{ type: 'image', url: IMAGE }] },
                {
                    type: 'body',
                    parameters: [
                        { type: 'text', name: 'first_name', text: 'Lucien' },
                        { type: 'text', name: 'coworker', text: 'Lead Scout' },
                    ],
                },
                { type: 'button', parameters: [{ type: 'text', text: 'go/token?ref=whatsapp&wa=trial_more_time' }] },
            ],
        })
    })

    it.each([
        [trialConnectAiMessage({ imageUrl: IMAGE, path: 'w' }), 'rerun_trial_connect_ai', undefined],
        [trialConnectChannelsMessage({ imageUrl: IMAGE, tool: 'Slack', action: 'a', path: 'w' }), 'rerun_trial_connect_channels', ['tool', 'action']],
        [trialInviteTeamMessage({ imageUrl: IMAGE, path: 'w' }), 'rerun_trial_invite_team', undefined],
        [trialMobileAppMessage({ imageUrl: IMAGE, firstName: 'L', path: 'w' }), 'rerun_trial_mobile_app', ['first_name']],
        [trialMoreTimeMessage({ imageUrl: IMAGE, firstName: 'L', coworker: 'c', path: 'w' }), 'rerun_trial_more_time', ['first_name', 'coworker']],
        [trialMoreTimeLightMessage({ imageUrl: IMAGE, path: 'w' }), 'rerun_trial_more_time_low', undefined],
    ])('declares what %o needs', (message, slug, names) => {
        expect(message.slug).toBe(slug)
        expect(message.category).toBe('marketing')
        expect(message.components[0]).toEqual({ type: 'header', parameters: [{ type: 'image', url: IMAGE }] })
        expect(message.components.find(component => component.type === 'body')?.parameters.map(parameter => (parameter.type === 'text' ? parameter.name : null))).toEqual(names)
        expect(message.components.at(-1)).toEqual({ type: 'button', parameters: [{ type: 'text', text: `w?ref=whatsapp&wa=${message.key}` }] })
    })

    it('greets someone without a first name with "Hey"', () => {
        expect(trialMoreTimeMessage({ imageUrl: IMAGE, firstName: null, coworker: 'c', path: 'w' }).components[1].parameters[0]).toEqual({ type: 'text', name: 'first_name', text: 'Hey' })
        expect(trialMoreTimeMessage({ imageUrl: IMAGE, firstName: '  ', coworker: 'c', path: 'w' }).components[1].parameters[0]).toEqual({ type: 'text', name: 'first_name', text: 'Hey' })
    })

    it('flattens the line breaks Meta refuses in a variable, and cuts a value that runs long', () => {
        const [tool] = trialConnectChannelsMessage({ imageUrl: IMAGE, tool: `Lead\n\nScout   and\t${'x'.repeat(400)}`, action: 'a', path: 'w' }).components[1].parameters
        const text = tool.type === 'text' ? tool.text : ''

        expect(text.startsWith('Lead Scout and x')).toBe(true)
        expect(text).toHaveLength(300)
        expect(text.endsWith('…')).toBe(true)
    })
})

describe('the language of a message', () => {
    it.each([
        ['fr', 'Salut'],
        ['pt-BR', 'Oi'],
    ] as const)('writes a message in %s for someone who reads Rerun in it, its greeting included', (language, greeting) => {
        const message = trialMoreTimeMessage({ imageUrl: IMAGE, firstName: null, coworker: 'Lead Scout', path: 'w', language })

        expect(message.language).toBe(language)
        expect(message.components[1].parameters[0]).toEqual({ type: 'text', name: 'first_name', text: greeting })
    })

    it('reads the person\'s language only where the template is approved in it', () => {
        for (const key of WHATSAPP_TEMPLATE_KEYS) {
            const approved: readonly string[] = WHATSAPP_TEMPLATES[key].languages
            // English first: a template is approved in English before any other language, or not yet at all.
            if (approved.length) expect(approved).toContain('en')
            expect(templateLanguage(key, 'fr')).toBe(approved.includes('fr') ? 'fr' : 'en')
            expect(templateLanguage(key, 'en')).toBe('en')
        }
    })
})

describe('whatsappLanguage', () => {
    it.each([
        ['fr', 'fr'],
        ['fr-BE', 'fr'],
        ['pt', 'pt-BR'],
        ['pt_PT', 'pt-BR'],
        ['en-US', 'en'],
        ['de', 'en'],
        [null, 'en'],
        [undefined, 'en'],
    ])('reads %s as %s', (locale, expected) => {
        expect(whatsappLanguage(locale)).toBe(expected)
    })
})
