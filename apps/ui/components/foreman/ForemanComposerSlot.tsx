'use client'

import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react'

import { mentionMenuBox, useMentionAutocomplete, type MentionMenuBox } from '@/components/chat/MentionAutocomplete'
import { useMentionComputers } from '@/components/computers/useMentionComputers'
import { ForemanComposer, type ForemanComposerMentionProps, type ForemanComposerProps } from '@/components/foreman/ForemanComposer'
import { useForemanMentionAgents } from '@/components/foreman/useForemanMentionAgents'
import { cn } from '@/lib/utils'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useAgentSkillSummaries } from '@/hooks/useAgentSkillSummaries'
import { readAgentModel } from '@/hooks/useAgentModel'
import { useForemanName } from '@/hooks/useForemanName'
import { useShowTaskCommand } from '@/hooks/useShowTaskCommand'
import { useSideQuestion, useSideQuestionCommands } from '@/hooks/useSideQuestion'
import { useTranslations } from 'next-intl'
import { useForemanStore } from '@/stores/foreman.store'

/**
 * The column's foot. A Foreman question waits in the conversation, like an agent's `ask_user` in
 * its panel: the composer disappears while it is there and returns once it is answered. There is
 * then nothing else to do but answer it, and each widget carries its own exit so that stays true.
 */

// A coworker's chat foot folds its field the same way (AgentChatFooter): the two feet read the same.
// `popLayout` is what keeps the outgoing composer and the incoming card from pushing each other.

const SLOT_MOTION = clippedWhileMoving(MOTION.collapse)

type ForemanComposerSlotProps = Omit<ForemanComposerProps, keyof ForemanComposerMentionProps> & {
    /** A question waits in the conversation: the foot carries nothing anymore. */
    aside: boolean
    /** The conversation a side question reads. */
    sessionId: string
    /** Under a coworker's line and in its column, in the Simple view's middle. */
    framed?: boolean
    /** What waits on the user above the field, as a coworker's chat pins its skill proposals. */
    above?: ReactNode
    /** Runs after the mentions had their say: ↑ in an empty field reaches the messages. */
    onComposerKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
    /** Handed the field, for the messages to give the focus back to it. */
    fieldRef?: RefObject<HTMLTextAreaElement | null>
    ref?: Ref<HTMLDivElement>
}

const NO_SKILLS: ReturnType<typeof useAgentSkillSummaries> = []

function ComposerSlot({ aside, sessionId, framed = false, above, onComposerKeyDown, fieldRef, ref, ...composer }: ForemanComposerSlotProps) {
    const bare = aside

    const { composerRef } = composer
    const mentionAgents = useForemanMentionAgents()
    // Its skills, as a coworker's `/` offers them: on an engine that keeps none of its own, the list is empty.
    const hasCard = useForemanStore(state => state.hasCard)
    // Read once the card is known: an engine that keeps none of its own has nothing to list.
    const skills = useAgentSkillSummaries(hasCard ? FOREMAN_AGENT_ID : null)
    const mentionSkills = hasCard ? skills : NO_SKILLS
    // Picking a mention writes `el.value` directly, which fires no React change event.
    const syncComposer = useCallback((text: string) => composerRef.current?.sync(text), [composerRef])
    const mentionComputers = useMentionComputers()
    const tView = useTranslations('workspaceView.foreman')
    const foremanName = tView('name', useForemanName())
    const side = useSideQuestion({ kind: 'foreman', sessionId, pick: () => readAgentModel(FOREMAN_AGENT_ID) }, foremanName)
    const sideQuestionCommands = useSideQuestionCommands(side)
    const showTaskCommands = useShowTaskCommand({ agentId: FOREMAN_AGENT_ID, name: foremanName, sessionId })
    const composerCommands = useMemo(() => [...showTaskCommands, ...sideQuestionCommands], [showTaskCommands, sideQuestionCommands])
    const { inputRef, menu: mentionMenu, tokens: mentionTokens, commands: mentionCommands, textareaProps: mentionTextareaProps } = useMentionAutocomplete(mentionAgents, mentionSkills, syncComposer, mentionComputers.computers, mentionComputers.refresh, undefined, composerCommands)
    const composerShown = !aside
    useEffect(() => {
        if (fieldRef) fieldRef.current = inputRef.current
    })
    const textareaProps = {
        ...mentionTextareaProps,
        onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
            mentionTextareaProps.onKeyDown(event)
            onComposerKeyDown?.(event)
        },
    }

    // The composer folds inside an `overflow-hidden` box that would clip the menu, so the menu is
    // placed against the slot itself and sits on the field.
    const mentionMenuAnchorRef = useRef<HTMLDivElement>(null)
    const [mentionMenuPlace, setMentionMenuPlace] = useState<MentionMenuBox | null>(null)
    const mentionMenuOpen = mentionMenu !== null
    useLayoutEffect(() => {
        const root = mentionMenuAnchorRef.current?.offsetParent
        const input = inputRef.current
        if (!mentionMenuOpen || !root || !input) return
        setMentionMenuPlace(mentionMenuBox(input, root))
    }, [mentionMenuOpen, inputRef])

    return (
        // Docked or floating, the panel is a full card: from `md` the composer keeps the same
        // margin below it as on the sides.
        // Under `md` the foot touches the bottom of the screen: it sits on the home bar. The cookie
        // banner, when there, already publishes an inset that includes the safe area, and the panel
        // carries it, so the two do not add up.
        // Empty, it stays mounted: the mobile sheet measures it, and it keeps the safe area for it.
        <div
            ref={ref}
            data-slot={framed ? 'chat-footer' : undefined}
            className={cn(
                'relative z-10',
                framed ? cn('*:mx-auto *:max-w-[var(--chat-column,none)]', bare ? 'hidden' : 'p-3') : cn('px-3', bare ? 'pb-[env(safe-area-inset-bottom)] md:pb-0' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3')
            )}
        >
            {composerShown && above}
            <AnimatePresence initial={false} mode="popLayout">
                {composerShown && (
                    <motion.div key="composer" {...SLOT_MOTION}>
                        {/* Keyed on the conversation: the field reads the draft of the one taking the screen. */}
                        <ForemanComposer key={composer.uid} {...composer} textareaRef={inputRef} textareaProps={textareaProps} mentionTokens={mentionTokens} commands={mentionCommands} side={side} />
                    </motion.div>
                )}
            </AnimatePresence>
            {mentionMenu && (
                <div ref={mentionMenuAnchorRef} className={cn('absolute', !mentionMenuPlace && 'invisible')} style={mentionMenuPlace ?? undefined}>
                    {mentionMenu}
                </div>
            )}
        </div>
    )
}

// The column renders again with every word the Chief of Staff streams: the composer, its mentions and
// its menus only when one of their own props moves.
export const ForemanComposerSlot = memo(ComposerSlot)
