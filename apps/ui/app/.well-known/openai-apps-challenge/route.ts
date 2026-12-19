export const dynamic = 'force-dynamic'

// OpenAI checks that whoever submits the ChatGPT app owns this host: the token it hands out at
// submission, served as it is.
export function GET(): Response {
    const token = process.env.OPENAI_APPS_CHALLENGE?.trim()
    if (!token) return new Response('Not found', { status: 404 })
    return new Response(token, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}
