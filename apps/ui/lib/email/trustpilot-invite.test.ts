import { RERUN_BRAND } from '@rerun/contracts'
import { trustpilotInvite } from '@rerun/emails'
import { describe, expect, it } from 'vitest'

const INVITE = { reviewUrl: 'https://www.trustpilot.com/evaluate/rerun.build', unsubscribeUrl: 'https://app.rerun.build/unsubscribe?token=t', brand: RERUN_BRAND }

describe('the Trustpilot invitation', () => {
    it('is a plain note from Théo, asking for an honest review whatever it says', () => {
        const { subject, text } = trustpilotInvite({ ...INVITE, firstName: 'Ada' })
        expect(subject).toBe('A quick favor')
        expect(text.split('\n\n')).toEqual([
            'Hey Ada,',
            "Théo here, co-founder of Rerun. I saw you've been using Rerun a lot lately, thank you for that.",
            "Could you take two minutes to leave us an honest review on Trustpilot, good or bad? We're a small team, and it would help us a ton: https://www.trustpilot.com/evaluate/rerun.build",
            'You can also just reply to this email, I read everything.',
            'Théo',
            'Unsubscribe from these emails: https://app.rerun.build/unsubscribe?token=t',
        ])
    })

    it('says "tu" in French, and greets without a name when it has none', () => {
        const { subject, text } = trustpilotInvite({ ...INVITE, firstName: null, locale: 'fr' })
        expect(subject).toBe('Un petit service')
        expect(text.startsWith("Salut,\n\nC'est Théo, cofondateur de Rerun. J'ai vu que tu utilisais beaucoup Rerun")).toBe(true)
        expect(text).toContain('bon ou mauvais')
    })
})
