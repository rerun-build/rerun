import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAttachmentTicket } from '@/lib/apps/attachments'
import { LinkupError, runAction } from '@/lib/apps/linkup/client'
import { missingRequired, toolParams, type AppToolContext } from '@/lib/apps/tools'
import { fetchRawFile } from '@/lib/engine/client'
import { WHATSAPP_TOOLS, isNewConversation } from './tools'

vi.mock('@/lib/apps/linkup/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/linkup/client')>()), runAction: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ fetchRawFile: vi.fn() }))

const tool = (name: string) => WHATSAPP_TOOLS.find(candidate => candidate.name === name)!

describe('the WhatsApp tool set', () => {
    it('never hands the coworker the account itself: no login, no checkpoint, no account deletion, no webhook', () => {
        for (const candidate of WHATSAPP_TOOLS) expect(candidate.action).not.toMatch(/login|checkpoint|account|webhook/)
        expect(new Set(WHATSAPP_TOOLS.map(candidate => candidate.name)).size).toBe(WHATSAPP_TOOLS.length)
    })

    it('meters every message, and a first one twice', async () => {
        const send = tool('send_message')
        expect(send.quota?.action).toBe('message')
        vi.mocked(runAction).mockReset().mockResolvedValue({ total_message_count: 0, messages: [] })
        await expect(send.extraQuota!('acc', { phone_number: '+33612345678', message_text: 'Hi' })).resolves.toBe('new_conversation')
    })

    it('writes in a group by its conversation_id, which is never a new conversation', async () => {
        const send = tool('send_message')
        vi.mocked(runAction).mockReset()
        expect(toolParams(send, { conversation_id: '120363431168837418@g.us', message_text: 'Hi all' })).toEqual({ conversation_id: '120363431168837418@g.us', message_text: 'Hi all' })
        expect(missingRequired(send, toolParams(send, { conversation_id: '120363431168837418@g.us', message_text: 'Hi all' }))).toEqual([])
        await expect(send.extraQuota!('acc', { conversation_id: '120363431168837418@g.us', message_text: 'Hi all' })).resolves.toBeNull()
        expect(runAction).not.toHaveBeenCalled()
    })

    it('keeps only the declared parameters', () => {
        const send = tool('send_message')
        expect(toolParams(send, { phone_number: '+33612345678', message_text: 'Hi', account_id: 'someone-else' })).toEqual({ phone_number: '+33612345678', message_text: 'Hi' })
    })

    it('posts a Status through Linkup content, unmetered, with only its own parameters', () => {
        const post = tool('post_status')
        expect([post.category, post.action, post.quota]).toEqual(['content', 'create', undefined])
        expect(toolParams(post, { message: 'Open today', background_color: '#25D366', font: 0, account_id: 'someone-else' })).toEqual({
            message: 'Open today',
            background_color: '#25D366',
            font: 0,
        })
        expect(missingRequired(post, toolParams(post, { file: 'https://example.com/promo.jpg' }))).toEqual([])
    })

    it('lists the chats and reads a group by its conversation_id', () => {
        expect(tool('list_conversations').action).toBe('list_inbox')
        expect(toolParams(tool('list_conversations'), {})).toEqual({ count: 20 })
        const read = tool('get_conversation')
        expect(missingRequired(read, toolParams(read, { conversation_id: '120363431168837418@g.us' }))).toEqual([])
    })
})

describe('managing chats and groups', () => {
    beforeEach(() => {
        vi.mocked(runAction).mockReset()
    })

    it('meters a forward like a message, and as a new conversation only toward a number', async () => {
        const forward = tool('forward_message')
        expect(forward.quota?.action).toBe('message')
        await expect(forward.extraQuota!('acc', { message_id: 'm1', conversation_id: '120363431168837418@g.us' })).resolves.toBeNull()
        expect(runAction).not.toHaveBeenCalled()
        vi.mocked(runAction).mockResolvedValue({ total_message_count: 0, messages: [] })
        await expect(forward.extraQuota!('acc', { message_id: 'm1', phone_number: '+33612345678' })).resolves.toBe('new_conversation')
    })

    it('creates a group and changes its participants without a limit of its own', () => {
        expect([tool('create_group').quota, tool('create_group').extraQuota]).toEqual([undefined, undefined])
        const participants = tool('update_group_participants')
        expect([participants.quota, participants.extraQuota]).toEqual([undefined, undefined])
        expect(missingRequired(participants, toolParams(participants, { conversation_id: 'g@g.us', participants: ['+33612345678'] }))).toEqual(['operation'])
    })

    it('edits, deletes and reacts to messages, and tidies the chat list', () => {
        expect(['react_to_message', 'edit_message', 'delete_message', 'archive_conversation', 'delete_conversation', 'leave_group'].map(name => tool(name).action)).toEqual([
            'react_message',
            'edit_message',
            'delete_message',
            'archive_conversation',
            'delete_conversation',
            'leave_group',
        ])
    })

    it('reads the profile of a contact by number and the archived chats', () => {
        const profile = tool('get_contact_profile')
        expect([profile.category, profile.action]).toEqual(['profiles', 'get'])
        expect(toolParams(tool('list_conversations'), { archived: true })).toEqual({ archived: true, count: 20 })
    })
})

describe('isNewConversation', () => {
    beforeEach(() => {
        vi.mocked(runAction).mockReset()
    })

    it('counts a number with history as a reply', async () => {
        vi.mocked(runAction).mockResolvedValue({ total_message_count: 12, messages: [{}] })
        await expect(isNewConversation('acc', { phone_number: '+33612345678' })).resolves.toBeNull()
    })

    it('counts an empty chat, or one Linkup has never seen, as a new conversation', async () => {
        vi.mocked(runAction).mockResolvedValue({ total_message_count: 0, messages: [] })
        await expect(isNewConversation('acc', { phone_number: '+33612345678' })).resolves.toBe('new_conversation')
        vi.mocked(runAction).mockRejectedValue(new LinkupError('CHANNEL_ERROR', 'CHAT_NOT_FOUND', 422))
        await expect(isNewConversation('acc', { phone_number: '+33612345678' })).resolves.toBe('new_conversation')
    })

    it('lets a signed-out account fail the call', async () => {
        vi.mocked(runAction).mockRejectedValue(new LinkupError('ACCOUNT_INACTIVE', 'NOT_CONNECTED', 401))
        await expect(isNewConversation('acc', { phone_number: '+33612345678' })).rejects.toThrow('NOT_CONNECTED')
    })

    it('lets a closed linked device fail the call instead of counting a new conversation', async () => {
        vi.mocked(runAction).mockRejectedValue(new LinkupError('CHANNEL_ERROR', 'Connection Closed', 400))
        await expect(isNewConversation('acc', { phone_number: '+33612345678' })).rejects.toThrow('Connection Closed')
    })
})

describe('sending a file of the workspace', () => {
    const send = WHATSAPP_TOOLS.find(candidate => candidate.name === 'send_message')!
    const context: AppToolContext = { slug: 'whatsapp', accountId: 'acc', connectionId: 'conn-1', engineAgentId: 'xg97', engine: async () => ({ baseUrl: 'https://engine.test', apiKey: 'k' }) }
    const pdf = (size = 3) => new Response(new Uint8Array(size), { headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(size) } })
    const sentParams = () => vi.mocked(runAction).mock.calls[0][3] as Record<string, unknown>

    beforeEach(() => {
        vi.stubEnv('APP_ATTACHMENT_URL_SECRET', 'secret')
        vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.rerun.build')
        vi.mocked(runAction).mockReset().mockResolvedValue({ message_id: 'm1' })
        vi.mocked(fetchRawFile).mockReset()
    })

    afterEach(() => vi.unstubAllEnvs())

    it('sends a message without files exactly as before', async () => {
        await send.run!(context, toolParams(send, { phone_number: '+33612345678', message_text: 'Hi', media_links: ['https://example.com/a.pdf'] }))
        expect(runAction).toHaveBeenCalledWith('acc', 'messages', 'send', { phone_number: '+33612345678', message_text: 'Hi', media_links: ['https://example.com/a.pdf'] })
        expect(fetchRawFile).not.toHaveBeenCalled()
    })

    it('lends a file of the shared space to Linkup by a signed link, after the public URLs', async () => {
        vi.mocked(fetchRawFile).mockImplementation(async (_conn, base) => (base === '/shared/files' ? pdf() : new Response('', { status: 404 })))
        await send.run!(context, toolParams(send, { phone_number: '+33612345678', message_text: 'Your quote', files: ['quotes/q4.pdf'], media_links: ['https://example.com/a.png'] }))

        const params = sentParams()
        expect(params).not.toHaveProperty('files')
        const [online, lent] = params.media_links as string[]
        expect(online).toBe('https://example.com/a.png')
        expect(lent).toMatch(/^https:\/\/app\.rerun\.build\/api\/public\/attachments\/[\w-]+\.[\w-]+\/q4\.pdf$/)
        expect(readAttachmentTicket(lent.split('/')[6], 'secret')).toMatchObject({ c: 'conn-1', f: { b: '/shared/files', p: 'quotes/q4.pdf' }, t: 'application/pdf' })
    })

    it('reads an absolute path of its own workspace in its files', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(pdf())
        await send.run!(context, { phone_number: '+33612345678', files: ['/home/rerun/rerun/agents/xg97/workspace/out/invoice.pdf'] })
        expect(vi.mocked(fetchRawFile).mock.calls[0].slice(1)).toEqual(['/agents/xg97/files', 'out/invoice.pdf'])
        expect((sentParams().media_links as string[])[0]).toMatch(/\/invoice\.pdf$/)
    })

    it('sends nothing when a file is missing, too large, or the files are too many', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 404 }))
        await expect(send.run!(context, { phone_number: '+33612345678', files: ['missing.pdf'] })).rejects.toThrow('No file at missing.pdf in your files or the shared space. Nothing was sent.')

        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { headers: { 'Content-Length': String(101 * 1024 * 1024) } }))
        await expect(send.run!(context, { phone_number: '+33612345678', files: ['film.mp4'] })).rejects.toThrow('film.mp4 is over 100 MB')

        await expect(send.run!(context, { phone_number: '+33612345678', files: ['a.pdf'], media_links: Array.from({ length: 10 }, (_, i) => `https://example.com/${i}.pdf`) })).rejects.toThrow('10 files at most')
        expect(runAction).not.toHaveBeenCalled()
    })

    it('reads a single path or a list sent as JSON, and keeps a lone URL', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(pdf())
        await send.run!(context, { phone_number: '+33612345678', files: 'quotes/q4.pdf', media_links: 'https://example.com/a.png' })
        const [online, lent] = sentParams().media_links as string[]
        expect(online).toBe('https://example.com/a.png')
        expect(lent).toMatch(/\/q4\.pdf$/)

        vi.mocked(runAction).mockClear()
        await send.run!(context, { phone_number: '+33612345678', files: '["quotes/q4.pdf"]' })
        expect(sentParams().media_links as string[]).toHaveLength(1)
    })

    it('refuses files that name no path, and sends an empty list as a plain message', async () => {
        await expect(send.run!(context, { phone_number: '+33612345678', files: [42] })).rejects.toThrow('files takes the paths of your files')
        await expect(send.run!(context, { phone_number: '+33612345678', files: ['  '] })).rejects.toThrow('Nothing was sent.')
        expect(runAction).not.toHaveBeenCalled()

        await send.run!(context, { phone_number: '+33612345678', message_text: 'Hi', files: [] })
        expect(runAction).toHaveBeenCalledWith('acc', 'messages', 'send', { phone_number: '+33612345678', message_text: 'Hi' })
    })

    it('warns the message may still arrive when Linkup times out on the files', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(pdf())
        vi.mocked(runAction).mockRejectedValue(new LinkupError('NETWORK_ERROR', 'The operation was aborted due to timeout', 0))
        await expect(send.run!(context, { phone_number: '+33612345678', files: ['q4.pdf'] })).rejects.toThrow('may still arrive. Read the conversation with whatsapp_pro_get_conversation')
    })

    it('sends nothing on an install that cannot sign the link', async () => {
        vi.stubEnv('APP_ATTACHMENT_URL_SECRET', '')
        vi.mocked(fetchRawFile).mockResolvedValue(pdf())
        await expect(send.run!(context, { phone_number: '+33612345678', files: ['q4.pdf'] })).rejects.toThrow('APP_ATTACHMENT_URL_SECRET')
        expect(runAction).not.toHaveBeenCalled()
    })
})
