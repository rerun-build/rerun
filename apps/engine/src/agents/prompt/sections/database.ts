import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// Its own rules (where data goes, what a write needs) are in its db_ tools; a script opens it through
// the environment.
const FOREMAN_DATABASES_NOTE =
    "db_query and db_execute reach your own private database. Each coworker's own database is another one, reached with list_tables, coworker_db_query and coworker_db_execute, passing its id: never confuse the two. A write that changes or removes data the user did not ask you to change, in any of them, waits for their yes through request_approval."

// A coworker's rules for its database are in its db_ tools: the section only carries the schema.
export const databaseSection: PromptSection = ({ kind, tools, dbSchema }) => {
    if (!tools.db) return ''
    if (kind === 'coworker') return section('database', dbSchema)
    return section('database', `${FOREMAN_DATABASES_NOTE}${dbSchema ? `\n\n${dbSchema}` : ''}`)
}
