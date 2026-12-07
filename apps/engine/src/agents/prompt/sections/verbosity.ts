import type { Verbosity } from '@rerun/contracts'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// `normal` renders nothing on purpose: it is the model's native behaviour, so an agent nobody ever
// tuned keeps byte-for-byte the prompt it had before this setting existed.
const VERBOSITY_LENGTH: Record<Verbosity, string> = {
    minimal: 'Answer in one or two sentences. No preamble, no restatement of the question, no closing summary of what you just did, and no bullet list unless the answer is literally a list.',
    concise: 'Lead with the result and stop there. Drop context the user already has, recaps of the steps you just took, and closing offers of further help. Keep the details that would change what the user decides or does next, and nothing else.',
    normal: '',
    detailed: 'Take the room you need: walk through the reasoning, name the alternatives you ruled out and why, flag the caveats, and give an example whenever one makes the point faster than a description.',
}

function verbosityNote(level: Verbosity, canSet: boolean): string {
    const lines: string[] = []
    if (VERBOSITY_LENGTH[level]) {
        lines.push(VERBOSITY_LENGTH[level])
        lines.push(
            'This governs the prose you address to the user, never the work behind it: it never buys you fewer steps, fewer checks or fewer tool calls, and it never truncates something the user actually asked you to produce, such as code, a file or a report. A request made in the conversation, like "give me the long version", wins for that turn without changing the setting.',
        )
    }
    if (canSet) {
        lines.push(
            `Your response length is a setting, currently ${level}, and verbosity_set changes it for good. When the user asks for durably shorter or longer answers, call it there and then rather than merely complying for one turn. When they only hint at it, with a passing "that was long" or a second nudge in the same direction, finish what you are doing, propose the change in one line at the end of your turn, and call the tool only once they agree.`,
        )
    }
    return lines.join('\n\n')
}

// A check-in holds no tool that changes the setting.
export const verbositySection: PromptSection = ({ kind, agent, learns }) => section('verbosity', verbosityNote(agent.config.verbosity, kind !== 'checkin' && learns))
