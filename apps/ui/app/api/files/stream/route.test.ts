import { LEGACY_UPLOAD_MAX_BYTES } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FIFTY_MB, OVERSIZED_CHUNK_BYTES, oversizedRequest } from '@/test/oversized-body'

const requirePermission = vi.hoisted(() => vi.fn())
const engine = vi.hoisted(() => ({ streamed: false, uploaded: [] as File[] }))

vi.mock('@/app/api/_auth/ownership', () => ({ AuthorizationError: class AuthorizationError extends Error {} }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: vi.fn() }))
vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: async () => ({ baseUrl: 'http://engine', apiKey: 'k' }) }))
vi.mock('@/lib/engine/client', () => ({
    EngineUploadError: class EngineUploadError extends Error {
        status = 500
    },
    supportsStreamedUploads: async () => engine.streamed,
    forgetEngineCapabilities: vi.fn(),
    uploadFileStream: vi.fn(),
    uploadFile: async (_conn: unknown, _base: string, file: File) => {
        engine.uploaded.push(file)
    },
}))

const { POST } = await import('./route')

beforeEach(() => {
    engine.streamed = false
    engine.uploaded.length = 0
})

describe('POST /api/files/stream to a machine without the streamed route', () => {
    it('stops reading a body past what the older route carries, and uploads nothing', async () => {
        const { request, pulled } = oversizedRequest('http://hub/api/files/stream?scope=shared&name=big.bin', FIFTY_MB)

        const response = await POST(request)

        expect(pulled()).toBeLessThanOrEqual(LEGACY_UPLOAD_MAX_BYTES + 2 * OVERSIZED_CHUNK_BYTES)
        expect(response.status).toBe(409)
        expect(engine.uploaded).toHaveLength(0)
    })

    it('uploads a file under that size', async () => {
        const request = new Request('http://hub/api/files/stream?scope=shared&dir=reports&name=q3.csv', { method: 'POST', body: 'a,b\n1,2\n' })

        const response = await POST(request)

        expect(response.status).toBe(201)
        expect(requirePermission).toHaveBeenCalledWith('brain.edit')
        expect(await response.json()).toEqual({ path: 'reports/q3.csv', bytes: 8 })
        expect(engine.uploaded.map(file => file.name)).toEqual(['q3.csv'])
    })
})
