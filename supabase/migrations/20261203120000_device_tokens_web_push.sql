-- A browser subscribed to Web Push is a device like a phone: `platform = 'web'`, its push service
-- endpoint in `token` (unique per browser profile), and the two keys its payloads are encrypted with.
alter table public.device_tokens add column if not exists web_push_p256dh text;
alter table public.device_tokens add column if not exists web_push_auth text;
