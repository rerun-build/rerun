'use client'

import type { SessionStatus } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import type { UIMessage } from 'ai'
import { AnimatePresence, motion } from 'motion/react'

import { AlertBlock } from '@/components/chat/AlertBlock'
import { useAlertAcknowledge } from '@/components/chat/agent-chat/useAlertAcknowledge'

/**
 * A message the screening held in a conversation of the Chief of Staff, over its composer as on a
 * coworker's chat: read it, or run it anyway. Any other alert of the Chief of Staff is read by opening
 * its conversation, so it shows nothing here.
 */
export function ForemanAlertDock({ sessionId, status, messages, onRunStarted, onChanged }: { sessionId: string | null; status: SessionStatus | undefined; messages: UIMessage[]; onRunStarted: (runId: string) => void; onChanged: () => void }) {
    const alert = useAlertAcknowledge({ sessionId, alertPending: status === 'awaiting_ack', messages, onSessionStatusChange: onChanged, onRunStarted })
    const pending = alert.pendingAlert
    return (
        <AnimatePresence initial={false}>
            {pending?.held && (
                <motion.div key="alert" {...MOTION.collapse} className="overflow-hidden">
                    <AlertBlock message={pending.message} at={alert.alertAt} pending={alert.acknowledging} onAcknowledge={() => void alert.acknowledgeAlert()} onRunAnyway={pending.held ? () => void alert.runHeldAnyway() : undefined} runningAnyway={alert.runningAnyway} />
                </motion.div>
            )}
        </AnimatePresence>
    )
}
