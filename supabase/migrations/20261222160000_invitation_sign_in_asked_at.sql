-- When the invitation's page last sent a signed-out visitor to sign in (RER-1602). The sign-in link
-- often opens in another browser, without the cookie that names the invitation: the hub then finds it
-- again from the account's address, within a short while of this stamp.

alter table public.workspace_invitations add column if not exists sign_in_asked_at timestamptz;
