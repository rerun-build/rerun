import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import type { Approver } from '@rerun/contracts'
import type { RunContext } from '../../runtime/context.js'
import { hitlAck, requestApprovalTool } from './hitl.js'

type ApprovalTool = { description: string; inputSchema: z.ZodTypeAny; execute: (input: unknown, options: unknown) => Promise<unknown> }

const addressed = (approver: Approver | null) => {
    const agent = { config: { approver } } as unknown as Pick<RunContext['agent'], 'config'>
    return requestApprovalTool({ turnOrder: 'message-first', agent }).request_approval as unknown as ApprovalTool
}

describe('request_approval addressed to one member', () => {
    const can = { id: 'user-can', name: 'Can Demir' }
    const approvals = [{ action: 'Run the migration on the production database' }]

    it('leaves the card to whoever is in the chat without an approver', async () => {
        const tool = addressed(null)
        expect(tool.description).not.toContain('approverId')
        await expect(tool.execute({ approvals }, {})).resolves.toEqual(hitlAck('message-first'))
    })

    it('tells the coworker who answers, by name and by id', () => {
        const tool = addressed(can)
        expect(tool.description).toContain('Only Can Demir answers your approvals')
        expect(tool.description).toContain('"user-can"')
        expect(tool.inputSchema.safeParse({ approvals, approverId: null }).success).toBe(true)
    })

    it('delivers only a card that names the approver', async () => {
        const tool = addressed(can)
        await expect(tool.execute({ approvals, approverId: 'user-can' }, {})).resolves.toEqual(hitlAck('message-first'))
        await expect(tool.execute({ approvals }, {})).rejects.toThrow('approverId "user-can"')
        await expect(tool.execute({ approvals, approverId: 'user-eylul' }, {})).rejects.toThrow('Can Demir only')
    })
})
