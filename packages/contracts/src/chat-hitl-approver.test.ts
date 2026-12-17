import { describe, expect, it } from 'vitest'
import { approvalApproverId } from './chat-hitl-approver.js'

describe('approvalApproverId', () => {
    it('reads the member an approval is addressed to', () => {
        expect(approvalApproverId({ approvals: [{ action: 'Deploy' }], approverId: ' user-can ' })).toBe('user-can')
    })

    it('reads nobody on a card anyone in the chat answers', () => {
        expect(approvalApproverId({ approvals: [{ action: 'Deploy' }] })).toBeNull()
        expect(approvalApproverId({ approverId: '' })).toBeNull()
        expect(approvalApproverId({ approverId: 42 })).toBeNull()
        expect(approvalApproverId(undefined)).toBeNull()
    })
})
