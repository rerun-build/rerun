import { describe, expect, it } from 'vitest'
import { chatAccessRefusal, chatsOfToolParams, CLOSED_CHAT_REFUSAL, listVisibleConversations, messageTypeOf, normalizedKeywords, OPEN_ACCESS, readsChat, REPLIES_OFF_REFUSAL, visibleToolResult, wakesOnKeywords } from './chat-access'

const SITE = '120363000000000001@g.us'
const FAMILY = '120363000000000003@g.us'
const MUM = '33611223344@s.whatsapp.net'

describe('chat access rules', () => {
    it('tells a message by its first file', () => {
        expect(messageTypeOf([])).toBe('text')
        expect(messageTypeOf([{ type: 'audio' }])).toBe('voice')
        expect(messageTypeOf([{ type: 'image', mime_type: 'image/jpeg' }])).toBe('image')
        expect(messageTypeOf([{ type: 'file', name: 'devis.pdf' }])).toBe('document')
        expect(messageTypeOf([{ mime_type: 'application/pdf' }])).toBe('document')
        expect(messageTypeOf([{ type: 'video', mime_type: 'video/mp4' }])).toBeNull()
    })

    it('keeps one spelling of each keyword and matches folded', () => {
        expect(normalizedKeywords([' Devis ', 'dévis', '', 'Urgent'])).toEqual(['Devis', 'Urgent'])
        expect(wakesOnKeywords({ ...OPEN_ACCESS, keywords: ['livraison'] }, 'La LIVRAISON est décalée')).toBe(true)
        expect(wakesOnKeywords({ ...OPEN_ACCESS, keywords: ['livraison'] }, 'Merci')).toBe(false)
        expect(wakesOnKeywords(OPEN_ACCESS, '')).toBe(true)
        expect(wakesOnKeywords({ ...OPEN_ACCESS, keywords: ['مرحبا'] }, 'مَرْحَبًا يا صديقي')).toBe(true)
        expect(wakesOnKeywords({ ...OPEN_ACCESS, keywords: ['שלום'] }, 'שָׁלוֹם לכולם')).toBe(true)
    })

    it('names every chat of a call, by its id and its number', () => {
        expect(chatsOfToolParams({ conversation_id: SITE })).toEqual([SITE])
        expect(chatsOfToolParams({ phone_number: '+33 6 12 34 56 78' })).toEqual(['33612345678@s.whatsapp.net'])
        expect(chatsOfToolParams({ conversation_id: SITE, phone_number: '+33611223344' })).toEqual([SITE, MUM])
        expect(chatsOfToolParams({ message_id: '3EB0' })).toEqual([])
        expect(chatsOfToolParams({ phone_number: 33611223344 })).toBe('unreadable')
        expect(chatsOfToolParams({ conversation_id: ['a', 'b'] })).toBe('unreadable')
        expect(chatsOfToolParams({ phone_number: 'jane' })).toBe('unreadable')
    })

    it('reads every chat but the hidden ones, or only the ones given', () => {
        const allBut = { ...OPEN_ACCESS, hidden: [FAMILY] }
        expect(readsChat(allBut, SITE)).toBe(true)
        expect(readsChat(allBut, FAMILY)).toBe(false)
        expect(readsChat(allBut, null)).toBe(false)
        expect(readsChat({ ...OPEN_ACCESS, chats: [SITE] }, FAMILY)).toBe(false)
        expect(readsChat(OPEN_ACCESS, null)).toBe(true)
    })

    it('refuses a call that also names a chat kept from the coworker, or names one it cannot tell', () => {
        const access = { ...OPEN_ACCESS, chats: [SITE] }
        expect(chatAccessRefusal({ reads: true }, { conversation_id: SITE, phone_number: '+33611223344' }, access)).toBe(CLOSED_CHAT_REFUSAL)
        expect(chatAccessRefusal({ reads: true }, { phone_number: 33611223344 }, access)).toBe(CLOSED_CHAT_REFUSAL)
        expect(chatAccessRefusal({ reads: true }, { phone_number: '+33611223344' }, { ...OPEN_ACCESS, hidden: [MUM] })).toBe(CLOSED_CHAT_REFUSAL)
        expect(chatAccessRefusal({ reads: true }, { phone_number: 33611223344 }, OPEN_ACCESS)).toBeNull()
    })

    it('refuses what writes to a read-only coworker, and a chat outside its list', () => {
        const access = { ...OPEN_ACCESS, chats: [SITE], readOnly: true }
        expect(chatAccessRefusal({}, { conversation_id: SITE }, access)).toBe(REPLIES_OFF_REFUSAL)
        expect(chatAccessRefusal({ reads: true }, { conversation_id: SITE }, access)).toBeNull()
        expect(chatAccessRefusal({ reads: true }, { phone_number: '+33612345678' }, access)).toBe(CLOSED_CHAT_REFUSAL)
        expect(chatAccessRefusal({}, { conversation_id: 'other@g.us' }, OPEN_ACCESS)).toBeNull()
    })

    it('shows nothing of an inbox it cannot read', () => {
        const access = { ...OPEN_ACCESS, chats: [SITE] }
        expect(visibleToolResult('list_conversations', 'unexpected', access)).toEqual({ conversations: [], next_cursor: null })
        expect(visibleToolResult('get_conversation', { messages: [1] }, access)).toEqual({ messages: [1] })
    })

    it('reads further pages until the chats list holds what was asked', async () => {
        const pages: Record<string, unknown> = {
            first: { conversations: [{ conversation_id: FAMILY }], next_cursor: 'p2' },
            p2: { conversations: [{ conversation_id: SITE }, { conversation_id: MUM }], next_cursor: 'p3' },
            p3: { conversations: [{ conversation_id: SITE + 'x' }], next_cursor: 'p4' },
        }
        const asked: unknown[] = []
        const fetchPage = async (params: Record<string, unknown>) => {
            asked.push(params.cursor)
            return pages[typeof params.cursor === 'string' ? params.cursor : 'first']
        }
        const listed = await listVisibleConversations(fetchPage, { count: 2 }, { ...OPEN_ACCESS, chats: [SITE, MUM] })
        expect(listed).toEqual({ conversations: [{ conversation_id: SITE }, { conversation_id: MUM }], next_cursor: 'p3' })
        expect(asked).toEqual([undefined, 'p2'])

        const short = await listVisibleConversations(fetchPage, { count: 5 }, { ...OPEN_ACCESS, chats: [SITE] })
        expect(short.conversations).toEqual([{ conversation_id: SITE }])
        expect(short.next_cursor).toBe('p4')
    })
})
