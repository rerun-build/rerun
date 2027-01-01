import { describe, expect, it } from 'vitest'
import { tagAppLinks } from './tracked-links'

const APP = 'https://app.rerun.build'
const tagHtml = (html: string, appUrl = APP) => tagAppLinks({ html, text: '' }, appUrl, 'connect_ai').html
const tagText = (text: string) => tagAppLinks({ html: '', text }, APP, 'connect_ai').text

describe('tagAppLinks', () => {
    it('tags a link of the app, keeping the parameters it carries', () => {
        expect(tagHtml(`<a href="${APP}/?panel=vault&amp;tab=apps">Go</a>`)).toBe(`<a href="${APP}/?panel=vault&amp;tab=apps&amp;ref=email&amp;em=connect_ai">Go</a>`)
        expect(tagHtml(`<a href="${APP}">Open</a>`)).toBe(`<a href="${APP}/?ref=email&amp;em=connect_ai">Open</a>`)
    })

    it('tags the link of the team invite, which opens the members page', () => {
        const { html } = tagAppLinks({ html: `<a href="${APP}/?members=1">Invite</a>`, text: '' }, APP, 'team_invite')
        expect(html).toBe(`<a href="${APP}/?members=1&amp;ref=email&amp;em=team_invite">Invite</a>`)
    })

    it('tags a signed action link, whose page reads the visit', () => {
        expect(tagHtml(`<a href="${APP}/go/v1.abc_DEF-123">Claim</a>`)).toBe(`<a href="${APP}/go/v1.abc_DEF-123?ref=email&amp;em=connect_ai">Claim</a>`)
    })

    it('keeps a ref the link already has', () => {
        expect(tagHtml(`<a href="${APP}/?ref=partner">Go</a>`)).toBe(`<a href="${APP}/?ref=partner&amp;em=connect_ai">Go</a>`)
    })

    it('leaves the unsubscribe link, images and other sites alone', () => {
        const html = [
            `<a href="${APP}/unsubscribe?token=abc&amp;category=product">Unsubscribe</a>`,
            `<img src="${APP}/og/board?scene=x" />`,
            `<link rel="preload" as="image" href="${APP}/email/logo?v=7"/>`,
            '<a href="https://invoice.stripe.com/i/acct_1">Pay</a>',
            '<a href="https://www.youtube.com/watch?v=x">Watch</a>',
            '<a href="mailto:help@rerun.build">Help</a>',
        ].join('')

        expect(tagHtml(html)).toBe(html)
    })

    it("tags the links of an organization's own domain under its brand", () => {
        expect(tagHtml(`<a href="https://agents.acme.io/?billing=1">Pay</a><a href="${APP}/">Rerun</a>`, 'https://agents.acme.io')).toBe(
            `<a href="https://agents.acme.io/?billing=1&amp;ref=email&amp;em=connect_ai">Pay</a><a href="${APP}/">Rerun</a>`,
        )
    })

    it('tags the plain text version the same way, without the punctuation after a link', () => {
        expect(tagText(`Connect it [${APP}/?panel=vault] or open ${APP}/go/tok. Stop: ${APP}/unsubscribe?token=abc`)).toBe(
            `Connect it [${APP}/?panel=vault&ref=email&em=connect_ai] or open ${APP}/go/tok?ref=email&em=connect_ai. Stop: ${APP}/unsubscribe?token=abc`,
        )
    })
})
