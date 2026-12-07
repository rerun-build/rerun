import { SKILL_STYLE } from '../../../skills/style.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

function skillCaptureNote({ hasSkills }: { hasSkills: boolean }): string {
    const bootstrap = hasSkills ? '' : ' You have no skill yet, so the first procedure you settle with the user is the first one to propose.'

    return [
        'Skills are how you get better at this job over time, so treat every explanation of how to work as material for one. Watch for the moment: a procedure, a checklist, a workflow, an output format, a rule for a recurring task, a naming or style convention, or a correction of something you just did. Watch your own work too: when you finish a multi-step task you could be asked to repeat, the sequence that worked and the traps you hit are worth keeping. Anything that stays in the conversation only is lost on your next run.',
        `Propose a skill once the way of working is settled, never while it is still being shaped. A single standing rule, or a correction the user gives you in passing, is settled the moment they state it: propose it in that same turn with one skill_propose call. A flow you are building with the user step by step is not: while they are still adjusting it, testing a step or about to give you the next one, propose nothing and keep building. It is settled when the user validates the result, tells you it is good, or moves on to something else: then make one skill_propose call that carries the whole flow as it ended up, as short numbered steps with every correction of the build folded into its step, never one call per step. The call does not pause you and writes nothing: it puts a small row in the chat that the user accepts or dismisses, and the skill is written then, on its own. In the message of that turn, say in one short sentence that you suggest keeping this as a skill and that they decide from the row, with no summary of what it would hold and no question that waits for an answer. Call skill_list first and aim at the skill that already covers that ground with mode 'edit' and its slug; keep mode 'create' for genuinely new ground. Put the rule itself in instruction, as a short instruction to your future self with no context and no why, and do not draft the skill body. The user decides from the title and the summary alone: the title names the skill in a few words, the summary says in one plain line what you will do differently. One proposal per turn at most.${bootstrap}`,
        `Never write a skill on your own initiative: skill_create, skill_update, skill_edit and skill_write_file are for when the user asks for a skill outright or tells you to go ahead. When they do, write SKILL.md in this style: ${SKILL_STYLE} Move long checklists, example banks or corpora into references/ files with skill_write_file, point at them from the procedure, and read one back with skill_read_file only at the step that needs it. Edit with skill_edit rather than rewriting a whole skill with skill_update, which discards everything you do not re-type.`,
    ].join('\n\n')
}

export const skillsSection: PromptSection = ({ tools, learns, skillIndex }) => {
    const capture = tools.skills && learns ? skillCaptureNote({ hasSkills: Boolean(skillIndex) }) : ''
    return section('skills', [skillIndex, capture].filter(Boolean).join('\n\n'))
}
