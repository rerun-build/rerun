import type { EmailTranslator } from '@rerun/emails/i18n'
import type { NotificationReason } from './routing'

// Why the email reached its reader, in the email's language, closed by a full stop. The translator is
// handed in so the app never bundles the email packs.
export function emailReasonSentence(reason: NotificationReason, agentName: string, t: EmailTranslator): string {
    switch (reason) {
        case 'mine':
            return t('reasons.mine')
        case 'participant':
            return t('reasons.participant')
        case 'followed':
            return t('reasons.followed', { agentName })
        case 'all_activity':
            return t('reasons.allActivity', { agentName })
        case 'everything':
            return t('reasons.everything')
        case 'workspace':
            return t('reasons.workspace')
        case 'mentioned':
            return t('reasons.mentioned')
    }
}
