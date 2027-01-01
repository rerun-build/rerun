'use client'

import { track } from '@rerun/analytics/client'
import { PROVIDER_ICONS } from '@rerun/ui/beams'
import { useTranslations } from 'next-intl'

import { AudioWaveformIcon, BriefcaseIcon, FilmIcon, ImageIcon, MailIcon, PhoneIcon, UserSearchIcon } from '@/lib/icons'

import { UsesBand, type BandUse, type Mark } from '../page/UsesBand'

const service = (file: string, name: string): Mark => ({ src: `/services/${file}.svg`, name })
const LINKEDIN = service('linkedin', 'LinkedIn')

function useCreditUses(): BandUse[] {
    const t = useTranslations('organization.credit.uses')
    return [
        {
            id: 'ai',
            title: t('ai.title'),
            line: t('ai.line'),
            covers: [t('ai.fast'), t('ai.balanced'), t('ai.smart')],
            marks: [{ src: '/icon.png', name: 'Rerun' }],
        },
        {
            id: 'leads',
            title: t('leads.title'),
            line: t('leads.line'),
            covers: [t('leads.peopleSearch'), t('leads.personProfiles'), t('leads.workEmails'), t('leads.emailVerification'), t('leads.phoneNumbers'), t('leads.companySearch'), t('leads.companyProfiles'), t('leads.lookalikes'), t('leads.jobs')],
            marks: [LINKEDIN, { icon: UserSearchIcon, name: t('leads.peopleSearch') }, { icon: MailIcon, name: t('leads.workEmails') }, { icon: PhoneIcon, name: t('leads.phoneNumbers') }, { icon: BriefcaseIcon, name: t('leads.companySearch') }],
        },
        {
            id: 'seo',
            title: t('seo.title'),
            line: t('seo.line'),
            covers: [t('seo.results'), t('seo.maps'), t('seo.localRankings'), t('seo.news'), t('seo.volume'), t('seo.ideas'), t('seo.trends'), t('seo.backlinks'), t('seo.authority')],
            marks: [{ icon: PROVIDER_ICONS.google, name: 'Google', colored: true }, service('google-maps', 'Google Maps')],
        },
        {
            id: 'social',
            title: t('social.title'),
            line: t('social.line'),
            covers: [t('social.profiles'), t('social.posts'), t('social.comments'), t('social.search')],
            marks: [LINKEDIN, service('instagram', 'Instagram'), service('tiktok', 'TikTok'), service('youtube', 'YouTube'), service('facebook', 'Facebook'), service('reddit', 'Reddit'), service('x', 'X')],
        },
        {
            id: 'media',
            title: t('media.title'),
            line: t('media.line'),
            covers: [t('media.images'), t('media.edits'), t('media.clips'), t('media.sound'), t('media.music')],
            marks: [{ icon: ImageIcon, name: t('media.images') }, { icon: FilmIcon, name: t('media.clips') }, { icon: AudioWaveformIcon, name: t('media.music') }],
        },
    ]
}

// `color`: the agency's own.
export function CreditsExplainer({ color }: { color: string | null }) {
    const t = useTranslations('organization.credit.uses')
    return <UsesBand title={t('title')} lead={t('lead')} uses={useCreditUses()} color={color} onOpen={use => track('console_credits_use_opened', { use })} />
}
