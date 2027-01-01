#!/usr/bin/env node
// `pnpm i18n:translate [--locale fr] [--ns chat] [--redo] [--accept] [--dry-run] [--max-usd 20]`
// `pnpm i18n:translate [--locale fr] [--ns chat] [--redo] --export <dir>`
// `pnpm i18n:translate --import <dir or answer file> [--dry-run]`
//
// Translates the strings of the English source that are new or changed since the last run (the
// lock keeps a hash of each source string) into every pack, with Claude, then checks each answer:
// same ICU placeholders, an `other` branch, no dash, the glossary kept, not longer than the English
// allows (the copy of rerun.build is held to its length, by language). A failed check is sent back
// once with its reasons; a second failure stops the run. `--redo` translates the chosen strings again
// even when they are current.
//
// `--export` translates nothing: it writes the same work as batch files (the prompt, the entries,
// their length limit), for a translator without an API key (an agent session). Each batch is answered
// in `<batch>.answer.json`, `{ "<namespace>.<key>": "<translation>" }`; `--import` checks the answers
// and writes the ones that pass into the packs and the lock, `--dry-run` only lists what it refuses.
//
// `--accept` translates nothing: it records the strings a person fixed by hand in a pack as current,
// once they pass the same checks.
import Anthropic from '@anthropic-ai/sdk'
import { rerunProblem } from './i18n/brand.mjs'
import {
    contextOf,
    flatten,
    hashOf,
    isEnglishOnly,
    isMarketingKey,
    isPageTitleKey,
    lengthProblem,
    maxLengthOf,
    MESSAGES_DIR,
    metaLengthNote,
    notesFor,
    problemsOf,
    readGlossary,
    readLock,
    readNamespace,
    SOURCE_LOCALE,
    sourceStrings,
    targetLocales,
    translatedNamespaces,
    unflattenLike,
    writeIndexes,
    writeLock,
    writeNamespace,
} from './i18n/catalog.mjs'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { glossaryInstructions, LANGUAGE_NAMES } from '../packages/i18n/src/glossary.ts'
import path from 'node:path'

const MODEL = 'claude-sonnet-5-5'
const INPUT_USD_PER_TOKEN = 2 / 1_000_000
const OUTPUT_USD_PER_TOKEN = 10 / 1_000_000
const BATCH_SIZE = 60
// Pack files translated at once: a new language is ~160 calls, too long one after the other.
const CONCURRENT_JOBS = 6
// An exported batch is what one agent translates in one go.
const EXPORT_MAX_WORDS = 5000
const EXPORT_MAX_KEYS = 400
const ANSWER_SUFFIX = '.answer.json'

function readArgs(argv) {
    const args = { locales: [], namespaces: [], accept: false, redo: false, exportDir: null, importPath: null, dryRun: false, maxUsd: 20 }
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (arg === '--locale') args.locales.push(...argv[++index].split(','))
        else if (arg === '--ns') args.namespaces.push(...argv[++index].split(','))
        else if (arg === '--accept') args.accept = true
        else if (arg === '--redo') args.redo = true
        else if (arg === '--export') args.exportDir = path.resolve(argv[++index])
        else if (arg === '--import') args.importPath = path.resolve(argv[++index])
        else if (arg === '--dry-run') args.dryRun = true
        else if (arg === '--max-usd') args.maxUsd = Number(argv[++index])
        else throw new Error(`Unknown argument ${arg}`)
    }
    return args
}

const args = readArgs(process.argv.slice(2))
const glossary = readGlossary()
const lock = readLock()
const locales = args.locales.length ? args.locales : targetLocales()
const sourceNamespaces = translatedNamespaces().filter(ns => !args.namespaces.length || args.namespaces.includes(ns))

for (const locale of locales) {
    if (!targetLocales().includes(locale)) throw new Error(`${locale} is not in SUPPORTED_LOCALES (packages/i18n/src/locales.ts)`)
    mkdirSync(path.join(MESSAGES_DIR, locale), { recursive: true })
}

// What `pnpm i18n:check` refuses in a pack: the checks of every string, and the length of the copy of
// rerun.build.
function packProblems(check) {
    const length = isMarketingKey(check.key) ? lengthProblem(check) : null
    return length ? [...problemsOf(check), length] : problemsOf(check)
}

// What each pack owes: the keys missing, translated from an older source, or failing a check.
function pendingWork() {
    const work = []
    for (const locale of locales) {
        for (const ns of sourceNamespaces) {
            const tree = readNamespace(SOURCE_LOCALE, ns)
            const source = flatten(tree)
            const translated = flatten(readNamespace(locale, ns))
            const keys = Object.keys(source).filter(key => {
                const id = `${ns}.${key}`
                if (args.redo) return true
                if (translated[key] === undefined || lock[locale]?.[id] !== hashOf(source[key])) return true
                return packProblems({ key: id, source: source[key], translation: translated[key], locale, glossary }).length > 0
            })
            if (keys.length) work.push({ locale, ns, tree, source, translated, keys, context: contextOf(tree) })
        }
    }
    return work
}

function systemPrompt(locale, marketing) {
    return [
        `You translate the user interface strings of Rerun, a SaaS product where AI coworkers do work for a team, from English to ${LANGUAGE_NAMES[locale] ?? locale}.`,
        ...glossaryInstructions(glossary, locale),
        marketing && glossary.copywriting?.length ? `Marketing copy:\n${glossary.copywriting.map(rule => `- ${rule}`).join('\n')}` : '',
        'The strings use ICU MessageFormat. Return one translation per key, with the same keys.',
    ]
        .filter(Boolean)
        .join('\n\n')
}

const PAGE_TITLE_NOTE = 'The title of a page in search results. The English is in headline case; write it with the capitalization titles take in the target language, not the English capitals.'

function contextFor(job, key) {
    const id = `${job.ns}.${key}`
    const notes = [...notesFor(job.context, key), isPageTitleKey(id) ? PAGE_TITLE_NOTE : null, metaLengthNote(id)].filter(Boolean)
    return notes.length ? { context: notes.join(' ') } : {}
}

// A string translated again (`--redo`) carries the translation in place, so its vocabulary stays.
function entryOf(job, key) {
    const maxLength = isMarketingKey(job.ns) ? maxLengthOf(job.source[key], job.locale, glossary) : null
    const current = args.redo ? job.translated[key] : undefined
    return { key, english: job.source[key], ...contextFor(job, key), ...(maxLength === null ? {} : { maxLength }), ...(current === undefined ? {} : { current }) }
}

function userPrompt(job, keys, feedback) {
    const entries = keys.map(key => entryOf(job, key))
    const lines = [`Namespace "${job.ns}". Translate each "english" value.`, JSON.stringify(entries, null, 2)]
    if (feedback.length) lines.push(`Your previous answer failed these checks, fix them:\n${feedback.map(problem => `- ${problem}`).join('\n')}`)
    return lines.join('\n\n')
}

function outputSchema(keys) {
    return {
        type: 'object',
        properties: Object.fromEntries(keys.map(key => [key, { type: 'string' }])),
        required: keys,
        additionalProperties: false,
    }
}

function estimateTokens(text) {
    return Math.ceil(text.length / 3.5)
}

function chunk(list, size) {
    return Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, index * size + size))
}

// A key the English source dropped leaves the lock with it.
function pruneLock() {
    for (const locale of Object.keys(lock)) {
        for (const id of Object.keys(lock[locale])) {
            const [ns, ...rest] = id.split('.')
            if (isEnglishOnly(ns) || sourceStrings(ns)[rest.join('.')] === undefined) delete lock[locale][id]
        }
    }
}

function accept(work) {
    let accepted = 0
    const refused = []
    for (const job of work) {
        for (const key of job.keys) {
            const id = `${job.ns}.${key}`
            const translation = job.translated[key]
            if (translation === undefined) continue
            const problems = packProblems({ key: id, source: job.source[key], translation, locale: job.locale, glossary })
            if (problems.length) refused.push(...problems.map(problem => `${job.locale}: ${problem}`))
            else {
                lock[job.locale] ??= {}
                lock[job.locale][id] = hashOf(job.source[key])
                accepted += 1
            }
        }
    }
    pruneLock()
    writeLock(lock)
    writeIndexes()
    for (const problem of refused) console.error(`refused  ${problem}`)
    console.log(`Accepted ${accepted} string(s).`)
    if (refused.length) process.exit(1)
}

async function translateBatch(client, job, keys) {
    let feedback = []
    for (let attempt = 1; attempt <= 2; attempt += 1) {
        const response = await client.beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            output_config: { effort: 'medium', format: { type: 'json_schema', schema: outputSchema(keys) } },
            system: systemPrompt(job.locale, isMarketingKey(job.ns)),
            messages: [{ role: 'user', content: userPrompt(job, keys, feedback) }],
        })
        if (response.stop_reason === 'refusal') throw new Error(`${job.locale}/${job.ns}: the model declined (${response.stop_details?.category ?? 'no category'})`)
        if (response.stop_reason === 'max_tokens') throw new Error(`${job.locale}/${job.ns}: the answer was cut, lower BATCH_SIZE`)
        const text = response.content.find(block => block.type === 'text')?.text ?? ''
        const answer = JSON.parse(text)
        feedback = keys.flatMap(key => {
            const check = { key: `${job.ns}.${key}`, source: job.source[key], translation: answer[key], locale: job.locale, glossary }
            const problems = problemsOf(check)
            const length = problems.length ? null : lengthProblem(check)
            return length ? [...problems, length] : problems
        })
        if (!feedback.length) return answer
        if (attempt === 2) throw new Error(`${job.locale}/${job.ns}: still failing after a retry:\n${feedback.join('\n')}`)
    }
}

if (args.importPath) {
    importAnswers(args.importPath)
    process.exit(0)
}

const work = pendingWork()
if (!work.length) {
    pruneLock()
    writeLock(lock)
    writeIndexes()
    console.log('Every pack is up to date with the English source.')
    process.exit(0)
}

if (args.accept) accept(work)
else if (args.exportDir) exportBatches(work)
else {
    const promptTokens = work.reduce((sum, job) => sum + estimateTokens(systemPrompt(job.locale, isMarketingKey(job.ns))) * Math.ceil(job.keys.length / BATCH_SIZE) + estimateTokens(userPrompt(job, job.keys, [])), 0)
    const answerTokens = work.reduce((sum, job) => sum + job.keys.reduce((total, key) => total + estimateTokens(job.source[key]) * 1.6 + 8, 0), 0)
    // Doubled for the retries and the thinking the model does before it answers.
    const estimateUsd = 2 * (promptTokens * INPUT_USD_PER_TOKEN + answerTokens * OUTPUT_USD_PER_TOKEN)
    const total = work.reduce((sum, job) => sum + job.keys.length, 0)
    console.log(`${total} string(s) to translate across ${work.length} pack file(s), about $${estimateUsd.toFixed(2)} (cap $${args.maxUsd}).`)
    for (const job of work) console.log(`  ${job.locale}/${job.ns}: ${job.keys.length}`)
    if (estimateUsd > args.maxUsd) {
        console.error(`Over the cap of $${args.maxUsd}: narrow it with --ns or --locale, or raise --max-usd.`)
        process.exit(1)
    }
    if (args.dryRun) process.exit(0)

    const client = new Anthropic()
    const queue = [...work]
    const translateNext = async () => {
        for (let job = queue.shift(); job; job = queue.shift()) await translateJob(client, job)
    }
    await Promise.all(Array.from({ length: CONCURRENT_JOBS }, translateNext))
    pruneLock()
    writeLock(lock)
    writeIndexes()
    console.log('Done. Run pnpm i18n:check.')
}

async function translateJob(client, job) {
    const translated = { ...job.translated }
    for (const keys of chunk(job.keys, BATCH_SIZE)) Object.assign(translated, await translateBatch(client, job, keys))
    const kept = Object.fromEntries(Object.entries(translated).filter(([key]) => job.source[key] !== undefined))
    writeNamespace(job.locale, job.ns, unflattenLike(job.tree, kept))
    lock[job.locale] ??= {}
    for (const key of job.keys) lock[job.locale][`${job.ns}.${key}`] = hashOf(job.source[key])
    writeLock(lock)
    console.log(`  wrote ${job.locale}/${job.ns}.json`)
}

function wordsOf(text) {
    return text.split(/\s+/).filter(Boolean).length
}

// One batch file per few thousand words of a language, its namespaces packed together: what the API
// would be sent, with the keys made `<namespace>.<key>`.
function exportBatches(work) {
    if (existsSync(args.exportDir) && readdirSync(args.exportDir).length) throw new Error(`${args.exportDir} is not empty: export into a new folder`)
    const byLocale = Map.groupBy(work, job => job.locale)
    let written = 0
    for (const [locale, jobs] of byLocale) {
        mkdirSync(path.join(args.exportDir, locale), { recursive: true })
        const batches = [[]]
        let words = 0
        for (const job of jobs) {
            for (const key of job.keys) {
                const entry = { ...entryOf(job, key), key: `${job.ns}.${key}` }
                const size = wordsOf(entry.english)
                const last = batches.at(-1)
                // The copy of rerun.build and the strings of the app never share a batch: they are not told the same thing.
                const otherKind = last.length > 0 && isMarketingKey(last[0].key) !== isMarketingKey(entry.key)
                if (last.length && (otherKind || words + size > EXPORT_MAX_WORDS || last.length >= EXPORT_MAX_KEYS)) {
                    batches.push([])
                    words = 0
                }
                batches.at(-1).push(entry)
                words += size
            }
        }
        batches.forEach((entries, index) => {
            const marketing = isMarketingKey(entries[0].key)
            const batch = {
                locale,
                system: systemPrompt(locale, marketing),
                instructions: `Translate each "english" value. Answer in ${path.basename(batchName(locale, index))}${ANSWER_SUFFIX} next to this file: one JSON object, { "<key>": "<translation>" } for every key below, nothing else.`,
                entries,
            }
            writeFileSync(path.join(args.exportDir, `${batchName(locale, index)}.json`), `${JSON.stringify(batch, null, 2)}\n`)
            written += 1
        })
    }
    console.log(`Wrote ${written} batch file(s) in ${path.relative(process.cwd(), args.exportDir)}. Answer each in <batch>${ANSWER_SUFFIX}, then pnpm i18n:translate --import ${path.relative(process.cwd(), args.exportDir)}.`)
}

function batchName(locale, index) {
    return `${locale}/${String(index + 1).padStart(3, '0')}`
}

function answerFiles(target) {
    if (!statSync(target).isDirectory()) return [target]
    return readdirSync(target, { recursive: true })
        .map(file => path.join(target, file))
        .filter(file => file.endsWith(ANSWER_SUFFIX))
        .sort()
}

// Every answer checked as the API's would be; the ones that pass go into their pack and the lock in
// one write, so agents answering side by side never race on the lock.
function importAnswers(target) {
    const accepted = new Map()
    const refused = []
    let missing = 0
    const files = answerFiles(target)
    for (const file of files) {
        const batchFile = file.slice(0, -ANSWER_SUFFIX.length) + '.json'
        if (!existsSync(batchFile)) {
            refused.push(`${path.relative(process.cwd(), file)}: no batch file next to it`)
            continue
        }
        const batch = JSON.parse(readFileSync(batchFile, 'utf8'))
        let answer
        try {
            answer = JSON.parse(readFileSync(file, 'utf8'))
        } catch (error) {
            refused.push(`${path.relative(process.cwd(), file)}: not valid JSON (${error.message})`)
            continue
        }
        for (const { key: id, english } of batch.entries) {
            const translation = answer[id]
            if (translation === undefined) {
                missing += 1
                refused.push(`${batch.locale}: ${id}: no translation`)
                continue
            }
            const check = { key: id, source: english, translation, locale: batch.locale, glossary }
            const problems = [...problemsOf(check), lengthProblem(check), rerunProblem(id, translation)].filter(Boolean)
            if (problems.length) refused.push(...problems.map(problem => `${batch.locale}: ${problem}`))
            else accepted.set(`${batch.locale}\u0000${id}`, { locale: batch.locale, id, english, translation })
        }
    }
    for (const problem of refused) console.error(`refused  ${problem}`)
    console.log(`${files.length} answer file(s): ${accepted.size} string(s) pass, ${refused.length - missing} problem(s), ${missing} missing.`)
    if (args.dryRun) process.exit(refused.length ? 1 : 0)

    const packs = Map.groupBy(accepted.values(), ({ locale, id }) => `${locale}/${id.split('.')[0]}`)
    const stale = []
    for (const [pack, entries] of packs) {
        const [locale, ns] = pack.split('/')
        const tree = readNamespace(SOURCE_LOCALE, ns)
        const source = flatten(tree)
        const translated = flatten(readNamespace(locale, ns))
        lock[locale] ??= {}
        for (const { id, english, translation } of entries) {
            const key = id.slice(ns.length + 1)
            if (source[key] !== english) {
                stale.push(`${locale}: ${id}`)
                continue
            }
            translated[key] = translation
            lock[locale][id] = hashOf(english)
        }
        mkdirSync(path.join(MESSAGES_DIR, locale), { recursive: true })
        writeNamespace(locale, ns, unflattenLike(tree, translated))
    }
    pruneLock()
    writeLock(lock)
    writeIndexes()
    for (const id of stale) console.error(`stale    ${id}: the English changed since the export, translate it again`)
    console.log(`Wrote ${packs.size} pack file(s).${refused.length ? ' Answer the refused strings again, then import once more.' : ' Run pnpm i18n:check.'}`)
    if (refused.length) process.exit(1)
}
