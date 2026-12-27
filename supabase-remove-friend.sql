-- Удаление из друзей (Supabase → SQL Editor)
create or replace function public.remove_friend(p_friend uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.friendships
  where (user_id = auth.uid() and friend_id = p_friend)
     or (user_id = p_friend and friend_id = auth.uid());
  delete from public.friend_requests
  where (from_uid = auth.uid() and to_uid = p_friend)
     or (from_uid = p_friend and to_uid = auth.uid());
$$;

revoke all on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;
