// A "heavy" workspace for the bench: the board, the column and the inbox of a team that has been using
// Rerun for months. Idempotent: the rows carry a `Bench ` name, and a workspace that already has them is
// left as it is.

import { log } from '../verify/shared.mjs'

const BOXES = 3
const COWORKERS_PER_BOX = 10
const SESSIONS = 500
const NOTIFICATIONS = 200
const CHIEF_OF_STAFF_THREADS = 40
const BOX_WIDTH = 16
const BOX_HEIGHT = 8
const BOX_GAP = 2

function must(result, what) {
    if (result.error) throw new Error(`Bench seed: ${what}: ${result.error.message}`)
    return result.data
}

function minutesAgo(minutes) {
    return new Date(Date.now() - minutes * 60_000).toISOString()
}

async function chiefOfStaffAgent(admin, workspaceId) {
    const existing = must(await admin.from('agents').select('id').eq('workspace_id', workspaceId).eq('kind', 'foreman').maybeSingle(), 'read the Chief of Staff')
    if (existing) return existing.id
    const created = must(await admin.from('agents').insert({ workspace_id: workspaceId, name: 'Chief of Staff', kind: 'foreman', engine_agent_id: 'foreman' }).select('id').single(), 'create the Chief of Staff row')
    return created.id
}

export async function seedHeavyWorkspace(admin, { workspaceId, userId }) {
    const { count } = await admin.from('agents').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).like('name', 'Bench %')
    if ((count ?? 0) >= BOXES * COWORKERS_PER_BOX) {
        log(`Workspace ${workspaceId} is already seeded (${count} bench coworkers).`)
        return
    }

    const boxes = must(
        await admin
            .from('spaces')
            .insert(
                Array.from({ length: BOXES }, (_, index) => {
                    const colStart = index * (BOX_WIDTH + BOX_GAP)
                    return { workspace_id: workspaceId, name: `Bench box ${index + 1}`, col_start: colStart, col_end: colStart + BOX_WIDTH - 1, row_start: 0, row_end: BOX_HEIGHT - 1 }
                }),
            )
            .select('id, col_start'),
        'create the Boxes',
    )

    const coworkers = must(
        await admin
            .from('agents')
            .insert(
                boxes.flatMap((box, boxIndex) =>
                    Array.from({ length: COWORKERS_PER_BOX }, (_, index) => ({
                        workspace_id: workspaceId,
                        space_id: box.id,
                        name: `Bench ${boxIndex * COWORKERS_PER_BOX + index + 1}`,
                        col: box.col_start + 1 + (index % 5) * 3,
                        row: 1 + Math.floor(index / 5) * 3,
                    })),
                ),
            )
            .select('id, space_id'),
        'create the coworkers',
    )

    const sessions = Array.from({ length: SESSIONS }, (_, index) => {
        const coworker = coworkers[index % coworkers.length]
        return {
            agent_id: coworker.id,
            engine_session_id: `bench-${workspaceId}-${index}`,
            title: `Bench conversation ${index + 1}`,
            kind: 'thread',
            last_message: 'A reply long enough to look like a real preview of what the coworker said last.',
            last_message_at: minutesAgo(index * 7),
            created_at: minutesAgo(index * 7 + 30),
        }
    })
    for (let start = 0; start < sessions.length; start += 100) must(await admin.from('sessions').insert(sessions.slice(start, start + 100)), 'create the conversations')

    const foremanId = await chiefOfStaffAgent(admin, workspaceId)
    must(
        await admin.from('sessions').insert(
            Array.from({ length: CHIEF_OF_STAFF_THREADS }, (_, index) => ({
                agent_id: foremanId,
                owner_user_id: userId,
                engine_session_id: `bench-foreman-${workspaceId}-${index}`,
                title: `Bench thread ${index + 1}`,
                kind: 'thread',
                last_message: 'What the Chief of Staff said last in this thread.',
                last_message_at: minutesAgo(index * 45),
                created_at: minutesAgo(index * 45 + 10),
            })),
        ),
        'create the Chief of Staff threads',
    )

    must(
        await admin.from('notifications').insert(
            Array.from({ length: NOTIFICATIONS }, (_, index) => {
                const coworker = coworkers[index % coworkers.length]
                return { workspace_id: workspaceId, agent_id: coworker.id, space_id: coworker.space_id, message: `Bench run ${index + 1} finished`, kind: 'info', event: 'agent.schedule.completed', engine_session_id: `bench-${workspaceId}-${index}`, recipients: [userId], created_at: minutesAgo(index * 11) }
            }),
        ),
        'create the notifications',
    )
    log(`Seeded workspace ${workspaceId}: ${BOXES} Boxes, ${coworkers.length} coworkers, ${SESSIONS} conversations, ${CHIEF_OF_STAFF_THREADS} Chief of Staff threads, ${NOTIFICATIONS} notifications.`)
}
