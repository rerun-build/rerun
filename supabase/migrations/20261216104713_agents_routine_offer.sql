-- The offer to turn a coworker's first real mission of a trial into a routine (RER-1199): set once by
-- the engine's webhook, with the conversation it ran in and what was asked, then the answer.
-- { sessionId, request, offeredAt, decision?: 'created' | 'dismissed' | 'not_needed', decidedAt? }
alter table public.agents add column if not exists routine_offer jsonb;
