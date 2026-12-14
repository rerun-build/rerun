-- A trial now runs 4 coworkers instead of 3 (RER-1054). New trials get 4 from the webhook; the trials
-- in flight hold the 3 written by 20261021090000, and the place this frees lets the owner switch a
-- fourth coworker back on. A trial raised by hand above 3 keeps its number. Safe before or after the
-- deploy: the previous webhook keeps the larger of the column and its constant.
update public.workspaces
set max_agents = 4
where subscription_status = 'trialing'
  and max_agents = 3;
