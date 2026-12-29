import { z } from 'zod'

// The coworkers' domain of a workspace, as the Email page of the settings shows it (RER-1647): the
// shared domain their addresses are on, the workspace's own one and where it stands, and every
// coworker's address today. The mobile app reads it; the domain is added on the web.

// Where a domain on Resend stands, an organization's or a workspace's, and what its last check found wrong.
export const EMAIL_DOMAIN_STATUSES = ['pending', 'verified', 'error'] as const
export type EmailDomainStatus = (typeof EMAIL_DOMAIN_STATUSES)[number]
export const EMAIL_DOMAIN_PROBLEMS = ['records', 'removed'] as const
export type EmailDomainProblem = (typeof EMAIL_DOMAIN_PROBLEMS)[number]

// `agentId` is how the apps name the coworker (`agentAddress`): its row, `foreman` for the Chief of
// Staff. Its face is drawn from it.
export type AddressedCoworker = { agentId: string; name: string; localPart: string }

export const coworkerDomainViewSchema = z.object({
    sharedDomain: z.string(),
    domain: z.object({ domain: z.string(), status: z.enum(EMAIL_DOMAIN_STATUSES), problem: z.enum(EMAIL_DOMAIN_PROBLEMS).nullable() }).nullable(),
    coworkers: z.array(z.object({ agentId: z.string(), name: z.string(), address: z.string() })),
})
export type CoworkerDomainView = z.infer<typeof coworkerDomainViewSchema>
