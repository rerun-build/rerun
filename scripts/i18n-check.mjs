#!/usr/bin/env node
// `pnpm i18n:check`: the English page titles are in headline case, every page title and meta
// description fits in a search result in every language, the copy of rerun.build keeps the length of
// its English, and every pack has every key of the English source, carries its placeholders, was
// translated from the source as it reads today, and has no key the source dropped. No `_context` note
// outlives its string. No network: the CI runs it, `pnpm i18n:translate` is what fixes what it reports.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { rerunProblem } from './i18n/brand.mjs'
import {
    flatten,
    hashOf,
    headlineCaseProblems,
    indexFile,
    indexSource,
    isEnglishOnly,
    isMarketingKey,
    isPageTitleKey,
    lengthProblem,
    MESSAGES_DIR,
    metaLengthProblem,
    namespaces,
    orphanNotes,
    problemsOf,
    readGlossary,
    readLock,
    readNamespace,
    ROOT,
    SOURCE_LOCALE,
    sourceStrings,
    targetLocales,
    translatedNamespaces,
} from './i18n/catalog.mjs'

const glossary = readGlossary()
const lock = readLock()
const errors = []
const warnings = []

for (const locale of [SOURCE_LOCALE, ...targetLocales()]) {
    if (!existsSync(indexFile(locale))) errors.push(`${locale}: messages/${locale}/index.ts is missing`)
    else if (readFileSync(indexFile(locale), 'utf8') !== indexSource(locale)) errors.push(`${locale}: messages/${locale}/index.ts is stale, run pnpm i18n:translate`)
}

for (const ns of namespaces(SOURCE_LOCALE)) {
    for (const note of orphanNotes(readNamespace(SOURCE_LOCALE, ns))) errors.push(`${SOURCE_LOCALE}: ${ns}._context["${note}"] explains a string that is not there, delete the note`)
    for (const [key, source] of Object.entries(sourceStrings(ns))) {
        for (const problem of problemsOf({ key: `${ns}.${key}`, source, translation: source, locale: SOURCE_LOCALE, glossary }).filter(problem => problem.includes('dash'))) warnings.push(`${SOURCE_LOCALE}: ${problem} (kept: English copy is not rewritten by the check)`)
        const lowercased = isPageTitleKey(`${ns}.${key}`) ? headlineCaseProblems(source) : []
        if (lowercased.length) errors.push(`${SOURCE_LOCALE}: ${ns}.${key} is a page title, write it in headline case (${lowercased.join(', ')})`)
        const namesRerun = rerunProblem(`${ns}.${key}`, source)
        if (namesRerun) errors.push(`${SOURCE_LOCALE}: ${namesRerun}`)
        const tooLongForSearch = metaLengthProblem(`${ns}.${key}`, source)
        if (tooLongForSearch) errors.push(`${SOURCE_LOCALE}: ${tooLongForSearch}`)
    }
}

for (const locale of targetLocales()) {
    const locked = lock[locale] ?? {}
    for (const ns of translatedNamespaces()) {
        const source = sourceStrings(ns)
        const translated = flatten(readNamespace(locale, ns))
        for (const [key, text] of Object.entries(source)) {
            const id = `${ns}.${key}`
            if (translated[key] === undefined) {
                errors.push(`${locale}: ${id} is missing`)
                continue
            }
            if (locked[id] !== hashOf(text)) errors.push(`${locale}: ${id} was translated from an older source`)
            const namesRerun = rerunProblem(id, translated[key])
            if (namesRerun) errors.push(`${locale}: ${namesRerun}`)
            const check = { key: id, source: text, translation: translated[key], locale, glossary }
            for (const problem of problemsOf(check)) errors.push(`${locale}: ${problem}`)
            const length = isMarketingKey(id) ? lengthProblem(check) : null
            if (length) errors.push(`${locale}: ${length}`)
        }
        for (const key of Object.keys(translated)) if (source[key] === undefined) errors.push(`${locale}: ${ns}.${key} is not in the English source anymore`)
    }
    for (const ns of namespaces(locale)) {
        if (isEnglishOnly(ns)) errors.push(`${locale}: namespace ${ns} is English only, delete messages/${locale}/${ns}.json`)
        else if (!namespaces(SOURCE_LOCALE).includes(ns)) errors.push(`${locale}: namespace ${ns} has no English source`)
    }
    for (const id of Object.keys(locked)) {
        const [ns, ...rest] = id.split('.')
        if (isEnglishOnly(ns) || sourceStrings(ns)[rest.join('.')] === undefined) warnings.push(`${locale}: lock entry ${id} has no source, it goes away on the next translate`)
    }
}

const relative = path.relative(ROOT, MESSAGES_DIR)
for (const warning of warnings) console.warn(`warning  ${warning}`)
if (errors.length) {
    for (const error of errors) console.error(`error    ${error}`)
    console.error(`\n${errors.length} problem(s) in ${relative}. Run pnpm i18n:translate, then pnpm i18n:check again.`)
    process.exit(1)
}
console.log(`i18n: ${targetLocales().length} pack(s) in ${relative} match the English source.`)
