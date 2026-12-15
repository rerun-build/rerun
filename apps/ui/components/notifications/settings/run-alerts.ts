import { AlertTriangle, HandIcon, Repeat, type LucideIcon } from '@/lib/icons'
import type { RunAlert, RunAlertKind } from '@/lib/notifications/run-alerts'

import type { CoworkerOption } from '@/hooks/useCoworkerOptions'

export type RunAlertsProps = { alerts: RunAlert[]; coworkers: CoworkerOption[]; onChange: (alerts: RunAlert[]) => void }

export const RUN_ALERT_ICONS: Record<RunAlertKind, LucideIcon> = {
    failures: AlertTriangle,
    routine: Repeat,
    approvals: HandIcon,
}

// A failure is an error, a routine that stops is a warning, an approval waits on a person.
export const RUN_ALERT_TONES: Record<RunAlertKind, string> = {
    failures: 'bg-destructive/10 text-destructive',
    routine: 'bg-warning/10 text-warning',
    approvals: 'bg-attention/10 text-attention',
}
