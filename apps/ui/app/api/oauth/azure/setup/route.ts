import { requireAdminContext } from '@/app/api/_auth/ownership'
import { armRefusal, azureDeploy, azureFinish, azureModelOffer, azureProvision, azureResources, azureSubscriptions } from '@/app/api/_services/azure-setup.service'
import { ARM_TOKEN_COOKIE, armTokenOf, withoutArmToken } from '@/lib/azure/entra'
import { refusalOf } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const accountSchema = z.object({ name: z.string().min(1), resourceGroup: z.string().min(1), region: z.string().min(1) })
const offerModelSchema = z.object({ model: z.string(), format: z.string(), version: z.string(), sku: z.enum(['DataZoneStandard', 'GlobalStandard']), capacity: z.number().int().positive(), available: z.boolean(), anyRegion: z.boolean(), partner: z.boolean(), deployed: z.boolean() })

const stepSchema = z.discriminatedUnion('step', [
    z.object({ step: z.literal('subscriptions') }),
    z.object({ step: z.literal('resources'), subscriptionId: z.string().min(1) }),
    z.object({ step: z.literal('offer'), subscriptionId: z.string().min(1), account: accountSchema.optional() }),
    z.object({ step: z.literal('provision'), subscriptionId: z.string().min(1), account: accountSchema.optional(), creating: z.object({ name: z.string().min(1) }).optional() }),
    z.object({
        step: z.literal('deploy'),
        subscriptionId: z.string().min(1),
        resourceGroup: z.string().min(1),
        account: z.string().min(1),
        models: z.array(offerModelSchema).min(1),
        provider: z.object({ industry: z.string().trim().min(1), organizationName: z.string().trim().min(1), countryCode: z.string().trim().length(2) }).optional(),
    }),
    z.object({ step: z.literal('finish'), subscriptionId: z.string().min(1), resourceGroup: z.string().min(1), account: z.string().min(1), region: z.string().min(1), endpoint: z.url(), name: z.string().trim().min(1), unavailable: z.array(z.string()).default([]) }),
])

// Every step of the set-up after the Microsoft sign-in, on the ARM token that sign-in sealed for this
// admin of this workspace. The last one hands the connection to the machine and drops the token.
export async function POST(req: Request) {
    try {
        await requireFeatureContext('aiProviders')
        const ctx = await requireAdminContext('adminOnlyAiProviders')
        const token = armTokenOf((await cookies()).get(ARM_TOKEN_COOKIE)?.value, { workspaceId: ctx.workspace.id, userId: ctx.userId })
        const input = stepSchema.parse(await req.json())
        switch (input.step) {
            case 'subscriptions':
                return NextResponse.json({ subscriptions: await azureSubscriptions(token) })
            case 'resources':
                return NextResponse.json({ resources: await azureResources(token, input.subscriptionId) })
            case 'offer':
                return NextResponse.json({ models: await azureModelOffer(token, input) })
            case 'provision':
                return NextResponse.json({ resource: await azureProvision(token, input) })
            case 'deploy':
                return NextResponse.json({ results: await azureDeploy(token, input) })
            case 'finish': {
                const done = await azureFinish(ctx.workspace.id, token, input)
                const res = NextResponse.json(done.status === 'connected' ? { status: 'connected', connectionId: done.connection.id } : done)
                return done.status === 'connected' ? withoutArmToken(res) : res
            }
        }
    } catch (err) {
        return NextResponse.json(refusalOf(armRefusal(err), 'azureSetupFailed'), { status: 400 })
    }
}
