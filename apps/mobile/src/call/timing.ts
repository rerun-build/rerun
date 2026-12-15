// The wait a caller feels on one turn: from the end of their sentence to the first sound of the
// answer, the acknowledgement included. Null when nothing was heard (a turn cut short).
export type TurnWait = { turn: number; replyMs: number | null }

export function medianReplyMs(waits: readonly TurnWait[]): number | null {
    const heard = waits.flatMap(wait => (wait.replyMs === null ? [] : [wait.replyMs])).sort((a, b) => a - b)
    if (heard.length === 0) return null
    const middle = Math.floor(heard.length / 2)
    return Math.round(heard.length % 2 ? heard[middle]! : (heard[middle - 1]! + heard[middle]!) / 2)
}
