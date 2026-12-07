/**
 * Anthropic caches a prompt only where asked, and OpenRouter forwards the ask in the OpenAI chat
 * format as a `cache_control` on a content block. The hub and the engine both send that format,
 * so they share one rewrite: every system message gets a breakpoint of its own (the stable block
 * and the volatile block of the system prompt), and the top-level marker keeps caching the prefix
 * up to the last message, whatever its role, so each step of a run reads what the step before it
 * wrote. The hour-long TTL covers a user who answers between five minutes and an hour later.
 *
 * A run nobody waits on (a routine, a webhook, a coworker's call, a check-in) asks five minutes for
 * the tail only: what the run adds is read by its next step and by nobody after it, and a five-minute
 * write costs 1.25 times the input where an hour costs twice. The system blocks keep the hour, since
 * the next run of the same coworker reads them: 70 to 90 % of these runs start within the hour of
 * the previous one (prod, 06/12/2026). Anthropic takes the longer TTL first, then the shorter.
 */
export type PromptCacheTtl = "5m" | "1h";

// How the engine tells the hub that a request on the `rerun` provider belongs to such a run. A hub
// that predates it, or a box that does not send it, keeps the hour.
export const PROMPT_CACHE_TTL_HEADER = "x-rerun-cache-ttl";

export function promptCacheTtlOf(value: unknown): PromptCacheTtl {
  return value === "5m" ? "5m" : "1h";
}

export function anthropicCacheControl(ttl: PromptCacheTtl = "1h") {
  return { type: "ephemeral", ttl } as const;
}

export const ANTHROPIC_CACHE_CONTROL = anthropicCacheControl("1h");

type ChatContentPart = {
  type: string;
  text?: string;
  cache_control?: unknown;
} & Record<string, unknown>;
type ChatMessage = { role?: unknown; content?: unknown } & Record<
  string,
  unknown
>;
export type ChatBody = { messages?: unknown; cache_control?: unknown } & Record<
  string,
  unknown
>;

function withBreakpoint(content: unknown, cacheControl: ReturnType<typeof anthropicCacheControl>): unknown {
  if (typeof content === "string")
    return [
      { type: "text", text: content, cache_control: cacheControl },
    ];
  if (!Array.isArray(content)) return content;
  const last = content
    .map((part, i) =>
      part &&
      typeof part === "object" &&
      (part as ChatContentPart).type === "text"
        ? i
        : -1,
    )
    .filter((i) => i >= 0)
    .at(-1);
  if (last === undefined) return content;
  return content.map((part, i) =>
    i === last
      ? { ...(part as ChatContentPart), cache_control: cacheControl }
      : part,
  );
}

function isSystem(message: unknown): message is ChatMessage {
  return (
    !!message &&
    typeof message === "object" &&
    (message as ChatMessage).role === "system"
  );
}

export function hasCacheBreakpoints(body: ChatBody): boolean {
  return (
    Array.isArray(body.messages) &&
    body.messages.some(
      (message) =>
        isSystem(message) &&
        Array.isArray(message.content) &&
        message.content.some(
          (part) =>
            part &&
            typeof part === "object" &&
            "cache_control" in (part as object),
        ),
    )
  );
}

export function withAnthropicCacheBreakpoints(
  body: ChatBody,
  tailTtl: PromptCacheTtl = "1h",
): ChatBody {
  const tail = anthropicCacheControl(tailTtl);
  if (!Array.isArray(body.messages)) return { ...body, cache_control: tail };
  const messages = hasCacheBreakpoints(body)
    ? body.messages
    : body.messages.map((message) =>
        isSystem(message)
          ? { ...message, content: withBreakpoint(message.content, ANTHROPIC_CACHE_CONTROL) }
          : message,
      );
  return { ...body, messages, cache_control: tail };
}
