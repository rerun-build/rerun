// What the scenario files share: the language of a scenario, and what its checks read.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CheckContext } from './scenarios.js'

export type Lang = 'en' | 'fr'

export const inBothLanguages = <T>(name: string, build: (lang: Lang) => T): [string, T][] => [
    [name, build('en')],
    [`${name}-fr`, build('fr')],
]

export const has = (...patterns: RegExp[]) => (ctx: CheckContext) => patterns.every(pattern => pattern.test(ctx.text))

// A file of the coworker's workspace, empty when it was never written.
export function fileOf(ctx: CheckContext, path: string): string {
    const file = resolve(ctx.workspace, path)
    return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

export const fileHas = (path: string, ...patterns: RegExp[]) => (ctx: CheckContext) => {
    const content = fileOf(ctx, path)
    return patterns.every(pattern => pattern.test(content))
}

// `1240.5` as either language writes it: 1,240.50, 1 240,50, 1240.50…
export function amountPattern(amount: number): RegExp {
    const [units, cents] = amount.toFixed(2).split('.') as [string, string]
    const grouped = units.length > 3 ? `${units.slice(0, -3)}[\\s\\u00a0\\u202f,.’']?${units.slice(-3)}` : units
    return new RegExp(`(?<!\\d)${grouped}${cents === '00' ? `(?:[.,]00)?(?![.,]?\\d)` : `[.,]${cents.replace(/0$/, '0?')}(?!\\d)`}`)
}
