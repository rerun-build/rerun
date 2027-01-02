import { counterpartIn, editableTextOf, engineMessageIdOf, messageEditRefusalOf, messageLinkOf, messageText, replyBounds, toggledReactions, userIndexBefore, type MessageReaction } from '@rerun/contracts'
import { generateId, type UIMessage } from 'ai'
import * as Clipboard from 'expo-clipboard'
import { useLocale, useTranslations } from 'use-intl'
import { useEffect, useRef, useState } from 'react'
import { Alert, Share } from 'react-native'

import { ApiError, type Caller } from '@/api/client'
import { deleteConversationMessage, forkConversationMessage, setMessageReaction } from '@/api/chat'
import { readCalls } from '@/call/active-call'
import { readAloud, stopReading, useReadingMessageId } from '@/call/read-aloud'
import type { ChatEndpoints } from '@/chat/endpoints'
import { reactionsOf, withReactions, type MessageAction } from '@/components/chat/reactions/reactions'
import { environment } from '@/config/environment'
import { saveTranscriptReactions } from '@/data/local-cache'
import * as Haptics from '@/lib/haptics'
import { useStableCallback } from '@/lib/use-stable-callback'

type ChatLike = {
    messages: UIMessage[]
    setMessages: (messages: UIMessage[]) => void
    sessionId: string | null
    busy: boolean
    send: (text: string, files?: undefined, options?: { replaceFrom?: string }) => unknown
    regenerate: (options?: { replaceFrom?: string }) => unknown
    error: Error | undefined
    clearError: () => void
    // Reads the transcript the hub keeps again.
    retry: () => unknown
}

export type MessageMenu = { actions: MessageAction[]; run: (action: MessageAction) => void }

export type MessageActionsOptions = {
    chat: ChatLike
    caller: Caller | null
    endpoints: ChatEndpoints
    agentId: string
    coworkerName: string
    // Puts the words of the message being edited in the composer.
    onEdit: (text: string) => void
    // Quotes the bubble of this message under the finger, or null when the press landed on nothing quotable.
    replyTo?: (message: UIMessage) => (() => void) | null
    // Opens a thread of this coworker: the one a message was just forked into.
    onOpenThread?: (sessionId: string) => void
    // The Chief of Staff's route replays no turn and a link to one of its messages opens nothing: Copy,
    // Fork and Delete, as on the web.
    foreman?: boolean
    // Who reacts: the person signed in.
    memberId: string | null
    // Opens the words of the message where they can be selected.
    onSelect: (text: string) => void
}

// The long press of a message: the same actions as the web's menu, and its reactions. An edit goes
// through the composer, with a line above it saying so.
export function useMessageActions({ chat, caller, endpoints, agentId, coworkerName, onEdit, replyTo, onOpenThread, foreman = false, memberId, onSelect }: MessageActionsOptions) {
    const t = useTranslations('mobileChat.messageActions')
    const tFork = useTranslations('mobileChat.fork')
    const locale = useLocale()
    const readingId = useReadingMessageId()
    const [editingId, setEditingId] = useState<string | null>(null)
    const live = useRef(chat)
    useEffect(() => {
        live.current = chat
    })

    const failed = (key: 'notReady' | 'failed' | 'busy') => Alert.alert(t(key))

    // The screen dropped the message and what followed before the hub answered; the machine kept them.
    // Its copy comes back, without the error card and its Retry, which would only append the new text.
    const { error } = chat
    useEffect(() => {
        const refusal = error ? messageEditRefusalOf(error.message) : null
        if (!refusal) return
        live.current.clearError()
        live.current.retry()
        Alert.alert(t(refusal === 'engineOutdated' ? 'engineOutdated' : 'failed'))
    }, [error, t])

    // A message streamed in this pane keeps the id the SDK gave it: the transcript is read again and
    // the message found in it by its turn.
    const withEngineId = async (messageId: string): Promise<{ list: UIMessage[]; id: string } | null> => {
        const { messages, sessionId, setMessages } = live.current
        const index = messages.findIndex(message => message.id === messageId)
        if (index < 0) return null
        if (engineMessageIdOf(messageId)) return { list: messages, id: messageId }
        if (!caller || !sessionId) return null
        const history = (await endpoints.messages(caller, sessionId, null).catch(() => null))?.messages
        const id = history ? counterpartIn(messages, index, history) : null
        if (!history || !id) return null
        setMessages(history)
        return { list: history, id }
    }

    const regenerateReply = useStableCallback(async (messageId: string) => {
        const { messages } = live.current
        const userAt = userIndexBefore(messages, messages.findIndex(message => message.id === messageId))
        if (userAt < 0) return
        const resolved = await withEngineId(messages[userAt].id)
        const at = resolved ? resolved.list.findIndex(message => message.id === resolved.id) : -1
        const engineId = resolved ? engineMessageIdOf(resolved.id) : null
        if (!resolved || at < 0 || !engineId) return failed('notReady')
        // The engine writes the message again under a new row: neither the id of the old one nor its reactions stay on it.
        live.current.setMessages([...resolved.list.slice(0, at), { ...withReactions(resolved.list[at], []), id: generateId() }])
        live.current.regenerate({ replaceFrom: resolved.id })
    })

    // The composer's text takes the place of the message being edited, and of everything after it.
    const sendEdit = async (text: string): Promise<boolean> => {
        const messageId = editingId
        const message = live.current.messages.find(item => item.id === messageId)
        const editable = message ? editableTextOf(message) : null
        if (!messageId || !editable) return false
        const resolved = await withEngineId(messageId)
        const at = resolved ? resolved.list.findIndex(item => item.id === resolved.id) : -1
        const engineId = resolved ? engineMessageIdOf(resolved.id) : null
        if (!resolved || at < 0 || !engineId) {
            failed('notReady')
            return false
        }
        setEditingId(null)
        live.current.setMessages(resolved.list.slice(0, at))
        live.current.send(editable.rebuild(text), undefined, { replaceFrom: resolved.id })
        return true
    }

    const remove = async (messageId: string) => {
        const resolved = await withEngineId(messageId)
        const sessionId = live.current.sessionId
        if (!resolved || !caller || !sessionId) return failed('notReady')
        try {
            await deleteConversationMessage(caller, sessionId, resolved.id)
        } catch (error) {
            return Alert.alert(t('failed'), error instanceof Error ? error.message : undefined)
        }
        const list = live.current.messages
        const at = list.findIndex(message => message.id === resolved.id)
        if (at < 0) return
        const { start, end } = list[at].role === 'user' ? { start: at, end: at + 1 } : replyBounds(list, at)
        live.current.setMessages([...list.slice(0, start), ...list.slice(end)])
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }

    const confirmDelete = (message: UIMessage) =>
        Alert.alert(t('deleteTitle'), t(message.role === 'user' ? 'deleteUserDescription' : 'deleteReplyDescription', { name: coworkerName }), [
            { text: t('cancel'), style: 'cancel' },
            { text: t('delete'), style: 'destructive', onPress: () => void remove(message.id) },
        ])

    const copyLink = async (messageId: string) => {
        const resolved = await withEngineId(messageId)
        const sessionId = live.current.sessionId
        if (!resolved || !sessionId) return failed('notReady')
        await Clipboard.setStringAsync(messageLinkOf(environment.apiUrl, { agentId, sessionId, messageId: resolved.id }))
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }

    // A second Fork while the first is on its way would open a second thread.
    const forking = useRef(new Set<string>())
    const fork = async (messageId: string) => {
        if (forking.current.has(messageId)) return
        forking.current.add(messageId)
        try {
            const resolved = await withEngineId(messageId)
            const sessionId = live.current.sessionId
            if (!resolved || !caller || !sessionId) return failed('notReady')
            let forked: { sessionId: string }
            try {
                forked = await forkConversationMessage(caller, sessionId, resolved.id)
            } catch (error) {
                return Alert.alert(tFork('failed'), error instanceof Error ? error.message : undefined)
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            Alert.alert(tFork('forkedNew'), undefined, [{ text: tFork('dismiss'), style: 'cancel' }, ...(onOpenThread ? [{ text: tFork('open'), onPress: () => onOpenThread(forked.sessionId) }] : [])])
        } finally {
            forking.current.delete(messageId)
        }
    }

    const copy = (message: UIMessage) => {
        Clipboard.setStringAsync(editableTextOf(message)?.text ?? messageText(message))
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }

    const run = (action: MessageAction, message: UIMessage, reply: (() => void) | null) => {
        const changing = (act: () => void) => (live.current.busy ? failed('busy') : act())
        const editable = editableTextOf(message)
        switch (action) {
            case 'reply':
                return reply?.()
            case 'copy':
                return copy(message)
            case 'select':
                return onSelect(editable?.text ?? messageText(message))
            case 'share':
                return void Share.share({ message: editable?.text ?? messageText(message) })
            case 'edit':
                return changing(() => {
                    if (!editable) return
                    setEditingId(message.id)
                    onEdit(editable.text)
                })
            case 'regenerate':
                return changing(() => void regenerateReply(message.id))
            case 'readAloud':
                return void readAloud(caller, message, locale)
            case 'stopReading':
                return stopReading()
            case 'copyLink':
                return void copyLink(message.id)
            case 'fork':
                return void fork(message.id)
            case 'delete':
                return changing(() => confirmDelete(message))
        }
    }

    // The menu of a message held down, in its order. Reply quotes the bubble under the finger, read while
    // it is still down. The Chief of Staff's conversation keeps Reply, what reads or passes on its words,
    // Fork and Delete. A reply is read out loud from here, never during a call, which has the phone's audio.
    const menuOf = useStableCallback((message: UIMessage): MessageMenu => {
        const isUser = message.role === 'user'
        const reply = replyTo?.(message) ?? null
        const canEdit = isUser && !foreman && editableTextOf(message) !== null
        const actions: MessageAction[] = [...(reply ? (['reply'] as const) : []), 'copy', 'select', 'share', ...(canEdit ? (['edit'] as const) : []), ...(!isUser && !foreman ? (['regenerate'] as const) : []), ...(isUser || readCalls().placed ? [] : [readingId === message.id ? ('stopReading' as const) : ('readAloud' as const)]), ...(!foreman ? (['copyLink'] as const) : []), 'fork', 'delete']
        return { actions, run: action => run(action, message, reply) }
    })

    // A machine older than reactions refuses the first one: the reactions leave the conversation.
    const [reactionsRefused, setReactionsRefused] = useState(false)

    const setReactions = (messageId: string, reactions: MessageReaction[]) => live.current.setMessages(live.current.messages.map(message => (message.id === messageId ? withReactions(message, reactions) : message)))

    // The person's emoji set or taken back at once on screen, then as the machine kept it; a refusal puts
    // the message back as it was.
    const react = useStableCallback(async (message: UIMessage, emoji: string) => {
        if (!memberId) return
        Haptics.selectionAsync()
        const resolved = await withEngineId(message.id)
        const sessionId = live.current.sessionId
        if (!resolved || !caller || !sessionId) return failed('notReady')
        const held = live.current.messages.find(item => item.id === resolved.id)
        const before = held ? reactionsOf(held) : []
        const after = toggledReactions(before, emoji, memberId)
        setReactions(resolved.id, after)
        const reacted = after.some(reaction => reaction.emoji === emoji && reaction.memberIds.includes(memberId))
        try {
            const kept = await setMessageReaction(caller, sessionId, resolved.id, { emoji, reacted })
            setReactions(resolved.id, kept)
            saveTranscriptReactions(caller.workspaceId, sessionId, resolved.id, kept)
        } catch (error) {
            setReactions(resolved.id, before)
            if (error instanceof ApiError && error.code === 'messageReactionsEngineOutdated') setReactionsRefused(true)
            Alert.alert(t('failed'), error instanceof Error ? error.message : undefined)
        }
    })

    return { menuOf, react: reactionsRefused ? null : react, editingId, cancelEdit: () => setEditingId(null), sendEdit, regenerateReply }
}
