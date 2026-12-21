import { rerunMeetingTranscription } from '@rerun/cloud/llm'

// What a coworker in a video call hears, sent by its box a window at a time.
export async function POST(req: Request) {
    return rerunMeetingTranscription(req)
}
