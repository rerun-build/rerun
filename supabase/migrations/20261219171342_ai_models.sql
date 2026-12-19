-- The models the providers publish, as the hub's daily discovery found them (RER-1465): the catalogue
-- the app serves is the hand-written one of the code, then the rows of this table it does not name. A
-- model seen for the first time after the first run is offered at once, marked new; one that leaves
-- every catalogue it was read from for 3 runs in a row is retired, and the daily sweep moves its pins
-- to `successor_id`.
create table if not exists public.ai_models (
    -- The engine's provider (`anthropic`, `openai`, `google`, `openrouter`), or a
    -- subscription whose CLI listed it for an account (`claude`, `codex`, `kimi`, `antigravity`, `grok`).
    provider text not null,
    model_id text not null,
    name text,
    context_window integer check (context_window is null or context_window > 0),
    input_price_per_million numeric,
    output_price_per_million numeric,
    source text not null check (source in ('models_dev', 'openrouter', 'cli')),
    -- Seen on the very first run: known before the discovery existed, never offered as new.
    baseline boolean not null default false,
    first_seen_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now(),
    -- Runs in a row it was missing from every catalogue it is read from.
    missing_runs integer not null default 0,
    retired_at timestamptz,
    successor_id text,
    -- When the card tracing its retirement was opened, so it is opened once.
    retirement_reported_at timestamptz,
    primary key (provider, model_id)
);

create index if not exists ai_models_first_seen_at_idx on public.ai_models (first_seen_at) where not baseline;
create index if not exists ai_models_retired_idx on public.ai_models (retired_at) where retired_at is not null;

-- Written and read by the hub alone, with the service role.
alter table public.ai_models enable row level security;
revoke all on table public.ai_models from anon, authenticated;
grant select, insert, update, delete on table public.ai_models to service_role;

create policy two_step_required on public.ai_models as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
