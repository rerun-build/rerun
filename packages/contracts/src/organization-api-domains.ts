import { z } from 'zod'

import { operation } from './organization-api-schemas.js'

// The operations of the organization API on its domains: the addresses its app and its pages answer
// on, and the domains its emails leave from and its coworkers' addresses live on. Assembled into
// `organizationApi`. Every change answers every domain again, records included, so an agent hands the
// whole list of DNS records over in one go.

const dnsRecordSchema = z.object({ type: z.enum(['CNAME', 'TXT']), name: z.string(), value: z.string() })
const emailDnsRecordSchema = z.object({ type: z.enum(['MX', 'TXT', 'CNAME']), name: z.string(), value: z.string(), priority: z.number().int().nullable() })

const domainSchema = z.object({
    id: z.string(),
    hostname: z.string(),
    status: z.enum(['pending', 'active', 'error']),
    problem: z.enum(['noRecord', 'elsewhere', 'noToken', 'taken', 'lookupFailed']).nullable(),
    failing: z.boolean().describe('It was being served and its DNS was last seen pointing elsewhere: it goes out of service after a day of it.'),
    records: z.array(dnsRecordSchema).describe('The records to publish at the DNS host of the domain.'),
    lastCheckedAt: z.string().nullable(),
})

const emailDomainSchema = z.object({
    domain: z.string(),
    address: z.string(),
    status: z.enum(['pending', 'verified', 'error']),
    problem: z.enum(['records', 'removed']).nullable(),
    records: z.array(emailDnsRecordSchema).describe('The records to publish at the DNS host of the domain.'),
    lastCheckedAt: z.string().nullable(),
})

const organizationDomainsSchema = z.object({
    defaultHostname: z.string().nullable().describe('The address the app answers on until a domain of its own is active.'),
    domains: z.array(domainSchema).describe('The domains of the app.'),
    pages: domainSchema.nullable().describe('The domain the published pages of the workspaces go under, one label below it.'),
    pagesDefaultHostname: z.string().nullable(),
    email: z.object({ domain: emailDomainSchema.nullable(), address: z.string().describe('What the emails leave from today.'), available: z.boolean() }),
    coworkerEmail: z.object({ domain: emailDomainSchema.nullable(), current: z.string().describe('The domain the addresses of the coworkers are on today.'), available: z.boolean() }).nullable(),
})

const domainPath = { domainId: z.guid() }
const emailPurposePath = { purpose: z.enum(['sending', 'coworkers']).describe('`sending`: the emails of the app leave from it. `coworkers`: the addresses of the coworkers are on it, and it receives mail.') }

export const domainOperations = {
    getDomains: operation({
        method: 'GET',
        path: '/organization/domains',
        access: 'read',
        description: 'Read the domains of the organization: the domains of the app, the domain of the published pages, the domain the emails leave from and the one the coworkers\' addresses are on, each with its status and the DNS records to publish.',
        response: organizationDomainsSchema,
    }),
    addDomain: operation({
        method: 'POST',
        path: '/organization/domains',
        access: 'write',
        ownerOnly: true,
        description:
            'Add a domain the app answers on (`kind: app`, 10 at most, e.g. `app.your-agency.com`) or the domain the published pages go under (`kind: pages`, one, e.g. `pages.your-agency.com`). Answers every domain with the records to publish; then call checkDomain once they are. Owner keys only.',
        body: z.object({ hostname: z.string().trim().min(1).max(300), kind: z.enum(['app', 'pages']).default('app') }),
        response: organizationDomainsSchema,
    }),
    checkDomain: operation({
        method: 'POST',
        path: '/organization/domains/{domainId}/check',
        access: 'write',
        ownerOnly: true,
        description: 'Look at the DNS of a domain now, rather than at the next hourly check. `status` turns `active` once every record is found. Owner keys only.',
        params: domainPath,
        response: organizationDomainsSchema,
    }),
    removeDomain: operation({
        method: 'DELETE',
        path: '/organization/domains/{domainId}',
        access: 'write',
        ownerOnly: true,
        description: 'Remove a domain: the app or the pages stop answering on it. Owner keys only.',
        params: domainPath,
        response: organizationDomainsSchema,
    }),
    setEmailDomain: operation({
        method: 'PUT',
        path: '/organization/email-domains/{purpose}',
        access: 'write',
        ownerOnly: true,
        description: 'Set the domain the emails leave from (`sending`) or the one the coworkers\' addresses are on (`coworkers`), one each. Answers the records to publish; then call checkEmailDomain. Refused while one is set: remove it first. Owner keys only.',
        params: emailPurposePath,
        body: z.object({ domain: z.string().trim().min(1).max(300) }),
        response: organizationDomainsSchema,
    }),
    checkEmailDomain: operation({
        method: 'POST',
        path: '/organization/email-domains/{purpose}/check',
        access: 'write',
        ownerOnly: true,
        description: 'Ask again whether the records of an email domain are published. `status` turns `verified` once they all are. Owner keys only.',
        params: emailPurposePath,
        response: organizationDomainsSchema,
    }),
    removeEmailDomain: operation({
        method: 'DELETE',
        path: '/organization/email-domains/{purpose}',
        access: 'write',
        ownerOnly: true,
        description: 'Remove an email domain: the emails or the coworkers\' addresses go back to the shared domain. Owner keys only.',
        params: emailPurposePath,
        response: organizationDomainsSchema,
    }),
}
