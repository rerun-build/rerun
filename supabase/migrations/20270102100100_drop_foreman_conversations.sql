-- A copy of the Chief of Staff's conversations, kept for the builds of the app that listened to it. None is
-- accepted any more (iOS 68 and Android 33 listen to `sessions`), and nothing reads or writes it. Its
-- policies and its place in the realtime publication go with it.
--
-- Dropping its foreign keys locks `workspaces` and `users` for an instant: behind a long query it gives up
-- rather than hold every read of the app.
set local lock_timeout = '5s';

drop table if exists public.foreman_conversations;
