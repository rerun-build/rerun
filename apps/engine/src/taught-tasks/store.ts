import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { engineSlug, hasValue, TAUGHT_TASK_NAME_MAX, taughtTaskSchema, type SaveTaughtTask, type TaughtStep, type TaughtTask, type TaughtVersion } from '@rerun/contracts'
import { taughtTaskFile, taughtTasksDir } from '../config/paths.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { badRequest, notFound } from '../lib/errors.js'
import { nowIso } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'

// What a person showed a coworker on its screen, one file per task in the coworker's own folder: a copy or
// an export of the coworker carries it.

const locked = <T>(agentId: string, write: () => Promise<T>): Promise<T> => withKeyedLock(`taught-tasks:${agentId}`, write)

export async function readTaughtTask(agentId: string, slug: string): Promise<TaughtTask | null> {
    const file = taughtTaskFile(agentId, slug)
    if (!existsSync(file)) return null
    try {
        return taughtTaskSchema.parse(JSON.parse(await readFile(file, 'utf8')))
    } catch (err) {
        // Its name only: the message of a JSON error quotes the file, so what a person typed.
        logger.warn({ agent: agentId, task: slug, err: err instanceof Error ? err.name : typeof err }, 'taught task left aside: its file does not read')
        return null
    }
}

export async function listTaughtTasks(agentId: string): Promise<TaughtTask[]> {
    const dir = taughtTasksDir(agentId)
    if (!existsSync(dir)) return []
    const slugs = (await readdir(dir)).filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length))
    const tasks = await Promise.all(slugs.map(slug => readTaughtTask(agentId, slug)))
    return tasks.filter(task => task !== null).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

async function write(agentId: string, task: TaughtTask): Promise<TaughtTask> {
    await mkdir(taughtTasksDir(agentId), { recursive: true })
    await writeFileAtomic(taughtTaskFile(agentId, task.slug), `${JSON.stringify(task, null, 2)}\n`)
    return task
}

// The last button pressed says what the task was for; without one, the site it was done on.
function nameOf(steps: TaughtStep[]): string {
    const named = steps.findLast(step => step.kind === 'click' && step.target) ?? steps.find(step => step.target)
    return named?.target.replace(/\s+/g, ' ').trim().slice(0, TAUGHT_TASK_NAME_MAX) || 'Task'
}

function freeSlug(agentId: string, name: string): string {
    const base = engineSlug(name) || 'task'
    for (let n = 1; ; n++) {
        const slug = n === 1 ? base : `${base}-${n}`
        if (!existsSync(taughtTaskFile(agentId, slug))) return slug
    }
}

// A value shown again in the same field is taken to change each time if it did before.
function changingIn(steps: TaughtStep[], before: TaughtVersion | null): string[] {
    const fields = new Set(before?.steps.filter(step => before.changing.includes(step.id)).map(step => step.target))
    return steps.filter(step => hasValue(step) && fields.has(step.target)).map(step => step.id)
}

// `again`: the task these steps are a new take of. One deleted meanwhile becomes a new task.
export const keepDraft = (agentId: string, steps: TaughtStep[], again?: string): Promise<{ task: TaughtTask; created: boolean }> =>
    locked(agentId, async () => {
        const known = again ? await readTaughtTask(agentId, again) : null
        const now = nowIso()
        const draft = { steps, changing: changingIn(steps, known && (known.saved ?? known.draft)) }
        if (known) return { task: await write(agentId, { ...known, draft, updatedAt: now }), created: false }
        const name = nameOf(steps)
        return { task: await write(agentId, { slug: freeSlug(agentId, name), name, saved: null, draft, createdAt: now, updatedAt: now }), created: true }
    })

export const saveTaughtTask = (agentId: string, slug: string, { name, changing }: SaveTaughtTask): Promise<TaughtTask> =>
    locked(agentId, async () => {
        const task = await readTaughtTask(agentId, slug)
        const version = task?.draft ?? task?.saved
        if (!task || !version) throw notFound('task')
        const values = new Set(version.steps.filter(hasValue).map(step => step.id))
        if (changing.some(id => !values.has(id))) throw badRequest('Only a value typed or picked in the task can change each time.')
        return write(agentId, { ...task, name, saved: { steps: version.steps, changing }, draft: null, updatedAt: nowIso() })
    })

export const deleteTaughtTask = (agentId: string, slug: string): Promise<void> =>
    locked(agentId, async () => {
        const file = taughtTaskFile(agentId, slug)
        if (!existsSync(file)) throw notFound('task')
        await rm(file)
    })

// What an export carries: the task without the values its owner typed as an example, nor the account they signed
// in with. Null for one never saved: nobody went through what it holds.
export function taughtTaskForArchive({ saved, ...task }: TaughtTask): string | null {
    if (!saved) return null
    const steps = saved.steps.map(step => (hasValue(step) && (step.signIn || saved.changing.includes(step.id)) ? { ...step, value: '' } : step))
    return `${JSON.stringify({ ...task, saved: { ...saved, steps }, draft: null }, null, 2)}\n`
}
