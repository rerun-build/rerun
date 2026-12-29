import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { NewApiKeyForm } from '@/components/dialogs/NewApiKeyForm'
import { NewWebhookForm } from '@/components/dialogs/webhooks/NewWebhookForm'

const noop = () => {}
const created = async () => {}

function bar(html: string) {
    const status = html.match(/<div[^>]*role="status"[^>]*>(.*?)<\/div>/)?.[1] ?? ''
    const buttons = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, content]) => ({ label: content.replace(/<[^>]*>/g, ''), submits: attributes.includes('type="submit"'), disabled: /\sdisabled(=|\s|$)/.test(attributes) }))
    return { status: status.replace(/<[^>]*>/g, ''), buttons: buttons.slice(-2) }
}

describe('the bar of a page of Settings that creates something', () => {
    it('names the field a new key still needs, Cancel first', () => {
        expect(bar(renderToStaticMarkup(<NewApiKeyForm onCancel={noop} onCreate={created} />))).toEqual({
            status: 'Still needed: Name',
            buttons: [
                { label: 'Cancel', submits: false, disabled: false },
                { label: 'Create key', submits: true, disabled: true },
            ],
        })
    })

    it('is the same bar for a new webhook, with its own fields', () => {
        expect(bar(renderToStaticMarkup(<NewWebhookForm onCancel={noop} onCreate={created} />))).toEqual({
            status: 'Still needed: Name and URL',
            buttons: [
                { label: 'Cancel', submits: false, disabled: false },
                { label: 'Create webhook', submits: true, disabled: true },
            ],
        })
    })

    it('says why nothing can be created before what is missing', () => {
        const { status, buttons } = bar(renderToStaticMarkup(<NewApiKeyForm disabledReason="Only an admin can create a key." onCancel={noop} onCreate={created} />))
        expect(status).toBe('Only an admin can create a key.')
        expect(buttons[1]).toMatchObject({ label: 'Create key', disabled: true })
    })
})
