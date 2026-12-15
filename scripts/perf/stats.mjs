// Medians and 75th percentiles of the bench runs, and the Markdown table they are read in.

export const METRICS = [
    ['ttfbMs', 'TTFB (ms)'],
    ['fcpMs', 'FCP (ms)'],
    ['lcpMs', 'LCP (ms)'],
    ['totalBlockingMs', 'TBT (ms)'],
    ['longTasksMs', 'Long tasks (ms)'],
    ['bootClickMs', 'Key at 2 s (ms)'],
    ['actionsInFlightAtBootClick', 'Actions queued at 2 s'],
    ['serverActions', 'Server actions'],
    ['lastActionMs', 'Last action (ms)'],
    ['supabaseReads', 'Supabase reads'],
    ['realtimeJoins', 'Realtime joins'],
    ['apiCalls', '/api calls'],
    ['jsTransferredBytes', 'JS transferred (KB)', 1024],
    ['jsDecodedBytes', 'JS decoded (KB)', 1024],
    ['htmlBytes', 'HTML transferred (KB)', 1024],
    ['htmlDecodedBytes', 'HTML decoded (KB)', 1024],
    ['domNodes', 'DOM nodes'],
]

export function percentile(values, p) {
    const sorted = values.filter((value) => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b)
    if (sorted.length === 0) return null
    const rank = (p / 100) * (sorted.length - 1)
    const low = Math.floor(rank)
    const high = Math.ceil(rank)
    return sorted[low] + (sorted[high] - sorted[low]) * (rank - low)
}

export function summarizeRuns(runs) {
    const groups = new Map()
    for (const run of runs) {
        const key = `${run.profile} ${run.path}`
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(run)
    }
    return Object.fromEntries(
        [...groups].map(([key, group]) => [
            key,
            {
                runs: group.length,
                unsettled: group.filter((run) => !run.settled).length,
                metrics: Object.fromEntries(METRICS.map(([name, , unit = 1]) => [name, { median: scaled(percentile(group.map((run) => run[name]), 50), unit), p75: scaled(percentile(group.map((run) => run[name]), 75), unit) }])),
                readsByTable: mergeCounts(group.map((run) => run.readsByTable), group.length),
                apiByPath: mergeCounts(group.map((run) => run.apiByPath), group.length),
            },
        ]),
    )
}

function scaled(value, unit) {
    return value === null ? null : Math.round((value / unit) * 10) / 10
}

// The average count per load, by table or by path: which reads repeat.
function mergeCounts(counts, runs) {
    const total = {}
    for (const count of counts) for (const [key, value] of Object.entries(count ?? {})) total[key] = (total[key] ?? 0) + value
    return Object.fromEntries(Object.entries(total).sort(([, a], [, b]) => b - a).map(([key, value]) => [key, Math.round((value / runs) * 10) / 10]))
}

export function toMarkdown(report) {
    const lines = [`# Perf bench: ${report.label}`, '', `${report.branch} @ ${report.commit}, ${report.at}`, '']
    for (const [key, group] of Object.entries(report.summary)) {
        lines.push(`## ${key} (${group.runs} runs${group.unsettled ? `, ${group.unsettled} not settled` : ''})`, '', '| Metric | Median | p75 |', '|---|---|---|')
        for (const [name, label] of METRICS) lines.push(`| ${label} | ${group.metrics[name].median ?? '–'} | ${group.metrics[name].p75 ?? '–'} |`)
        lines.push('', `Reads per load: ${Object.entries(group.readsByTable).map(([table, count]) => `${table} ${count}`).join(', ') || 'none'}`, '')
        lines.push(`API calls per load: ${Object.entries(group.apiByPath).map(([path, count]) => `${path} ${count}`).join(', ') || 'none'}`, '')
    }
    if (report.journey) {
        lines.push('## Journey (lab INP)', '', '| Gesture | Worst interaction (ms) | Status |', '|---|---|---|')
        for (const gesture of report.journey.gestures) lines.push(`| ${gesture.name} | ${gesture.worstMs ?? '–'} | ${gesture.status} |`)
        lines.push('', `Lab INP (worst gesture, median of passes): ${report.journey.inpMs ?? '–'} ms`, '')
    }
    return lines.join('\n')
}
