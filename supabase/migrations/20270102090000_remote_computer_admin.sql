-- Admin commands (sudo) of a linked computer, turned on or off by the person who linked it from another
-- device. The hub keeps the last order and what the computer reports; the sudo password stays in the
-- computer's keychain and no column may ever hold it. Written by the service role only, and left out of
-- the columns members may read.
alter table public.remote_computers
    -- Null: the computer never reported (an older app, Windows), so it cannot be steered from elsewhere.
    add column if not exists admin_ready boolean,
    add column if not exists admin_on boolean not null default false,
    add column if not exists admin_until timestamptz,
    -- The number of the last order, and the last one the computer dealt with.
    add column if not exists admin_change integer not null default 0,
    add column if not exists admin_applied integer not null default 0,
    add column if not exists admin_changed_at timestamptz;
