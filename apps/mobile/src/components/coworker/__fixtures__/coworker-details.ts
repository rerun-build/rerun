import type { InstalledServiceView, RoutineView } from '@rerun/contracts'

// The coworker details in the hub's shapes (`/agents/:id/services`, `/routines`).

const app = (slug: string, name: string, status: InstalledServiceView['status']): InstalledServiceView => ({ key: slug, slug, name, icon: null, category: 'productivity', status, toolNames: [], installedAt: '2026-10-01T09:00:00.000Z' })

export const APPS_TO_CONNECT: InstalledServiceView[] = [app('gmail', 'Gmail', 'needs_auth'), app('hubspot', 'HubSpot', 'active'), app('stripe', 'Stripe', 'needs_config'), app('notion', 'Notion', 'error')]

export const ROUTINES: RoutineView[] = [
    { kind: 'schedule', slug: 'morning-leads', name: 'Morning leads', enabled: true, cronLabel: 'At 09:00 AM, Monday through Friday', runAt: null, timezone: 'Europe/Paris' },
    { kind: 'schedule', slug: 'weekly-digest', name: 'Weekly digest', enabled: false, cronLabel: 'At 05:00 PM, only on Friday', runAt: null, timezone: 'Europe/Paris' },
    { kind: 'schedule', slug: 'follow-up-acme', name: 'Follow up with Acme', enabled: true, cronLabel: null, runAt: '2026-11-04T09:30:00.000Z', timezone: null },
    { kind: 'trigger', slug: 'new-signup', name: 'New signup', enabled: true, cronLabel: null, runAt: null, timezone: null },
]
