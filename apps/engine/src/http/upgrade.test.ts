import { createServer as createHttpServer, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../lib/logger.js'
import { attachUpgradeRouter, refuseUpgrade } from './upgrade.js'

// Written by hand: a WebSocket client normalizes the target before it sends it.
function rawUpgrade(base: string, target: string): Promise<string> {
    const { port } = new URL(base)
    return new Promise((resolve, reject) => {
        const socket = connect(Number(port), '127.0.0.1', () => {
            socket.write(
                `GET ${target} HTTP/1.1\r\n` +
                    'Host: engine\r\n' +
                    'Upgrade: websocket\r\n' +
                    'Connection: Upgrade\r\n' +
                    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
                    'Sec-WebSocket-Version: 13\r\n\r\n',
            )
        })
        let data = ''
        socket.setTimeout(2000, () => {
            socket.destroy()
            resolve(data)
        })
        socket.on('data', chunk => (data += chunk.toString()))
        socket.on('close', () => resolve(data))
        socket.on('error', reject)
    })
}

function get(base: string, path: string): Promise<number | null> {
    const { port } = new URL(base)
    return new Promise(resolve => {
        const socket = connect(Number(port), '127.0.0.1', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: engine\r\nConnection: close\r\n\r\n`))
        let data = ''
        socket.setTimeout(2000, () => {
            socket.destroy()
            resolve(Number(data.match(/^HTTP\/1\.1 (\d+)/)?.[1]) || null)
        })
        socket.on('data', chunk => (data += chunk.toString()))
        socket.on('close', () => resolve(Number(data.match(/^HTTP\/1\.1 (\d+)/)?.[1]) || null))
        socket.on('error', () => resolve(null))
    })
}

// Sends an upgrade, then drops the connection without closing it once the answer comes in.
async function upgradeThenReset(target: string): Promise<void> {
    const accepted = new Promise<Duplex>(resolve => server.once('upgrade', (_request, socket) => resolve(socket)))
    const { port } = new URL(base)
    const client = connect(Number(port), '127.0.0.1', () => client.write(`GET ${target} HTTP/1.1\r\nHost: engine\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`))
    client.on('data', () => client.resetAndDestroy())
    client.on('error', () => {})
    const socket = await accepted
    await vi.waitFor(() => expect(socket.destroyed).toBe(true))
    await new Promise(setImmediate)
}

const statusLine = (response: string) => response.split('\r\n')[0] ?? ''

let server: Server
let base: string

beforeEach(async () => {
    server = createHttpServer((_request, response) => response.end('http'))
    attachUpgradeRouter(server, {
        '/remote/ws': (_request, socket) => refuseUpgrade(socket, '401 Unauthorized'),
        '/broken': () => {
            throw new Error('thrown by the route')
        },
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
})

describe('attachUpgradeRouter', () => {
    it('answers 400 to a target that is not a URL, then serves the next request', async () => {
        for (const target of ['//', '///', '//:80', 'http://[', 'http://x:99999/', '//%']) {
            const response = await rawUpgrade(base, target)
            expect(statusLine(response), `target ${target}`).toContain('400')
        }
        expect(await get(base, '/')).toBe(200)
    })

    it('still routes a known path and refuses an unknown one', async () => {
        expect(statusLine(await rawUpgrade(base, '/remote/ws?ticket=whatever'))).toContain('401')
        expect(statusLine(await rawUpgrade(base, '/does-not-exist'))).toContain('404')
        expect(await get(base, '/')).toBe(200)
    })

    it('answers 400 when a route throws, then serves the next request', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never)
        try {
            expect(statusLine(await rawUpgrade(base, '/broken'))).toContain('400')
            expect(warn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ err: expect.any(Error) }), 'upgrade refused')
        } finally {
            warn.mockRestore()
        }
        expect(await get(base, '/')).toBe(200)
    })

    it('takes a connection dropped by the client as a normal end', async () => {
        const uncaught = vi.fn()
        process.on('uncaughtException', uncaught)
        try {
            for (const target of ['/does-not-exist', '//', '/remote/ws?ticket=whatever']) {
                await upgradeThenReset(target)
                expect(uncaught, `target ${target}`).not.toHaveBeenCalled()
            }
        } finally {
            process.off('uncaughtException', uncaught)
        }
        expect(await get(base, '/')).toBe(200)
    })
})
