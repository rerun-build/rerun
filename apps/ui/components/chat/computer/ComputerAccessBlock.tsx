'use client'

import { screenGrantUntil, type LastingScreenGrant, type ScreenGrantDuration } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { allowOnComputerAction } from '@/app/api/_actions/remote-computers.actions'
import { McpLaunchCard, type McpLaunchDecision } from '@/components/computers/McpLaunchCard'
import { computerCardFacts, pendingComputerAccess, serializeComputerAccessDecision, type ComputerAccessDecision } from '@/lib/chat-hitl'

import { ComputerAccessCard } from './ComputerAccessCard'
import { ComputerAdminBlock } from './ComputerAdminBlock'

type ComputerAccessBlockProps = { input: Record<string, unknown>; output: unknown; coworkerName?: string; onReply: (text: string) => void }

// The card where it waits in the chat. "Always allow", or a window kept for longer, is written to the
// computer before the reply goes out, so the run the reply starts already follows it. A failed write
// still answers yes, once, and the reply drops the "always": the coworker would otherwise read a rule
// the computer never got. The launch of an MCP server is kept before the yes too, but a failed write
// answers nothing: a yes the computer did not keep would leave the server refused. Without a launch
// it can read, its card only says no.
export function ComputerAccessBlock({ input, output, coworkerName, onReply }: ComputerAccessBlockProps) {
    const t = useTranslations('chat.computerAccess')
    const tLaunch = useTranslations('computers.mcpLaunch')
    const request = pendingComputerAccess(input)
    const { computerId, always, window, lasting, mcpLaunch, admin } = computerCardFacts(output)

    // Never the card of the commands: a yes there would keep nothing, and the server would stay refused.
    if (request.mcp) {
        const launch = computerId ? mcpLaunch : null
        const decideLaunch = async (decision: McpLaunchDecision): Promise<boolean> => {
            if (decision === 'approved') {
                const result = computerId && launch ? await allowOnComputerAction(computerId, { kind: 'mcp', ...launch }).catch(() => null) : null
                if (!result?.ok) {
                    toast.error(tLaunch('failed'))
                    return false
                }
            }
            onReply(serializeComputerAccessDecision({ computer: request.computer, decision }))
            return true
        }
        return <McpLaunchCard server={request.mcp} launch={launch} computer={request.computer} onDecide={decideLaunch} />
    }

    const keepWindow = async (duration: LastingScreenGrant) => {
        if (!computerId || !window || !lasting) return
        const result = await allowOnComputerAction(computerId, { kind: 'window', agentId: lasting.agentId, agentName: lasting.agentName, app: window.app, title: window.title, until: screenGrantUntil(duration, new Date()) })
        if (!result.ok) toast.error(t('alwaysFailed'))
    }

    const submit = async ({ screenFor, ...decision }: Omit<ComputerAccessDecision, 'computer'> & { screenFor?: ScreenGrantDuration }) => {
        let granted: ComputerAccessDecision = { computer: request.computer, ...decision }
        if (decision.always && computerId && always) {
            const result = await allowOnComputerAction(computerId, always.rule === 'folder' ? { kind: 'folder', folder: always.value } : { kind: 'program', program: always.value })
            if (!result.ok) {
                toast.error(t('alwaysFailed'))
                granted = { computer: request.computer, decision: 'approved' }
            }
        }
        if (decision.decision === 'approved' && screenFor && screenFor !== 'once') await keepWindow(screenFor)
        onReply(serializeComputerAccessDecision(granted))
    }

    const card = <ComputerAccessCard request={request} window={window} coworkerName={coworkerName} screenDurations={!!lasting && !!computerId} routinesOff={lasting ? !lasting.routines : false} always={always && computerId ? { rule: always.value, label: always.rule === 'folder' ? t('alwaysAllowFolder') : t('alwaysAllow', { program: always.value }), warning: always.interpreter ? t('interpreterWarning', { program: always.value }) : always.rule === 'folder' ? t('folderNote', { folder: always.value }) : undefined } : null} onSubmit={decision => void submit(decision)} />
    if (!admin) return card
    return (
        <ComputerAdminBlock request={request} coworkerName={coworkerName} onAnswer={decision => void submit({ decision })}>
            {card}
        </ComputerAdminBlock>
    )
}
