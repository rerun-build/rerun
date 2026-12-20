import { settingsLinkValue, SETTINGS_PARAM } from '@/lib/settings/settings-link'
import { redirect } from 'next/navigation'

// Emails sent before 2026-10-02 link their footer here, and they stay in inboxes: they land on My account.
export default function SettingsPage() {
    redirect(`/?${SETTINGS_PARAM}=${settingsLinkValue(null, 'account')}`)
}
