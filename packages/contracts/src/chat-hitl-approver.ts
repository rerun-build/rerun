// The member an approval card is addressed to (hub user id), when its coworker has one set: no one
// else may answer it.
export function approvalApproverId(input: Record<string, unknown> | undefined): string | null {
    const id = input?.approverId
    return typeof id === 'string' && id.trim() ? id.trim() : null
}
