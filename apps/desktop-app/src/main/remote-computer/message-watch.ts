import {
    isRecord,
    macMessagesChatSchema,
    RECEIVED_MESSAGE_MAX_ATTACHMENTS,
    RECEIVED_MESSAGE_MAX_CHARS,
    receivedMessageSchema,
    watchesMessage,
    type MacMessagesChat,
    type MessageWatch,
    type ReceivedMessage,
} from '@rerun/contracts'

// The messages this Mac receives, handed to the engines that watch them. The helper says when the
// Messages database changed; what came in since the last message an engine acknowledged is read then,
// and told one message at a time. That place is kept across restarts, one per link, so a message that
// came while the engine was away is told when it is back.

const RESEND_MS = 30_000
// macOS may drop a change (sleep, a full queue): the database is read again this often whatever it says.
const CHECK_MS = 60_000
// A message is written before the conversation it belongs to.
const UNFILED_RETRY_MS = 2_000
const UNFILED_GRACE_MS = 30_000
// Past this a message is old news: a Mac back from a long sleep, or a history syncing from iCloud.
const MAX_AGE_MS = 24 * 60 * 60_000
const SENT_MEMORY_MS = 10 * 60_000

type HelperMessage = { row: number; id: string; text: string; at: string | null; handle: string; name?: string; service: string; chat: string; chatName: string; group: boolean; own: boolean; attachments: string[] }

type MessageWatcherDeps = {
    request: (cmd: string, fields?: Record<string, unknown>) => Promise<Record<string, unknown>>
    cursors: () => Record<string, number>
    saveCursors: (cursors: Record<string, number>) => void
    // Contacts is an app of its own for the person: names come from it only when it is on.
    namesAllowed: () => boolean
    send: (computerId: string, message: ReceivedMessage) => void
    now?: () => number
}

type Link = { watch: MessageWatch; told: { id: string; row: number } | null; timer: NodeJS.Timeout | null; reading: boolean; again: boolean }

// A group nobody named goes by all its members, however many.
const shortName = (name: string) => name.slice(0, 300)

const hearsNothing = (watch: MessageWatch) => !watch.imessage && watch.chats.length === 0

function toReceived(item: HelperMessage): ReceivedMessage | null {
    const parsed = receivedMessageSchema.safeParse({
        id: item.id,
        chat: { id: item.chat, name: shortName(item.chatName), group: item.group },
        from: { handle: item.handle.slice(0, 500), ...(item.name ? { name: shortName(item.name) } : {}) },
        service: item.service.slice(0, 40),
        text: item.text.slice(0, RECEIVED_MESSAGE_MAX_CHARS),
        attachments: item.attachments.slice(0, RECEIVED_MESSAGE_MAX_ATTACHMENTS).map(name => name.slice(0, 300)),
        at: item.at,
    })
    return parsed.success ? parsed.data : null
}

export class MessageWatcher {
    private readonly links = new Map<string, Link>()
    private checker: NodeJS.Timeout | null = null
    private sent: { text: string; at: number }[] = []

    constructor(private readonly deps: MessageWatcherDeps) {}

    private now(): number {
        return (this.deps.now ?? Date.now)()
    }

    async chats(): Promise<{ chats: MacMessagesChat[] }> {
        const answer = await this.deps.request('messages.chats', { contacts: this.deps.namesAllowed() })
        return { chats: macMessagesChatSchema.array().parse((answer.chats as MacMessagesChat[]).map(chat => ({ ...chat, name: shortName(chat.name) }))) }
    }

    // What an engine wants to hear of, said at each connection and each change. Nothing any more: the
    // place is dropped, so watching again starts from that moment.
    watch(computerId: string, watch: MessageWatch): { watching: boolean } {
        if (hearsNothing(watch)) {
            this.forget(computerId)
            return { watching: false }
        }
        const known = this.links.get(computerId)
        if (known?.timer) clearTimeout(known.timer)
        if (known) Object.assign(known, { watch, told: null, timer: null })
        else this.links.set(computerId, { watch, told: null, timer: null, reading: false, again: false })
        this.checker ??= setInterval(() => this.changed(), CHECK_MS)
        void this.read(computerId)
        return { watching: true }
    }

    // The database changed.
    changed(): void {
        for (const computerId of this.links.keys()) void this.read(computerId)
    }

    acknowledged(computerId: string, messageId: string): void {
        const link = this.links.get(computerId)
        if (link?.told?.id !== messageId) return
        this.moveTo(computerId, link.told.row)
        this.untell(link)
        void this.read(computerId)
    }

    // A text Rerun sent to the owner's own number comes back as a message received.
    rememberSent(text: string): void {
        this.sent = [...this.sent.filter(item => this.now() - item.at < SENT_MEMORY_MS), { text: text.trim(), at: this.now() }]
    }

    forget(computerId: string): void {
        const link = this.links.get(computerId)
        if (link) this.untell(link)
        this.links.delete(computerId)
        const { [computerId]: dropped, ...cursors } = this.deps.cursors()
        if (dropped !== undefined) this.deps.saveCursors(cursors)
        this.restIfIdle()
    }

    // Rerun paused, or Messages switched off here: what comes meanwhile is never told.
    forgetAll(): void {
        for (const link of this.links.values()) this.untell(link)
        this.links.clear()
        if (Object.keys(this.deps.cursors()).length > 0) this.deps.saveCursors({})
        this.restIfIdle()
    }

    // The app quits: the places stay.
    stop(): void {
        for (const link of this.links.values()) this.untell(link)
        this.links.clear()
        this.restIfIdle()
    }

    private restIfIdle(): void {
        if (this.links.size > 0 || !this.checker) return
        clearInterval(this.checker)
        this.checker = null
        this.deps.request('messages.unwatch').catch(err => console.warn('[messages] unwatch', err))
    }

    private untell(link: Link): void {
        if (link.timer) clearTimeout(link.timer)
        link.timer = null
        link.told = null
    }

    private moveTo(computerId: string, row: number): void {
        if (this.deps.cursors()[computerId] !== row) this.deps.saveCursors({ ...this.deps.cursors(), [computerId]: row })
    }

    private readLater(computerId: string, link: Link, delay: number): void {
        if (link.timer) clearTimeout(link.timer)
        link.timer = setTimeout(() => {
            this.untell(link)
            void this.read(computerId)
        }, delay)
    }

    private async read(computerId: string): Promise<void> {
        const link = this.links.get(computerId)
        if (!link || link.told) return
        if (link.reading) {
            link.again = true
            return
        }
        link.reading = true
        try {
            do {
                link.again = false
                while (await this.readOnce(computerId, link));
            } while (link.again && !link.told)
        } catch (err) {
            console.warn('[messages] not read', err)
        } finally {
            link.reading = false
        }
    }

    // True when there may be more to read right away.
    private async readOnce(computerId: string, link: Link): Promise<boolean> {
        const after = this.deps.cursors()[computerId]
        const answer = await this.deps.request('messages.since', { ...(after === undefined ? {} : { after }), contacts: this.deps.namesAllowed() })
        if (this.links.get(computerId) !== link || link.told) return false
        const last = Number(answer.last)
        // The first time, and when the database was replaced by a shorter one: from here on.
        if (after === undefined || last < after) {
            this.moveTo(computerId, last)
            return false
        }
        const items = (Array.isArray(answer.items) ? answer.items : []).filter(isRecord) as unknown as HelperMessage[]
        for (const item of items) {
            const age = this.now() - Date.parse(item.at ?? '')
            if (!item.chat && age < UNFILED_GRACE_MS) {
                this.readLater(computerId, link, UNFILED_RETRY_MS)
                return false
            }
            const message = this.wanted(link.watch, item, age) ? toReceived(item) : null
            if (message) {
                link.told = { id: message.id, row: item.row }
                this.readLater(computerId, link, RESEND_MS)
                this.deps.send(computerId, message)
                return false
            }
            this.moveTo(computerId, item.row)
        }
        if (items.length === 0) this.moveTo(computerId, last)
        return items.length > 0
    }

    private wanted(watch: MessageWatch, item: HelperMessage, age: number): boolean {
        if (!item.chat || !(age < MAX_AGE_MS) || (!item.text && item.attachments.length === 0)) return false
        if (item.own && this.sent.some(sent => sent.text === item.text && this.now() - sent.at < SENT_MEMORY_MS)) return false
        return watchesMessage(watch, { chatId: item.chat, service: item.service })
    }
}
