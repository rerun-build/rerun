import { WAKE_EVENT_LABELS as LINKEDIN_WAKE_EVENT_LABELS } from './linkedin/wake-events'
import { WAKE_EVENT_LABELS as WHATSAPP_WAKE_EVENT_LABELS } from './whatsapp/wake-events'
import { PAID_APP_SERVICE_SLUGS } from '@rerun/contracts'
import type { AppSlug } from './types'

// What the browser knows of each paid app: names and the events a coworker can be woken by. The
// server side (Linkup calls, tools, quotas) is in registry.ts, which the browser never imports.
export type AppInfo = {
    slug: AppSlug
    name: string
    providerLabel: string
    // The service catalogue row coworkers install it from.
    serviceSlug: string
    // The MCP server its catalogue row declares, which the engine prefixes every tool name with.
    serverName: string
    // The plain catalogue row that lends its logo while the app's own row has none.
    brandSlug: string
    wakeEventLabels: Record<string, string>
}

export const APP_INFO: Record<AppSlug, AppInfo> = {
    linkedin: { slug: 'linkedin', name: 'LinkedIn Pro', providerLabel: 'LinkedIn', serviceSlug: PAID_APP_SERVICE_SLUGS.linkedin, serverName: 'linkedin_pro', brandSlug: 'linkedin', wakeEventLabels: LINKEDIN_WAKE_EVENT_LABELS },
    whatsapp: { slug: 'whatsapp', name: 'WhatsApp Pro', providerLabel: 'WhatsApp', serviceSlug: PAID_APP_SERVICE_SLUGS.whatsapp, serverName: 'whatsapp_pro', brandSlug: 'whatsapp', wakeEventLabels: WHATSAPP_WAKE_EVENT_LABELS },
    // A coworker in Slack wakes on a DM or a mention, never on a chosen event.
    slack: { slug: 'slack', name: 'Slack Pro', providerLabel: 'Slack', serviceSlug: PAID_APP_SERVICE_SLUGS.slack, serverName: 'slack_pro', brandSlug: 'slack', wakeEventLabels: {} },
    // A coworker's own bot, woken by a message written to it.
    telegram: { slug: 'telegram', name: 'Telegram Pro', providerLabel: 'Telegram', serviceSlug: PAID_APP_SERVICE_SLUGS.telegram, serverName: 'telegram_pro', brandSlug: 'telegram', wakeEventLabels: {} },
}

// The two tools every paid app adds to its loaded ones: the directory of the rest, and the call that
// runs a tool read there.
export const APP_LIST_TOOLS = 'list_tools'
export { APP_RUN_TOOL } from '@rerun/contracts'

export function appInfo(slug: AppSlug): AppInfo {
    return APP_INFO[slug]
}

// The paid app a catalogue row installs, null for a plain service.
export function appOfService(serviceSlug: string): AppSlug | null {
    return Object.values(APP_INFO).find(info => info.serviceSlug === serviceSlug)?.slug ?? null
}

// The paid apps a workspace is not offered (all of them for an AppSumo workspace, the ones its
// organization gave it nothing of for a client workspace) are left out of its catalog rather than
// shown with a Connect button that can never work.
export function onlyOfferedPaidApps<Service extends { slug: string; paidApp?: boolean }>(results: Service[], offered: readonly AppSlug[]): Service[] {
    return results.filter(result => {
        if (!result.paidApp) return true
        const app = appOfService(result.slug)
        return !!app && offered.includes(app)
    })
}

export function isWakeEventOf(slug: AppSlug, value: string): boolean {
    return Object.hasOwn(APP_INFO[slug].wakeEventLabels, value)
}
