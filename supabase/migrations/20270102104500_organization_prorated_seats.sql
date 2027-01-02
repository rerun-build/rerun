-- The quantity of a subscription may follow the workspaces that run, prorated on the next invoice, instead of
-- being the places bought ahead. `max_workspaces` is then a ceiling of its own, which the subscription never
-- writes, and nothing is ever scheduled in `scheduled_seats`.
alter table public.organizations
    add column if not exists prorated_seats boolean not null default false;

comment on column public.organizations.prorated_seats is 'Whether the quantity of its subscription follows the workspaces that run. max_workspaces is then a ceiling, not the quantity paid for.';
