import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const FOREMAN_SHOWING_FILES_NOTE =
    "The user cannot reach this server: a path means nothing to them, and a link to one opens nothing. Every file they should see (an image, slides, a document, what a sub-coworker produced for you) goes in a card_file call, which draws it as tiles they open and download: scope 'agent' for your own workspace, 'shared' for the shared space. A file in a coworker's own workspace is shown by that coworker, so ask it with send_message. Never write a server path in your message, and never tell the user to open the server, a folder or an admin access to get a file."

export const showingFilesSection: PromptSection = ({ tools }) => (tools.cards ? section('showing_files', FOREMAN_SHOWING_FILES_NOTE) : '')
