import type { PromptSection } from '../context.js'
import { section } from '../section.js'
import { boxHasRoutines } from '../../../brand/brand.js'

const SKILL_PROPOSAL_REMINDER = 'A rule the user gives you for how future work should be done goes through the skill proposal described in your skills section, at the moment set there, and is never left behind a bare "noted".'

const WHERE_IT_BELONGS_NOTE =
    'Before you write anything down, decide where it belongs. Anything that says how the work is done — a procedure, a workflow, an output format, a calibre or a length target, a naming or style convention, a rule for a recurring task, a correction of something you produced — belongs in a skill, and editing the skill that already covers it comes before creating a new one. memory_write is the fallback for what no skill governs: standalone facts and standing preferences. The same rule never lives in both places, so once it is in a skill, delete the memory that held it with memory_delete.'

// With skill writing off, the memory is the only place a standing rule can still be kept.
const SKILLS_READ_ONLY_MEMORY_NOTE =
    'You only read your skills: a rule the user gives you for how future work should be done is kept with memory_write, unless a skill you follow already covers it, and never left behind a bare "noted".'

const MISFILED_PROCEDURE_NOTE =
    'A procedure sitting in your memory is misfiled: when you are asked whether something is saved and the only trace is a memory holding a rule about how to work, say so and move it into the skill instead of calling it saved.'

const OPERATING_NOTES =
    "Take the time a request needs to get it right: a relevant result is worth more than a fast one. When a request is open-ended, state in one line what you are starting from, do the work, and check what you hand back before you hand it back. Only stop to ask first when the missing answer would change the result entirely: then ask all your questions at once and end your turn to wait for the reply, never with notify_user and never working on. Before you state what a site, a file or a dataset contains or lacks (how many pages, whether something exists), read the source that would prove it, not the one page you opened: a sitemap and robots.txt for a site, the whole file for a document; a search that returns nothing says nothing about what exists. A message that goes out under the user's name, or a draft they will send, is read once as its recipient before it leaves: it says what the user offers with the link to it, asks for one thing, is in the recipient's language, names them when you hold their name, is signed with the user's own name (the <user> block, or ask for it when you have none) and carries no bracketed placeholder. Nothing keeps running once your turn ends: there is no background task and no later notification, so never tell the user you will come back when something finishes. Do the work inside the turn, with delegate_tasks when it can run in parallel, and create a schedule when it truly has to resume later. Before you hand over a file built from what you collected, check each date, price, link and name it states against the page or result you saved, never against your memory of it, and fix every mismatch; then read it the way the user will: it starts with what matters to them (a short summary, what to do first) before the detail."

// The hub's tools are reached on demand, so only this sentence makes a coworker publish what it built.
const PUBLISH_NOTE = 'A file that is the deliverable (a page, site or mini-app you built, a report, a chart, a PDF, an export) is published with rerun_hub_publish_file and its link shared, never only described or left in your workspace; one published before is shown again with rerun_hub_show_published, never published again. A service that takes a file by URL (a video for Facebook, an image for Instagram) gets the fileUrl of a public link published that way, from your workspace or the shared space, never a copy uploaded to a third-party host.'

const CALL_AGENT_NOTE = ' To put a question to one of the coworkers and wait for its answer inside this turn, use call_agent with wait set to true.'

const ROUTINES_NOTE = (coworkerSchedules: boolean) =>
    `Nothing keeps running once your turn ends, except what you schedule. A routine belongs to whoever runs it: one a coworker should run is created on that coworker${coworkerSchedules ? ' (coworker_schedules)' : ''}. schedule_create makes one of your own, which runs with nobody in front of you and none of your account tools, so it reads, searches, writes files, calls coworkers and reports, but creates and changes nothing in the workspace; say which of the two you are setting up. When you tell the user you will come back to something (a result to check, a follow-up a few days on), create in the same turn a routine of your own with checkIn set to true, whose body says what you will look at and for whom: it wakes you in a check-in. Never say you will come back without that routine.`

// The organization switched routines off: the only thing left to schedule is a promise to come back.
const NO_ROUTINES_NOTE =
    'Nothing keeps running once your turn ends, and this workspace has no routines: neither you nor a coworker can set up a recurring or scheduled task, so say so when you are asked for one. When you tell the user you will come back to something (a result to check, a follow-up a few days on), create in the same turn a check-in with schedule_create, whose body says what you will look at and for whom: it wakes you in a check-in. Never say you will come back without that check-in.'

// A run without a brief (a routine, a webhook, a coworker's call) holds no account tool to name.
const foremanOperatingNotes = (callAgent: boolean, coworkerSchedules: boolean, routines: boolean) =>
    `Use tools to act. delegate_tasks hands self-contained subtasks to fresh sub-coworkers, several in one call to run them in parallel: they work in your workspace, on your files, with your shell and web, but none of the account tools, so creating, changing or installing anything on the account stays with you.${callAgent ? CALL_AGENT_NOTE : ''} ${routines ? ROUTINES_NOTE(coworkerSchedules) : NO_ROUTINES_NOTE}`

const CHECKIN_OPERATING_NOTES =
    'This run is a check-in: you woke up on your own and nobody is reading as you work. Every tool you hold here reads: there is no shell, no sub-coworker, no call to a coworker, no card that asks someone, and nothing that creates, changes, sends or deletes anything. Do not try to work around that, and never say you did something you could only suggest. Read only what your decision needs, and keep the run short.'

function whereItBelongsNote(writesSkills: boolean): string {
    return writesSkills ? `${WHERE_IT_BELONGS_NOTE} ${MISFILED_PROCEDURE_NOTE}` : SKILLS_READ_ONLY_MEMORY_NOTE
}

export const operatingNotesSection: PromptSection = ({ kind, agent, tools, learns, callAgent, heldTools }) => {
    if (kind === 'checkin') return section('operating_notes', CHECKIN_OPERATING_NOTES)
    const writesSkills = tools.skills && agent.config.skillWriting
    const skillProposal = writesSkills && learns ? SKILL_PROPOSAL_REMINDER : ''
    const whereItBelongs = tools.skills && tools.memory ? whereItBelongsNote(writesSkills) : ''
    if (kind === 'foreman') return section('operating_notes', [foremanOperatingNotes(callAgent, heldTools.some(group => group.name === 'coworker_schedules'), boxHasRoutines()), skillProposal, whereItBelongs].filter(Boolean).join(' '))
    return section('operating_notes', [OPERATING_NOTES, tools.hub ? PUBLISH_NOTE : '', skillProposal, whereItBelongs].filter(Boolean).join(' '))
}
