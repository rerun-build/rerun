import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    readFileAction: vi.fn(),
}))

vi.mock('@/app/api/_actions/file.actions', () => ({ readFileAction: mocks.readFileAction }))

const { readForemanFileAction } = await import('./foreman-file.actions')

beforeEach(() => {
    mocks.readFileAction.mockReset().mockResolvedValue({ content: 'Q4 targets', truncated: false })
})

describe("a Chief of Staff conversation's attachment", () => {
    it("is read from the Chief of Staff's folder on the machine", async () => {
        await expect(readForemanFileAction('fm-general', 'chat-uploads/notes.md')).resolves.toEqual({ content: 'Q4 targets', truncated: false })
        expect(mocks.readFileAction).toHaveBeenCalledWith(FOREMAN_AGENT_ID, 'chat-uploads/notes.md')
    })

    it('is refused for a session id that is not one', async () => {
        await expect(readForemanFileAction('a/b', 'chat-uploads/notes.md')).rejects.toThrow()
        await expect(readForemanFileAction('../fm-general', 'chat-uploads/notes.md')).rejects.toThrow()
        expect(mocks.readFileAction).not.toHaveBeenCalled()
    })
})
