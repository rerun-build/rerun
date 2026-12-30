import { execFile } from 'node:child_process'

const DRAW_TIMEOUT_MS = 8_000
const MAX_DRAWN_BYTES = 64 * 1024 * 1024
const MAX_DRAWING = 2
const MAX_WAITING = 20

// CommonJS, run by `node -e`: `require` resolves from the folder the app runs in.
const DRAW_SCRIPT = `
require('node:os').setPriority(10)
const chunks = []
process.stdin.on('data', chunk => chunks.push(chunk)).on('end', async () => {
    const side = Number(process.argv[1])
    process.stdout.write(await require('sharp')(Buffer.concat(chunks)).resize(side, side, { fit: 'inside' }).png().toBuffer())
})`

let drawing = 0
const waiting: (() => void)[] = []

async function takeTurn(): Promise<void> {
    if (drawing < MAX_DRAWING) {
        drawing += 1
        return
    }
    if (waiting.length >= MAX_WAITING) throw new Error('Too many vector images are being drawn')
    await new Promise<void>(resolve => waiting.push(resolve))
}

function endTurn(): void {
    const next = waiting.shift()
    if (next) next()
    else drawing -= 1
}

// Draws an SVG someone supplied as a PNG that fits a square of `side`. librsvg lays out and draws in one
// call nothing can interrupt, sharp's own `.timeout()` included: ten kilobytes of <text> or of nested <use>
// hold a thread for minutes, and reading the size alone does when the file declares none (RER-1996). So it
// happens in a process of its own, killed when its time is up, and never in this one. That process gets
// none of the server's environment.
export async function drawVector(bytes: Uint8Array, side: number, { timeoutMs = DRAW_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<Buffer> {
    await takeTurn()
    try {
        return await new Promise<Buffer>((resolve, reject) => {
            const child = execFile(
                process.execPath,
                ['-e', DRAW_SCRIPT, String(side)],
                {
                    encoding: 'buffer',
                    timeout: timeoutMs,
                    killSignal: 'SIGKILL',
                    maxBuffer: MAX_DRAWN_BYTES,
                    env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, HOME: process.env.HOME },
                },
                (err, drawn) => {
                    if (child.killed) reject(new Error(`This vector image is too heavy to draw in ${timeoutMs} ms`))
                    else if (err) reject(new Error('This vector image could not be drawn', { cause: err }))
                    else resolve(drawn)
                },
            )
            // A process that dies before reading everything breaks the pipe: its exit, above, says why.
            child.stdin?.on('error', () => {})
            child.stdin?.end(bytes)
        })
    } finally {
        endTurn()
    }
}
