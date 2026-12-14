import { founderNote } from '@rerun/emails'
import { RERUN_BRAND } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

const NOTE = { videoUrl: 'https://www.youtube.com/watch?v=4xhNC4LXwNw', unsubscribeUrl: 'https://app.rerun.build/unsubscribe?token=t', brand: RERUN_BRAND }

describe('the founder note', () => {
    it("is Théo's own text in English, plain, with the video and a way out", () => {
        const { subject, text } = founderNote({ ...NOTE, firstName: 'Ada' })
        expect(subject).toBe('Quick question')
        expect(text.split('\n\n')).toEqual([
            'Hey Ada,',
            'Théo here, co-founder of Rerun. Thanks for starting your trial.',
            'Just one question: what would you like Rerun to do for you?',
            `If you don't have an idea yet, click "Templates" in the app (left column, or the Template button on your board). You'll find ready-made coworkers you can install as they are.`,
            'And to see how to build your first coworker in 5 minutes: https://www.youtube.com/watch?v=4xhNC4LXwNw',
            'Just reply to this email, I read everything.',
            'Théo',
            'Unsubscribe from these emails: https://app.rerun.build/unsubscribe?token=t',
        ])
    })

    it('is his own text in French too, and greets without a name when it has none', () => {
        const { subject, text } = founderNote({ ...NOTE, firstName: null, locale: 'fr' })
        expect(subject).toBe('Une question rapide')
        expect(text.startsWith("Salut,\n\nC'est Théo, cofondateur de Rerun. Merci d'avoir lancé ton essai.")).toBe(true)
        expect(text).toContain('Réponds-moi directement, je lis tout.')
    })
})
