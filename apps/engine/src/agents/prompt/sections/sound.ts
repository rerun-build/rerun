import { codexHasAppDefaults } from '../../../runtime/codex-cli.js'
import { SOUND_DIR } from '../../codex-sound.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// Codex's own app instructions stay off, and the plugin's skill saves the file through a downloader
// only the Codex app has: the engine downloads it, and this is where the coworker learns it did.
const SOUND_NOTE = `Your Sound tools (sound_*) make sound effects, ambiences, instrumental music and voices, never songs nor singing, and each generation counts against the user's ChatGPT plan. Every audio file they make is saved in your workspace under ${SOUND_DIR}/ and shown to the user in the chat on its own: refer to it by that path, and never try to download or save it yourself.`

export const soundSection: PromptSection = ({ provider, tools }) => (provider === 'codex' && tools.sound && codexHasAppDefaults() ? section('sound', SOUND_NOTE) : '')
