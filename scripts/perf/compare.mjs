#!/usr/bin/env node
// Two bench reports side by side: `node scripts/perf/compare.mjs before/report.json after/report.json`.
// Prints a Markdown table of the medians and their change, profile by profile, and writes nothing.

import { readFileSync } from 'node:fs'
import { METRICS } from './stats.mjs'

const [beforePath, afterPath] = process.argv.slice(2)
if (!beforePath || !afterPath) {
    console.error('Usage: node scripts/perf/compare.mjs <before/report.json> <after/report.json>')
    process.exit(1)
}

const before = JSON.parse(readFileSync(beforePath, 'utf8'))
const after = JSON.parse(readFileSync(afterPath, 'utf8'))

function change(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) return '–'
    if (a === 0) return b === 0 ? '0 %' : 'new'
    const percent = Math.round(((b - a) / a) * 100)
    return `${percent > 0 ? '+' : ''}${percent} %`
}

const lines = [`# ${before.label} (${before.commit}) → ${after.label} (${after.commit})`, '']
for (const key of Object.keys(after.summary)) {
    const a = before.summary[key]
    const b = after.summary[key]
    if (!a) continue
    lines.push(`## ${key}`, '', '| Metric | Before (median) | After (median) | Change | Before p75 | After p75 |', '|---|---|---|---|---|---|')
    for (const [name, label] of METRICS) {
        const x = a.metrics[name]
        const y = b.metrics[name]
        lines.push(`| ${label} | ${x.median ?? '–'} | ${y.median ?? '–'} | ${change(x.median, y.median)} | ${x.p75 ?? '–'} | ${y.p75 ?? '–'} |`)
    }
    lines.push('')
}
if (before.journey && after.journey) {
    lines.push('## Journey (lab INP)', '', '| Gesture | Before (ms) | After (ms) | Change |', '|---|---|---|---|')
    for (const gesture of after.journey.gestures) {
        const previous = before.journey.gestures.find((candidate) => candidate.name === gesture.name)
        lines.push(`| ${gesture.name} | ${previous?.worstMs ?? '–'} | ${gesture.worstMs ?? '–'} | ${change(previous?.worstMs, gesture.worstMs)} |`)
    }
    lines.push(`| **Lab INP** | ${before.journey.inpMs ?? '–'} | ${after.journey.inpMs ?? '–'} | ${change(before.journey.inpMs, after.journey.inpMs)} |`, '')
}
console.log(lines.join('\n'))
