-- Реакции в чате комнаты (Supabase → SQL Editor)
alter table public.game_messages add column if not exists reactions jsonb not null default '{}'::jsonb;

create or replace function public.set_game_reaction(p_id text, p_on boolean)
returns void language sql security definer set search_path = public as $$
  update public.game_messages m
  set reactions = case when p_on
    then m.reactions || jsonb_build_object(auth.uid()::text, '❤️')
    else m.reactions - auth.uid()::text end
  from public.game_rooms r
  where m.id::text = p_id and r.room_code = m.room_code
    and auth.uid() in (r.host_uid, r.guest_uid);
$$;

revoke all on function public.set_game_reaction(text, boolean) from public, anon;
grant execute on function public.set_game_reaction(text, boolean) to authenticated;
