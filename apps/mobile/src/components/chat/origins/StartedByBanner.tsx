import { agentKindOfEngineId } from '@rerun/contracts'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { fonts } from '@/theme/tokens'

import { ThreadDivider } from './ThreadDivider'

export type StartedBy = { agentId: string | null; name: string }

// The web's StartedByDivider, at the head of a conversation another coworker opened: who started it,
// so the first message does not read as the person's own.
export function StartedByBanner({ startedBy }: { startedBy: StartedBy }) {
    const t = useTranslations('mobileChat.origins')
    const sentence = t.rich('startedBy', {
        name: startedBy.name,
        strong: chunks => (
            <AppText key="name" variant="caption" style={{ fontFamily: fonts.medium }}>
                {chunks}
            </AppText>
        ),
    })
    return (
        <ThreadDivider
            symbol="messages-square"
            accessory={startedBy.agentId ? <CoworkerFace coworker={{ id: startedBy.agentId, kind: agentKindOfEngineId(startedBy.agentId), status: 'idle' }} size={20} animated={false} /> : undefined}
            pieces={[{ kind: 'text', text: sentence, shrink: true, lines: 2 }]}
        />
    )
}
