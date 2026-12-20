import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { WebSocketServer } from 'ws'

const RS = '\x1e'
let origin = ''

vi.mock('./endpoints.js', () => ({ copilotEndpoint: (real: string) => real.replace('wss://substrate.office.com', origin) }))

const { chathubTurn, CopilotTransportError, newCopilotConversation } = await import('./chathub.js')

// How the turn ends on the server side, keyed by the message sent.
type Ending = 'completes' | 'drops'

const server = new WebSocketServer({ port: 0 })

beforeAll(() => {
    origin = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`
    server.on('connection', socket => {
        socket.on('message', data => {
            for (const chunk of data.toString().split(RS).filter(Boolean)) {
                const frame = JSON.parse(chunk) as { protocol?: string; target?: string; arguments?: Array<{ message: { text: Ending } }> }
                if (frame.protocol) socket.send(`{}${RS}`)
                if (frame.target !== 'chat') continue
                socket.send(JSON.stringify({ type: 1, target: 'update', arguments: [{ messages: [{ author: 'bot', messageId: 'm1', text: '```fs_write\npath: a.md\ncontent: |\n  half' }] }] }) + RS)
                if (frame.arguments?.[0]?.message.text === 'drops') return void socket.close()
                socket.send(JSON.stringify({ type: 2, invocationId: '0', item: { result: { value: 'Success' }, messages: [{ author: 'bot', messageId: 'm1', text: 'All done.' }] } }) + RS)
                socket.close()
            }
        })
    })
})

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())))

const claims = Buffer.from(JSON.stringify({ oid: 'user', tid: 'tenant' })).toString('base64url')
const turn = (text: Ending) => chathubTurn(newCopilotConversation(), { accessToken: `head.${claims}.sig`, agentId: null, tone: 'magic', text })

describe('a turn of Copilot chathub', () => {
    it('ends on the completion frame', async () => {
        await expect(turn('completes')).resolves.toMatchObject({ text: 'All done.', result: { value: 'Success' } })
    })

    it('fails when the connection closes before the turn ended, rather than keep half a reply', async () => {
        await expect(turn('drops')).rejects.toBeInstanceOf(CopilotTransportError)
    })
})
