create table "public"."board_notes" (
    "id" uuid not null default gen_random_uuid(),
    "workspace_id" bigint not null,
    "body" text not null default '',
    "x" double precision not null,
    "y" double precision not null,
    "created_by" uuid default auth.uid(),
    "created_at" timestamp with time zone not null default now(),
    "updated_at" timestamp with time zone not null default now()
);

alter table "public"."board_notes" enable row level security;

alter table "public"."board_notes" add constraint "board_notes_pkey" primary key ("id");
alter table "public"."board_notes" add constraint "board_notes_workspace_id_fkey"
    foreign key ("workspace_id") references "public"."workspaces"("id") on delete cascade;
alter table "public"."board_notes" add constraint "board_notes_created_by_fkey"
    foreign key ("created_by") references auth.users ("id") on delete set null;
alter table "public"."board_notes" add constraint "board_notes_body_length" check (char_length("body") <= 2000);

create index board_notes_workspace_id_idx on public.board_notes using btree (workspace_id);

revoke all on table public.board_notes from anon, authenticated;
grant select, insert, update, delete on table public.board_notes to authenticated;

create policy "Members read the notes of their workspace"
on "public"."board_notes"
as permissive
for select
to authenticated
using ((workspace_id IN ( SELECT public.current_workspace_ids() AS current_workspace_ids)));

create policy "Members add notes to their workspace"
on "public"."board_notes"
as permissive
for insert
to authenticated
with check ((workspace_id IN ( SELECT public.current_workspace_ids() AS current_workspace_ids)));

create policy "Members edit the notes of their workspace"
on "public"."board_notes"
as permissive
for update
to authenticated
using ((workspace_id IN ( SELECT public.current_workspace_ids() AS current_workspace_ids)))
with check ((workspace_id IN ( SELECT public.current_workspace_ids() AS current_workspace_ids)));

create policy "Members delete the notes of their workspace"
on "public"."board_notes"
as permissive
for delete
to authenticated
using ((workspace_id IN ( SELECT public.current_workspace_ids() AS current_workspace_ids)));

create policy two_step_required on public.board_notes as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

create or replace function public.board_notes_touch_updated_at()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
    new.updated_at := now();
    return new;
end
$function$;

revoke execute on function public.board_notes_touch_updated_at() from public, anon, authenticated;

create trigger board_notes_touch_updated_at
    before update on public.board_notes
    for each row execute function public.board_notes_touch_updated_at();

do $$
begin
    if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'board_notes'
    ) then
        alter publication supabase_realtime add table public.board_notes;
    end if;
end $$;
