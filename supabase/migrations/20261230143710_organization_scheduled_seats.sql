-- A lower number of client workspaces waits for the end of the month paid (RER-2027). Stripe carries the lower
-- quantity at once, uncredited; `max_workspaces` keeps what is paid for until the period advances, and
-- `scheduled_seats` says what comes then. `seats_locked_until` is the lease of the change in progress: one
-- at a time per organization, so two of them never pay twice.
alter table public.organizations
    add column if not exists scheduled_seats integer check (scheduled_seats between 0 and 1000),
    add column if not exists seats_locked_until timestamptz not null default 'epoch';

comment on column public.organizations.scheduled_seats is 'How many workspaces it pays for once current_period_end is reached, when fewer than max_workspaces. Null when nothing changes.';
comment on column public.organizations.max_workspaces is 'How many workspaces it may hold, archived ones aside. For billing = stripe, the quantity paid for until current_period_end.';
