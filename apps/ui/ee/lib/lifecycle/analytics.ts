import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import { LIFECYCLE_SEQUENCES, type LifecycleSequenceKey } from './sequences'

// One event per lifecycle email that actually left, whether the sweep or a webhook sent it. Best
// effort: analytics never fails the send it reports.
export async function reportLifecycleEmailSent(email: string, sequenceKey: LifecycleSequenceKey, emailId: string | null, workspaceId: number): Promise<void> {
    await captureServer(
        email,
        'lifecycle_email_sent',
        { sequence: sequenceKey, category: LIFECYCLE_SEQUENCES[sequenceKey].category },
        { uuid: emailId ? deterministicUuid(`lifecycle_email_sent:${emailId}`) : undefined, workspaceId },
    ).catch(err => console.error('[lifecycle] analytics capture failed', err))
}
