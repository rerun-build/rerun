import { z } from 'zod'
import { sleep } from './sleep.js'

// Admin commands of a linked computer, lent or taken back by its owner from another device. The order
// is written on the hub, never on the engine: the computer reads it there with the token of its link,
// so an engine that went wrong can only tell it to read again. The sudo password is in none of this.

// The protocol version that brought `admin.sync`, and with it a computer its owner steers from elsewhere.
export const REMOTE_PROTOCOL_ADMIN_SYNC = 6

const until = z.string().datetime().nullable()

// `until`: the instant it goes off by itself, null for never.
export const remoteAdminChangeSchema = z.object({ on: z.boolean(), until })
export type RemoteAdminChange = z.infer<typeof remoteAdminChangeSchema>

// What the computer tells the hub. `ready`: its password is in its keychain and its owner let their other
// devices turn it on. `on`, `until`: what it does now for this link. `applied`: the last order it dealt with.
export const remoteAdminReportSchema = remoteAdminChangeSchema.extend({ ready: z.boolean(), applied: z.number().int().nonnegative() })
export type RemoteAdminReport = z.infer<typeof remoteAdminReportSchema>

// An order the computer has not dealt with yet. `ageMs` rather than an instant: the two clocks may differ.
const remoteAdminOrderSchema = remoteAdminChangeSchema.extend({ change: z.number().int().positive(), ageMs: z.number().nonnegative() })
export type RemoteAdminOrder = z.infer<typeof remoteAdminOrderSchema>

export const remoteAdminAnswerSchema = z.object({ order: remoteAdminOrderSchema.nullable() })
export type RemoteAdminAnswer = z.infer<typeof remoteAdminAnswerSchema>

// Admin commands of one computer as a screen shows them. `mine`: the person looking linked it, the only
// one who may change this. `pending`: the computer has not dealt with the last change yet.
export const computerAdminSchema = remoteAdminChangeSchema.extend({ mine: z.boolean(), ready: z.boolean(), pending: z.boolean(), ownerName: z.string() })
export type ComputerAdmin = z.infer<typeof computerAdminSchema>

const SETTLE_CHECK_MS = 1_500
const SETTLE_CHECKS = 8

// What the computer did of a change, read until it dealt with it: still `pending` if it has not by then.
// A yes on a card goes out after this only: it starts the run, which would find sudo refused again.
export async function settledAdmin(admin: ComputerAdmin, read: () => Promise<ComputerAdmin | null | undefined>): Promise<ComputerAdmin> {
    let current = admin
    for (let check = 0; current.pending && check < SETTLE_CHECKS; check++) {
        await sleep(SETTLE_CHECK_MS)
        current = (await read().catch(() => null)) ?? current
    }
    return current
}
