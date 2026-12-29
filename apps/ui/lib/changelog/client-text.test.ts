import { RERUN_BRAND, type Brand, type ChangelogLevel } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import type { Json } from '@/app/api/database.types'

import { clientChangelogText, speaksToClients } from './client-text'
import { changelogSourceHash } from './translations'

const NORDLYS: Brand = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', appUrl: 'https://app.nordlys.example' }
const READER = { chiefOfStaff: true }

const entry = (title: string, body_md: string, level: ChangelogLevel = 'highlight', translations: Json = {}) => ({ title, body_md, image_alt: null, level, translations })
const inFrench = (title: string, body_md: string, french: { title: string; body_md: string }) =>
    entry(title, body_md, 'highlight', { fr: { ...french, image_alt: null, source: changelogSourceHash({ title, body_md, image_alt: null }) } })
const read = (source: ReturnType<typeof entry>, locale = 'en', brand = NORDLYS, reader = READER) => clientChangelogText(source, locale, brand, reader)

describe('an entry as the clients of an organization read it', () => {
    it('speaks in the name of the organization', () => {
        expect(read(entry('Rerun reads your Drive', "It is in Rerun's Vault."))).toMatchObject({ title: 'Nordlys reads your Drive', body_md: "It is in Nordlys's Vault." })
    })

    it('leads the guide to the help center of the organization', () => {
        const guide = entry('Diagrams in the Brain', 'Draw them.\n\n[Read the guide](https://docs.rerun.build/brain)')
        expect(read(guide)?.body_md).toBe('Draw them.\n\n[Read the guide](https://app.nordlys.example/help/brain)')
    })

    it('drops the line of a link that leads nowhere for them', () => {
        for (const url of ['https://docs.rerun.build/billing', 'https://rerun.build/templates', 'https://app.rerun.build/']) {
            expect(read(entry('A title', `Said.\n\n[Open it](${url})`))?.body_md, url).toBe('Said.')
        }
        const ownHelp = { ...NORDLYS, links: { ...NORDLYS.links, docs: 'https://help.nordlys.example' } }
        expect(read(entry('A title', 'Said.\n\n[Read the guide](https://docs.rerun.build/brain)'), 'en', ownHelp)?.body_md).toBe('Said.')
    })

    it('keeps a price to Rerun, and says nothing at all when nothing is left', () => {
        expect(read(entry('More room', 'Files are larger. Pro costs $29 a month.'))?.body_md).toBe('Files are larger.')
        expect(read(entry('More room', 'Pro costs $29 a month.'))).toBeNull()
        expect(read(entry('Your free trial is longer', 'Take your time.'))).toBeNull()
    })

    it('needs no body for a fix', () => {
        expect(read(entry('Attachments no longer vanish', '', 'fix'))).toMatchObject({ title: 'Attachments no longer vanish', body_md: '' })
        expect(read(entry('Attachments no longer vanish', '', 'improvement'))).toBeNull()
    })

    it('says nothing of a Chief of Staff they do not have', () => {
        expect(read(entry('Your Chief of Staff can call', 'It rings.'), 'en', NORDLYS, { chiefOfStaff: false })).toBeNull()
    })

    it('speaks their language, renamed too', () => {
        const french = inFrench('Rerun reads your Drive', 'It is quick.', { title: 'Rerun lit votre Drive', body_md: 'C’est rapide.' })
        expect(read(french, 'fr')).toMatchObject({ title: 'Nordlys lit votre Drive', body_md: 'C’est rapide.' })
        expect(read(french, 'de')).toMatchObject({ title: 'Nordlys reads your Drive' })
    })

    it('goes back to English when a sentence had to go: the filter does not read the other languages', () => {
        const french = inFrench('More room', 'Files are larger. The free trial lasts 5 days.', { title: 'Plus de place', body_md: 'Les fichiers sont plus gros. L’essai gratuit dure 5 jours.' })
        expect(read(french, 'fr')).toMatchObject({ title: 'More room', body_md: 'Files are larger.' })
    })

    it('goes back to English when an ending of the name would be read as a verb', () => {
        const german = entry('Meet the new editor', 'Rerun has it.', 'highlight', {
            de: { title: 'Der neue Editor', body_md: 'Reruns Editor ist da.', image_alt: null, source: changelogSourceHash({ title: 'Meet the new editor', body_md: 'Rerun has it.', image_alt: null }) },
        })
        expect(read(german, 'de')).toMatchObject({ title: 'Meet the new editor', body_md: 'Nordlys has it.' })
    })
})

describe('speaksToClients', () => {
    it('tells whether any organization could show it', () => {
        expect(speaksToClients({ title: 'Diagrams in the Brain', body_md: 'Draw them.', level: 'highlight' }, {})).toBe(true)
        expect(speaksToClients({ title: 'Your free trial is longer', body_md: 'Take your time.', level: 'highlight' }, {})).toBe(false)
    })

    it('lets the phone app be named on the phone only', () => {
        const phone = { title: 'The iPhone app rings', body_md: 'Pick up.', level: 'highlight' as const }
        expect(speaksToClients(phone, { mobileApp: true })).toBe(true)
        expect(speaksToClients(phone, { mobileApp: false })).toBe(false)
    })
})
