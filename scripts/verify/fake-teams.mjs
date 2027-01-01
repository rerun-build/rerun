// A stand-in for the Microsoft side of Teams (Entra, Graph, Azure Resource Manager, the Bot Connector), so
// the coworkers join Teams, write and answer in `verify:ui` without a Microsoft tenant. The hub reaches it
// through RERUN_TEAMS_MICROSOFT_URL=http://127.0.0.1:<port>, with any value in the other RERUN_TEAMS_*.
//
//   node scripts/verify/fake-teams.mjs <port>
//
// What a walk drives it with:
//   POST /control/say     { bot?, text, channel?, thread?, mention?, from?, id?, tenant? }
//                         someone writes to a coworker: without `channel`, in private; `thread` is the id of its
//                         first message, answered without a mention unless `mention` says so
//   POST /control/click   { bot?, activityId, verb, data, from? }    someone clicks a button of a card it posted
//                         `from` is a person ({ id, name, email, tenantId?, userRole? }), Paul Martin without it
//   GET  /control/state   the Entra apps, the bots, the catalogue, all that was posted in Teams, and the members that were read
//   POST /control/refuse  { publish: true }                          the organization turns new apps down
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.argv[2] ?? 4620)
const BASE = `http://127.0.0.1:${PORT}`
const SERVICE_URL = `${BASE}/connector/`
const TENANT = '11111111-2222-4333-8444-555555555555'
const ORGANIZATION = 'Contoso (test)'
const TEAM = { id: '19:team-sales@thread.tacv2', name: 'Sales', aadGroupId: '66666666-2222-4333-8444-555555555555' }
const CHANNEL = { id: '19:channel-deals@thread.tacv2', name: 'Deals' }
const PAUL = { id: '29:paul', aadObjectId: '77777777-2222-4333-8444-555555555555', name: 'Paul Martin', email: 'paul@contoso.test', userPrincipalName: 'paul@contoso.test', tenantId: TENANT, userRole: 'user' }

const people = new Map([[PAUL.id, PAUL]])

function personOf(from) {
    if (!from) return PAUL
    const person = { aadObjectId: randomUUID(), tenantId: TENANT, userRole: 'user', userPrincipalName: from.email, ...people.get(from.id), ...from }
    people.set(person.id, person)
    return person
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const signingKey = { ...publicKey.export({ format: 'jwk' }), kid: 'fake', use: 'sig', alg: 'RS256', endorsements: ['msteams'] }

const apps = new Map()
// Entra shows an app it just created only after a few seconds, and refuses what is asked about it until then.
const VISIBLE_AFTER_MS = 3_000
const visible = app => !!app && Date.now() - app.createdAt >= VISIBLE_AFTER_MS
const bots = new Map()
const catalogue = new Map()
const posted = []
const memberReads = []
let refusesApps = false
let lastId = Date.now()
const nextId = () => String(++lastId)

const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const unsigned = claims => `${encoded({ alg: 'none' })}.${encoded(claims)}.`

function botFrameworkToken(appId) {
    const seconds = Math.floor(Date.now() / 1000)
    const body = `${encoded({ alg: 'RS256', kid: 'fake' })}.${encoded({ iss: 'https://api.botframework.com', aud: appId, serviceurl: SERVICE_URL, nbf: seconds - 60, exp: seconds + 3600 })}`
    return `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url')}`
}

function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(body === undefined ? '' : JSON.stringify(body))
}

async function readBody(req) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const type = req.headers['content-type'] ?? ''
    if (type.includes('json')) return raw.length ? JSON.parse(raw.toString()) : {}
    if (type.includes('form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw.toString()))
    return raw
}

const botOf = id => (id ? [...bots.values()].find(bot => bot.appId === id || bot.name === id || bot.displayName === id) : [...bots.values()].at(-1))

function activityFor(bot, { text = '', channel = false, thread = null, mention: mentioned = channel && !thread, from, id = nextId(), tenant = TENANT }) {
    const person = personOf(from)
    const mention = `<at>${bot.displayName}</at>`
    const conversation = channel ? { id: `${CHANNEL.id};messageid=${thread ?? id}`, conversationType: 'channel', tenantId: tenant, isGroup: true } : { id: `a:${bot.appId}:${person.aadObjectId}`, conversationType: 'personal', tenantId: tenant }
    return {
        type: 'message',
        id,
        timestamp: new Date().toISOString(),
        serviceUrl: SERVICE_URL,
        channelId: 'msteams',
        from: { id: person.id, name: person.name, aadObjectId: person.aadObjectId },
        recipient: { id: `28:${bot.appId}`, name: bot.displayName },
        conversation,
        text: mentioned ? `${mention} ${text}` : text,
        entities: mentioned ? [{ type: 'mention', text: mention, mentioned: { id: `28:${bot.appId}`, name: bot.displayName } }] : [],
        channelData: { tenant: { id: tenant }, ...(channel ? { team: TEAM, channel: CHANNEL } : {}) },
    }
}

async function deliver(bot, activity) {
    const answer = await fetch(bot.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${botFrameworkToken(bot.appId)}` }, body: JSON.stringify(activity) })
    return { status: answer.status, body: await answer.json().catch(() => null), activityId: activity.id, conversationId: activity.conversation.id }
}

async function control(res, method, path, body) {
    if (path === '/state') return json(res, 200, { organization: ORGANIZATION, apps: [...apps.values()], bots: [...bots.values()], catalogue: [...catalogue.entries()], posted, memberReads })
    if (method !== 'POST') return json(res, 404, {})
    if (path === '/refuse') {
        refusesApps = !!body.publish
        return json(res, 200, { refusesApps })
    }
    const bot = botOf(body.bot)
    if (!bot) return json(res, 409, { error: 'no coworker in Teams' })
    if (path === '/say') return json(res, 200, await deliver(bot, activityFor(bot, body)))
    if (path === '/click') {
        const card = posted.find(item => item.id === body.activityId)
        const click = { type: 'invoke', name: 'adaptiveCard/action', replyToId: body.activityId, value: { action: { type: 'Action.Execute', verb: body.verb, data: body.data } } }
        const thread = /;messageid=(\d+)/.exec(card?.conversation.id ?? '')?.[1] ?? null
        return json(res, 200, await deliver(bot, { ...activityFor(bot, { from: body.from, channel: !!thread, thread }), ...click, ...(card && !thread ? { conversation: { ...card.conversation, conversationType: 'personal' } } : {}) }))
    }
    return json(res, 404, {})
}

function login(res, path, url, body) {
    if (path.endsWith('/oauth2/v2.0/authorize')) {
        const back = new URL(url.searchParams.get('redirect_uri'))
        back.searchParams.set('code', 'fake-code')
        back.searchParams.set('state', url.searchParams.get('state') ?? '')
        res.writeHead(302, { location: back.toString() })
        return res.end()
    }
    const forPerson = body.grant_type !== 'client_credentials'
    return json(res, 200, { token_type: 'Bearer', access_token: `fake-${randomUUID()}`, expires_in: 3600, ...(forPerson ? { refresh_token: 'fake-refresh', id_token: unsigned({ tid: TENANT, preferred_username: 'admin@contoso.test' }) } : {}) })
}

function graph(res, method, path, body) {
    if (path === '/organization') return json(res, 200, { value: [{ displayName: ORGANIZATION }] })
    if (path === '/applications' && method === 'POST') {
        const app = { id: randomUUID(), appId: randomUUID(), displayName: body.displayName, createdAt: Date.now() }
        apps.set(app.id, app)
        return json(res, 201, app)
    }
    if (path === '/servicePrincipals') {
        if (!visible([...apps.values()].find(app => app.appId === body.appId))) return json(res, 403, { error: { code: 'Authorization_RequestDenied', message: 'When using this permission, the backing application of the service principal being created must in the local tenant' } })
        return json(res, 201, { id: randomUUID(), appId: body.appId })
    }
    const application = /^\/applications\/([^/]+)(\/addPassword)?$/.exec(path)
    if (application) {
        if (!visible(apps.get(application[1]))) return json(res, 404, { error: { code: 'Request_ResourceNotFound', message: 'no such app' } })
        if (application[2]) return json(res, 200, { secretText: `fake-secret-${randomUUID()}`, endDateTime: new Date(Date.now() + 730 * 86_400_000).toISOString() })
        if (method === 'DELETE') apps.delete(application[1])
        return json(res, method === 'DELETE' ? 204 : 200, method === 'DELETE' ? undefined : {})
    }
    if (path === '/appCatalogs/teamsApps' && method === 'POST') {
        if (refusesApps) return json(res, 403, { error: { code: 'Forbidden', message: 'Custom apps are blocked' } })
        const id = randomUUID()
        catalogue.set(id, { versions: 1, bytes: body.length })
        return json(res, 201, { id, distributionMethod: 'organization' })
    }
    const entry = /^\/appCatalogs\/teamsApps\/([^/]+)(\/appDefinitions)?$/.exec(path)
    if (entry) {
        const known = catalogue.get(entry[1])
        if (!known) return json(res, 404, { error: { code: 'NotFound', message: 'no such app' } })
        if (method === 'DELETE') catalogue.delete(entry[1])
        else known.versions += 1
        return json(res, method === 'DELETE' ? 204 : 201, method === 'DELETE' ? undefined : { id: entry[1] })
    }
    if (/^\/teams\/[^/]+\/channels\/[^/]+\/messages/.test(path)) return json(res, 200, { value: [] })
    return json(res, 404, { error: { code: 'NotFound', message: path } })
}

function arm(res, method, path, body) {
    const bot = /\/botServices\/([^/]+)(\/channels\/MsTeamsChannel)?$/.exec(path)
    if (!bot) return json(res, 404, { error: { code: 'NotFound', message: path } })
    const [, name, channel] = bot
    if (method === 'DELETE') return json(res, bots.delete(name) ? 200 : 204, {})
    if (channel) {
        if (!bots.has(name)) return json(res, 404, { error: { code: 'ResourceNotFound', message: name } })
        bots.get(name).teams = true
        return json(res, 200, {})
    }
    bots.set(name, { ...bots.get(name), name, appId: body.properties.msaAppId, displayName: body.properties.displayName, endpoint: body.properties.endpoint })
    return json(res, 200, { name })
}

function connector(res, method, path, body) {
    if (path === '/v3/conversations' && method === 'POST') {
        const id = nextId()
        const channelId = body.channelData?.channel?.id
        const conversation = { id: channelId ? `${channelId};messageid=${id}` : `a:${body.members?.[0]?.id}` }
        if (body.activity) posted.push({ id, conversation, ...body.activity })
        return json(res, 201, { id: conversation.id, activityId: id })
    }
    const team = /^\/v3\/teams\/[^/]+(\/conversations)?$/.exec(path)
    if (team) return json(res, 200, team[1] ? { conversations: [{ id: TEAM.id, name: null }, CHANNEL] } : TEAM)
    const conversation = /^\/v3\/conversations\/([^/]+)\/(activities|members|pagedmembers)(?:\/([^/]+))?$/.exec(path)
    if (!conversation) return json(res, 404, { error: { code: 'NotFound', message: path } })
    const [, id, what, item] = conversation
    // As Microsoft does: who writes in a channel is read by its team, never by the thread.
    if (what === 'members') {
        const roster = decodeURIComponent(id)
        const found = !roster.includes(';messageid=')
        memberReads.push({ roster, found })
        const person = found && people.get(decodeURIComponent(item))
        return person ? json(res, 200, person) : json(res, 404, { error: { code: 'ConversationNotFound', message: roster } })
    }
    if (what === 'pagedmembers') return json(res, 200, { members: [...people.values()] })
    if (method === 'PUT') {
        const known = posted.find(activity => activity.id === decodeURIComponent(item))
        if (known) Object.assign(known, body, { replaced: true })
        return json(res, 200, { id: item })
    }
    const activityId = nextId()
    if (body.type !== 'typing') posted.push({ id: activityId, conversation: { id: decodeURIComponent(id), tenantId: TENANT }, ...body })
    return json(res, 201, { id: activityId })
}

createServer(async (req, res) => {
    const url = new URL(req.url, BASE)
    const [, service] = url.pathname.split('/')
    const path = url.pathname.slice(service.length + 1)
    const body = await readBody(req)
    if (service === 'control') return control(res, req.method, path, body)
    if (service === 'login') return login(res, path, url, body)
    if (service === 'graph') return graph(res, req.method, path.replace(/^\/(v1\.0|beta)/, ''), body)
    if (service === 'arm') return arm(res, req.method, path, body)
    if (service === 'botLogin') return json(res, 200, path.endsWith('/keys') ? { keys: [signingKey] } : { jwks_uri: `${BASE}/botLogin/keys` })
    if (service === 'connector') return connector(res, req.method, path, body)
    return json(res, 404, {})
}).listen(PORT, '127.0.0.1', () => console.log(`fake teams on ${BASE}`))
