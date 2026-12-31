import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-triggers-'))

const { describe, expect, it } = await import('vitest')
const { readdir, readFile, writeFile } = await import('node:fs/promises')
const { triggerFile, triggersDir } = await import('../config/paths.js')
const { isSafeSlug, listTriggers, markFired, readTrigger, rotateTriggerToken, setTriggerEnabled, triggerExists, writeTrigger } = await import('./loader.js')

const agentId = 'triggeragent'

describe('isSafeSlug', () => {
    // The slug reaches the loader from a public URL, so anything that could climb out of the
    // triggers directory has to be refused before it is turned into a path.
    it('rejects anything that is not a plain lowercase slug', () => {
        for (const slug of ['../secrets', '..', 'a/b', '/etc/passwd', 'Upper', '-leading', '', 'a'.repeat(65)]) {
            expect(isSafeSlug(slug), slug).toBe(false)
        }
    })

    it('accepts a normal slug', () => {
        for (const slug of ['github-push', 'a', '2fa-check']) {
            expect(isSafeSlug(slug), slug).toBe(true)
        }
    })
})

describe('trigger files', () => {
    it('round-trips through the markdown file', async () => {
        const created = await writeTrigger(agentId, { name: 'GitHub push', description: 'On main', body: 'Review the diff.', methods: ['POST', 'GET'] })
        expect(created.slug).toBe('github-push')
        expect(created.token).toHaveLength(21)

        const read = await readTrigger(agentId, 'github-push')
        expect(read).toEqual(created)
        expect(read.methods).toEqual(['POST', 'GET'])
        expect(read.fireCount).toBe(0)
        expect(read.enabled).toBe(true)
    })

    it('writes a verification and a delivery header only when given', async () => {
        await writeTrigger(agentId, { name: 'Subscribr script', body: 'Write it.' })
        const plain = await readFile(triggerFile(agentId, 'subscribr-script'), 'utf8')
        expect(plain).not.toContain('verification')
        expect(plain).not.toContain('deliveryHeader')

        const verification = { mode: 'hmac' as const, secret: 'SUBSCRIBR_SECRET', header: 'X-Subscribr-Signature', prefix: 'sha256=' }
        await writeTrigger(agentId, { name: 'Subscribr script', body: 'Write it.', verification, deliveryHeader: 'X-Subscribr-Delivery' })
        const kept = await writeTrigger(agentId, { name: 'Subscribr script', body: 'Write it again.' })
        expect(kept).toMatchObject({ verification, deliveryHeader: 'X-Subscribr-Delivery' })
        expect(await readTrigger(agentId, 'subscribr-script')).toMatchObject({ verification, deliveryHeader: 'X-Subscribr-Delivery' })
    })

    it('writes a conversation key only when given, keeps it on a rewrite and clears it on null', async () => {
        await writeTrigger(agentId, { name: 'GitHub issues', body: 'Work the issue.' })
        expect(await readFile(triggerFile(agentId, 'github-issues'), 'utf8')).not.toContain('conversationKey')

        const conversationKey = '{repository.full_name}#{issue.number}'
        await writeTrigger(agentId, { name: 'GitHub issues', body: 'Work the issue.', conversationKey })
        expect(await writeTrigger(agentId, { name: 'GitHub issues', body: 'Work it again.' })).toMatchObject({ conversationKey })
        expect(await readTrigger(agentId, 'github-issues')).toMatchObject({ conversationKey })

        await writeTrigger(agentId, { name: 'GitHub issues', body: 'Work it again.', conversationKey: null })
        expect((await readTrigger(agentId, 'github-issues')).conversationKey).toBeNull()
    })

    it('keeps a block it cannot read through every rewrite, until a verification replaces it', async () => {
        const verification = { mode: 'hmac' as const, secret: 'SUBSCRIBR_SECRET', header: 'X-Subscribr-Signature', prefix: 'sha256=' }
        await writeTrigger(agentId, { name: 'Broken check', body: 'Write it.', verification })
        const raw = await readFile(triggerFile(agentId, 'broken-check'), 'utf8')
        await writeFile(triggerFile(agentId, 'broken-check'), raw.replace('mode: hmac', 'mode: hmac-sha256'))

        const broken = await readTrigger(agentId, 'broken-check')
        expect(broken.verification).toBeNull()
        expect(broken.unreadableVerification).toMatchObject({ mode: 'hmac-sha256', secret: 'SUBSCRIBR_SECRET' })

        await markFired(agentId, 'broken-check', '2026-12-04T10:00:00.000Z')
        await writeTrigger(agentId, { name: 'Broken check', body: 'Write it again.' })
        expect(await readFile(triggerFile(agentId, 'broken-check'), 'utf8')).toContain('mode: hmac-sha256')
        expect((await readTrigger(agentId, 'broken-check')).unreadableVerification).toMatchObject({ mode: 'hmac-sha256' })

        await writeTrigger(agentId, { name: 'Broken check', body: 'Write it again.', verification: null })
        expect(await readFile(triggerFile(agentId, 'broken-check'), 'utf8')).not.toContain('verification')
        expect((await readTrigger(agentId, 'broken-check')).unreadableVerification).toBeUndefined()
    })

    it('reads trust written by hand without a verification as off', async () => {
        await writeTrigger(agentId, { name: 'Hand trust', body: 'Write it.' })
        const raw = await readFile(triggerFile(agentId, 'hand-trust'), 'utf8')
        await writeFile(triggerFile(agentId, 'hand-trust'), raw.replace(/^name: /m, 'trusted: true\nname: '))
        expect((await readTrigger(agentId, 'hand-trust')).trusted).toBe(false)
    })

    it('keeps an effort of its own across an update that names none, and writes none it was not given', async () => {
        await writeTrigger(agentId, { name: 'Stripe refund', body: 'Refund.' })
        expect(await readFile(triggerFile(agentId, 'stripe-refund'), 'utf8')).not.toContain('effort')

        await writeTrigger(agentId, { name: 'Stripe refund', body: 'Refund.', effort: 'medium' })
        const kept = await writeTrigger(agentId, { name: 'Stripe refund', body: 'Refund it.' })
        expect(kept.effort).toBe('medium')
        expect(await readTrigger(agentId, 'stripe-refund')).toMatchObject({ effort: 'medium', body: 'Refund it.' })

        expect((await writeTrigger(agentId, { name: 'Stripe refund', body: 'Refund it.', effort: null })).effort).toBeNull()
    })

    it('defaults to POST only', async () => {
        const created = await writeTrigger(agentId, { name: 'Default methods', body: 'Run.' })
        expect(created.methods).toEqual(['POST'])
    })

    // Rewriting a trigger must not hand out a new URL: every service already calling it would break.
    it('keeps the token across an update', async () => {
        const created = await writeTrigger(agentId, { name: 'Stable token', body: 'One.' })
        const updated = await writeTrigger(agentId, { name: 'Stable token', body: 'Two.' })
        expect(updated.token).toBe(created.token)
        expect(updated.body).toBe('Two.')
        expect(updated.createdAt).toBe(created.createdAt)
    })

    it('issues a new token on rotation', async () => {
        const created = await writeTrigger(agentId, { name: 'Rotate me', body: 'Run.' })
        const rotated = await rotateTriggerToken(agentId, 'rotate-me')
        expect(rotated.token).not.toBe(created.token)
        expect((await readTrigger(agentId, 'rotate-me')).token).toBe(rotated.token)
    })

    it('counts fires and records the last one', async () => {
        await writeTrigger(agentId, { name: 'Counter', body: 'Run.' })
        await markFired(agentId, 'counter', '2026-08-10T10:00:00.000Z')
        await markFired(agentId, 'counter', '2026-08-10T11:00:00.000Z')
        const trigger = await readTrigger(agentId, 'counter')
        expect(trigger.fireCount).toBe(2)
        expect(trigger.lastFiredAt).toBe('2026-08-10T11:00:00.000Z')
    })

    it('refuses a name that slugifies to nothing', async () => {
        await expect(writeTrigger(agentId, { name: '!!!', body: 'Run.' })).rejects.toThrow()
    })

    it('reports an unsafe slug as absent instead of touching the filesystem', () => {
        expect(triggerExists(agentId, '../../../etc/passwd')).toBe(false)
    })

    it('lists what was written', async () => {
        const triggers = await listTriggers(agentId)
        expect(triggers.map(t => t.slug)).toContain('github-push')
    })
})

// A webhook provider like Notion delivers a burst of events at once, and each fire marks the
// trigger. Those writes used to interleave until one of them read an empty file and wrote back a
// trigger with no token, no body and no createdAt: every later call answered 404.
describe('concurrent writes', () => {
    it('keeps the token and the body through a burst of fires, and counts every one', async () => {
        const created = await writeTrigger(agentId, { name: 'Burst', body: 'Handle the event.' })
        await Promise.all(Array.from({ length: 25 }, (_, i) => markFired(agentId, 'burst', `2026-10-16T13:25:${String(i).padStart(2, '0')}.000Z`)))

        const after = await readTrigger(agentId, 'burst')
        expect(after.token).toBe(created.token)
        expect(after.body).toBe('Handle the event.')
        expect(after.createdAt).toBe(created.createdAt)
        expect(after.fireCount).toBe(25)
    })

    it('keeps an edit made while fires are landing', async () => {
        const created = await writeTrigger(agentId, { name: 'Edited mid burst', body: 'Old.' })
        await Promise.all([
            ...Array.from({ length: 10 }, () => markFired(agentId, 'edited-mid-burst', '2026-10-16T13:25:00.000Z')),
            writeTrigger(agentId, { name: 'Edited mid burst', body: 'New.' }),
            ...Array.from({ length: 10 }, () => markFired(agentId, 'edited-mid-burst', '2026-10-16T13:25:01.000Z')),
        ])

        const after = await readTrigger(agentId, 'edited-mid-burst')
        expect(after.token).toBe(created.token)
        expect(after.body).toBe('New.')
        expect(after.fireCount).toBe(20)
    })

    it('leaves no temp file behind', async () => {
        await writeTrigger(agentId, { name: 'Tidy', body: 'Run.' })
        await Promise.all(Array.from({ length: 10 }, () => markFired(agentId, 'tidy', '2026-10-16T13:25:00.000Z')))
        expect((await readdir(triggersDir(agentId))).filter(name => name.endsWith('.tmp'))).toEqual([])
    })

    it('refuses to rewrite a file that has no front matter', async () => {
        await writeTrigger(agentId, { name: 'Emptied', body: 'Run.' })
        await writeFile(triggerFile(agentId, 'emptied'), '')
        await expect(markFired(agentId, 'emptied', '2026-10-16T13:25:00.000Z')).rejects.toThrow(/front matter/)
        expect(await readFile(triggerFile(agentId, 'emptied'), 'utf8')).toBe('')
    })
})

describe('a trigger of messages', () => {
    const messages = { computerId: 'mac1', chats: [{ id: '+15550100', name: 'Alex Morgan', group: false }] }

    it('writes what it listens to only when given, and holds no token', async () => {
        await writeTrigger(agentId, { name: 'Plain webhook', body: 'Run.' })
        expect(await readFile(triggerFile(agentId, 'plain-webhook'), 'utf8')).not.toContain('messages')
        const created = await writeTrigger(agentId, { name: 'iMessage', body: 'Answer.', messages })
        expect(created).toMatchObject({ token: '', messages })
        expect(await readTrigger(agentId, 'imessage')).toEqual(created)
        await expect(rotateTriggerToken(agentId, 'imessage')).rejects.toThrow('no URL')
    })

    it('listens from now on when switched on again or given other conversations, not when its prompt changes', async () => {
        const old = '2026-01-01T00:00:00.000Z'
        const since = async () => (await readTrigger(agentId, 'imessage-since')).messages?.since
        const age = async () => {
            const raw = await readFile(triggerFile(agentId, 'imessage-since'), 'utf8')
            await writeFile(triggerFile(agentId, 'imessage-since'), raw.replace(/since: .+/, `since: '${old}'`))
            expect(await since()).toBe(old)
        }
        await writeTrigger(agentId, { name: 'iMessage since', body: 'Answer.', messages })
        await age()
        await writeTrigger(agentId, { name: 'iMessage since', body: 'Answer briefly.', messages })
        expect(await since()).toBe(old)
        const [first] = messages.chats
        const other = { id: 'another-chat', name: 'Another', group: false }
        await writeTrigger(agentId, { name: 'iMessage since', body: 'Answer.', messages: { ...messages, chats: [first, other] } })
        expect(await since()).not.toBe(old)
        await age()
        await writeTrigger(agentId, { name: 'iMessage since', body: 'Answer.', messages: { ...messages, chats: [other, { ...first, name: 'Renamed' }] } })
        expect(await since()).toBe(old)
        await writeTrigger(agentId, { name: 'iMessage since', body: 'Answer.', messages: { ...messages, chats: null } })
        expect(await since()).not.toBe(old)
        await age()
        await setTriggerEnabled(agentId, 'imessage-since', false)
        await setTriggerEnabled(agentId, 'imessage-since', true)
        expect(await since()).not.toBe(old)
        expect((await readTrigger(agentId, 'imessage-since')).token).toBe('')
    })
})

describe('setTriggerEnabled', () => {
    // An archive ships a trigger off and without its token: switching it on must give it a URL.
    it('issues a token when it turns on a trigger that has none', async () => {
        await writeTrigger(agentId, { name: 'From archive', body: 'Run.', enabled: false })
        const raw = await readFile(triggerFile(agentId, 'from-archive'), 'utf8')
        await writeFile(triggerFile(agentId, 'from-archive'), raw.replace(/^token: .+$/m, "token: ''"))
        expect((await readTrigger(agentId, 'from-archive')).token).toBe('')

        await setTriggerEnabled(agentId, 'from-archive', true)
        const enabled = await readTrigger(agentId, 'from-archive')
        expect(enabled.enabled).toBe(true)
        expect(enabled.token).toHaveLength(21)
    })

    it('keeps the token it already has', async () => {
        const created = await writeTrigger(agentId, { name: 'Toggled', body: 'Run.' })
        await setTriggerEnabled(agentId, 'toggled', false)
        await setTriggerEnabled(agentId, 'toggled', true)
        expect((await readTrigger(agentId, 'toggled')).token).toBe(created.token)
    })
})
