import { z } from 'zod'

import { RERUN_TIERS, type RerunTier } from './agent.js'

// Where the coworkers of an organization's workspaces get their models from. `rerun_credit`: the
// Rerun models, paid by the credit the organization hands out. `own_key`: the organization's own
// OpenRouter key, called by the hub for them; the credit then only pays for paid data.
export const ORGANIZATION_MODEL_SOURCES = ['rerun_credit', 'own_key'] as const
export type OrganizationModelSource = (typeof ORGANIZATION_MODEL_SOURCES)[number]

// An OpenRouter model id, `vendor/model`, with an optional `:variant`.
export const openRouterModelIdSchema = z
    .string()
    .trim()
    .max(120)
    .regex(/^[a-z0-9][\w.-]*\/[\w.:-]+$/i, 'An OpenRouter model id, like anthropic/claude-sonnet-4.5')

// The model behind each Rerun tier the coworkers already pick from. A tier left out keeps Rerun's.
export const organizationModelTiersSchema = z.object(Object.fromEntries(RERUN_TIERS.map(tier => [tier, openRouterModelIdSchema.nullable().optional()])) as Record<RerunTier, z.ZodOptional<z.ZodNullable<typeof openRouterModelIdSchema>>>)
export type OrganizationModelTiers = z.infer<typeof organizationModelTiersSchema>

export const ORGANIZATION_MODEL_CAP_MAX_USD = 100_000

export const organizationModelsSchema = z.object({
    source: z.enum(ORGANIZATION_MODEL_SOURCES),
    // The last 4 characters of the key, null without one. The key itself never leaves the hub.
    keyHint: z.string().nullable(),
    // Why OpenRouter refused the key on its last call, null while it works.
    keyError: z.string().nullable(),
    tiers: organizationModelTiersSchema,
    // How much one workspace may spend of the key in a calendar month, in dollars. Null: no cap.
    monthlyCapUsd: z.number().positive().max(ORGANIZATION_MODEL_CAP_MAX_USD).nullable(),
})
export type OrganizationModels = z.infer<typeof organizationModelsSchema>

export const updateOrganizationModelsSchema = z.object({
    source: z.enum(ORGANIZATION_MODEL_SOURCES).optional(),
    // A new key, or null to remove it (which puts the organization back on the Rerun credit).
    key: z.string().trim().min(10).max(300).nullable().optional(),
    tiers: organizationModelTiersSchema.optional(),
    monthlyCapUsd: z.number().positive().max(ORGANIZATION_MODEL_CAP_MAX_USD).nullable().optional(),
})
export type UpdateOrganizationModels = z.infer<typeof updateOrganizationModelsSchema>
