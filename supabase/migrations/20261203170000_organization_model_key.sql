-- An organization may serve its clients' coworkers with its own OpenRouter key instead of the Rerun
-- credit (OrganizationModels in packages/contracts/src/organization-models.ts). The hub keeps the key
-- sealed and calls the models with it from /api/llm: the machines of the clients never hold it.
-- `organizations` is read and written by the service role alone.

-- `rerun_credit`: the models spend the credit the organization hands out, as before. `own_key`: they
-- spend the organization's key, and the credit only pays for paid data.
alter table public.organizations add column if not exists model_source text not null default 'rerun_credit' check (model_source in ('rerun_credit', 'own_key'));
-- AES-GCM, opened by the hub alone (lib/crypto/seal.ts). The hint is the last 4 characters, for the console.
alter table public.organizations add column if not exists model_key_sealed text;
alter table public.organizations add column if not exists model_key_hint text;
-- The OpenRouter model behind each Rerun tier (`fast`, `balanced`, `smart`), and how much one
-- workspace may spend of the key in a calendar month, in micro-dollars. Null: Rerun's models, no cap.
alter table public.organizations add column if not exists model_tiers jsonb;
alter table public.organizations add column if not exists model_monthly_cap_micros bigint check (model_monthly_cap_micros is null or model_monthly_cap_micros > 0);
-- Set when OpenRouter refused the key (revoked, out of funds), cleared by the next call it accepts.
alter table public.organizations add column if not exists model_key_error text;

-- A call paid with an organization's key is recorded like any other, never billed to the credit.
alter table public.rerun_usage_events add column if not exists paid_by text not null default 'rerun' check (paid_by in ('rerun', 'organization'));
create index if not exists rerun_usage_events_organization_month_idx on public.rerun_usage_events (workspace_id, created_at) where paid_by = 'organization';
