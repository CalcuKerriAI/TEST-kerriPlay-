-- Разрешить удалять только свои сообщения (Supabase → SQL Editor)
drop policy if exists "delete own messages" on public.messages;
create policy "delete own messages" on public.messages
  for delete to authenticated using (sender_uid = auth.uid());
