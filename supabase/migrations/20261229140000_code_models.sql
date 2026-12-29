-- The models the code's catalogue switches on for a new connection, dated by the first daily sweep that
-- read them (RER-1632). A model a release adds there is switched on, at the end of the list, for the
-- connections of its provider that existed before that sweep, once: one a member switches off stays
-- off. `ai_models` cannot date it: it says when models.dev, OpenRouter or a CLI listed the model, not
-- when a release of Rerun named it.
create table if not exists public.code_models (
    -- A provider the sweep reads (`anthropic`, `claude`, `codex`…).
    provider text not null,
    model_id text not null,
    -- In the catalogue of this release, or read the first time the sweep read its provider: in the code
    -- before the sweep did this, never switched on by it.
    baseline boolean not null default false,
    first_seen_at timestamptz not null default now(),
    primary key (provider, model_id)
);

-- Written and read by the hub alone, with the service role.
alter table public.code_models enable row level security;
revoke all on table public.code_models from anon, authenticated;
grant select, insert, update, delete on table public.code_models to service_role;

create policy two_step_required on public.code_models as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- The catalogue of this release is the starting point, whichever release runs the first sweep: a model
-- added to the code after it is switched on, even on an install that skips versions.
insert into public.code_models (provider, model_id, baseline) values
    ('anthropic', 'claude-fable-5-2', true),
    ('anthropic', 'claude-fable-5-1', true),
    ('anthropic', 'claude-fable-5', true),
    ('anthropic', 'claude-opus-5-6', true),
    ('anthropic', 'claude-opus-5-5', true),
    ('anthropic', 'claude-opus-5', true),
    ('anthropic', 'claude-opus-4-8', true),
    ('anthropic', 'claude-sonnet-5-6', true),
    ('anthropic', 'claude-sonnet-5-5', true),
    ('anthropic', 'claude-sonnet-5', true),
    ('anthropic', 'claude-sonnet-4-6', true),
    ('anthropic', 'claude-haiku-5-5', true),
    ('anthropic', 'claude-haiku-4-5-20251001', true),
    ('openai', 'gpt-6-astra', true),
    ('openai', 'gpt-6.2-astra', true),
    ('openai', 'gpt-6.2-sol', true),
    ('openai', 'gpt-6.3-astra', true),
    ('openai', 'gpt-6.1-sol', true),
    ('openai', 'gpt-6-sol', true),
    ('openai', 'gpt-6.1-terra', true),
    ('openai', 'gpt-6-luna', true),
    ('openai', 'gpt-5.6-sol', true),
    ('openai', 'gpt-5.5', true),
    ('openai', 'gpt-5.4', true),
    ('openai', 'gpt-5.4-mini', true),
    ('google', 'gemini-4-carbon', true),
    ('google', 'gemini-4-neon', true),
    ('google', 'gemini-4-hydrogen', true),
    ('google', 'gemini-helium', true),
    ('google', 'gemini-3.8-flash', true),
    ('google', 'gemini-3.6-flash', true),
    ('google', 'gemini-3.5-flash-lite', true),
    ('openrouter', 'anthropic/claude-sonnet-5.6', true),
    ('openrouter', 'anthropic/claude-sonnet-5.5', true),
    ('openrouter', 'anthropic/claude-fable-5.2', true),
    ('openrouter', 'anthropic/claude-fable-5.1', true),
    ('openrouter', 'anthropic/claude-opus-5.6', true),
    ('openrouter', 'anthropic/claude-opus-5.5', true),
    ('openrouter', 'openai/gpt-6.2-astra', true),
    ('openrouter', 'openai/gpt-6.2-sol', true),
    ('openrouter', 'openai/gpt-6.3-astra', true),
    ('openrouter', 'openai/gpt-6-astra', true),
    ('openrouter', 'openai/gpt-6.1-sol', true),
    ('openrouter', 'openai/gpt-6-sol', true),
    ('openrouter', 'openai/gpt-6-luna', true),
    ('openrouter', 'google/gemini-4-argon', true),
    ('openrouter', 'google/gemini-helium', true),
    ('openrouter', 'google/gemini-3.8-flash', true),
    ('openrouter', 'x-ai/grok-4.7', true),
    ('openrouter', 'moonshotai/kimi-k3.1-pro', true),
    ('openrouter', 'deepseek/deepseek-v4-pro', true),
    ('openrouter', 'xiaomi/mimo-v2.6-pro', true),
    ('openrouter', 'qwen/qwen3.8-flash', true),
    ('openrouter', 'minimax/minimax-m3.1-flash', true),
    ('claude', 'claude-sonnet-5-6', true),
    ('claude', 'claude-opus-5-6', true),
    ('claude', 'claude-sonnet-5-5', true),
    ('claude', 'claude-opus-5-5', true),
    ('claude', 'claude-fable-5-2', true),
    ('claude', 'claude-fable-5-1', true),
    ('claude', 'claude-fable-5', true),
    ('claude', 'claude-opus-5', true),
    ('claude', 'claude-opus-4-8[1m]', true),
    ('claude', 'claude-opus-4-7[1m]', true),
    ('claude', 'claude-opus-4-6[1m]', true),
    ('claude', 'claude-sonnet-5[1m]', true),
    ('claude', 'claude-sonnet-4-6[1m]', true),
    ('claude', 'claude-sonnet-4-6', true),
    ('claude', 'claude-haiku-5-5', true),
    ('claude', 'claude-haiku-4-5', true),
    ('codex', 'gpt-6-sol', true),
    ('codex', 'gpt-6.1-sol', true),
    ('codex', 'gpt-6.2-sol', true),
    ('codex', 'gpt-6.2-astra', true),
    ('codex', 'gpt-6.3-astra', true),
    ('codex', 'gpt-6-astra', true),
    ('codex', 'gpt-6.1-terra', true),
    ('codex', 'gpt-6-luna', true),
    ('codex', 'gpt-5.6-sol', true),
    ('codex', 'gpt-5.6-terra', true),
    ('codex', 'gpt-5.6-luna', true),
    ('kimi', 'kimi/kimi-for-coding', true),
    ('kimi', 'kimi/k3.1-pro', true),
    ('kimi', 'kimi/k3.1-pro-highspeed', true),
    ('kimi', 'kimi/kimi-for-coding-highspeed', true),
    ('antigravity', 'agy/gemini-4-hydrogen', true),
    ('antigravity', 'agy/gemini-helium', true),
    ('antigravity', 'agy/gemini-4-neon', true),
    ('antigravity', 'agy/gemini-4-carbon', true),
    ('antigravity', 'agy/claude-sonnet-5-5', true),
    ('antigravity', 'agy/claude-opus-5-5', true),
    ('antigravity', 'agy/gemini-4-argon', true),
    ('antigravity', 'agy/gpt-oss-120b', true),
    ('grok', 'grok-4.6', true),
    ('grok', 'grok-4.7', true),
    ('grok', 'grok-4.7-build-fast', true),
    ('grok', 'grok-4.5', true)
on conflict (provider, model_id) do nothing;
