// KerriPlay — Supabase client bootstrap.
// Public browser key only. Never place service_role/secret keys in this file.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.90.0/+esm";

export const SUPABASE_URL = "https://vbabdmhjffelpyoprdiu.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_rV2OXtqMfpshj30_q-giUw_asmZJ_gn";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage,
    storageKey: "kerriplay-supabase-auth"
  },
  realtime: {
    params: { eventsPerSecond: 10 }
  }
});

// KRP login IDs stay hidden from the user-facing email/password flow.
// The same mapping must be used for both sign-up and sign-in.
export function loginIdToEmail(value) {
  const raw = String(value || "").trim();
  if (raw.includes("@")) return raw.toLowerCase();
  const id = raw.toUpperCase();
  if (!/^KRP-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(id)) {
    throw new Error("Введите логин KRP-XXXXX-XXXXX.");
  }
  return id.replace(/-/g, "").toLowerCase() + "@accounts.kerriplay.invalid";
}

export function normalizeUsername(value) {
  return String(value || "").trim().replace(/^@/, "").toLocaleLowerCase("ru");
}

export function supabaseError(error) {
  if (!error) return "Неизвестная ошибка.";
  const message = String(error.message || "");
  if (/Invalid login credentials/i.test(message)) return "Неверный логин или пароль.";
  if (/User already registered|already been registered|email.*already.*(registered|exists)|already exists/i.test(message)) return "Этот логин уже существует. Переключитесь на «Вход» или проверьте сохранённый логин KRP.";
  if (/duplicate key|unique constraint/i.test(message)) return "Этот юзернейм уже занят.";
  if (/Email not confirmed/i.test(message)) return "Подтвердите почту в настройках аккаунта.";
  if (/network|fetch failed|Failed to fetch|соединени|connection|offline|load failed/i.test(message)) return "";
  return message || "Не удалось выполнить запрос.";
}


// ---- KerriPlay data layer (Supabase) ----
async function unwrap(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function currentUser() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user || null;
}

// Рамка читается отдельно: без колонки avatar_frame остальной профиль продолжит работать
async function withFrames(list) {
  const ids = list.filter(Boolean).map(p => p.uid);
  if (!ids.length) return list;
  const { data } = await supabase.from("profiles").select("id,avatar_frame").in("id", ids);
  (data || []).forEach(r => { const p = list.find(x => x && x.uid === r.id); if (p) p.avatarFrame = r.avatar_frame; });
  return list;
}

export async function readProfile(uid) {
  const row = await unwrap(supabase.from("profiles")
    .select("id,display_name,username,bio,avatar_url,banner_url,public_key,created_at,last_seen_at")
    .eq("id", uid).maybeSingle());
  return row ? (await withFrames([{
    uid: row.id, displayName: row.display_name, username: row.username, bio: row.bio,
    avatarUrl: row.avatar_url, bannerUrl: row.banner_url, publicKey: row.public_key,
    createdAt: row.created_at, lastSeenAt: row.last_seen_at
  }]))[0] : null;
}
export async function readOwnProfile() {
  const row = await unwrap(supabase.rpc("get_my_private_profile"));
  return row ? (await withFrames([{
    uid: row.id, loginId: row.login_id, displayName: row.display_name, username: row.username,
    bio: row.bio, avatarUrl: row.avatar_url, bannerUrl: row.banner_url, publicKey: row.public_key,
    createdAt: row.created_at, lastSeenAt: row.last_seen_at
  }]))[0] : null;
}

export async function readProfiles(uids) {
  const ids=[...new Set((uids||[]).filter(Boolean))];
  if(!ids.length)return [];
  const rows=await unwrap(supabase.from("profiles")
    .select("id,display_name,username,bio,avatar_url,banner_url,public_key,created_at,last_seen_at")
    .in("id",ids));
  return withFrames(rows.map(row=>({uid:row.id,displayName:row.display_name,username:row.username,bio:row.bio,
    avatarUrl:row.avatar_url,bannerUrl:row.banner_url,publicKey:row.public_key,createdAt:row.created_at,lastSeenAt:row.last_seen_at})));
}

export async function findProfileByUsername(username) {
  const normalized = normalizeUsername(username);
  const row = await unwrap(supabase.from("profiles").select("id,display_name,username,bio,avatar_url,banner_url,public_key,created_at,last_seen_at").eq("username", normalized).maybeSingle());
  return row ? (await withFrames([{
    uid: row.id, displayName: row.display_name, username: row.username,
    bio: row.bio, avatarUrl: row.avatar_url, bannerUrl: row.banner_url,
    publicKey: row.public_key, createdAt: row.created_at, lastSeenAt: row.last_seen_at
  }]))[0] : null;
}

export async function updateOwnProfile({ displayName, username, bio, publicKey, avatarUrl, bannerUrl, avatarFrame }) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const patch = {};
  if (avatarFrame !== undefined) {
    const { error } = await supabase.from("profiles").update({ avatar_frame: avatarFrame }).eq("id", user.id);
    if (error) throw new Error("Рамка не сохранена: " + error.message);
  }
  if (displayName !== undefined) patch.display_name = String(displayName).trim();
  if (username !== undefined) patch.username = normalizeUsername(username);
  if (bio !== undefined) patch.bio = String(bio).slice(0, 160);
  if (publicKey !== undefined) patch.public_key = publicKey;
  if (avatarUrl !== undefined) patch.avatar_url = avatarUrl;
  if (bannerUrl !== undefined) patch.banner_url = bannerUrl;
  return unwrap(supabase.from("profiles").update(patch).eq("id", user.id).select("id,display_name,username,bio,avatar_url,banner_url,public_key,created_at,updated_at,last_seen_at").single());
}

export async function touchLastSeen() {
  const user = await currentUser();
  if (!user) return null;
  const timestamp = new Date().toISOString();
  return unwrap(supabase.from("profiles").update({ last_seen_at: timestamp })
    .eq("id", user.id).select("last_seen_at").single());
}

export async function subscribeUserPresence(callback) {
  const user = await currentUser();
  if (!user) return () => {};
  const channel = supabase.channel("kerriplay-global-presence", { config: { presence: { key: user.id } } });
  const emit = () => {
    const ids = [...new Set(Object.values(channel.presenceState()).flat().map(entry => entry.uid).filter(Boolean))];
    callback(ids);
  };
  channel.on("presence", { event: "sync" }, emit);
  channel.on("presence", { event: "join" }, emit);
  channel.on("presence", { event: "leave" }, emit);
  channel.subscribe(async status => {
    if (status === "SUBSCRIBED") {
      const { error } = await channel.track({ uid: user.id, online_at: new Date().toISOString() });
      if (error) console.warn("User presence:", error.message);
      emit();
    }
  });
  return () => { supabase.removeChannel(channel); };
}
export async function sendFriendRequest(targetUid) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  if (!targetUid || targetUid === user.id) throw new Error("Нельзя добавить самого себя.");
  const outgoing = await unwrap(supabase.from("friend_requests").select("*")
    .eq("from_uid", user.id).eq("to_uid", targetUid).maybeSingle());
  if (outgoing?.status === "pending") throw new Error("Заявка этому человеку уже отправлена.");
  if (outgoing?.status === "accepted") throw new Error("Этот пользователь уже у вас в друзьях.");
  const incoming = await unwrap(supabase.from("friend_requests").select("*")
    .eq("from_uid", targetUid).eq("to_uid", user.id).maybeSingle());
  if (incoming?.status === "pending") throw new Error("Этот человек уже отправил вам заявку. Откройте «Заявки на дружбу» и примите её.");
  if (incoming?.status === "accepted") throw new Error("Вы уже друзья с этим пользователем.");
  if (outgoing?.status === "rejected") {
    await unwrap(supabase.from("friend_requests").delete().eq("id", outgoing.id).eq("from_uid", user.id));
  }
  try {
    return await unwrap(supabase.from("friend_requests")
      .insert({ from_uid: user.id, to_uid: targetUid, status: "pending" }).select().single());
  } catch (error) {
    if (/duplicate key|unique constraint/i.test(String(error.message || ""))) {
      throw new Error("Заявка уже существует. Проверьте раздел «Заявки на дружбу».");
    }
    throw error;
  }
}

export async function listFriends() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const links = await unwrap(supabase.from("friendships").select("friend_id").eq("user_id", user.id));
  if (!links.length) return [];
  const rows = await unwrap(supabase.from("profiles").select("id,display_name,username,bio,avatar_url,banner_url,public_key,created_at,last_seen_at").in("id", links.map(x => x.friend_id)));
  return withFrames(rows.map(row => ({ uid: row.id, displayName: row.display_name, username: row.username, bio: row.bio, avatarUrl: row.avatar_url, bannerUrl: row.banner_url, publicKey: row.public_key, createdAt: row.created_at, lastSeenAt: row.last_seen_at })));
}

export async function listIncomingRequests() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("friend_requests").select("*")
    .eq("to_uid", user.id).eq("status", "pending").order("created_at", { ascending: false }));
}

export async function respondFriendRequest(requestId, accept) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  let request = await unwrap(supabase.from("friend_requests").select("*")
    .eq("id", requestId).eq("to_uid", user.id).maybeSingle());
  if (!request) throw new Error("Заявка не найдена или больше вам не доступна.");
  if (!accept) {
    if (request.status === "pending") {
      request = await unwrap(supabase.from("friend_requests").update({ status: "rejected" })
        .eq("id", requestId).eq("to_uid", user.id).eq("status", "pending").select("*").single());
    } else if (request.status !== "rejected") {
      throw new Error("Эта заявка уже принята.");
    }
    return request;
  }
  if (request.status === "rejected") throw new Error("Заявка уже отклонена. Попросите отправителя прислать её повторно.");
  if (request.status === "pending") {
    request = await unwrap(supabase.from("friend_requests").update({ status: "accepted" })
      .eq("id", requestId).eq("to_uid", user.id).eq("status", "pending").select("*").single());
  }
  const pair = [
    { user_id: user.id, friend_id: request.from_uid },
    { user_id: request.from_uid, friend_id: user.id }
  ];
  await unwrap(supabase.from("friendships").upsert(pair, {
    onConflict: "user_id,friend_id", ignoreDuplicates: true
  }));
  return request;
}

export async function getOrCreateChat(otherUid) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  if (otherUid === user.id) throw new Error("Нельзя открыть чат с самим собой.");
  const [user_a, user_b] = [user.id, otherUid].sort();
  let chat = await unwrap(supabase.from("chats").select("*").eq("user_a", user_a).eq("user_b", user_b).maybeSingle());
  if (chat) return chat;
  try {
    chat = await unwrap(supabase.from("chats").insert({ user_a, user_b }).select("*").single());
  } catch (error) {
    if (!/duplicate key|unique constraint/i.test(String(error.message || ""))) throw error;
    chat = await unwrap(supabase.from("chats").select("*").eq("user_a", user_a).eq("user_b", user_b).single());
  }
  return chat;
}

export async function listMyChats() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("chats").select("*")
    .or("user_a.eq." + user.id + ",user_b.eq." + user.id)
    .order("last_message_at", { ascending: false }));
}

export async function deleteChat(chatId) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  if (!chatId) throw new Error("Не указан чат для удаления.");
  const deleted = await unwrap(supabase.from("chats").delete().eq("id", chatId).select("id").maybeSingle());
  if (!deleted?.id) throw new Error("Переписка не удалена: проверьте доступ к чату.");
  return deleted;
}

export async function listMyChatSummaries() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.rpc("get_my_chat_summaries"));
}

export async function listMessages(chatId, count = 200) {
  const rows = await unwrap(supabase.from("messages").select("*").eq("chat_id", chatId)
    .order("created_at", { ascending: false }).limit(Math.min(200, Math.max(1, count))));
  return rows.reverse();
}

export async function markChatMessagesDelivered(chatId) {
  const user = await currentUser();
  if (!user) return [];
  return unwrap(supabase.from("messages").update({ delivered_at: new Date().toISOString() })
    .eq("chat_id", chatId).neq("sender_uid", user.id).is("delivered_at", null)
    .select("id, delivered_at, read_at"));
}

export async function markMessagesDeliveredForChats(chatIds) {
  const user = await currentUser();
  if (!user || !Array.isArray(chatIds) || !chatIds.length) return [];
  return unwrap(supabase.from("messages").update({ delivered_at: new Date().toISOString() })
    .in("chat_id", chatIds).neq("sender_uid", user.id).is("delivered_at", null)
    .select("id, chat_id, delivered_at"));
}

export async function markChatMessagesRead(chatId) {
  const user = await currentUser();
  if (!user) throw new Error("Сессия аккаунта не найдена: сообщения не отмечены прочитанными.");
  const now = new Date().toISOString();
  const updated = await unwrap(supabase.from("messages").update({ read_at: now })
    .eq("chat_id", chatId).neq("sender_uid", user.id).is("read_at", null)
    .select("id, sender_uid, delivered_at, read_at"));
  const { count, error } = await supabase.from("messages").select("id", { count: "exact", head: true })
    .eq("chat_id", chatId).neq("sender_uid", user.id).is("read_at", null);
  if (error) throw error;
  if ((count || 0) > 0) throw new Error("Supabase не смог отметить сообщения прочитанными. Проверьте права UPDATE для messages.");
  return updated || [];
}

export async function countUnreadMessages(chatId) {
  const user = await currentUser();
  if (!user) return 0;
  const { count, error } = await supabase.from("messages").select("id", { count: "exact", head: true })
    .eq("chat_id", chatId).neq("sender_uid", user.id).is("read_at", null);
  if (error) throw error;
  return count || 0;
}

export async function sendChatMessage(chatId, payload, messageId = null) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const message = await unwrap(supabase.from("messages")
    .insert({ ...(messageId ? { id: messageId } : {}), chat_id: chatId, sender_uid: user.id, payload }).select("*").single());
  return message;
}

export async function updateChatMessage(messageId, patch) {
  return unwrap(supabase.from("messages").update(patch).eq("id", messageId).select("*").single());
}

export function subscribeToTable(table, filter, callback) {
  const channel = supabase.channel("kerriplay-" + table + "-" + crypto.randomUUID())
    .on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) },
      payload => callback(payload))
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

// Low-latency room events supplement Postgres Changes. Database writes remain authoritative.
const roomLiveChannels = new Map();
function getRoomLiveChannel(roomCode) {
  let entry = roomLiveChannels.get(roomCode);
  if (entry) return entry;
  const callbacks = new Set();
  const channel = supabase.channel("kerriplay-room-live-" + roomCode, {
    config: { broadcast: { self: false } }
  });
  for (const event of ["game_move", "game_message", "game_reaction"]) {
    channel.on("broadcast", { event }, message => {
      for (const callback of callbacks) {
        try { callback(event, message.payload); }
        catch (error) { console.warn("Room live event:", error); }
      }
    });
  }
  let settleReady;
  const ready = new Promise(resolve => { settleReady = resolve; });
  let settled = false;
  const finish = value => { if (!settled) { settled = true; settleReady(value); } };
  channel.subscribe(status => {
    if (status === "SUBSCRIBED") finish(true);
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") finish(false);
  });
  entry = { channel, callbacks, ready, finish };
  roomLiveChannels.set(roomCode, entry);
  return entry;
}
export function subscribeRoomLive(roomCode, callback) {
  const entry = getRoomLiveChannel(roomCode);
  entry.callbacks.add(callback);
  return () => {
    entry.callbacks.delete(callback);
    if (!entry.callbacks.size && roomLiveChannels.get(roomCode) === entry) {
      roomLiveChannels.delete(roomCode);
      entry.finish(false);
      supabase.removeChannel(entry.channel);
    }
  };
}
export async function broadcastRoomLive(roomCode, event, payload) {
  if (!["game_move", "game_message", "game_reaction"].includes(event)) throw new Error("Unsupported room event.");
  const entry = getRoomLiveChannel(roomCode);
  const ready = await entry.ready;
  if (!ready) throw new Error("Room live channel is not connected.");
  const { error } = await entry.channel.send({ type: "broadcast", event, payload });
  if (error) throw error;
  return true;
}

export async function uploadAvatarFile(file) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  if (!file || !file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
    throw new Error("Аватар должен быть изображением до 5 МБ.");
  }
  const ext = (file.name || "").split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "") || "img";
  const path = user.id + "/avatar-" + crypto.randomUUID() + "." + ext;
  await unwrap(supabase.storage.from("avatars").upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false }));
  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  const publicUrl = data.publicUrl + "?v=" + Date.now();
  await updateOwnProfile({ avatarUrl: publicUrl });
  return publicUrl;
}

export async function createGameRoom(roomCode, board = ["","","","","","","","",""]) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_rooms").insert({
    room_code: roomCode, host_uid: user.id, board, turn: "X", status: "waiting"
  }).select("*").single());
}

export async function joinGameRoom(roomCode) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_rooms").update({
    guest_uid: user.id, status: "playing"
  }).eq("room_code", roomCode).neq("host_uid", user.id).is("guest_uid", null).eq("status", "waiting").select("*").single());
}

export async function updateGameRoom(roomCode, patch) {
  return unwrap(supabase.from("game_rooms").update(patch).eq("room_code", roomCode).select("*").single());
}

export async function sendGameInvite(targetUid, roomCode) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_invites").insert({
    from_uid: user.id, target_uid: targetUid, room_code: roomCode
  }).select("*").single());
}

export async function listGameInvites() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_invites").select("*").eq("target_uid", user.id)
    .order("created_at", { ascending: false }));
}

export async function deleteGameInvite(inviteId) {
  return unwrap(supabase.from("game_invites").delete().eq("id", inviteId));
}


export async function uploadEncryptedChatMedia(chatId, messageId, encryptedBytes) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const path = chatId + "/" + user.id + "/" + messageId;
  await unwrap(supabase.storage.from("chat-media").upload(path, encryptedBytes, {
    contentType: "application/octet-stream", upsert: false
  }));
  return path;
}

export async function downloadEncryptedChatMedia(path) {
  const { data, error } = await supabase.storage.from("chat-media").download(path);
  if (error) throw error;
  return data;
}

export async function deleteOwnInvite(inviteId) {
  return unwrap(supabase.from("game_invites").delete().eq("id", inviteId));
}

export async function leaveGameRoom(roomCode) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const room = await unwrap(supabase.from("game_rooms").select("*").eq("room_code", roomCode).single());
  if (room.host_uid === user.id) {
    return unwrap(supabase.from("game_rooms").delete().eq("room_code", roomCode));
  }
  if (room.guest_uid === user.id) {
    return unwrap(supabase.from("game_rooms").update({
      guest_uid: null, status: "waiting", board: ["","","","","","","","",""], turn: "X", round_id: crypto.randomUUID()
    }).eq("room_code", roomCode).eq("guest_uid", user.id).select("*").single());
  }
  throw new Error("Вы не участник этой комнаты.");
}

// ---- Supabase Auth for KRP login IDs ----
export async function registerWithLogin({ loginId, password, displayName, username, bio = "", publicKey = null }) {
  const email = loginIdToEmail(loginId);
  if (String(password || "").length < 10) throw new Error("Пароль должен содержать минимум 10 символов.");
  const cleanName = String(displayName || "").trim();
  const cleanUsername = normalizeUsername(username);
  if (cleanName.length < 2 || cleanName.length > 24) throw new Error("Никнейм должен содержать 2–24 символа.");
  if (!/^[\p{L}\p{N}_]{3,20}$/u.test(cleanUsername)) throw new Error("Юзернейм: 3–20 букв, цифр или _.");
  let authUser;
  const signup = await supabase.auth.signUp({ email, password });
  if (signup.error) {
    if (!/already registered|already exists/i.test(String(signup.error.message || ""))) throw signup.error;
    const recovery = await supabase.auth.signInWithPassword({ email, password });
    if (recovery.error) throw new Error("Этот логин KRP уже занят. Если вы ранее пытались зарегистрироваться, попробуйте войти с тем же паролем.");
    authUser = recovery.data.user;
    if (!authUser) throw new Error("Не удалось восстановить незавершённую регистрацию. Попробуйте обычный вход.");
    const existing = await readProfile(authUser.id);
    if (existing) throw new Error("Этот логин уже зарегистрирован. Переключитесь на «Вход».");
  } else {
    authUser = signup.data.user;
    if (!authUser) throw new Error("Supabase не вернул пользователя после регистрации.");
    if (!signup.data.session) {
      const autoLogin = await supabase.auth.signInWithPassword({ email, password });
      if (autoLogin.error || !autoLogin.data.session) {
        throw new Error("Аккаунт создан, но Supabase не выдал сессию. Отключите Confirm email в Authentication → Providers → Email, затем войдите с тем же логином и паролем.");
      }
      authUser = autoLogin.data.user;
    }
  }
  const row = { id: authUser.id, login_id: String(loginId).toUpperCase(), display_name: cleanName, username: cleanUsername, bio: String(bio).slice(0, 160), public_key: publicKey };
  try { await unwrap(supabase.from("profiles").insert(row)); }
  catch (profileError) { await supabase.auth.signOut(); throw profileError; }
  return { user: authUser, profile: await readOwnProfile() };
}
export async function signInWithLogin(loginId, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: loginIdToEmail(loginId),
    password
  });
  if (error) throw error;
  return { user: data.user, profile: await readOwnProfile() };
}

export async function signOutAccount() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function onAccountChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user || null);
  });
  return () => data.subscription.unsubscribe();
}



export async function recordGameResult(roomCode, board) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  if (!Array.isArray(board) || board.length !== 9) throw new Error("Некорректное игровое поле.");
  const room = await readGameRoom(roomCode);
  if (!room || !room.round_id || !room.guest_uid) throw new Error("Комната или раунд не найдены.");
  if (room.host_uid !== user.id && room.guest_uid !== user.id) throw new Error("Вы не участник этой партии.");
  if (JSON.stringify(room.board) !== JSON.stringify(board)) throw new Error("Поле игры ещё не синхронизировано.");
  const row = { round_id: room.round_id, room_code: roomCode, host_uid: room.host_uid, guest_uid: room.guest_uid, board };
  try {
    return await unwrap(supabase.from("game_results").insert(row).select("*").single());
  } catch (error) {
    if (!/duplicate key|unique constraint/i.test(String(error.message || ""))) throw error;
    return unwrap(supabase.from("game_results").select("*").eq("round_id", room.round_id).single());
  }
}

export async function getPlayerStats(uid) {
  if (!uid) throw new Error("Не указан профиль игрока.");
  const row = await unwrap(supabase.from("player_stats").select("*").eq("user_id", uid).maybeSingle());
  return row || { user_id: uid, games_played: 0, wins: 0, losses: 0, draws: 0, win_rate: 0 };
}

export async function listGameResults(uid, count = 5) {
  if (!uid) throw new Error("Не указан профиль игрока.");
  return unwrap(supabase.from("game_results").select("round_id,room_code,host_uid,guest_uid,winner_uid,finished_at")
    .or("host_uid.eq." + uid + ",guest_uid.eq." + uid)
    .order("finished_at", { ascending: false }).limit(Math.min(20, Math.max(1, count))));
}

export async function readGameRoom(roomCode) {
  return unwrap(supabase.from("game_rooms").select("*").eq("room_code", roomCode).maybeSingle());
}

export async function releaseGuestSlot(roomCode) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_rooms").update({
    guest_uid: null, status: "waiting", board: ["","","","","","","","",""], turn: "X", round_id: crypto.randomUUID()
  }).eq("room_code", roomCode).eq("host_uid", user.id).select("*").single());
}

export async function subscribeRoomPresence(roomCode, role, callback) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  const channel = supabase.channel("kerriplay-room-presence-" + roomCode, {
    config: { presence: { key: user.id } }
  });
  channel.on("presence", { event: "sync" }, () => {
    const entries = Object.values(channel.presenceState()).flat();
    callback({
      hostConnected: entries.some(entry => entry.role === "host"),
      guestConnected: entries.some(entry => entry.role === "guest")
    });
  });
  channel.subscribe(async status => {
    if (status === "SUBSCRIBED") {
      const { error } = await channel.track({ uid: user.id, role, online_at: new Date().toISOString() });
      if (error) console.warn("Room presence:", error.message);
    }
  });
  return () => { supabase.removeChannel(channel); };
}


// Password-derived, per-user encrypted ECDH private-key backup.
// The plaintext private key and the wrapping key never leave the browser.
export async function savePrivateKeyRecoveryBackup({ encryptedPrivateKey, salt, iv }) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("private_key_recovery_backups").upsert({
    user_id: user.id, encrypted_private_key: encryptedPrivateKey, salt, iv,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id" }));
}
export async function readPrivateKeyRecoveryBackup() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("private_key_recovery_backups")
    .select("encrypted_private_key,salt,iv").eq("user_id", user.id).maybeSingle());
}
export async function createPasswordRecoveryCode(code) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Сначала войдите в аккаунт.");
  const response = await fetch(SUPABASE_URL + "/functions/v1/kerriplay-password-recovery", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + token },
    body: JSON.stringify({ action: "create", code })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось создать секретный код.");
  return result.code;
}
export async function resetPasswordWithRecoveryCode({ loginId, code, newPassword }) {
  const response = await fetch(SUPABASE_URL + "/functions/v1/kerriplay-password-recovery", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ action: "reset", loginId, code, newPassword })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось восстановить пароль.");
  return result;
}

export async function savePrivateKeyBackup({ encryptedPrivateKey, salt, iv }) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("user_key_backups").upsert({
    user_id: user.id,
    encrypted_private_key: encryptedPrivateKey,
    salt,
    iv,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id" }));
}

export async function readPrivateKeyBackup() {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("user_key_backups").select("encrypted_private_key,salt,iv")
    .eq("user_id", user.id).maybeSingle());
}


export async function listGameMessages(roomCode, count = 80) {
  return unwrap(supabase.from("game_messages").select("*").eq("room_code", roomCode)
    .order("created_at", { ascending: true }).limit(Math.min(150, Math.max(1, count))));
}

export async function sendGameMessage(roomCode, payload) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("game_messages")
    .insert({ room_code: roomCode, sender_uid: user.id, payload }).select("*").single());
}

export async function deleteChatMessage(messageId) {
  const user = await currentUser();
  if (!user) throw new Error("Сначала войдите в аккаунт.");
  return unwrap(supabase.from("messages").delete().eq("id", messageId).eq("sender_uid", user.id).select("id"));
}

export async function listUnreadMessages() {
  const user = await currentUser();
  if (!user) return [];
  return unwrap(supabase.from("messages").select("chat_id,deleted,deleted_for")
    .neq("sender_uid", user.id).is("read_at", null).order("created_at", { ascending: false }).limit(1000));
}

export async function setGameMessageReaction(messageId, on) {
  return unwrap(supabase.rpc("set_game_reaction", { p_id: String(messageId), p_on: !!on }));
}

export async function listIncomingFriendRequests() {
  const user = await currentUser();
  if (!user) return [];
  return unwrap(supabase.from("friend_requests").select("*").eq("to_uid", user.id).eq("status", "pending"));
}

export async function removeFriend(friendUid) {
  return unwrap(supabase.rpc("remove_friend", { p_friend: friendUid }));
}
