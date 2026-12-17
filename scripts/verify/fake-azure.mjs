// A stand-in for Microsoft Entra and Azure Resource Manager, so the Microsoft sign-in of an Azure
// resource runs in `verify:ui` and in tests without an Azure account. The hub reaches it through
// RERUN_AZURE_AUTHORITY=http://127.0.0.1:<port> and RERUN_AZURE_ARM_URL=http://127.0.0.1:<port>/arm.
//
//   node scripts/verify/fake-azure.mjs <port>
//
// Its catalogue and quotas are those of a new pay-as-you-go subscription in Sweden Central, measured on
// 17/12/2026 (apps/ui/lib/azure/__fixtures__). FAKE_AZURE_ENDPOINT and FAKE_AZURE_KEY make the resource
// it creates answer as a real one: the endpoint and the key it hands back.
// FAKE_AZURE_FAIL_FIRST_DEPLOY=1 turns the first deployment down, as Azure does when another one is still
// being made: the set-up fails once, and a second try has to take the same resource up again.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const PORT = Number(process.argv[2] ?? 4610)
const FIXTURES = join(import.meta.dirname, '../../apps/ui/lib/azure/__fixtures__')
const catalog = JSON.parse(readFileSync(join(FIXTURES, 'catalog-swedencentral.json'), 'utf8'))
const usages = JSON.parse(readFileSync(join(FIXTURES, 'usages-swedencentral.json'), 'utf8'))
const SUBSCRIPTION = '00000000-0000-4000-8000-000000000001'

const accounts = new Map()
let failedOnce = false
const deployments = new Map()
// A new subscription: none of its quota taken yet (the fixture was read after a first deployment).
const freeQuota = new Map(usages.value.map(usage => [usage.name.value, usage.limit]))

function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
}

const readBody = req => new Promise(resolve => {
    let text = ''
    req.on('data', chunk => (text += chunk))
    req.on('end', () => resolve(text ? (text.startsWith('{') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text))) : {}))
})

function account(name, state) {
    const endpoint = process.env.FAKE_AZURE_ENDPOINT ?? `https://${name}.services.ai.azure.com`
    return { id: `/subscriptions/${SUBSCRIPTION}/resourceGroups/rerun/providers/Microsoft.CognitiveServices/accounts/${name}`, name, kind: 'AIServices', location: 'swedencentral', properties: { provisioningState: state, customSubDomainName: name, endpoints: { 'AI Foundry API': `${endpoint}/` } } }
}

function deploymentBody(name, entry) {
    return { name, sku: { name: entry.sku, capacity: entry.capacity }, properties: { provisioningState: 'Succeeded', model: entry.model, rateLimits: [{ key: 'request', count: entry.capacity, renewalPeriod: 60 }, { key: 'token', count: entry.capacity * 1000, renewalPeriod: 60 }] } }
}

createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
    const path = url.pathname
    if (path.endsWith('/oauth2/v2.0/authorize')) {
        const back = new URL(url.searchParams.get('redirect_uri'))
        back.searchParams.set('code', 'fake-code')
        back.searchParams.set('state', url.searchParams.get('state') ?? '')
        res.writeHead(302, { location: back.toString() })
        return res.end()
    }
    if (path.endsWith('/oauth2/v2.0/token')) return json(res, 200, { token_type: 'Bearer', access_token: 'fake-arm-token', expires_in: 3600 })
    if (!path.startsWith('/arm/')) return json(res, 404, { error: { code: 'NotFound', message: path } })
    if (req.headers.authorization !== 'Bearer fake-arm-token') return json(res, 401, { error: { code: 'AuthenticationFailed', message: 'bad token' } })

    const arm = path.slice('/arm'.length)
    if (arm === '/subscriptions') return json(res, 200, { value: [{ subscriptionId: SUBSCRIPTION, displayName: 'Contoso (test)', state: 'Enabled' }] })
    if (arm.endsWith('/providers/Microsoft.CognitiveServices') && req.method === 'GET') return json(res, 200, { registrationState: 'Registered' })
    if (/\/resourcegroups\/[^/]+$/i.test(arm)) return json(res, 201, { name: 'rerun', location: 'swedencentral' })
    if (arm.endsWith('/providers/Microsoft.CognitiveServices/accounts')) return json(res, 200, { value: [...accounts.keys()].map(name => account(name, 'Succeeded')) })
    if (arm.endsWith('/usages')) return json(res, 200, { value: usages.value.map(usage => ({ ...usage, currentValue: usage.limit - (freeQuota.get(usage.name.value) ?? 0) })) })
    if (/\/locations\/[^/]+\/models$/.test(arm)) return json(res, 200, catalog)

    const accountMatch = /\/accounts\/([^/]+)(\/.*)?$/.exec(arm)
    if (!accountMatch) return json(res, 404, { error: { code: 'NotFound', message: arm } })
    const [, name, rest = ''] = accountMatch
    if (!rest && req.method === 'PUT') {
        accounts.set(name, { gets: 0 })
        return json(res, 201, account(name, 'Creating'))
    }
    if (!rest && req.method === 'GET') {
        const entry = accounts.get(name)
        if (!entry) return json(res, 404, { error: { code: 'ResourceNotFound', message: name } })
        entry.gets++
        return json(res, 200, account(name, entry.gets > 1 ? 'Succeeded' : 'Creating'))
    }
    if (rest === '/listKeys') return json(res, 200, { key1: process.env.FAKE_AZURE_KEY ?? 'fake-azure-key', key2: 'unused' })
    if (rest === '/deployments') return json(res, 200, { value: [...(deployments.get(name) ?? new Map()).entries()].map(([deployment, entry]) => deploymentBody(deployment, entry)) })
    const deploymentMatch = /^\/deployments\/([^/]+)$/.exec(rest)
    if (deploymentMatch && req.method === 'PUT') {
        const body = await readBody(req)
        const model = catalog.value.map(entry => entry.model).find(entry => entry.name === body.properties.model.name && entry.version === body.properties.model.version)
        const usageName = model?.skus?.find(sku => sku.name === body.sku.name)?.usageName
        if (process.env.FAKE_AZURE_FAIL_FIRST_DEPLOY === '1' && !failedOnce) {
            failedOnce = true
            return json(res, 409, { error: { code: 'RequestConflict', message: 'Another operation is being performed on the parent resource.' } })
        }
        const free = freeQuota.get(usageName) ?? 0
        if (free < body.sku.capacity) return json(res, 400, { error: { code: 'InsufficientQuota', message: `Not enough quota is available to create this deployment. The deployment requires ${body.sku.capacity} quota units, but only ${free} quota units are available.` } })
        freeQuota.set(usageName, free - body.sku.capacity)
        const own = deployments.get(name) ?? new Map()
        own.set(deploymentMatch[1], { sku: body.sku.name, capacity: body.sku.capacity, model: body.properties.model })
        deployments.set(name, own)
        return json(res, 201, deploymentBody(deploymentMatch[1], own.get(deploymentMatch[1])))
    }
    return json(res, 404, { error: { code: 'NotFound', message: arm } })
}).listen(PORT, '127.0.0.1', () => console.log(`fake azure on http://127.0.0.1:${PORT}`))
