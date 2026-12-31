import { z } from 'zod'

// The apps of a linked Mac a coworker may use, each one switched on by the person on the Mac itself
// (My account › This computer): the desktop app reaches them through its native helper
// (`apps/desktop-app/native/mac/apps-helper`) and answers the engine's `apps.call`.

export const MAC_APPS = ['reminders', 'notes', 'messages', 'mail', 'contacts', 'calendar'] as const
export const macAppSchema = z.enum(MAC_APPS)
export type MacApp = z.infer<typeof macAppSchema>

// Apple's own names, as a coworker and the system read them (the settings translate theirs).
export const MAC_APP_LABELS: Record<MacApp, string> = { reminders: 'Reminders', notes: 'Notes', messages: 'Messages', mail: 'Mail', contacts: 'Contacts', calendar: 'Calendar' }

export const MAC_PERMISSIONS = ['reminders', 'calendars', 'contacts', 'automation', 'fullDiskAccess'] as const
export type MacPermission = (typeof MAC_PERMISSIONS)[number]

// What macOS has to allow before a coworker reaches each app: EventKit and Contacts ask on their own
// the first time, Notes, Mail and Messages are driven through Automation, and reading Messages needs
// Full Disk Access, which macOS never offers in a prompt.
export const MAC_APP_PERMISSIONS: Record<MacApp, readonly MacPermission[]> = {
    reminders: ['reminders'],
    notes: ['automation'],
    messages: ['automation', 'fullDiskAccess'],
    mail: ['automation'],
    contacts: ['contacts'],
    calendar: ['calendars'],
}

// One app as the desktop app shows it. `icon`: the app's own icon read on the Mac (a data URL), so
// Rerun ships none of Apple's artwork.
export type DesktopMacAppState = { app: MacApp; enabled: boolean; granted: Partial<Record<MacPermission, boolean>>; icon?: string }

const limit = (max: number, fallback: number) => z.number().int().min(1).max(max).default(fallback)
const id = z.string().min(1).max(500)
const instant = z.string().datetime({ offset: true })

// Every call a coworker makes, named `<app>.<verb>`. The writes are in `MAC_APP_WRITES`.
export const macAppCallSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('reminders.lists') }),
    z.object({ action: z.literal('reminders.list'), list: z.string().max(200).optional(), includeCompleted: z.boolean().default(false), limit: limit(200, 50) }),
    z.object({ action: z.literal('reminders.create'), title: z.string().min(1).max(500), list: z.string().max(200).optional(), due: instant.optional(), notes: z.string().max(5000).optional() }),
    z.object({ action: z.literal('reminders.complete'), id }),
    z.object({ action: z.literal('notes.search'), query: z.string().max(200).optional(), limit: limit(100, 20) }),
    z.object({ action: z.literal('notes.read'), id }),
    z.object({ action: z.literal('notes.create'), title: z.string().min(1).max(500), body: z.string().max(50_000), folder: z.string().max(200).optional() }),
    z.object({ action: z.literal('notes.append'), id, text: z.string().min(1).max(50_000) }),
    z.object({ action: z.literal('messages.chats'), limit: limit(100, 20) }),
    z.object({ action: z.literal('messages.read'), chat: id, limit: limit(200, 30) }),
    z.object({ action: z.literal('messages.send'), to: z.string().min(1).max(200), text: z.string().min(1).max(5000) }),
    z.object({ action: z.literal('mail.search'), query: z.string().max(200).optional(), mailbox: z.string().max(200).optional(), limit: limit(50, 20) }),
    z.object({ action: z.literal('mail.read'), id }),
    z.object({ action: z.literal('mail.draft'), to: z.array(z.string().min(1).max(320)).min(1).max(20), cc: z.array(z.string().min(1).max(320)).max(20).optional(), subject: z.string().max(500), body: z.string().max(50_000) }),
    z.object({ action: z.literal('contacts.search'), query: z.string().min(1).max(200), limit: limit(50, 10) }),
    z.object({ action: z.literal('calendar.calendars') }),
    z.object({ action: z.literal('calendar.events'), from: instant, to: instant, calendar: z.string().max(200).optional(), limit: limit(200, 50) }),
    z.object({
        action: z.literal('calendar.create'),
        title: z.string().min(1).max(500),
        start: instant,
        end: instant,
        allDay: z.boolean().default(false),
        calendar: z.string().max(200).optional(),
        location: z.string().max(500).optional(),
        notes: z.string().max(5000).optional(),
    }),
])
export type MacAppCall = z.infer<typeof macAppCallSchema>
export type MacAppAction = MacAppCall['action']

export const MAC_APP_ACTIONS = macAppCallSchema.options.map(option => option.shape.action.value) as readonly MacAppAction[]

// What changes something on the Mac or leaves it (a message sent): approved like a command.
export const MAC_APP_WRITES: ReadonlySet<MacAppAction> = new Set<MacAppAction>(['reminders.create', 'reminders.complete', 'notes.create', 'notes.append', 'messages.send', 'mail.draft', 'calendar.create'])

export const macAppOfAction = (action: MacAppAction): MacApp => action.slice(0, action.indexOf('.')) as MacApp

// A conversation of Messages, by the identifier macOS gives it (a number, an address, or a group's own
// id), the same one whether the last message came as an iMessage or an SMS.
export const messagesChatSchema = z.object({ id, name: z.string().max(300), group: z.boolean().default(false) })
export type MessagesChat = z.infer<typeof messagesChatSchema>

// The same one as the Mac lists it, with the number or address behind a name.
export const macMessagesChatSchema = messagesChatSchema.extend({ handle: z.string().max(500).optional() })
export type MacMessagesChat = z.infer<typeof macMessagesChatSchema>

export const MESSAGES_TRIGGER_MAX_CHATS = 100

// Whether the conversations of a linked Mac can be read now: the Rerun app is on a version that tells the
// messages received (`update` otherwise), not paused, Messages switched on in it (`off`), and macOS lets
// it read them (`permission`).
const messagesChatsStateSchema = z.enum(['ready', 'offline', 'update', 'paused', 'off', 'permission'])
export type MessagesChatsState = z.infer<typeof messagesChatsStateSchema>
export const messagesChatsSchema = z.object({ state: messagesChatsStateSchema, chats: z.array(macMessagesChatSchema) })
export type MessagesChats = z.infer<typeof messagesChatsSchema>

// What one engine wants to hear of from Messages: any iMessage, and whatever arrives in the
// conversations named. Neither: nothing.
export const messageWatchSchema = z.object({ imessage: z.boolean(), chats: z.array(id).max(2000) })
export type MessageWatch = z.infer<typeof messageWatchSchema>

const isIMessage = (service: string): boolean => service.toLowerCase().startsWith('imessage')

export const watchesMessage = (watch: MessageWatch, message: { chatId: string; service: string }): boolean => watch.chats.includes(message.chatId) || (watch.imessage && isIMessage(message.service))

export const RECEIVED_MESSAGE_MAX_CHARS = 10_000
export const RECEIVED_MESSAGE_MAX_ATTACHMENTS = 20

// A message somebody sent to the owner of the Mac. `id` is its guid, the same on every device.
export const receivedMessageSchema = z.object({
    id: z.string().min(1).max(200),
    chat: messagesChatSchema,
    from: z.object({ handle: z.string().max(500), name: z.string().max(300).optional() }),
    service: z.string().max(40),
    text: z.string().max(RECEIVED_MESSAGE_MAX_CHARS),
    attachments: z.array(z.string().max(300)).max(RECEIVED_MESSAGE_MAX_ATTACHMENTS).default([]),
    at: z.string().datetime(),
})
export type ReceivedMessage = z.infer<typeof receivedMessageSchema>
