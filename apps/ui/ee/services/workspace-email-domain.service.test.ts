import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NORDLYS, organizationWorld, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'

type ResendStatus = 'not_started' | 'verified' | 'failed' | 'partially_failed'

const mocks = vi.hoisted(() => ({ resend: null as unknown, mx: new Map<string, string[]>() }))
vi.mock('@/lib/email/client', async importOriginal => ({ ...(await importOriginal<object>()), getResendDomainsClient: () => mocks.resend }))
vi.mock('node:dns/promises', () => ({
    resolveMx: async (domain: string) => {
        const exchanges = mocks.mx.get(domain)
        if (!exchanges) throw Object.assign(new Error('no MX'), { code: 'ENODATA' })
        return exchanges.map(exchange => ({ exchange, priority: 10 }))
    },
}))

const { checkWorkspaceCoworkerDomain, checkWorkspaceCoworkerDomains, readWorkspaceCoworkerDomain, releaseWorkspaceCoworkerDomain, removeWorkspaceCoworkerDomain, setWorkspaceCoworkerDomain, verifiedWorkspaceCoworkerDomain, workspacesOfCoworkerDomains } = await import('./workspace-email-domain.service')

// Acme pays its plan, Rival too, Trial has not paid yet; Client belongs to an organization.
const ACME = 41
const RIVAL = 42
const TRIAL = 43
const CLIENT = 44
const DOMAIN = 'agents.acme.com'
const RECORDS = [
    { record: 'DKIM', name: 'resend._domainkey.agents', value: 'p=MIGf', type: 'TXT', ttl: 'Auto', status: 'not_started' },
    { record: 'Receiving', name: 'agents', value: 'inbound-smtp.eu-west-1.amazonaws.com', type: 'MX', ttl: 'Auto', status: 'not_started', priority: 10 },
]

let world: OrganizationWorld
let onResend: Map<string, { name: string; status: ResendStatus }>

function fakeResend() {
    let next = 0
    return {
        post: vi.fn(async (_path: string, { name }: { name: string }) => {
            const id = `rd-${++next}`
            onResend.set(id, { name, status: 'not_started' })
            return { data: { id, name, status: 'not_started', records: RECORDS }, error: null }
        }),
        domains: {
            create: vi.fn(),
            get: vi.fn(async (id: string) => {
                const domain = onResend.get(id)
                return domain ? { data: { id, ...domain, records: RECORDS }, error: null } : { data: null, error: { name: 'not_found', message: 'Domain not found' } }
            }),
            verify: vi.fn(async (id: string) => ({ data: { id }, error: null })),
            remove: vi.fn(async (id: string) => (onResend.delete(id) ? { data: { id, deleted: true }, error: null } : { data: null, error: { name: 'not_found', message: 'Domain not found' } })),
        },
    }
}

const resend = () => mocks.resend as ReturnType<typeof fakeResend>
const db = () => world.client as never
const row = (workspaceId = ACME) => world.rows('workspace_email_domains').find(domain => domain.workspace_id === workspaceId) as Record<string, string>
const resendSays = (status: ResendStatus) => onResend.set(row().resend_domain_id, { name: DOMAIN, status })
const check = () => {
    row().last_checked_at = '2026-01-01T00:00:00Z'
    return checkWorkspaceCoworkerDomain(db(), ACME)
}

beforeEach(() => {
    vi.stubEnv('ORGANIZATION_ROOT_DOMAIN', 'rerun.work')
    vi.stubEnv('PUBLISH_HOST', 'rerun.site')
    onResend = new Map()
    mocks.resend = fakeResend()
    mocks.mx = new Map()
    const own = { organization_id: null, plan: 'base' }
    world = organizationWorld(
        {
            workspaces: [workspaceRow(ACME, own), workspaceRow(RIVAL, own), workspaceRow(TRIAL, { ...own, subscription_status: 'trialing' }), workspaceRow(CLIENT)],
            organization_email_domains: [{ id: 'org-domain', organization_id: NORDLYS, purpose: 'coworkers', domain: 'agents.nordlys.no', resend_domain_id: 'rd-org', records: [], status: 'verified', problem: null, verified_at: null, last_checked_at: null, created_at: '2026-12-01T00:00:00Z' }],
            workspace_email_domains: [],
        },
        (table, calls) => {
            const insert = calls.find(call => call.method === 'insert')
            if (table === 'workspace_email_domains' && insert) Object.assign(insert.args[0] as object, { id: `wd-${Math.random()}`, last_checked_at: null, verified_at: null, problem: null, created_at: new Date().toISOString() })
        },
    )
    return () => vi.unstubAllEnvs()
})

describe('adding a domain', () => {
    it('adds it on Resend to receive as well as send, waiting for its records', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, ' Agents.Acme.com. ')
        expect(resend().post).toHaveBeenCalledExactlyOnceWith('/domains', { name: DOMAIN, region: 'eu-west-1', capabilities: { sending: 'enabled', receiving: 'enabled' } })
        expect(await readWorkspaceCoworkerDomain(db(), ACME)).toEqual({
            domain: DOMAIN,
            status: 'pending',
            problem: null,
            records: [
                { type: 'TXT', name: 'resend._domainkey.agents', value: 'p=MIGf', priority: null },
                { type: 'MX', name: 'agents', value: 'inbound-smtp.eu-west-1.amazonaws.com', priority: 10 },
            ],
            lastCheckedAt: null,
        })
        expect(await verifiedWorkspaceCoworkerDomain(db(), ACME)).toBeNull()
    })

    it('takes a root domain that receives no mail yet', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, 'acme.com')
        expect(row().domain).toBe('acme.com')
    })

    it('refuses a domain whose mail lands in a mailbox, but not one already pointed at Resend', async () => {
        mocks.mx.set('acme.com', ['aspmx.l.google.com'])
        await expect(setWorkspaceCoworkerDomain(db(), ACME, 'acme.com')).rejects.toMatchObject({ code: 'coworkerDomainReceivesMail', params: { domain: 'acme.com' } })
        expect(resend().post).not.toHaveBeenCalled()
        mocks.mx.set(DOMAIN, ['inbound-smtp.eu-west-1.amazonaws.com.'])
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        expect(row().domain).toBe(DOMAIN)
    })

    it.each([
        ['not a domain', 'domainInvalid'],
        ['mail.rerun.build', 'domainReserved'],
        ['acme.rerun.work', 'domainReserved'],
    ])('refuses %s', async (domain, code) => {
        await expect(setWorkspaceCoworkerDomain(db(), ACME, domain)).rejects.toMatchObject({ code })
    })

    it('keeps one per workspace, and a domain to whoever has it, an organization included', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        await expect(setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)).rejects.toMatchObject({ code: 'domainAlreadyAdded' })
        await expect(setWorkspaceCoworkerDomain(db(), ACME, 'team.acme.com')).rejects.toMatchObject({ code: 'coworkerDomainAlreadySet' })
        await expect(setWorkspaceCoworkerDomain(db(), RIVAL, DOMAIN)).rejects.toMatchObject({ code: 'domainTaken' })
        await expect(setWorkspaceCoworkerDomain(db(), RIVAL, 'agents.nordlys.no')).rejects.toMatchObject({ code: 'domainTaken' })
        expect(resend().post).toHaveBeenCalledOnce()
    })

    it('waits for a paid plan, and is not offered to a workspace an organization runs', async () => {
        await expect(setWorkspaceCoworkerDomain(db(), TRIAL, DOMAIN)).rejects.toMatchObject({ code: 'coworkerDomainNeedsPaidPlan' })
        await expect(setWorkspaceCoworkerDomain(db(), CLIENT, DOMAIN)).rejects.toMatchObject({ code: 'emailDomainsUnavailable' })
        expect(resend().post).not.toHaveBeenCalled()
    })

    it('is not available without the key that adds domains', async () => {
        mocks.resend = null
        await expect(setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)).rejects.toMatchObject({ code: 'emailDomainsUnavailable' })
    })
})

describe('checking it', () => {
    it('carries the addresses once Resend verified it, and no longer once it failed', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        resendSays('verified')
        await check()
        expect(resend().domains.verify).toHaveBeenCalledOnce()
        expect(row()).toMatchObject({ status: 'verified', problem: null })
        expect(await verifiedWorkspaceCoworkerDomain(db(), ACME)).toBe(DOMAIN)
        expect(await workspacesOfCoworkerDomains(db(), [DOMAIN, 'agents.nordlys.no'])).toEqual(new Map([[DOMAIN, ACME]]))

        resendSays('partially_failed')
        await check()
        expect(row()).toMatchObject({ status: 'error', problem: 'records' })
        expect(await verifiedWorkspaceCoworkerDomain(db(), ACME)).toBeNull()
        expect(await workspacesOfCoworkerDomains(db(), [DOMAIN])).toEqual(new Map())
    })

    it('does not ask Resend again within seconds of the last check', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        await check()
        await checkWorkspaceCoworkerDomain(db(), ACME)
        expect(resend().domains.get).toHaveBeenCalledOnce()
    })

    it('moves on from the page refreshing on its own, without asking Resend to look again', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        resendSays('verified')
        row().last_checked_at = '2026-01-01T00:00:00Z'
        await checkWorkspaceCoworkerDomain(db(), ACME, { askAgain: false })
        expect(resend().domains.verify).not.toHaveBeenCalled()
        expect(row()).toMatchObject({ status: 'verified' })
    })

    it('follows every domain in the hourly check, without asking Resend to look again', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        await setWorkspaceCoworkerDomain(db(), RIVAL, 'mail.rival.io')
        resendSays('verified')
        expect(await checkWorkspaceCoworkerDomains(db())).toEqual({ checked: 2, verified: [DOMAIN], lost: [], failed: [] })
        expect(resend().domains.verify).not.toHaveBeenCalled()
    })
})

describe('removing it', () => {
    it('lets Resend forget it, and the addresses go back to the shared domain', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        resendSays('verified')
        await check()
        await removeWorkspaceCoworkerDomain(db(), ACME)
        expect(onResend.size).toBe(0)
        expect(await verifiedWorkspaceCoworkerDomain(db(), ACME)).toBeNull()
    })

    it('leaves nothing behind when the workspace goes or joins an organization', async () => {
        await setWorkspaceCoworkerDomain(db(), ACME, DOMAIN)
        await releaseWorkspaceCoworkerDomain(db(), ACME)
        expect(onResend.size).toBe(0)
        expect(row()).toBeUndefined()
        await expect(releaseWorkspaceCoworkerDomain(db(), RIVAL)).resolves.toBeUndefined()
    })
})
