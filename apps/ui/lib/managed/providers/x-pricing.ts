import { isRecord } from '@rerun/contracts'
import type { ManagedCharge, ManagedPricing } from '../types'
import { num, str, strList } from './args'

// What the X API bills Rerun's app, per call, in micro-dollars, read on
// https://docs.x.com/x-api/getting-started/pricing (21/12/2026). Reads are billed per resource
// returned, writes per request. Rerun bills them on the workspace's Rerun credit at its margin.
export const X_PRICES = {
    postRead: 5_000,
    userRead: 10_000,
    dmRead: 10_000,
    post: 15_000,
    postWithLink: 200_000,
    dm: 15_000,
    delete: 10_000,
} as const

const X_DEFAULT_PAGE = 10
const X_MAX_PAGE = 100

// X makes a link of any web address, bare domains included, and bills such a post 13 times more. The
// check before the call reads the text the worst way; the bill reads what X stored. A text longer than
// the longest post X takes (Premium) is priced at the worst without being read.
const MAYBE_A_LINK = /https?:\/\/\S|[a-z0-9-]\.[a-z]{2,}\b/i
const X_MAX_POST_CHARS = 25_000
const maybeHasLink = (text: string) => text.length > X_MAX_POST_CHARS || MAYBE_A_LINK.test(text)
// X answers a created post with its text, every link in it shortened through t.co, plus one more t.co
// link at the end for the images it carries.
const STORED_LINKS = /https:\/\/t\.co\//g

export function pageSize(args: Record<string, unknown>): number {
    const asked = num(args, 'maxResults')
    return asked === undefined ? X_DEFAULT_PAGE : Math.min(Math.max(5, Math.floor(asked)), X_MAX_PAGE)
}

type Tool = { operation: string; estimate: (args: Record<string, unknown>) => number; actual: (args: Record<string, unknown>, result: unknown) => number; note: (billed: (cost: number) => string) => string }

const countOf = (value: unknown) => (Array.isArray(value) ? value.length : isRecord(value) ? 1 : 0)
const dataOf = (result: unknown) => (isRecord(result) ? result.data : undefined)
const usersOf = (result: unknown) => (isRecord(result) && isRecord(result.includes) ? result.includes.users : undefined)

// A list of the account's own posts or mentions first reads which account is connected. Not billed: X
// counts a profile once a day, and that one is read on every call.
const postsRead = (withAuthors: boolean): Tool => ({
    operation: 'post_read',
    estimate: args => pageSize(args) * (X_PRICES.postRead + (withAuthors ? X_PRICES.userRead : 0)),
    actual: (_args, result) => countOf(dataOf(result)) * X_PRICES.postRead + countOf(usersOf(result)) * X_PRICES.userRead,
    note: billed => `Costs ${billed(X_PRICES.postRead)} per post${withAuthors ? ` and ${billed(X_PRICES.userRead)} per author` : ''} returned.`,
})

const userRead: Tool = {
    operation: 'user_read',
    estimate: () => X_PRICES.userRead,
    actual: (_args, result) => countOf(dataOf(result)) * X_PRICES.userRead,
    note: billed => `Costs ${billed(X_PRICES.userRead)}.`,
}

const TOOLS: Record<string, Tool> = {
    x_get_me: userRead,
    x_get_user: userRead,
    x_get_post: {
        operation: 'post_read',
        estimate: () => X_PRICES.postRead,
        actual: (_args, result) => countOf(dataOf(result)) * X_PRICES.postRead,
        note: billed => `Costs ${billed(X_PRICES.postRead)}.`,
    },
    x_list_my_posts: postsRead(false),
    x_list_mentions: postsRead(true),
    x_list_dms: {
        operation: 'dm_read',
        estimate: args => pageSize(args) * X_PRICES.dmRead,
        actual: (_args, result) => countOf(dataOf(result)) * X_PRICES.dmRead,
        note: billed => `Costs ${billed(X_PRICES.dmRead)} per message returned.`,
    },
    x_create_post: {
        operation: 'post',
        estimate: args => (maybeHasLink(str(args, 'text') ?? '') ? X_PRICES.postWithLink : X_PRICES.post),
        actual: (args, result) => {
            const stored = dataOf(result)
            const links = isRecord(stored) && typeof stored.text === 'string' ? (stored.text.match(STORED_LINKS)?.length ?? 0) : 0
            const imageLinks = (strList(args, 'imageUrls')?.length ?? 0) > 0 ? 1 : 0
            return links > imageLinks ? X_PRICES.postWithLink : X_PRICES.post
        },
        note: billed => `Costs ${billed(X_PRICES.post)}, or ${billed(X_PRICES.postWithLink)} when the text holds a link: X counts any web address, even a bare domain. Leave links out unless the user wants one.`,
    },
    x_send_dm: { operation: 'dm', estimate: () => X_PRICES.dm, actual: () => X_PRICES.dm, note: billed => `Costs ${billed(X_PRICES.dm)}.` },
    x_delete_post: { operation: 'delete', estimate: () => X_PRICES.delete, actual: () => X_PRICES.delete, note: billed => `Costs ${billed(X_PRICES.delete)}.` },
}

function charge(operation: string, costMicros: number): ManagedCharge | null {
    return costMicros > 0 ? { operation, costMicros } : null
}

export const xPricing: ManagedPricing = {
    estimate: (tool, args) => {
        const priced = TOOLS[tool]
        return priced ? charge(priced.operation, priced.estimate(args)) : null
    },
    actual: (tool, args, result) => {
        const priced = TOOLS[tool]
        return priced ? charge(priced.operation, priced.actual(args, result)) : null
    },
    priceNote: (tool, billed) => TOOLS[tool]?.note(billed) ?? null,
    headline: { operation: 'post', costMicros: X_PRICES.post },
}
