import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const FOREMAN_SHOWING_FILES_NOTE =
    "The user cannot reach this server: a path means nothing to them and a link to one opens nothing, so never write one, nor send them to the server, a folder or an admin access. Every file they should see goes in a card_file call ('agent' for your workspace, 'shared' for the shared space); a file in a coworker's own workspace is shown by that coworker, so ask it with send_message."

export const showingFilesSection: PromptSection = ({ tools }) => (tools.cards ? section('showing_files', FOREMAN_SHOWING_FILES_NOTE) : '')
