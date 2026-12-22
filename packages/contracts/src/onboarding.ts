import { z } from 'zod'

// GET /api/v1/onboarding: whether the app walks this workspace through its onboarding, and from where.
// `questions` until the site, the line of work and the role are answered, `setup` once only the trial
// and the machine are left. `waitlisted` when no machine is left to start it on.
export const onboardingStateSchema = z.object({ needed: z.boolean(), stage: z.enum(['questions', 'setup']), waitlisted: z.boolean(), firstName: z.string() })
export type OnboardingState = z.infer<typeof onboardingStateSchema>

// GET /api/v1/onboarding/engine: whether the workspace's machine answers yet.
export const onboardingEngineSchema = z.object({ ready: z.boolean() })
export type OnboardingEngine = z.infer<typeof onboardingEngineSchema>

// POST /api/v1/onboarding/apps: the apps the phone's last question was answered with, slugs of the
// catalog in the order they were picked. They go to the Vault "to connect" once the machine is up.
export const onboardingAppsInputSchema = z.object({ apps: z.array(z.string().trim().min(1).max(80)).max(40) })

// POST /api/v1/members/invites: one address invited, as the web's team step does. `inviteUrl` comes back
// only where no email leaves (a server without email), for the person to pass on.
export const memberInviteInputSchema = z.object({ email: z.string().trim().min(3).max(320) })
export const memberInviteSchema = z.object({ inviteUrl: z.string().nullable() })
// An invitation accepted from its link on the phone: the workspace it joined, to switch to.
export const invitationAcceptedSchema = z.object({ workspaceId: z.number().int() })
