import { messageText, reactionChipsOf, stripQuote, withCoworkerReactions } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useMemo, useState } from 'react'

import { useMessageActions, type MessageActionsOptions, type MessageMenu } from '@/chat/useMessageActions'
import * as Haptics from '@/lib/haptics'
import { useStableCallback } from '@/lib/use-stable-callback'

import { MessagePressOverlay, type MessageRect } from './MessagePressOverlay'
import { EmojiReactionSheet, ReactionsSheet, SelectTextSheet } from './ReactionSheets'
import { reactionsOf } from './reactions'

type Pressed = { messageId: string; rect: MessageRect; menu: MessageMenu }

// A message held down, its reactions and its menu over the blurred conversation, and the sheets they
// open: every emoji (`+`), who reacted (a long press on the emojis under a message), and its words to
// select. The message is read from the transcript on screen, so a reaction shows on the bar as soon as
// it is set.
export function useMessagePress(options: Omit<MessageActionsOptions, 'onSelect'>) {
    const [selecting, setSelecting] = useState<string | null>(null)
    const acts = useMessageActions({ ...options, onSelect: setSelecting })
    const { memberId, agentId, coworkerName, foreman = false, chat } = options
    const messages = useMemo(() => withCoworkerReactions(chat.messages), [chat.messages])
    const { react } = acts
    const [pressed, setPressed] = useState<Pressed | null>(null)
    const [picking, setPicking] = useState<string | null>(null)
    const [showing, setShowing] = useState<string | null>(null)
    const find = (id: string | null) => (id ? messages.find(message => message.id === id) : undefined)
    const held = find(pressed?.messageId ?? null)
    const picked = find(picking)
    const shown = find(showing)

    // Stable, as every message of the transcript holds it: a new one would redraw them all.
    const open = useStableCallback((message: UIMessage, rect: MessageRect) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        setPressed({ messageId: message.id, rect, menu: acts.menuOf(message) })
    })
    const close = () => setPressed(null)

    const overlay = (
        <>
            {held && pressed && (
                <MessagePressOverlay
                    rect={pressed.rect}
                    side={held.role === 'user' ? 'right' : 'left'}
                    text={stripQuote(messageText(held))}
                    reactions={reactionChipsOf(reactionsOf(held), memberId)}
                    actions={pressed.menu.actions}
                    onReact={
                        react
                            ? emoji => {
                                  close()
                                  react(held, emoji)
                              }
                            : undefined
                    }
                    onMore={() => {
                        close()
                        setPicking(held.id)
                    }}
                    onAction={action => {
                        close()
                        pressed.menu.run(action)
                    }}
                    onClose={close}
                />
            )}
            {picked && (
                <EmojiReactionSheet
                    onPick={emoji => {
                        setPicking(null)
                        react?.(picked, emoji)
                    }}
                    onClose={() => setPicking(null)}
                />
            )}
            {shown && <ReactionsSheet reactions={reactionsOf(shown)} coworker={{ id: agentId, kind: foreman ? 'foreman' : 'coworker', name: coworkerName, status: 'idle' }} onClose={() => setShowing(null)} />}
            {selecting !== null && <SelectTextSheet text={selecting} onClose={() => setSelecting(null)} />}
        </>
    )

    const showAll = useStableCallback((message: UIMessage) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        setShowing(message.id)
    })
    const scope = useMemo(() => ({ memberId, onToggle: (message: UIMessage, emoji: string) => react?.(message, emoji), onShowAll: showAll }), [memberId, react, showAll])

    return { actions: acts, open, overlay, scope }
}
