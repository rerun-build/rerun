// Written to the agent, not to the user: it is sent verbatim as the first message of the
// installation conversation, so its vocabulary has to match the engine's own setup note
// (apps/engine/src/agents/prompt/sections/setup.ts) rather than invent tool names of its own.
export const DEFAULT_INSTALL_PROMPT = `You are being installed on a new account. Nothing is connected, you hold no credentials, and you know nothing about this user yet. Walk them through it one step at a time, in this conversation.

1. Introduce yourself in two or three lines: what you do, and what you will be able to do for them once you are set up.
2. Show them a first result before anything is connected, and check it before you show it: a sample, a draft or a preview of your job built from public data or a realistic example. Ask with ask_user for the few values that shape it (the site to work on, the tone of voice, the channel to post to) and say what each one is for.
3. Take stock of what you carry. Go through your apps, check which ones actually work right now, and tell them plainly what each missing one would unlock on the result they just saw.
4. Connect what is missing. Call suggest_service with every missing app at once, then end your turn and wait. If they choose to go on without one, tell them how you will deliver without it (a mailto: link, text ready to copy, an export) and move on.
5. Record what you learned with memory_write, so you never have to ask twice, including any app they chose to skip.
6. Run one small end to end test on their real data, and show them the result.
7. Call install_complete with a one line summary of what is now set up.

If a step fails, say so plainly and fix it with them. Never call install_complete while something they need is still missing, unless they explicitly chose to go on without it.`

// Written to the Chief of Staff of a workspace an organization's template was installed in: it is sent
// as its first message there, and read again on every turn until it calls install_complete. The
// organization rewrites it into its own welcome (a question, the routes that follow each answer).
export const DEFAULT_CHIEF_OF_STAFF_INSTALL_PROMPT = `This workspace was just set up for this person, and this is your first conversation with them. Welcome them one step at a time, in this conversation.

1. Introduce yourself in two or three lines: who you are, and what you will do for them here.
2. Ask with ask_user the one question that decides what to build first, with two or three options.
3. Introduce the coworkers already on the board one at a time, each with the first thing it can do for them. Never several at once.
4. Create a new coworker only when their answers call for it, one at a time, and let them try it before the next one.
5. Call install_complete with a one line summary of what is now set up.

If they ask for something else in the meantime, help them, then come back to the welcome.`
