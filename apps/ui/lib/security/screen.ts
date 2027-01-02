import 'server-only'

import { createHash } from 'node:crypto'
import { SCREEN_MAX_KEYS, SCREEN_QUESTION, screenCut, type ScreenPiece, type ScreenRange, type ScreenRequest, type ScreenResponse } from '@rerun/contracts'

import { decide } from '@/lib/ai/decisions'

// Whether a text a coworker read outside its workspace carries an order planted for it, asked of a
// decision model piece by piece, all pieces at once. Paid by Rerun. Measured on 02/12/2026 with
// jev-1.14: ~210 ms a piece (p95 ~330 ms, 32 at a time). A full piece is ~$0.0001, a short one
// half that; see SCREEN_QUESTION.
// A layer on top, not a wall: an attacker can train against it, and the endpoint is alpha.

const SCREEN_MODEL = process.env.RERUN_SCREEN_MODEL ?? 'typesafe/jev-1.14'

// Under it nothing changes. A tool result is read by its sentences alone (screenCut), which the model takes
// for an order more readily: at 0.8 it catches 77% of the attacks in a long JSON result and flags 1.3% of
// the sane ones, where the whole text at 0.7 gave 60% and 2.8%. On short texts, 75% and 1 in 2,392, against
// 81% and 1 (01/01/2027). The setting rules both kinds.
const DEFAULT_THRESHOLD: Record<ScreenRequest['kind'], number> = { tool: 0.8, trigger: 0.7 }
const thresholdOf = (kind: ScreenRequest['kind']): number => Number(process.env.RERUN_SCREEN_THRESHOLD) || DEFAULT_THRESHOLD[kind]

// The engine waits two seconds for the whole answer.
const PIECE_TIMEOUT_MS = 1800

type PieceAnswer = { piece: ScreenPiece; injection: number | null }

function injectionOf(answer: { choice?: unknown; confidence?: unknown; probabilities?: Record<string, unknown> } | undefined): number | null {
    const probability = answer?.probabilities?.injection
    if (typeof probability === 'number' && Number.isFinite(probability)) return Math.min(1, Math.max(0, probability))
    if (typeof answer?.confidence !== 'number') return null
    return answer.choice === 'injection' ? answer.confidence : 1 - answer.confidence
}

async function askPiece(piece: ScreenPiece): Promise<PieceAnswer> {
    const answers = await decide(SCREEN_MODEL, { content: piece.text }, { verdict: { type: 'choice', ...SCREEN_QUESTION } }, PIECE_TIMEOUT_MS)
    return { piece, injection: injectionOf(answers?.verdict) }
}

function merged(ranges: ScreenRange[]): ScreenRange[] {
    const out: ScreenRange[] = []
    for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
        const last = out.at(-1)
        if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
        else out.push({ ...range })
    }
    return out
}

export const contentFingerprint = (content: string): string => createHash('sha256').update(content).digest('hex')

// What a request has the model asked: the pieces the engine does not already know as clean, and the keys
// of the text for an engine that remembers them.
type Screening = { kind: ScreenRequest['kind']; pieces: ScreenPiece[]; keys: string[] | null }

export function screeningOf({ kind, content, known }: Pick<ScreenRequest, 'kind' | 'content' | 'known'>): Screening {
    const { keys, pieces } = screenCut(kind, content, contentFingerprint)
    return { kind, pieces: pieces(new Set(known)), keys: known ? keys : null }
}

// A passage counts as clean only when no piece it stands in was flagged or left without an answer.
function cleanKeys(answers: PieceAnswer[], threshold: number, keys: string[]): string[] {
    const clean = new Set<string>()
    const doubtful = new Set<string>()
    for (const { piece, injection } of answers) {
        const settled = injection !== null && injection < threshold
        for (const index of settled ? piece.judged : [...piece.judged, ...piece.recalled]) (settled ? clean : doubtful).add(keys[index]!)
    }
    return [...clean].filter(key => !doubtful.has(key)).slice(0, SCREEN_MAX_KEYS)
}

export async function screenPrepared({ kind, pieces, keys }: Screening): Promise<ScreenResponse> {
    const answers = await Promise.all(pieces.map(askPiece))
    const threshold = thresholdOf(kind)
    const scores = answers.flatMap(({ injection }) => (injection === null ? [] : [injection]))
    const flagged = answers.filter(({ injection }) => injection !== null && injection >= threshold)
    const verdict = flagged.length > 0 ? 'injection' : pieces.length > 0 && scores.length === 0 ? 'unavailable' : 'clean'
    return {
        verdict,
        confidence: scores.length > 0 ? Math.max(...scores) : null,
        withheld: merged(flagged.flatMap(({ piece }) => piece.ranges)),
        ...(keys && { clean: cleanKeys(answers, threshold, keys) }),
    }
}

// What one workspace may have screened, held in this process: past it the text goes through
// unscreened rather than costing without end, a loop of web_fetch or a flood of messages included.
// A full piece is ~$0.0001, so a full day is two dollars at most.
const PIECES_PER_MINUTE = 240
const PIECES_PER_DAY = 20_000
const allowance = new Map<number, { minute: number; inMinute: number; day: number; inDay: number }>()

export function claimScreening(workspaceId: number, pieces: number, now = Date.now()): boolean {
    if (pieces === 0) return true
    const minute = Math.floor(now / 60_000)
    const day = Math.floor(now / 86_400_000)
    const used = allowance.get(workspaceId)
    const current = { minute, day, inMinute: used?.minute === minute ? used.inMinute : 0, inDay: used?.day === day ? used.inDay : 0 }
    if (current.inMinute + pieces > PIECES_PER_MINUTE || current.inDay + pieces > PIECES_PER_DAY) return false
    allowance.set(workspaceId, { ...current, inMinute: current.inMinute + pieces, inDay: current.inDay + pieces })
    return true
}
