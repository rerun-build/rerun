// Slack, Teams and Telegram run here with the install's own address: they call it back, over HTTPS only. Teams
// also takes a Microsoft Entra app and an Azure subscription of the install's own. The
// apps sold by the slot (LinkedIn Pro, WhatsApp Pro) need an account of Rerun Cloud and never install.
import { isTeamsConfigured } from '@/lib/apps/teams/config'
import { COWORKER_APP_SLUGS, type AppSlug } from '@/lib/apps/types'

export type { AppSlug }

export const APP_SLUGS: readonly AppSlug[] = process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://') ? COWORKER_APP_SLUGS.filter(slug => slug !== 'teams' || isTeamsConfigured()) : []

export function isAppSlug(value: string | null | undefined): value is AppSlug {
    return !!value && (APP_SLUGS as readonly string[]).includes(value)
}
