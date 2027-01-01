'use client'

import type { ChatStatus } from 'ai'
import { contextWindowOf, MAX_UPLOAD_FILE_BYTES, type ContextStats } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { type ComponentProps, type RefObject } from 'react'

import { ResetGeneralAction } from '@/components/agent/sheet/ResetGeneralDialog'
import { Context } from '@/components/ai-elements/context'
import { ChatComposer, type ChatComposerHandle, type ComposerQueue } from '@/components/chat/ChatComposer'
import { ForemanModelPill } from '@/components/foreman/ForemanModelPill'
import { KEEP_DRAFT, useMachineComposerGate } from '@/components/machine/useMachineComposerGate'
import { useCan } from '@/hooks/useCan'
import type { VoiceDrafts } from '@/hooks/useVoiceDrafts'
import { FOREMAN_GENERAL_UID, FOREMAN_UPLOAD_TARGET } from '@/lib/foreman/general'
import { useSession } from '@/supabase/session/SessionProvider'

export type ForemanComposerProps = {
    /** Where the draft is kept: one per conversation, so what is typed in one thread never shows in another (RER-654). */
    uid?: string
    status: ChatStatus
    busy: boolean
    queue: ComposerQueue
    onSend: (text: string) => void
    onVoiceMessage?: VoiceDrafts['keep']
    onStop: () => void
    onUploadingChange: (uploading: boolean) => void
    composerRef: RefObject<ChatComposerHandle | null>
    /** The engine takes the Chief of Staff's files in its own workspace. Without it, no file goes. */
    filesOnEngine: boolean
    contextStats: ContextStats | null
    conversationTokens?: number | null
    /** On General: its context gauge offers to start it over. */
    onResetGeneral?: () => void
    placeholder?: string
} & ForemanComposerMentionProps

export type ForemanComposerMentionProps = Pick<ComponentProps<typeof ChatComposer>, 'textareaRef' | 'textareaProps' | 'mentionTokens' | 'commands' | 'side'>

export function ForemanComposer({ uid = FOREMAN_GENERAL_UID, status, busy, queue, onSend, onVoiceMessage, onStop, onUploadingChange, composerRef, filesOnEngine, contextStats, conversationTokens, onResetGeneral, placeholder, textareaRef, textareaProps, mentionTokens, commands, side }: ForemanComposerProps) {
    const machineGate = useMachineComposerGate()
    const { role } = useSession()
    const canTalk = useCan('chiefOfStaff.use')
    const tErrors = useTranslations('errors')
    // A role that may not talk to the Chief of Staff reads its conversations, and the send says why.
    const gate = role && !canTalk ? { ready: false, onBlocked: KEEP_DRAFT, disabledReason: tErrors('missingPermission') } : (machineGate ?? undefined)

    return (
        <ChatComposer
            ref={composerRef}
            uid={uid}
            uploadTarget={FOREMAN_UPLOAD_TARGET}
            maxFileSize={MAX_UPLOAD_FILE_BYTES}
            status={status}
            busy={busy}
            queue={queue}
            gate={gate}
            onSend={onSend}
            onVoiceMessage={onVoiceMessage}
            onStop={onStop}
            onUploadingChange={onUploadingChange}
            textareaRef={textareaRef}
            textareaProps={textareaProps}
            mentionTokens={mentionTokens}
            commands={commands}
            side={side}
            // An engine that predates the foreman's file routes would be handed a path it cannot
            // open.
            attachmentsEnabled={filesOnEngine}
            {...(placeholder ? { placeholder } : {})}
            modelSlot={<ForemanModelPill />}
            contextSlot={contextStats && <Context usedTokens={contextStats.used} maxTokens={contextWindowOf(contextStats)} usage={contextStats.usage} conversationTokens={conversationTokens} action={onResetGeneral && <ResetGeneralAction onReset={onResetGeneral} />} />}
        />
    )
}
