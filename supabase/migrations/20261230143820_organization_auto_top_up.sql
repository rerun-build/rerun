-- The rule that buys client workspaces before an organization runs out (RER-2027): `batch` more once no more
-- than `threshold` are left, never past `max`. Null until an owner sets it. `paused_at`: a card refused, nothing
-- is bought until an owner resumes it. `limit_noticed_at`: its owners were told once that it reached `max`.
alter table public.organizations
    add column if not exists auto_top_up_enabled boolean not null default false,
    add column if not exists auto_top_up_threshold integer check (auto_top_up_threshold between 0 and 50),
    add column if not exists auto_top_up_batch integer check (auto_top_up_batch between 1 and 100),
    add column if not exists auto_top_up_max integer check (auto_top_up_max between 1 and 1000),
    add column if not exists auto_top_up_paused_at timestamptz,
    add column if not exists auto_top_up_limit_noticed_at timestamptz;

alter table public.organizations
    drop constraint if exists organizations_auto_top_up_rule_check,
    add constraint organizations_auto_top_up_rule_check
        check (not auto_top_up_enabled or (auto_top_up_threshold is not null and auto_top_up_batch is not null and auto_top_up_max is not null));
