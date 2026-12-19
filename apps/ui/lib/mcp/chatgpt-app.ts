// The tools of the Rerun app in ChatGPT's app directory (/api/mcp/chatgpt). OpenAI reviews this exact
// list and scans the server every day: a tool added here waits for a new review before ChatGPT calls
// it, so the account server keeps growing on its own address while this one stays put.
// Following the coworkers and their runs, plus three actions: message a coworker, answer what it
// waits on, run a scheduled task now.
export const CHATGPT_APP_TOOL_NAMES = [
    'list_spaces',
    'list_agents',
    'get_team_status',
    'get_agent',
    'list_runs',
    'get_run',
    'list_conversations',
    'read_conversation',
    'search_conversations',
    'list_pending_cards',
    'list_schedules',
    'send_message',
    'answer_card',
    'run_schedule_now',
] as const
