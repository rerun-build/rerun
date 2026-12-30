'use client'

import { bestEffort } from '@rerun/contracts'
import { useState } from 'react'

import { CoworkerBellMenu } from '@/components/notifications/settings/CoworkerBellMenu'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { useBoardStore } from '@/stores/board.store'
import { useNotificationsStore } from '@/stores/notifications.store'

// The board keeps every schedule of the workspace; triggers are only loaded by their own panel, so
// the bell asks for them when it opens.
export function CoworkerNotificationBell({ agentId, name }: { agentId: string; name: string }) {
    const { prefs, setCoworkerRule, ruleOf } = useNotificationPrefs()
    const scheduleCount = useBoardStore(s => s.agentSchedules.filter(schedule => schedule.agentId === agentId).length)
    const [triggerCount, setTriggerCount] = useState(0)

    const countTriggers = (open: boolean) => {
        if (!open) return
        bestEffort(
            readBootPartFor('agentTriggers', agentId).then(triggers => setTriggerCount(triggers.length)),
            'coworker triggers not counted',
        )
    }

    return (
        <CoworkerBellMenu
            name={name}
            rule={ruleOf(agentId)}
            scope={prefs.scope}
            scheduledCount={scheduleCount + triggerCount}
            onChange={rule => setCoworkerRule(agentId, rule)}
            onOpenSettings={() => useNotificationsStore.getState().openNotifications(agentId)}
            onOpenChange={countTriggers}
            align="start"
        />
    )
}
