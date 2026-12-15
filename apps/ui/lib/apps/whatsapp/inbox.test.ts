import { describe, expect, it } from 'vitest'
import { bareChat, chatsOfInbox, maskedChat } from './inbox'

describe('chats of the WhatsApp inbox', () => {
    it('reads a group and a contact the way Linkup documents them', () => {
        const chats = chatsOfInbox({
            conversations: [
                { conversation_id: '120363@g.us', is_group_chat: true, title: 'Chantier Lyon', unread: 12, last_message: { text: 'Urgent', time: 1_765_791_660_000, sender: { name: 'Karim', is_me: false } } },
                { conversation_id: '33612345678@s.whatsapp.net', participant: { name: 'Maman' }, unread: 0, last_message: { text: '', has_attachments: true, time: 1_765_791_000_000, sender: { name: 'Maman' } } },
                { title: 'no id' },
            ],
        })

        expect(chats).toEqual([
            { id: '120363@g.us', name: 'Chantier Lyon', kind: 'group', unread: 12, last: { text: 'Urgent', type: 'text', author: 'Karim', at: new Date(1_765_791_660_000).toISOString() } },
            { id: '33612345678@s.whatsapp.net', name: 'Maman', kind: 'contact', last: { text: '', at: new Date(1_765_791_000_000).toISOString() } },
        ])
    })

    it('names a contact with no name by its number, and leaves an older group unnamed', () => {
        expect(bareChat('33612345678@s.whatsapp.net')).toEqual({ id: '33612345678@s.whatsapp.net', name: '+33612345678', kind: 'contact' })
        expect(bareChat('120363@g.us')).toEqual({ id: '120363@g.us', name: '', kind: 'group' })
    })

    it('keeps the words of a chat nobody reads on the server', () => {
        const chat = { id: 'c', name: 'Maman', kind: 'contact' as const, last: { text: 'Tu m’appelles ?', author: 'Maman', type: 'text' as const, at: '2026-12-15T09:22:00.000Z' } }
        expect(maskedChat(chat).last).toEqual({ text: '', at: '2026-12-15T09:22:00.000Z', masked: true })
    })
})
