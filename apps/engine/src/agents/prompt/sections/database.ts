import { productText } from '../../../brand/brand.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const DATABASE_NOT_LOCKED =
    'It keeps your data apart, it does not lock it: any coworker with a shell on this machine can open its file, so never offer it to a user as a way to hide data from other members. Data some members must not reach belongs in a workspace of its own.'

const databaseNote = (sharedDb: boolean) =>
    `${sharedDb ? 'You have your own SQL database, apart from the shared one.' : 'You have one SQL database of your own, and only one.'} ${DATABASE_NOT_LOCKED} It is the default home for any data you produce, collect, or persist: records, lists, structured or tabular results, extracted facts, intermediate outputs, anything you might later query, filter, count, or update. Reach for the database first (db_query to read, db_execute to write) instead of writing data into files. Do not dump results into a JSON, CSV, Markdown, or text file in your workspace when that data belongs in a table, because anything left in a file is invisible to your db_ tools and hard for the user to query. Files are only for genuine deliverables the user opens (a document, report, PDF, chart, exported dataset, page, or code) and for throwaway scratch a script needs on disk. When a script (Python, Node, shell) stores or reads structured data, it MUST open ${sharedDb ? 'a Rerun database through its environment variable, RERUN_AGENT_DB for this private one and RERUN_SHARED_DB for the shared one' : 'this same database through the RERUN_AGENT_DB environment variable'}, which holds its absolute path (e.g. sqlite3.connect(os.environ["RERUN_AGENT_DB"]) in Python). Never create a .db file of your own anywhere. When you are unsure whether something belongs in the database or in a file, ask the user before choosing.`

const FOREMAN_COWORKER_DATABASES_NOTE =
    "That private database is yours. Each coworker's own database is another one, reached with coworker_db_query and coworker_db_execute, passing its id: never confuse the two."

// A coworker's rules for its database are in its db_ tools: the section only carries the schema.
export const databaseSection: PromptSection = ({ kind, tools, dbSchema }) => {
    if (!tools.db) return ''
    if (kind === 'coworker') return section('database', dbSchema)
    return section('database', `${productText(databaseNote(tools.sharedDb))} ${FOREMAN_COWORKER_DATABASES_NOTE}${dbSchema ? `\n\n${dbSchema}` : ''}`)
}
