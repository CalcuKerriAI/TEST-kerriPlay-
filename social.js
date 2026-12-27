import * as SB from "./supabase-client.js?v=frame16";
const $=id=>document.getElementById(id),state={user:null,profile:null,key:null,aes:null,chat:null,replyTo:null,objectUrls:[],unsubMessages:null,unsubIncomingMessages:null,unsubChats:null,unsubRequests:null,unsubInvites:null,press:null,lastMenuAt:0,messageRenderSeq:0,renderedMessageIds:new Set(),messageRefreshTimer:null,readReceiptTimer:null,presenceUnsub:null,presenceHeartbeat:null,presenceVisibilityHandler:null,onlineUsers:new Set()};
const enc=new TextEncoder(),dec=new TextDecoder();
const gameKeyCache=new Map(),chatKeyCache=new Map();
const CREATOR_USER_ID="ba195a67-eb6a-4612-af47-e53f45b32dfb";
const LOGIN_ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const generateLoginId=()=>{const saved=localStorage.getItem("kerriplay-pending-login");if(/^KRP-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(saved||""))return saved;const bytes=crypto.getRandomValues(new Uint8Array(10));const raw=Array.from(bytes,b=>LOGIN_ALPHABET[b%LOGIN_ALPHABET.length]).join("");const id="KRP-"+raw.slice(0,5)+"-"+raw.slice(5);localStorage.setItem("kerriplay-pending-login",id);return id};
const validUsername=value=>/^[\p{L}\p{N}_]{3,20}$/u.test(value);
const isCreator=p=>p?.uid===CREATOR_USER_ID;
const profileBio=p=>p?.bio||"";
const creatorStatusMarkup=p=>isCreator(p)?'<div class="soc-creator-status">Статус петухов: псевдосоздатель ии слопа</div>':"";
const profileBadge=p=>isCreator(p)?'<span class="soc-badge">петух</span>':"";
const avatarFrameMarkup=frame=>frame?'<img class="soc-avatar-frame" src="./assets/avatar-frame-'+frame+'.webp?v=20261226-assets1" alt="" aria-hidden="true">':'';
const avatarMarkup=(p,hero=false)=>'<div class="soc-avatar'+(hero?' hero':'')+'">'+(p?.avatarUrl?'<span class="soc-avatar-letter">'+safe((p?.displayName||"U").slice(0,1).toUpperCase())+'</span><img class="soc-avatar-photo" src="'+safe(p.avatarUrl)+'" alt="Аватар" loading="eager" decoding="async" fetchpriority="high" referrerpolicy="no-referrer" onload="this.classList.add(\'is-loaded\')" onerror="this.remove()">':'<span class="soc-avatar-letter">'+safe((p?.displayName||"U").slice(0,1).toUpperCase())+'</span>')+avatarFrameMarkup(p?.avatarFrame)+'</div>';
const profileCardMarkup=(p,self=false)=>'<div class="soc-profile-card'+(isCreator(p)?' creator-profile':'')+'"><div class="soc-profile-head">'+avatarMarkup(p,true)+'<div class="soc-profile-identity"><div class="soc-profile-name"><span class="soc-display-name">'+safe(p?.displayName||"Пользователь")+'</span>'+profileBadge(p)+'</div><div class="soc-meta">@'+safe(p?.username||"")+'</div>'+creatorStatusMarkup(p)+'<div class="soc-profile-bio">'+safe(profileBio(p))+'</div></div></div></div><section class="soc-public-stats"><div class="soc-section-head"><div><div class="soc-section-title">Статистика игр</div><div class="soc-section-sub">Результаты завершённых партий</div></div></div><div class="soc-stats-grid" id="publicStats"><div class="soc-empty">Загружаем статистику…</div></div><div class="soc-section-title soc-history-title">Последние игры</div><div class="soc-history-list" id="publicHistory"></div></section>';
function renderProfileStatsSnapshot(snapshot,uid,statsEl,historyEl){
 if(!snapshot||!statsEl?.isConnected||!historyEl?.isConnected)return;
 const stats=snapshot.stats||{},streak=Number(snapshot.streak)||0,values=[["Игры",stats.games_played],["Победы",stats.wins],["Поражения",stats.losses],["Ничьи",stats.draws],["Винрейт",(Number(stats.win_rate)||0)+"%"],["Серия побед",streak]];
 statsEl.innerHTML=values.map(([label,value])=>'<div class="soc-stat-card"><div class="soc-stat-value">'+safe(value??0)+'</div><div class="soc-stat-label">'+safe(label)+'</div></div>').join("");
 historyEl.innerHTML="";const games=snapshot.games||[],peers=snapshot.peers||[];
 if(!games.length){historyEl.innerHTML='<div class="soc-empty">Завершённых партий пока нет.</div>';return}
 games.forEach((game,index)=>{const peer=peers[index],outcome=!game.winner_uid?"Ничья":game.winner_uid===uid?"Победа":"Поражение",row=document.createElement("div");row.className="soc-history-row";const date=game.finished_at?new Date(game.finished_at).toLocaleDateString("ru",{day:"numeric",month:"short"}):"";row.innerHTML='<div class="soc-history-main"><div class="soc-history-opponent">'+safe(peer?.displayName||"Соперник")+'</div><div class="soc-history-date">'+safe(date)+'</div></div><span class="soc-history-result '+(outcome==="Победа"?"win":outcome==="Поражение"?"loss":"draw")+'">'+outcome+'</span>';historyEl.append(row)});
}
async function warmProfileStatsCache(uid){
 if(!state.user||state.user.uid!==uid)return;
 try{
  const [stats,games,streakGames]=await Promise.all([SB.getPlayerStats(uid),SB.listGameResults(uid,5),SB.listGameResults(uid,20)]);
  const peerIds=[...new Set(games.map(game=>game.host_uid===uid?game.guest_uid:game.host_uid).filter(Boolean))];
  const peerRows=await SB.readProfiles(peerIds).catch(()=>[]),peerMap=new Map(peerRows.map(profile=>[profile.uid,profile]));
  const peers=games.map(game=>peerMap.get(game.host_uid===uid?game.guest_uid:game.host_uid)||null);
  let streak=0;for(const game of streakGames){if(game.winner_uid===uid)streak++;else break}
  const snapshot={stats,games,streak,peers,updatedAt:Date.now()};
  try{localStorage.setItem("kerri-profile-stats-"+uid,JSON.stringify(snapshot))}catch(e){}
 }catch(error){console.warn("KerriPlay profile stats warmup:",error)}
}
async function loadProfileStats(uid){
 const statsEl=$("publicStats"),historyEl=$("publicHistory");if(!uid||!statsEl||!historyEl)return;
 const cacheKey="kerri-profile-stats-"+uid;let cached=null;try{cached=JSON.parse(localStorage.getItem(cacheKey)||"null")}catch(e){}
 if(cached)renderProfileStatsSnapshot(cached,uid,statsEl,historyEl);else{statsEl.innerHTML='<div class="soc-empty">Загружаем статистику…</div>';historyEl.innerHTML='<div class="soc-empty">Загружаем историю…</div>'}
 try{const [stats,games,streakGames]=await Promise.all([SB.getPlayerStats(uid),SB.listGameResults(uid,5),SB.listGameResults(uid,20)]);let streak=0;for(const game of streakGames){if(game.winner_uid===uid)streak++;else break}const peerIds=[...new Set(games.map(game=>game.host_uid===uid?game.guest_uid:game.host_uid).filter(Boolean))],peerRows=await SB.readProfiles(peerIds).catch(()=>[]),peerMap=new Map(peerRows.map(profile=>[profile.uid,profile])),peers=games.map(game=>peerMap.get(game.host_uid===uid?game.guest_uid:game.host_uid)||null);const snapshot={stats,games,streak,peers,updatedAt:Date.now()};try{localStorage.setItem(cacheKey,JSON.stringify(snapshot))}catch(e){}if(statsEl.isConnected&&historyEl.isConnected)renderProfileStatsSnapshot(snapshot,uid,statsEl,historyEl)}
 catch(error){if(!cached){if(statsEl.isConnected)statsEl.innerHTML='<div class="soc-empty">Статистика временно недоступна.</div>';if(historyEl.isConnected)historyEl.innerHTML=""}console.warn("KerriPlay public stats:",error)}
}
const bindProfileBanner=()=>{const img=$("profileBannerImage");if(img)img.onerror=()=>img.remove()};
const b64=a=>{const bytes=new Uint8Array(a);let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary)},unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avatarImageUrl=(value,size=160)=>{try{const url=new URL(value);if(!url.pathname.includes("/storage/v1/object/public/"))return value;url.pathname=url.pathname.replace("/storage/v1/object/public/","/storage/v1/render/image/public/");url.searchParams.set("width",String(size));url.searchParams.set("height",String(size));url.searchParams.set("resize","cover");url.searchParams.set("quality","70");return url.toString()}catch(e){return value}};
const toast=s=>{if(/соединени|connection|network|failed to fetch|load failed|offline/i.test(String(s||""))){console.warn("KerriPlay network notice suppressed:",s);return}if(!$("toast"))return;$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(window._socialToast);window._socialToast=setTimeout(()=>$("toast").classList.remove("show"),3200)};
const open=id=>{$(id)?.classList.add("open");$(id)?.setAttribute("aria-hidden","false")},close=id=>{$(id)?.classList.remove("open");$(id)?.setAttribute("aria-hidden","true");if(id==="messageContext")kpMsgClose()};
function setup(){
 if($("socialRoot"))return;
 const css=document.createElement("style");css.textContent=
 ".social-overlay{position:fixed;inset:0;z-index:40;display:flex;align-items:flex-end;justify-content:center;padding:12px;background:rgba(0,0,0,0);backdrop-filter:none;opacity:0;visibility:hidden;transition:opacity .38s,background .38s,visibility 0s .38s}"+
 ".social-overlay.open{opacity:1;visibility:visible;background:rgba(0,0,0,.53);backdrop-filter:blur(17px);transition:opacity .38s cubic-bezier(.22,1,.36,1),background .38s cubic-bezier(.22,1,.36,1)}"+
 ".social-sheet{width:min(100%,620px);max-height:96dvh;overflow:auto;border:1px solid rgba(255,255,255,.15);border-radius:29px;background:linear-gradient(145deg,rgba(35,36,41,.985),rgba(13,14,17,.99));box-shadow:0 28px 100px #0009;padding:25px;opacity:0;transform:translateY(35px) scale(.98);filter:blur(0);transition:opacity .38s cubic-bezier(.22,1,.36,1),transform .38s cubic-bezier(.22,1,.36,1)}"+
 ".social-overlay.open .social-sheet{opacity:1;transform:translateY(0) scale(1);filter:none}"+
 ".soc-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:18px}.soc-title{font-size:22px;font-weight:700;letter-spacing:-.7px}.soc-sub,.soc-meta,.soc-hint{font-size:11px;color:#92949d;line-height:1.5;margin-top:4px}.soc-close{width:35px;height:35px;border:1px solid #ffffff20;border-radius:50%;background:#ffffff0b;color:#eee;font-size:21px}.soc-profile-exit{border:0;background:transparent;padding:8px 0 8px 12px;color:#e8e9ed;font-size:13px;font-weight:620;letter-spacing:.1px;cursor:pointer;transition:opacity .25s ease,transform .25s ease}.soc-profile-exit:active{opacity:.65;transform:scale(.97)}body.sakura .soc-profile-exit{color:#8f596b}body.minecraft .soc-profile-exit{color:#cde8b9}body.minecraft.mc-pink .soc-profile-exit{color:#f0b9ca}"+" .soc-messages-exit{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:44px;margin:13px 0 14px;padding:10px 14px;border:1px solid rgba(255,255,255,.2);border-radius:12px;background:rgba(255,255,255,.045);color:#f5f5f7;font-size:14px;font-weight:700;letter-spacing:.1px;transition:transform .25s ease,background .25s ease,border-color .25s ease}.soc-messages-exit[hidden]{display:none!important}.soc-messages-exit:active{transform:scale(.97);background:rgba(255,255,255,.1)}body.sakura .soc-messages-exit{border-color:rgba(217,135,161,.42);background:rgba(255,255,255,.55);color:#704657}body.minecraft.mc-pink .soc-messages-exit{border-color:rgba(217,135,161,.42);background:rgba(255,255,255,.55);color:#704657}"+
 ".soc-input{width:100%;box-sizing:border-box;border:1px solid #ffffff20;border-radius:13px;background:#ffffff0c;color:#fff;padding:14px;font:14px inherit}.oauth-divider{display:flex;align-items:center;gap:12px;margin:16px 0 12px;color:#92949d;font-size:11px}.oauth-divider:before,.oauth-divider:after{content:'';height:1px;flex:1;background:#ffffff20}.oauth-stack{display:grid;gap:9px}.oauth-btn{display:flex;align-items:center;justify-content:center;gap:11px;width:100%;min-height:48px;padding:11px 15px;border:1px solid #d5d7da;border-radius:12px;background:#fff;color:#202124;font:600 14px/1.2 Arial,sans-serif;transition:transform .2s ease}.oauth-btn:active{transform:scale(.985)}.oauth-btn:disabled{opacity:.6}.oauth-btn svg{width:20px;height:20px;flex:0 0 20px}.oauth-btn.apple{border-color:#111;background:#000;color:#fff}.oauth-btn.apple svg{width:19px;height:22px}.soc-form{display:grid;gap:11px}.soc-btn{width:100%;border:1px solid #ffffff20;border-radius:14px;background:#ffffff10;color:#f4f4f6;padding:14px;font-size:14px;font-weight:620}.soc-btn.primary{background:#f1f1f3;color:#15161a}.soc-btn.ghost{background:transparent}.soc-tabs{display:flex;gap:8px;margin-bottom:16px}.soc-tab{flex:1;padding:10px;border:1px solid #ffffff20;border-radius:12px;background:transparent;color:#aaa;transition:background .28s ease,color .28s ease,border-color .28s ease,transform .28s cubic-bezier(.22,1,.36,1)}.soc-tab.active{background:#ffffff1a;color:white;transform:scale(1.015)}.soc-hidden{display:none!important}.auth-reveal{animation:authFieldIn .42s cubic-bezier(.22,1,.36,1) both}@keyframes authFieldIn{from{opacity:0;transform:translateY(-9px) scale(.985);filter:blur(5px)}to{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}}"+
 ".soc-badge{display:inline-flex;vertical-align:middle;margin-left:7px;padding:3px 7px;border:1px solid rgba(255,255,255,.2);border-radius:7px;background:rgba(255,255,255,.1);font-size:9px;font-weight:750;letter-spacing:.3px;text-transform:uppercase}body.sakura .soc-badge{background:#fff!important;color:#171717!important;border:1px solid #171717!important;box-shadow:0 0 0 1px rgba(255,255,255,.7)!important;text-shadow:none!important}.soc-notifications-content.animated-list{position:relative;display:flex;flex-direction:column;gap:8px;overflow:hidden;isolation:isolate}.soc-notifications-content.animated-list .animated-list-item{animation:notificationForm .72s cubic-bezier(.22,1,.36,1) calc(var(--notice-index,0)*90ms) both;will-change:transform,opacity,filter}.soc-notifications-content.animated-list .soc-section-title{animation:notificationTitle .55s cubic-bezier(.22,1,.36,1) both}@keyframes notificationForm{0%{opacity:0;transform:translateY(24px) scale(.965);filter:blur(8px)}55%{opacity:.9;filter:blur(2px)}100%{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}}@keyframes notificationTitle{from{opacity:0;transform:translateY(8px);filter:blur(5px)}to{opacity:1;transform:translateY(0);filter:blur(0)}}.soc-row{display:flex;align-items:center;gap:11px;padding:12px 0;border-bottom:1px solid #ffffff10}.soc-avatar{width:48px;height:48px;flex:0 0 auto;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:linear-gradient(145deg,#454750,#17181c);font-weight:700}.soc-avatar img{width:100%;height:100%;object-fit:cover}.soc-main{flex:1;min-width:0}.soc-name{font-size:14px;font-weight:650;overflow:hidden;text-overflow:ellipsis}.soc-small{border:1px solid #ffffff22;border-radius:10px;background:#ffffff0d;color:#eee;padding:9px 11px;font-size:12px}.soc-list{max-height:48dvh;overflow:auto}.soc-empty{text-align:center;color:#8f929b;padding:30px 12px;font-size:13px;line-height:1.6}"+
 ".soc-bubble{position:relative;touch-action:pan-y}.soc-reaction{position:static;display:inline-flex;align-items:center;gap:5px;width:max-content;max-width:100%;margin:7px 0 0;padding:3px 7px;border:1px solid rgba(255,105,145,.38);border-radius:999px;background:rgba(255,105,145,.13);color:#ff779f;font-size:11px;line-height:1;box-shadow:0 3px 12px rgba(255,90,135,.12);animation:heartPop .24s cubic-bezier(.2,1.5,.4,1) both;z-index:1}.soc-reaction span:first-child{font-size:13px}.soc-reaction.mine{background:rgba(255,105,145,.2);border-color:rgba(255,105,145,.65)}@keyframes heartPop{from{opacity:0;transform:scale(.7) translateY(4px)}to{opacity:1;transform:scale(1) translateY(0)}}.soc-swipe-reply{transform:translateX(-16px);transition:transform .2s cubic-bezier(.22,1,.36,1)}.soc-message-time{display:flex;justify-content:flex-end;align-items:center;gap:6px;margin-top:5px;text-align:right;font-size:10px;line-height:1;opacity:.58;font-variant-numeric:tabular-nums}.soc-edited-label{font-size:9px;letter-spacing:.1px;opacity:.8;white-space:nowrap}.soc-messages{display:flex;flex-direction:column;gap:8px;max-height:47dvh;min-height:250px;overflow:auto;padding:8px 0 15px}.soc-bubble{max-width:82%;align-self:flex-start;border:1px solid #ffffff12;border-radius:17px 17px 17px 5px;background:#ffffff13;padding:10px 13px;color:#f5f5f7;font-size:14px;line-height:1.42;white-space:pre-wrap;overflow-wrap:anywhere}.soc-bubble.mine{align-self:flex-end;background:#f1f1f3;color:#17181c;border-radius:17px 17px 5px 17px}.soc-bubble img,.soc-bubble video{display:block;max-width:100%;max-height:300px;border-radius:10px}.soc-composer{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;border-top:1px solid #ffffff12;padding-top:12px}.soc-reply-preview{order:-1;flex:0 0 100%;min-width:0;box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:12px;background:color-mix(in srgb,currentColor 7%,transparent);color:inherit;overflow:hidden;animation:replyPreviewIn .2s ease both}.soc-reply-preview.soc-hidden{display:none!important}.soc-reply-accent{align-self:stretch;width:3px;flex:0 0 3px;border-radius:4px;background:currentColor;opacity:.65}.soc-reply-copy{flex:1;min-width:0}.soc-reply-author{font-size:11px;line-height:1.35;font-weight:700;color:inherit;opacity:.88}.soc-reply-text{font-size:13px;line-height:1.35;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}.soc-reply-close{width:28px;height:28px;flex:0 0 28px;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:inherit;font-size:20px;line-height:1}.soc-reply-close:active{transform:scale(.92)}@keyframes replyPreviewIn{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}.soc-composer textarea{flex:1;resize:none;min-height:44px;max-height:110px}.soc-icon{width:43px;height:43px;border:1px solid #ffffff20;border-radius:13px;background:#ffffff0e;color:#eee;font-size:18px}.soc-send{background:#f1f1f3;color:#17181c}.soc-context{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:12px;padding:16px 16px calc(16px + env(safe-area-inset-bottom));background:rgba(0,0,0,0);backdrop-filter:blur(0);opacity:0;visibility:hidden;transition:opacity .32s ease,background .38s ease,backdrop-filter .38s ease,visibility 0s .4s}.soc-context.open{opacity:1;visibility:visible;background:#0007;backdrop-filter:blur(18px);transition:opacity .32s ease,background .38s ease,backdrop-filter .38s ease}.soc-context-preview{width:min(100%,430px);display:flex;justify-content:center;align-items:flex-end;pointer-events:none;opacity:0;transform:translateY(12px) scale(.97);transition:opacity .32s ease,transform .46s cubic-bezier(.22,1,.36,1)}.soc-context.open .soc-context-preview{opacity:1;transform:none}.soc-context-preview .soc-bubble{position:relative!important;top:auto!important;left:auto!important;width:auto!important;max-width:100%!important;max-height:34dvh!important;margin:0!important;overflow:hidden;box-shadow:0 16px 44px #0005}.soc-context-preview .soc-bubble img,.soc-context-preview .soc-bubble video{max-height:30dvh!important;width:auto;max-width:100%;object-fit:contain}.soc-context-card{position:relative;z-index:62;width:min(100%,430px);border:1px solid #ffffff22;border-radius:23px;background:#1c1d22;padding:12px;opacity:0;transform:translateY(30px);transition:opacity .34s ease,transform .48s cubic-bezier(.22,1,.36,1);box-shadow:0 20px 70px #0005}.soc-context.open .soc-context-card{opacity:1;transform:translateY(0)}.soc-context button{display:block;width:100%;padding:14px;border:0;border-bottom:1px solid #ffffff10;background:transparent;color:#eee;text-align:left;font-size:14px}.soc-context button:last-child{border:0;color:#ff8585}.soc-bubble{transition:transform .28s cubic-bezier(.22,1,.36,1),box-shadow .28s ease,opacity .28s ease}.soc-bubble.soc-pressing{transform:scale(.975);box-shadow:0 8px 26px #0003;opacity:.92}.soc-bubble.soc-pending{opacity:.68}.soc-new-message{animation:socMessageIn .34s cubic-bezier(.22,1,.36,1) both}@keyframes socMessageIn{from{opacity:0;transform:translateY(9px) scale(.985);filter:blur(3px)}to{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}}.soc-row{transition:background .28s ease,transform .28s cubic-bezier(.22,1,.36,1)}.soc-row:active{transform:scale(.992)}.account-entry{display:block;position:relative;z-index:6;pointer-events:auto;touch-action:manipulation;margin:7px auto 0!important;padding:15px 32px;border:1px solid #ffffff20;border-radius:14px;background:rgba(255,255,255,.045);min-width:184px;min-height:52px;font-size:16px;font-weight:700;letter-spacing:.15px;transition:transform .28s ease,background .28s ease}.account-entry:active{transform:scale(.97)}"+
 "body.sakura .social-overlay.open{background:rgba(95,48,65,.24)}body.sakura .social-sheet{border-color:rgba(226,151,172,.62);background:linear-gradient(145deg,rgba(255,250,252,.985),rgba(255,237,243,.985));color:#573846;box-shadow:0 28px 100px rgba(139,76,98,.22)}body.sakura .soc-title{color:#573846}body.sakura .soc-sub,body.sakura .soc-meta,body.sakura .soc-hint{color:#987784}body.sakura .soc-close{border-color:rgba(205,133,155,.35);background:rgba(255,255,255,.72);color:#805365}body.sakura .soc-input{border-color:rgba(218,145,166,.55);background:rgba(255,255,255,.86);color:#573846;caret-color:#c97891}body.sakura .soc-input::placeholder{color:#b18b99}body.sakura .soc-input:focus{outline:none;border-color:#dc91a8;box-shadow:0 0 0 4px rgba(255,192,203,.24)}body.sakura .soc-btn{border-color:rgba(218,145,166,.48);background:rgba(255,255,255,.72);color:#704657}body.sakura .soc-btn.primary{background:linear-gradient(135deg,#ffc0cb,#ffdce4);border-color:#e9a1b3;color:#633b49;box-shadow:0 7px 22px rgba(225,151,171,.2)}body.sakura .soc-btn.ghost{background:rgba(255,255,255,.42)}body.sakura .soc-tab{border-color:rgba(218,145,166,.5);color:#987784}body.sakura .soc-tab.active{background:#f8d4de;color:#704657;border-color:#e5a0b4}body.sakura .soc-row{border-color:rgba(205,133,155,.22)}body.sakura .soc-avatar{background:linear-gradient(145deg,#f3c4d1,#d98da3);color:#633b49}body.sakura .soc-small{border-color:rgba(218,145,166,.48);background:rgba(255,255,255,.7);color:#704657}body.sakura .soc-empty{color:#987784}body.sakura .soc-bubble{border-color:rgba(218,145,166,.28);background:rgba(255,255,255,.82);color:#573846}body.sakura .soc-bubble.mine{background:linear-gradient(135deg,#ffc0cb,#ffdce4);color:#633b49;border-color:#e9a1b3}body.sakura .soc-composer{border-color:rgba(205,133,155,.3)}body.sakura .soc-icon{border-color:rgba(218,145,166,.48);background:rgba(255,255,255,.75);color:#704657}body.sakura .soc-send{background:#f4c2d0;color:#633b49}body.sakura .soc-context{background:rgba(80,40,55,.25)}body.sakura .soc-context-card{border-color:rgba(218,145,166,.5);background:#fff4f7}body.sakura .soc-context button{border-color:rgba(205,133,155,.2);color:#704657}body.sakura .soc-context button:last-child{color:#b94f68}"+ " .soc-private-login{padding:14px 15px;margin-bottom:14px;border:1px solid rgba(255,255,255,.13);border-radius:16px;background:rgba(255,255,255,.045)}.soc-private-login-title{font-size:12px;color:#a8aab3;margin-bottom:6px}.soc-private-login-value{font-size:16px;font-weight:750;letter-spacing:.5px;user-select:text}.soc-private-login-note{font-size:11px;line-height:1.45;color:#888b95;margin-top:7px}body.sakura .soc-private-login{background:rgba(255,255,255,.58);border-color:rgba(217,135,161,.28)}body.sakura .soc-private-login-title,body.sakura .soc-private-login-note{color:#987784}body.sakura .soc-private-login-value{color:#573846} .social-sheet{width:min(100%,650px);max-height:93dvh;padding:25px;background:linear-gradient(155deg,rgba(31,32,38,.99),rgba(14,15,19,.995));border-color:rgba(255,255,255,.13);border-radius:30px}.soc-head{margin-bottom:22px}.soc-title{font-size:25px;letter-spacing:-.8px}.soc-profile-card{border-radius:24px;border-color:rgba(255,255,255,.13);background:linear-gradient(145deg,rgba(40,42,50,.96),rgba(20,21,27,.98));box-shadow:0 16px 42px rgba(0,0,0,.2)}.soc-profile-banner{height:184px;background:linear-gradient(120deg,#343640,#17191f)}.soc-profile-banner:after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,transparent 55%,rgba(12,13,17,.42))}.soc-profile-banner img{position:relative;z-index:0}.soc-profile-head{display:flex;align-items:center;gap:15px;margin:16px 18px 17px;z-index:1}.soc-profile-head .soc-avatar.hero{width:94px;height:94px;flex:0 0 94px;border:4px solid #202127!important;background:#202127!important;box-shadow:0 8px 25px #0006!important}.soc-profile-identity{transform:none;min-width:0;flex:1;align-self:center}.soc-profile-name{font-size:21px;letter-spacing:-.55px}.soc-profile-bio{padding:13px 18px 18px;font-size:13px;color:#c5c6ce}.soc-creator-status{margin:12px 18px 0;padding:10px 13px;border-radius:13px}.soc-account-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:10px 0 14px}.soc-account-actions .soc-btn{display:flex;align-items:center;justify-content:center;min-height:39px;padding:8px 7px;text-align:center;font-size:11px;line-height:1.2;background:rgba(255,255,255,.055);border-color:rgba(255,255,255,.12)}.soc-action-arrow{font-size:19px;color:#aaa}.soc-friends-section,.soc-friends-preview{padding:15px 16px;margin:12px 0;border:1px solid rgba(255,255,255,.1);border-radius:19px;background:rgba(255,255,255,.035)}.soc-section-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:11px}.soc-section-title{font-size:15px;font-weight:750;letter-spacing:-.2px}.soc-section-sub{font-size:11px;color:#92949d;margin-top:3px}.soc-friends-count{min-width:28px;height:28px;padding:0 8px;display:grid;place-items:center;border-radius:20px;background:rgba(255,255,255,.09);font-size:12px;font-weight:700}.soc-friends-section .soc-list{max-height:190px}.soc-friends-section .soc-row{padding:10px 0}.soc-friends-section .soc-row:first-child{padding-top:2px}.soc-friends-strip{display:flex;gap:12px;overflow-x:auto;padding:3px 1px 7px;scrollbar-width:thin}.soc-preview-person{flex:0 0 64px;display:flex;flex-direction:column;align-items:center;gap:6px;border:0;background:transparent;color:inherit;padding:2px;font:inherit}.soc-preview-person .soc-avatar{width:48px;height:48px;border:1px solid rgba(255,255,255,.18)}.soc-preview-person span:last-child{max-width:64px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:#c3c4cb}.soc-preview-empty{font-size:12px;color:#858791;padding:8px 0}.soc-logout{margin-top:7px;min-height:48px;border-color:rgba(255,255,255,.14)!important;background:rgba(255,255,255,.035)!important}.soc-profile-card.creator-profile{background-color:#17191f;background-image:radial-gradient(circle at 15% 80%,rgba(255,255,255,.055) 0 1px,transparent 1.8px),radial-gradient(circle at 82% 86%,rgba(255,255,255,.045) 0 1px,transparent 1.8px),linear-gradient(145deg,rgba(40,42,50,.96),rgba(20,21,27,.98));background-size:27px 27px,35px 35px,auto}body.sakura .social-sheet{background:linear-gradient(155deg,rgba(255,250,252,.99),rgba(255,237,243,.99));border-color:rgba(226,151,172,.48)}body.sakura .soc-profile-card{background:rgba(255,255,255,.55);border-color:rgba(217,135,161,.28)}body.sakura .soc-profile-card.creator-profile{background-image:linear-gradient(rgba(255,246,249,.25),rgba(255,246,249,.42)),url('https://cdn.imagetourls.com/uploads/tyImg/rD4XHkUk.jpg');background-size:cover;background-position:center}body.sakura .soc-profile-head .soc-avatar.hero{border-color:#fff!important;background:#fff!important}body.sakura .soc-account-actions .soc-btn,body.sakura .soc-friends-section,body.sakura .soc-friends-preview{background:rgba(255,255,255,.55);border-color:rgba(217,135,161,.25)}body.sakura .soc-profile-name,body.sakura .soc-section-title{color:#573846}body.sakura .soc-profile-bio,body.sakura .soc-preview-person span:last-child{color:#805365}body.sakura .soc-section-sub,body.sakura .soc-preview-empty{color:#987784}body.sakura .soc-logout{background:rgba(255,255,255,.45)!important;border-color:rgba(217,135,161,.3)!important}@media(max-width:420px){.social-sheet{padding:18px}.soc-account-actions{gap:6px}.soc-account-actions .soc-btn{padding:8px 5px;font-size:10px}.soc-profile-banner{height:158px}} .soc-profile-banner{display:none!important}.soc-profile-head{margin-top:0!important;padding-top:12px}.soc-profile-card{overflow:hidden;border:1px solid #ffffff18;border-radius:20px;background:#ffffff08;margin-bottom:16px}.soc-profile-banner{height:170px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 18% 0%,#51515b 0%,#24252d 48%,#111217 100%)}.soc-profile-banner img{width:100%;height:100%;display:block;object-fit:cover}.soc-profile-head{display:flex;align-items:flex-end;gap:13px;padding:0 16px;margin-top:-38px;margin-bottom:20px;position:relative}.soc-profile-identity{min-width:0;padding-bottom:0;transform:translateY(-9px)!important}.soc-profile-name{font-size:18px;font-weight:760;letter-spacing:-.4px;overflow-wrap:anywhere}.soc-profile-bio{padding:10px 16px 15px;font-size:13px;line-height:1.55;color:#d0d1d6;overflow-wrap:anywhere}.soc-profile-login{padding:0 16px 14px}.soc-avatar{position:relative;overflow:hidden}.soc-avatar-photo{position:absolute;z-index:2;inset:0;width:100%;height:100%;object-fit:contain!important;border-radius:50%;background:transparent!important}.soc-avatar-photo{display:block;max-width:100%;max-height:100%;image-rendering:auto}.soc-avatar-photo[style*='display: none']+.soc-avatar-letter{display:grid!important;width:100%;height:100%;place-items:center}.soc-avatar-letter{position:relative;z-index:1;display:grid;width:100%;height:100%;place-items:center}.soc-profile-head{align-items:flex-end;min-height:92px;padding-top:12px}.soc-creator-status{margin:10px 16px 0;padding:9px 11px;border:1px solid rgba(255,112,190,.35);border-radius:11px;background:rgba(255,71,164,.09);color:#ff9bd0;font-size:12px;font-weight:750;letter-spacing:.15px;text-shadow:0 0 7px rgba(255,65,171,.9),0 0 18px rgba(255,65,171,.55);box-shadow:0 0 15px rgba(255,65,171,.16),inset 0 0 12px rgba(255,65,171,.07)}.soc-profile-head .soc-avatar.hero{border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important}.soc-profile-head .soc-avatar.hero:before,.soc-profile-head .soc-avatar.hero:after{content:none!important;display:none!important}.soc-creator-status{color:#f5f5f7;border-color:rgba(255,255,255,.24);background:rgba(255,255,255,.07);text-shadow:none!important;box-shadow:none!important}body.sakura .soc-creator-status{color:#a85f78;border-color:rgba(217,135,161,.42);background:rgba(255,255,255,.72);text-shadow:none!important;box-shadow:none!important}.soc-profile-card.creator-profile{position:relative;background:linear-gradient(145deg,rgba(35,36,43,.96),rgba(17,18,23,.98));background-image:radial-gradient(circle at 12% 78%,rgba(255,255,255,.055) 0 1px,transparent 1.8px),radial-gradient(circle at 82% 86%,rgba(255,255,255,.045) 0 1px,transparent 1.8px),linear-gradient(145deg,rgba(35,36,43,.96),rgba(17,18,23,.98));background-size:26px 26px,34px 34px,auto}.soc-profile-card.creator-profile .soc-profile-banner{height:170px}body.sakura .soc-profile-card.creator-profile{background-image:linear-gradient(rgba(255,246,249,.42),rgba(255,246,249,.62)),url('https://cdn.imagetourls.com/uploads/tyImg/rD4XHkUk.jpg');background-size:cover;background-position:center;background-repeat:no-repeat}body.sakura .soc-profile-card.creator-profile .soc-profile-banner{background:transparent}.soc-profile-card.creator-profile .soc-profile-bio{position:relative}.soc-profile-editor-status{margin:0 0 2px}.soc-avatar-preview{position:relative;width:116px;height:116px;margin:5px auto 10px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:#17181c;border:1px solid #ffffff25}.soc-avatar-preview img{width:100%;height:100%;object-fit:contain!important;border-radius:50%;background:#17181c}.soc-profile-actions{display:flex;gap:9px;margin:12px 0 18px}.soc-profile-actions .soc-btn{flex:1}.soc-row[role=button]{cursor:pointer}.soc-row[role=button]:active{opacity:.76;transform:scale(.995)}"+ "@media(min-width:700px){.social-overlay{align-items:center}.soc-sheet{max-height:86dvh}}@media(prefers-reduced-motion:reduce){.social-overlay,.social-sheet,.soc-context{transition:none}}";
 css.textContent += `
/* Keep the creator status and profile description beside the avatar, close to the name. */
.soc-profile-head{align-items:center;gap:12px;margin:0;padding:14px 14px 8px;min-height:0}
.soc-profile-identity{transform:none!important;align-self:center;min-width:0;flex:1;padding:0}
.soc-profile-name{display:flex;align-items:center;flex-wrap:nowrap;gap:6px;min-width:0;white-space:nowrap;overflow:visible}
.soc-display-name{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.soc-profile-name .soc-badge{flex:0 0 auto;margin:0;white-space:nowrap}
.soc-creator-status{margin:5px 0 0;padding:6px 8px;width:fit-content;max-width:100%;font-size:10px;line-height:1.35;white-space:normal}
.soc-profile-bio{padding:5px 0 0;margin:0;font-size:11px;line-height:1.4;overflow-wrap:anywhere}
/* Minecraft profile card and compact identity layout. */
body.minecraft .soc-profile-card.creator-profile{background-image:linear-gradient(180deg,rgba(18,34,23,.3),rgba(18,34,23,.62)),url('https://cdn.imagetourls.com/uploads/tyImg/1f9GgK4X4.jpg');background-size:cover;background-position:center;background-repeat:no-repeat;border-color:rgba(164,207,137,.42)}
body.minecraft .soc-profile-card.creator-profile .soc-profile-banner{background:transparent}
body.minecraft .soc-profile-head{align-items:center;gap:12px;margin:0;padding:14px 14px 8px;min-height:0}
body.minecraft .soc-profile-identity{transform:none!important;align-self:center;min-width:0;flex:1;padding:0}
body.minecraft .soc-profile-name{display:flex;align-items:center;flex-wrap:nowrap;gap:6px;min-width:0;white-space:nowrap;overflow:visible}
body.minecraft .soc-display-name{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body.minecraft .soc-badge{flex:0 0 auto;margin:0;white-space:nowrap}
body.minecraft .soc-creator-status{margin:5px 0 0;padding:6px 8px;width:fit-content;max-width:100%;font-size:10px;line-height:1.35;white-space:normal}
body.minecraft .soc-profile-bio{padding:5px 0 0;margin:0;font-size:11px;line-height:1.4;color:#d0d5b5}
body.minecraft.mc-pink .soc-profile-card.creator-profile{background-image:linear-gradient(rgba(255,246,249,.42),rgba(255,246,249,.62)),url('https://cdn.imagetourls.com/uploads/tyImg/1f9GgK4X4.jpg');border-color:rgba(217,135,161,.4)}
body.minecraft.mc-pink .soc-profile-bio{color:#805365}
body.minecraft.mc-pink .soc-creator-status{color:#a85f78;border-color:rgba(217,135,161,.42);background:rgba(255,255,255,.72);text-shadow:none;box-shadow:none}
body.minecraft.mc-pink .soc-badge{background:#fff;color:#704657;border-color:#d98da3}
/* Sakura-like social palette when the Minecraft pink accent is selected. */
body.minecraft.mc-pink .social-overlay.open{background:rgba(95,48,65,.24)}
body.minecraft.mc-pink .social-sheet{border-color:rgba(226,151,172,.55);background:linear-gradient(145deg,rgba(255,250,252,.985),rgba(255,237,243,.985));color:#573846;box-shadow:0 28px 100px rgba(139,76,98,.22)}
body.minecraft.mc-pink .soc-title,body.minecraft.mc-pink .soc-profile-name,body.minecraft.mc-pink .soc-section-title{color:#573846}
body.minecraft.mc-pink .soc-sub,body.minecraft.mc-pink .soc-meta,body.minecraft.mc-pink .soc-hint,body.minecraft.mc-pink .soc-section-sub{color:#987784}
body.minecraft.mc-pink .soc-close{border-color:rgba(205,133,155,.35);background:rgba(255,255,255,.72);color:#805365}
body.minecraft.mc-pink .soc-input{border-color:rgba(218,145,166,.55);background:rgba(255,255,255,.86);color:#573846;caret-color:#c97891}
body.minecraft.mc-pink .soc-input::placeholder{color:#b18b99}
body.minecraft.mc-pink .soc-btn,body.minecraft.mc-pink .soc-small{border-color:rgba(218,145,166,.48);background:rgba(255,255,255,.72);color:#704657}
body.minecraft.mc-pink .soc-btn.primary{background:linear-gradient(135deg,#ffc0cb,#ffdce4);border-color:#e9a1b3;color:#633b49;box-shadow:0 7px 22px rgba(225,151,171,.2)}
body.minecraft.mc-pink .soc-tab{border-color:rgba(218,145,166,.5);color:#987784}
body.minecraft.mc-pink .soc-tab.active{background:#f8d4de;color:#704657;border-color:#e5a0b4}
body.minecraft.mc-pink .soc-row{border-color:rgba(205,133,155,.22)}
body.minecraft.mc-pink .soc-avatar{background:linear-gradient(145deg,#f3c4d1,#d98da3);color:#633b49}
body.minecraft.mc-pink .soc-empty{color:#987784}
body.minecraft.mc-pink .soc-bubble{border-color:rgba(218,145,166,.28);background:rgba(255,255,255,.82);color:#573846}
body.minecraft.mc-pink .soc-bubble.mine{background:linear-gradient(135deg,#ffc0cb,#ffdce4);color:#633b49;border-color:#e9a1b3}
body.minecraft.mc-pink .soc-composer{border-color:rgba(205,133,155,.3)}
body.minecraft.mc-pink .soc-icon{border-color:rgba(218,145,166,.48);background:rgba(255,255,255,.75);color:#704657}
body.minecraft.mc-pink .soc-send{background:#f4c2d0;color:#633b49}
body.minecraft.mc-pink .soc-context{background:rgba(80,40,55,.25)}
body.minecraft.mc-pink .soc-context-card{border-color:rgba(218,145,166,.5);background:#fff4f7}
body.minecraft.mc-pink .soc-context button{border-color:rgba(205,133,155,.2);color:#704657}
body.minecraft.mc-pink .soc-context button:last-child{color:#b94f68}
body.minecraft.mc-pink .soc-profile-card{background-color:rgba(255,255,255,.55);border-color:rgba(217,135,161,.28)}
body.minecraft.mc-pink .soc-account-actions .soc-btn,body.minecraft.mc-pink .soc-friends-section,body.minecraft.mc-pink .soc-friends-preview{background:rgba(255,255,255,.55);border-color:rgba(217,135,161,.25)}
body.minecraft.mc-pink .soc-profile-bio,body.minecraft.mc-pink .soc-preview-person span:last-child{color:#805365}
body.minecraft.mc-pink .soc-section-sub,body.minecraft.mc-pink .soc-preview-empty{color:#987784}
body.minecraft.mc-pink .soc-logout{background:rgba(255,255,255,.45)!important;border-color:rgba(217,135,161,.3)!important}
/* Bigger message history and smooth list/conversation transitions. */
.soc-messages{max-height:min(66dvh,620px);min-height:min(55dvh,500px);scroll-behavior:smooth;overscroll-behavior:contain}
.soc-view-enter{animation:socViewEnter .48s cubic-bezier(.22,1,.36,1) both;will-change:opacity,transform,filter}
@keyframes socViewEnter{from{opacity:0;transform:translateY(16px) scale(.985);filter:blur(7px)}to{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}}
.soc-new-message{animation:socMessageIn .58s cubic-bezier(.16,1,.3,1) both}
.soc-message-sent{animation:socMessageSent .64s cubic-bezier(.16,1,.3,1) both}
@keyframes socMessageSent{0%{opacity:0;transform:translateY(12px) scale(.965);filter:blur(4px)}58%{opacity:1;transform:translateY(-2px) scale(1.008);filter:blur(0)}78%{transform:translateY(1px) scale(.998)}100%{opacity:1;transform:translateY(0) scale(1)}}
@media(prefers-reduced-motion:reduce){.soc-view-enter,.soc-new-message,.soc-message-sent{animation:none!important}}
/* Fixed chat frame: only the message history itself scrolls. */
#chatsModal{padding:0!important;align-items:stretch!important;overflow:hidden!important;top:var(--kerri-chat-top,0px)!important;height:var(--kerri-chat-height,var(--kerri-viewport-height,100dvh))!important;bottom:auto!important}#chatsModal.keyboard-open .social-sheet{padding-bottom:8px!important}#chatsModal.keyboard-open .soc-composer{padding-bottom:2px!important}
#chatsModal .social-sheet{display:flex;flex-direction:column;width:100%;height:var(--kerri-chat-height,var(--kerri-viewport-height,100dvh));max-height:var(--kerri-chat-height,var(--kerri-viewport-height,100dvh));min-height:0;margin:0;border-radius:24px 24px 0 0;padding:calc(env(safe-area-inset-top) + 15px) 18px 0;overflow:hidden;overscroll-behavior:none}
#chatsModal .soc-head{flex:0 0 auto;margin:0 0 12px;touch-action:pan-x}
#chatsModal #chatsBody{display:flex;flex:1 1 auto;flex-direction:column;min-height:0;overflow:hidden;overscroll-behavior:none}
#chatsModal #chatsBody>.soc-row:first-child{flex:0 0 auto;touch-action:pan-x}
#chatsModal #chatList{flex:1 1 auto;min-height:0;max-height:none;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
#chatsModal #messages{flex:1 1 auto;min-height:0;max-height:none;height:auto;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;scroll-behavior:auto;padding:8px 2px 14px}
#chatsModal .soc-composer{flex:0 0 auto;padding:10px 0 max(2px,env(safe-area-inset-bottom));background:transparent;touch-action:pan-x}
#chatsModal .soc-composer textarea{min-width:0;touch-action:pan-y;-webkit-user-select:text;user-select:text}
#chatsModal .soc-messages-exit{position:relative;z-index:20;pointer-events:auto!important;touch-action:manipulation;display:flex;flex:0 0 auto;width:100%;min-width:0;min-height:46px;box-sizing:border-box;align-self:stretch;margin:10px 0 0;padding:10px 18px;font-size:13px;cursor:pointer}
#chatsModal .social-sheet{padding-bottom:22px!important}
#chatsModal.keyboard-open .social-sheet{padding-bottom:8px!important}
#chatsModal .soc-view-enter{animation:socViewEnter .42s cubic-bezier(.22,1,.36,1) both;will-change:opacity,transform,filter}
body:has(#chatsModal.open){overflow:hidden!important;overscroll-behavior:none}
.soc-unread-badge{display:inline-flex;align-items:center;justify-content:center;min-width:21px;height:21px;padding:0 6px;border-radius:999px;background:#f3f4f6;color:#17181c;font-size:11px;font-weight:750;font-variant-numeric:tabular-nums}
.soc-unread-badge[hidden]{display:none!important}
.soc-message-status{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-left:5px;width:11px;height:13px;min-width:11px;color:#000!important;line-height:0;opacity:1}
.soc-message-status svg{display:block;width:100%;height:100%;overflow:visible;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;shape-rendering:auto}.soc-message-status.read svg{stroke-width:1.9}body.minecraft .soc-message-status svg{fill:currentColor;stroke:none;shape-rendering:crispEdges}
.soc-message-status.read{width:20px;min-width:20px}
.soc-message-status[hidden]{display:none!important}
.soc-read-meta{padding:9px 12px;margin:0 0 5px;border-bottom:1px solid #ffffff14;color:#9da1aa;font-size:11px;line-height:1.45}
body.minecraft:not(.mc-pink) .soc-bubble.mine{background:linear-gradient(135deg,#d9f6b6,#b7e88b);border-color:#8bc85f;color:#203018}
body.minecraft:not(.mc-pink) .soc-send{background:#b8e88d;border-color:#8bc85f;color:#203018}
body.minecraft:not(.mc-pink) .soc-composer{border-color:rgba(139,200,95,.38)}
body.minecraft:not(.mc-pink) .soc-unread-badge{background:#b8e88d;color:#203018}
body.minecraft.mc-pink .soc-bubble.mine{background:linear-gradient(135deg,#ffe0eb,#f5bfd3);border-color:#e6a0b8;color:#633b49}
body.minecraft.mc-pink .soc-send{background:#f5bfd3;border-color:#e6a0b8;color:#633b49}
body.minecraft.mc-pink .soc-composer{border-color:rgba(230,160,184,.42)}
body.minecraft.mc-pink .soc-unread-badge{background:#f5bfd3;color:#633b49}
.soc-bubble,.soc-messages{contain:layout paint}
@media(prefers-reduced-motion:reduce){#chatsModal *{scroll-behavior:auto!important}}

body.sakura .soc-reply-preview{border-color:rgba(217,135,161,.42);background:rgba(217,135,161,.12);color:#704657}body.sakura .soc-reply-accent{background:#d987a1;opacity:1}body.minecraft:not(.mc-pink) .soc-reply-preview{border-color:rgba(158,211,137,.48);background:rgba(158,211,137,.13);color:#eaf4d9}body.minecraft:not(.mc-pink) .soc-reply-accent{background:#9edb83;opacity:1}body.minecraft.mc-pink .soc-reply-preview{border-color:rgba(230,160,184,.5);background:rgba(230,160,184,.15);color:#633b49}body.minecraft.mc-pink .soc-reply-accent{background:#e6a0b8;opacity:1}.soc-media-placeholder{display:grid;place-items:center;min-width:120px;min-height:72px;padding:12px;border:1px solid #ffffff14;border-radius:11px;background:#ffffff08;color:#92949d;font-size:12px;contain:strict}

`;
 css.textContent += ".soc-chat-pinned{position:relative;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.07)}.soc-chat-pinned:before{content:\"Закреплён\";display:block;position:absolute;right:14px;top:7px;font-size:9px;letter-spacing:.3px;color:#aeb3c0;opacity:.8}.soc-chat-actions-overlay{position:fixed;inset:0;z-index:75;display:flex;align-items:flex-end;justify-content:center;padding:16px calc(16px + env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));background:rgba(0,0,0,0);backdrop-filter:blur(0);opacity:0;visibility:hidden;transition:opacity .22s ease,background .22s ease,backdrop-filter .22s ease,visibility 0s .24s}.soc-chat-actions-overlay.open{opacity:1;visibility:visible;background:#0008;backdrop-filter:blur(14px);transition:opacity .22s ease,background .22s ease,backdrop-filter .22s ease}.soc-chat-actions-card{width:min(100%,430px);padding:12px;border:1px solid #ffffff22;border-radius:22px;background:#1b1c21;box-shadow:0 20px 70px #0007;transform:translateY(22px) scale(.98);transition:transform .25s cubic-bezier(.22,1,.36,1)}.soc-chat-actions-overlay.open .soc-chat-actions-card{transform:none}.soc-chat-actions-title{padding:9px 12px 12px;color:#aeb0b9;font-size:12px;text-align:center}.soc-chat-actions-card button{display:block;width:100%;padding:15px 13px;border:0;border-top:1px solid #ffffff12;background:transparent;color:#f5f5f7;text-align:left;font:600 14px -apple-system,BlinkMacSystemFont,sans-serif}.soc-chat-actions-card button[data-chat-action=delete]{color:#ff8585}.soc-chat-actions-card button:active{background:#ffffff0b}";
 css.textContent += '.soc-avatar{position:relative;isolation:isolate}.soc-avatar-photo{object-fit:cover!important;opacity:1!important;transition:opacity .22s ease!important;background:var(--soc-avatar-bg,transparent)!important}.soc-avatar-photo.is-loaded{opacity:1!important}.soc-avatar-letter{z-index:1}.soc-chat-actions-card{border-color:var(--soc-action-border,#ffffff25);background:var(--soc-action-bg,#1b1c21);color:var(--soc-action-text,#f5f5f7)}.soc-chat-actions-title{color:var(--soc-action-muted,#aeb0b9)}.soc-chat-actions-card button{border-top-color:var(--soc-action-separator,#ffffff12);color:var(--soc-action-text,#f5f5f7)}.soc-chat-actions-card button[data-chat-action=delete]{color:var(--soc-action-danger,#ff8585)}.soc-chat-actions-card button:active{background:var(--soc-action-press,#ffffff0b)}body.sakura .soc-chat-actions-card{--soc-action-bg:linear-gradient(145deg,#fffafd,#ffeef4);--soc-action-border:rgba(217,135,161,.55);--soc-action-text:#654452;--soc-action-muted:#987784;--soc-action-separator:rgba(217,135,161,.22);--soc-action-danger:#c75f7d;--soc-action-press:rgba(217,135,161,.13);box-shadow:0 22px 65px rgba(151,93,112,.2)}body.sakura .soc-chat-actions-overlay.open{background:rgba(100,58,75,.22)}body.minecraft:not(.mc-pink) .soc-chat-actions-card{--soc-action-bg:linear-gradient(145deg,#203b29,#14271b);--soc-action-border:rgba(164,207,137,.55);--soc-action-text:#f0f0d7;--soc-action-muted:#c0cba9;--soc-action-separator:rgba(164,207,137,.2);--soc-action-danger:#ff9b91;--soc-action-press:rgba(164,207,137,.13);box-shadow:0 22px 65px rgba(0,0,0,.42)}body.minecraft:not(.mc-pink) .soc-chat-actions-overlay.open{background:rgba(8,24,13,.58)}body.minecraft.mc-pink .soc-chat-actions-card{--soc-action-bg:linear-gradient(145deg,#fffafd,#ffeef4);--soc-action-border:rgba(217,135,161,.55);--soc-action-text:#654452;--soc-action-muted:#987784;--soc-action-separator:rgba(217,135,161,.22);--soc-action-danger:#c75f7d;--soc-action-press:rgba(217,135,161,.13)}body.minecraft.mc-pink .soc-chat-actions-overlay.open{background:rgba(100,58,75,.22)}body.nothing-ui .soc-chat-actions-card{--soc-action-bg:linear-gradient(145deg,#1d1d1d,#101010);--soc-action-border:#e63b3266;--soc-action-text:#f2f1ec;--soc-action-muted:#999;--soc-action-separator:#ffffff18;--soc-action-danger:#ff8b84;--soc-action-press:#e63b3222}.soc-avatar-photo{image-rendering:auto;backface-visibility:hidden;transform:translateZ(0)}';

 css.textContent += "#generateRecoveryCode{display:block;margin-top:16px!important}#recoveryCurrentPassword{display:block;margin-bottom:0!important}.soc-private-login #generateRecoveryCode{margin-top:16px!important}";
  css.textContent += ".soc-public-stats{margin-top:20px;padding:17px;border:1px solid #ffffff18;border-radius:20px;background:#ffffff06}.soc-stats-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px}.soc-stat-card{min-width:0;padding:12px 8px;border:1px solid #ffffff12;border-radius:13px;background:#ffffff08;text-align:center}.soc-stat-value{font-size:21px;font-weight:750;letter-spacing:-.6px;font-variant-numeric:tabular-nums}.soc-stat-label{margin-top:4px;color:#a1a3ad;font-size:10px}.soc-history-title{margin-top:18px}.soc-history-list{margin-top:8px}.soc-history-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 2px;border-top:1px solid #ffffff12}.soc-history-main{min-width:0}.soc-history-opponent{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis}.soc-history-date{margin-top:3px;color:#92949d;font-size:10px}.soc-history-result{flex:0 0 auto;font-size:11px;font-weight:700}.soc-history-result.win{color:#8ed6a5}.soc-history-result.loss{color:#ff9999}.soc-history-result.draw{color:#b9bbc4}body.sakura .soc-public-stats{border-color:rgba(232,155,177,.45);background:#fff8fa}body.sakura .soc-stat-card{border-color:rgba(232,155,177,.4);background:#fff}body.sakura .soc-stat-label,body.sakura .soc-history-date{color:#987784}body.sakura .soc-history-result.win{color:#438c60}body.sakura .soc-history-result.loss{color:#c45c72} /* NOTHING UI SOCIAL SKIN */ body.nothing-ui #socialRoot,body.nothing-ui #socialRoot *{font-family:Arial,sans-serif!important} body.nothing-ui .social-overlay{background:rgba(0,0,0,0);backdrop-filter:blur(0);-webkit-backdrop-filter:blur(0);transition:opacity .55s cubic-bezier(.16,1,.3,1),background .55s ease,backdrop-filter .65s ease,visibility 0s .65s} body.nothing-ui .social-overlay.open{background:rgba(0,0,0,.78);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);transition:opacity .55s cubic-bezier(.16,1,.3,1),background .55s ease,backdrop-filter .65s ease} body.nothing-ui .social-sheet{border:1px solid rgba(255,255,255,.22);border-radius:20px;background:linear-gradient(145deg,rgba(18,18,18,.985),rgba(4,4,4,.99));box-shadow:0 35px 120px rgba(0,0,0,.88),inset 0 1px rgba(255,255,255,.08);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);transition:opacity .55s ease,transform .72s cubic-bezier(.16,1,.3,1),filter .65s ease} body.nothing-ui .social-overlay.open .social-sheet{animation:nothingPanelIn .75s cubic-bezier(.16,1,.3,1) both} body.nothing-ui .soc-title{font-size:16px;letter-spacing:.1em;text-transform:uppercase} body.nothing-ui .soc-sub,body.nothing-ui .soc-meta,body.nothing-ui .soc-hint,body.nothing-ui .soc-small,body.nothing-ui .soc-section-sub{color:#929292} body.nothing-ui .soc-close,body.nothing-ui .soc-profile-exit,body.nothing-ui .soc-messages-exit{border:1px solid rgba(255,255,255,.22);border-radius:10px;background:rgba(255,255,255,.045);color:#fff} body.nothing-ui .soc-input,body.nothing-ui .soc-composer input,body.nothing-ui .soc-composer textarea{border:1px solid rgba(255,255,255,.22);border-radius:10px;background:#080808;color:#fff} body.nothing-ui .soc-input:focus,body.nothing-ui .soc-composer input:focus,body.nothing-ui .soc-composer textarea:focus{border-color:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.1)} body.nothing-ui .soc-btn,body.nothing-ui .soc-tab,body.nothing-ui .soc-row,body.nothing-ui .soc-action-arrow{border:1px solid rgba(255,255,255,.18);border-radius:11px;background:rgba(255,255,255,.045);color:#eee;transition:transform .45s cubic-bezier(.16,1,.3,1),background .4s ease,border-color .4s ease,box-shadow .45s ease} body.nothing-ui .soc-btn.primary,body.nothing-ui .soc-tab.active{background:#f5f5f5;border-color:#fff;color:#050505;box-shadow:0 6px 24px rgba(255,255,255,.08)} body.nothing-ui .soc-btn:active,body.nothing-ui .soc-tab:active,body.nothing-ui .soc-row:active{transform:scale(.975)} body.nothing-ui .soc-profile-card,body.nothing-ui .soc-public-stats,body.nothing-ui .soc-chat-pinned,body.nothing-ui .soc-context-card,body.nothing-ui .soc-chat-actions-card{border:1px solid rgba(255,255,255,.17);border-radius:14px;background:rgba(255,255,255,.035);color:#f5f5f5} body.nothing-ui .soc-profile-banner{filter:grayscale(1) contrast(1.12)} body.nothing-ui .soc-avatar{border:1px solid rgba(255,255,255,.35);background:#111;box-shadow:0 0 0 4px rgba(255,255,255,.04)} body.nothing-ui .soc-avatar-letter{color:#fff} body.nothing-ui .soc-list{gap:8px} body.nothing-ui .soc-bubble{border:1px solid rgba(255,255,255,.15);border-radius:13px;background:rgba(255,255,255,.055);color:#eee;box-shadow:0 6px 24px rgba(0,0,0,.16)} body.nothing-ui .soc-bubble.mine,body.nothing-ui .soc-bubble.outgoing{background:#f4f4f4;border-color:#fff;color:#050505} body.nothing-ui .soc-message-time,body.nothing-ui .soc-edited-label,body.nothing-ui .soc-read-meta{color:#8e8e8e} body.nothing-ui .soc-reaction{border:1px solid rgba(255,255,255,.2);background:#171717;color:#fff} body.nothing-ui .soc-reply-preview,body.nothing-ui .soc-context-preview{border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.055);color:#eee} body.nothing-ui .soc-reply-accent{background:#fff} body.nothing-ui .soc-send{border:1px solid #fff;background:#fff;color:#050505;transition:transform .4s cubic-bezier(.16,1,.3,1),box-shadow .4s ease} body.nothing-ui .soc-send:active{transform:scale(.9);box-shadow:0 0 24px rgba(255,255,255,.25)} body.nothing-ui .soc-stat-card,body.nothing-ui .soc-history-row{border-color:rgba(255,255,255,.15);background:rgba(255,255,255,.035)} body.nothing-ui .soc-stat-value,body.nothing-ui .soc-section-title,body.nothing-ui .soc-history-opponent{color:#fff} body.nothing-ui .soc-stat-label,body.nothing-ui .soc-history-date{color:#888} body.nothing-ui .soc-history-result.win,body.nothing-ui .soc-history-result.loss,body.nothing-ui .soc-history-result.draw{color:#fff} body.nothing-ui .soc-empty{color:#929292} body.nothing-ui .soc-notifications-content,body.nothing-ui .soc-context,body.nothing-ui .soc-chat-actions-overlay{color:#f5f5f5} body.nothing-ui .soc-logout{border-color:rgba(255,255,255,.25);background:#101010;color:#fff} body.nothing-ui .soc-badge{border:1px solid rgba(255,255,255,.35);background:#fff;color:#050505} body.nothing-ui .soc-presence{filter:grayscale(1)} body.nothing-ui .soc-new-message{animation:nothingPanelIn .48s cubic-bezier(.16,1,.3,1) both} body.nothing-ui .soc-message-sent{animation:nothingPanelIn .42s cubic-bezier(.16,1,.3,1) both} ";
 css.textContent += "body.nothing-ui #socialRoot,body.nothing-ui #socialRoot *{font-family:-apple-system,BlinkMacSystemFont,\"SF Pro Display\",Inter,Arial,sans-serif!important}body.nothing-ui .social-overlay{background:rgba(0,0,0,0);backdrop-filter:blur(0);-webkit-backdrop-filter:blur(0);transition:opacity .16s ease,background .16s ease,backdrop-filter .16s ease,visibility 0s .16s}body.nothing-ui .social-overlay.open{background:rgba(0,0,0,.72);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);transition:opacity .16s ease,background .16s ease,backdrop-filter .16s ease}body.nothing-ui .social-sheet{border:1px solid #ffffff24;border-radius:25px;background:linear-gradient(150deg,#1d1d1d,#101010 75%);box-shadow:0 28px 90px #000b;backdrop-filter:none;-webkit-backdrop-filter:none;filter:none!important;transition:opacity .2s ease,transform .28s cubic-bezier(.2,.8,.2,1)!important}body.nothing-ui .social-overlay.open .social-sheet{animation:ntReveal .28s ease both!important}body.nothing-ui .soc-title,body.nothing-ui .soc-section-title{font-size:20px;letter-spacing:-.4px;color:#f2f1ec}body.nothing-ui .soc-sub,body.nothing-ui .soc-meta,body.nothing-ui .soc-hint,body.nothing-ui .soc-small,body.nothing-ui .soc-section-sub{color:#999}body.nothing-ui .soc-close,body.nothing-ui .soc-profile-exit,body.nothing-ui .soc-messages-exit{border:1px solid #ffffff26;border-radius:13px;background:#222;color:#fff}body.nothing-ui .soc-input,body.nothing-ui .soc-composer input,body.nothing-ui .soc-composer textarea{border:1px solid #ffffff25;border-radius:13px;background:#090909;color:#fff}body.nothing-ui .soc-input:focus,body.nothing-ui .soc-composer input:focus,body.nothing-ui .soc-composer textarea:focus{border-color:#e63b32;box-shadow:0 0 0 3px #e63b3226}body.nothing-ui .soc-btn,body.nothing-ui .soc-tab,body.nothing-ui .soc-row,body.nothing-ui .soc-action-arrow{border:1px solid #ffffff20;border-radius:14px;background:#202020;color:#eee;transition:transform .18s ease,background .18s ease,border-color .18s ease}body.nothing-ui .soc-btn.primary,body.nothing-ui .soc-tab.active{background:#f2f1ec;border-color:#f2f1ec;color:#111}body.nothing-ui .soc-btn:active,body.nothing-ui .soc-tab:active,body.nothing-ui .soc-row:active{transform:scale(.985);filter:none!important}body.nothing-ui .soc-profile-card,body.nothing-ui .soc-public-stats,body.nothing-ui .soc-chat-pinned,body.nothing-ui .soc-context-card,body.nothing-ui .soc-chat-actions-card{border:1px solid #ffffff20;border-radius:17px;background:#171717;color:#f2f1ec}body.nothing-ui .soc-profile-banner{filter:grayscale(1) contrast(1.08)}body.nothing-ui .soc-avatar{border:1px solid #ffffff35;background:#171717}body.nothing-ui .soc-list{gap:9px}body.nothing-ui .soc-bubble{border:1px solid #ffffff1c;border-radius:16px;background:#242424;color:#eee;box-shadow:none;filter:none!important}body.nothing-ui .soc-bubble.mine,body.nothing-ui .soc-bubble.outgoing{background:#f2f1ec;border-color:#f2f1ec;color:#111}body.nothing-ui .soc-message-time,body.nothing-ui .soc-edited-label,body.nothing-ui .soc-read-meta{color:#888}body.nothing-ui .soc-reaction{border:1px solid #e63b3266;background:#351816;color:#ffaaa4}body.nothing-ui .soc-reply-preview,body.nothing-ui .soc-context-preview{border:1px solid #ffffff20;background:#202020;color:#eee}body.nothing-ui .soc-reply-accent{background:#e63b32}body.nothing-ui .soc-send{border:1px solid #e63b32;background:#e63b32;color:#fff;transition:transform .18s ease}body.nothing-ui .soc-stat-card,body.nothing-ui .soc-history-row{border-color:#ffffff18;background:#1a1a1a}body.nothing-ui .soc-stat-value,body.nothing-ui .soc-history-opponent{color:#fff}body.nothing-ui .soc-stat-label,body.nothing-ui .soc-history-date{color:#999}body.nothing-ui .soc-history-result.win{color:#9ed6a4}body.nothing-ui .soc-history-result.loss{color:#ff938d}body.nothing-ui .soc-history-result.draw{color:#ccc}body.nothing-ui .soc-empty{color:#999}body.nothing-ui .soc-logout{border-color:#ffffff28;background:#1b1b1b;color:#fff}body.nothing-ui .soc-badge{border:1px solid #e63b32;background:#e63b32;color:#fff}body.nothing-ui .soc-new-message,body.nothing-ui .soc-message-sent{animation:none!important;filter:none!important}body.nothing-ui .soc-chat-actions-overlay{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);transition:opacity .16s ease,background .16s ease,backdrop-filter .16s ease}";
 /* Final iOS chat entrance timing: one compositor transition, with blur active immediately. */
 css.textContent+=`
#chatsModal.social-overlay.open,.social-overlay.open{
 -webkit-backdrop-filter:blur(17px)!important;
 backdrop-filter:blur(17px)!important;
 transition:opacity .38s cubic-bezier(.22,1,.36,1),background .38s cubic-bezier(.22,1,.36,1),visibility 0s!important
}
#chatsModal.social-overlay:not(.open),.social-overlay:not(.open){
 -webkit-backdrop-filter:none!important;
 backdrop-filter:none!important;
 transition:opacity .38s cubic-bezier(.22,1,.36,1),background .38s cubic-bezier(.22,1,.36,1),visibility 0s .38s!important
}
#chatsModal.social-overlay.open .social-sheet,.social-overlay.open .social-sheet{
 animation:none!important;
 opacity:1;
 transform:translateY(0) scale(1);
 filter:none!important;
 transition:opacity .38s cubic-bezier(.22,1,.36,1),transform .38s cubic-bezier(.22,1,.36,1)!important
}
body.nothing-ui #chatsModal.social-overlay.open,body.nothing-ui .social-overlay.open{
 -webkit-backdrop-filter:blur(12px)!important;
 backdrop-filter:blur(12px)!important;
 transition:opacity .38s cubic-bezier(.22,1,.36,1),background .38s cubic-bezier(.22,1,.36,1),visibility 0s!important
}
body.nothing-ui #chatsModal.social-overlay.open .social-sheet,body.nothing-ui .social-overlay.open .social-sheet{animation:none!important}
`; document.head.append(css);const landscapeExitGlobal=document.createElement("style");landscapeExitGlobal.textContent='#messagesExit[hidden]{display:none!important}@media (orientation:landscape) and (min-width:640px) and (max-height:620px){body:has(#chatsModal.open) #messagesExit:not([hidden]){position:fixed!important;display:flex!important;left:16px!important;right:16px!important;bottom:calc(10px + env(safe-area-inset-bottom))!important;width:auto!important;min-height:50px!important;margin:0!important;z-index:2147483000!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;transform:none!important}}';document.head.append(landscapeExitGlobal);const landscapeMessagesExit=document.createElement("style");landscapeMessagesExit.textContent='@media (orientation:landscape) and (min-width:640px) and (max-height:620px){#chatsModal.social-overlay.open{padding:0!important}#chatsModal .social-sheet{position:relative!important;box-sizing:border-box!important;padding-bottom:calc(68px + env(safe-area-inset-bottom))!important}#chatsModal .soc-messages-exit:not([hidden]){position:fixed!important;left:16px!important;right:16px!important;bottom:calc(10px + env(safe-area-inset-bottom))!important;width:auto!important;min-height:48px!important;margin:0!important;z-index:100!important;display:flex!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}}';document.head.append(landscapeMessagesExit);const frameCss=document.createElement("style");frameCss.textContent=".soc-avatar{position:relative;isolation:isolate;overflow:visible!important}.soc-avatar-photo{position:relative;z-index:2;width:100%;height:100%;border-radius:50%;object-fit:cover!important}.soc-avatar-letter{position:relative;z-index:1}.soc-avatar img.soc-avatar-frame{position:absolute!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;width:120%!important;height:120%!important;max-width:none!important;max-height:none!important;object-fit:contain!important;object-position:center!important;transform:translate(-50%,-50%)!important;z-index:10!important;display:block!important;margin:0!important;padding:0!important;pointer-events:none!important}.soc-avatar-preview{position:relative;width:104px;height:104px;margin:12px auto;display:grid;place-items:center;overflow:visible!important;background:transparent!important;border:0!important}.soc-avatar-preview>img:not(.soc-avatar-frame){position:relative;z-index:2;width:94px;height:94px;object-fit:cover;border-radius:50%}.soc-avatar-preview>.soc-avatar-frame{width:112.8px!important;height:112.8px!important;z-index:10!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%)!important;object-fit:contain!important}.soc-profile-card{background-size:cover!important;background-position:center!important}body.sakura .soc-profile-card{background-image:linear-gradient(135deg,rgba(255,249,251,.55),rgba(255,237,243,.58)),url('./assets/profile-sakura.webp?v=20261226-assets1')!important}body.minecraft.mc-pink .soc-profile-card{background-image:linear-gradient(135deg,rgba(255,247,250,.42),rgba(255,239,245,.48)),url('./assets/profile-minecraft-pink.webp?v=20261226-assets1')!important}body.minecraft:not(.mc-pink) .soc-profile-card{background-image:linear-gradient(135deg,rgba(14,29,20,.36),rgba(17,34,23,.5)),url('./assets/profile-minecraft-green.webp?v=20261226-assets1')!important}.soc-frame-label{display:block;margin:10px 0 15px;font-size:12px;color:inherit}.soc-frame-label select{display:block;width:100%;margin-top:7px;padding:12px;border:1px solid #ffffff24;border-radius:12px;background:#222;color:inherit;font:inherit}";document.head.append(frameCss);
 

 const minecraftGreenTheme=document.createElement("style");
 minecraftGreenTheme.id="minecraft-green-social-theme";
 minecraftGreenTheme.textContent=`
/* Minecraft green accent: carry the green palette through the entire account UI. */
body.minecraft:not(.mc-pink) .social-overlay.open{background:rgba(5,18,10,.48)}
body.minecraft:not(.mc-pink) .social-sheet{border-color:rgba(164,207,137,.42);background:linear-gradient(145deg,rgba(26,48,33,.985),rgba(15,31,22,.99));color:#f0f0d7;box-shadow:0 28px 100px rgba(0,0,0,.42)}
body.minecraft:not(.mc-pink) .soc-title,
body.minecraft:not(.mc-pink) .soc-profile-name,
body.minecraft:not(.mc-pink) .soc-section-title{color:#f0f0d7}
body.minecraft:not(.mc-pink) .soc-sub,
body.minecraft:not(.mc-pink) .soc-meta,
body.minecraft:not(.mc-pink) .soc-hint,
body.minecraft:not(.mc-pink) .soc-section-sub,
body.minecraft:not(.mc-pink) .soc-preview-person span:last-child,
body.minecraft:not(.mc-pink) .soc-preview-empty{color:#c0cba9}
body.minecraft:not(.mc-pink) .soc-close,
body.minecraft:not(.mc-pink) .soc-profile-exit{border-color:rgba(164,207,137,.38);background:rgba(28,53,35,.58);color:#eaf4d8}
body.minecraft:not(.mc-pink) .soc-input{border-color:rgba(164,207,137,.42);background:rgba(16,31,21,.78);color:#f0f0d7}
body.minecraft:not(.mc-pink) .soc-input::placeholder{color:#aab99b}
body.minecraft:not(.mc-pink) .soc-input:focus{border-color:#b5dc8c;box-shadow:0 0 0 4px rgba(163,207,126,.18)}
body.minecraft:not(.mc-pink) .soc-btn,
body.minecraft:not(.mc-pink) .soc-small,
body.minecraft:not(.mc-pink) .soc-tab{border-color:rgba(164,207,137,.4);background:rgba(28,53,35,.76);color:#f0f0d7}
body.minecraft:not(.mc-pink) .soc-btn.primary,
body.minecraft:not(.mc-pink) .soc-tab.active{border-color:#b5dc8c;background:linear-gradient(135deg,#9dcc79,#d4d69a);color:#203522}
body.minecraft:not(.mc-pink) .soc-btn.ghost{background:rgba(28,53,35,.42)}
body.minecraft:not(.mc-pink) .soc-row{border-color:rgba(164,207,137,.22)}
body.minecraft:not(.mc-pink) .soc-avatar{border-color:rgba(164,207,137,.35);background:linear-gradient(145deg,#a9d183,#526f49);color:#203522}
body.minecraft:not(.mc-pink) .soc-profile-card,
body.minecraft:not(.mc-pink) .soc-friends-section,
body.minecraft:not(.mc-pink) .soc-friends-preview{border-color:rgba(164,207,137,.32);background-color:rgba(25,47,31,.62)}
body.minecraft:not(.mc-pink) .soc-profile-bio{color:#d0d5b5}
body.minecraft:not(.mc-pink) .soc-creator-status{color:#dff0c7;border-color:rgba(181,220,140,.42);background:rgba(145,190,103,.13)}
body.minecraft:not(.mc-pink) .soc-friends-count{background:rgba(169,209,131,.18);color:#eaf4d8}
body.minecraft:not(.mc-pink) .soc-bubble{border-color:rgba(164,207,137,.24);background:rgba(31,56,37,.78);color:#f0f0d7}
body.minecraft:not(.mc-pink) .soc-bubble.mine{border-color:#b5dc8c;background:#a9d183;color:#203522}
body.minecraft:not(.mc-pink) .soc-composer{border-color:rgba(164,207,137,.3)}
body.minecraft:not(.mc-pink) .soc-icon{border-color:rgba(164,207,137,.4);background:rgba(28,53,35,.72);color:#f0f0d7}
body.minecraft:not(.mc-pink) .soc-send{background:#a9d183;color:#203522}
body.minecraft:not(.mc-pink) .soc-logout{
 color:#fff!important;-webkit-text-fill-color:#fff!important;
 border:1px solid rgba(181,220,140,.62)!important;
 background:rgba(145,190,103,.09)!important;
 text-shadow:0 0 7px rgba(181,223,142,.92),0 0 17px rgba(143,199,126,.68),0 0 30px rgba(143,199,126,.32)!important;
 box-shadow:0 0 17px rgba(143,199,126,.12),inset 0 0 14px rgba(143,199,126,.06)!important;
 transition:color .35s ease,text-shadow .45s ease,border-color .35s ease,box-shadow .45s ease,background .35s ease
}
body.minecraft:not(.mc-pink) .soc-logout:active{background:rgba(145,190,103,.2)!important;box-shadow:0 0 24px rgba(143,199,126,.25)!important}
body.minecraft.mc-pink .soc-logout{color:#704657}
@media(prefers-reduced-motion:reduce){body.minecraft:not(.mc-pink) .soc-logout{transition:none}}
`;
 document.head.append(minecraftGreenTheme);

 const root=document.createElement("div");root.id="socialRoot";root.innerHTML=
 '<div class="social-overlay" id="accountModal" aria-hidden="true"><section class="social-sheet"><div class="soc-head"><div><div class="soc-title">Аккаунт</div><div class="soc-sub" id="accountSub">Вход и регистрация</div></div><button class="soc-profile-exit" id="accountHeaderExit" type="button">Закрыть</button></div><div id="accountBody"></div></section></div>'+
 '<div class="social-overlay" id="chatsModal" aria-hidden="true"><section class="social-sheet"><div class="soc-head"><div><div class="soc-title">Сообщения</div><div class="soc-sub">Личные переписки с друзьями</div></div></div><div id="chatsBody"></div><button class="soc-btn soc-messages-exit" id="messagesExit">Выйти</button></section></div>'+
 '<div class="soc-context" id="messageContext"><div class="soc-context-preview" id="contextPreview"></div><div class="soc-context-card" id="contextCard"></div></div>'+
 '<div class="social-overlay" id="inviteModal" aria-hidden="true"><section class="social-sheet"><div class="soc-head"><div class="soc-title">Пригласить в игру</div><button class="soc-close" data-close="inviteModal">×</button></div><div id="inviteBody"></div></section></div>'+
 '<input hidden id="avatarPicker" type="file" accept="image/*"><input hidden id="mediaPicker" type="file" accept="image/*,video/*">';
 document.body.append(root);const messagesExitButton=document.getElementById("messagesExit");if(messagesExitButton)document.body.append(messagesExitButton);
 document.querySelectorAll("[data-close]").forEach(b=>b.onclick=e=>{e.preventDefault();e.stopPropagation();close(b.dataset.close)});$("accountHeaderExit").onclick=e=>{e.preventDefault();e.stopPropagation();close("accountModal")};
 document.addEventListener("click",e=>{const button=e.target.closest("#accountOpen,#chatsOpen");if(!button)return;if(button.id==="accountOpen"){open("accountModal");renderAccount()}else{open("chatsModal");renderChats()}}); const exitMessages=()=>{const modal=$("chatsModal");if(!modal?.classList.contains("open"))return;state.chat=null;state.aes=null;state.replyTo=null;syncChatViewport();state.objectUrls.forEach(URL.revokeObjectURL);state.objectUrls=[];if(state.unsubMessages){state.unsubMessages();state.unsubMessages=null}if(state.unsubChats){state.unsubChats();state.unsubChats=null}if(state.messageRefreshTimer){clearTimeout(state.messageRefreshTimer);state.messageRefreshTimer=null}if(state.readReceiptTimer){clearInterval(state.readReceiptTimer);state.readReceiptTimer=null}close("chatsModal")};const messagesExit=$("messagesExit");messagesExit.addEventListener("pointerup",e=>{if(e.pointerType==="touch"||e.pointerType==="pen"){e.preventDefault();e.stopPropagation();const stop=ev=>{ev.preventDefault();ev.stopPropagation()};document.addEventListener("click",stop,{capture:true,once:true});setTimeout(()=>document.removeEventListener("click",stop,true),450);exitMessages()}},{passive:false});messagesExit.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();exitMessages()});
 $("avatarPicker").onchange=uploadAvatar;$("mediaPicker").onchange=sendMedia;
 $("messageContext").onclick=e=>{if(e.target===$("messageContext"))close("messageContext")};
 $("waitingRoom")?.insertAdjacentHTML("beforeend",'<button class="soc-btn" id="inviteFriendsBtn" style="max-width:230px;margin-top:10px">Пригласить</button>');
 $("inviteFriendsBtn")?.addEventListener("click",openInviteFriends);
}
function setAccountLabel(){if($("accountOpen"))$("accountOpen").textContent="Аккаунт"}
function renderAccount(){
 const body=$("accountBody");
 if(!state.user){
  body.innerHTML='<div class="soc-tabs"><button type="button" class="soc-tab active" id="loginTab">Вход</button><button type="button" class="soc-tab" id="registerTab">Регистрация</button></div><form class="soc-form" id="authForm"><input class="soc-input" id="loginIdInput" placeholder="Логин KRP-XXXXX-XXXXX" required autocomplete="username" autocapitalize="characters"><input class="soc-input" id="password" type="password" placeholder="Пароль (минимум 10 символов)" required minlength="10" autocomplete="current-password"><input class="soc-input soc-hidden" id="displayName" placeholder="Никнейм" maxlength="24" autocomplete="nickname"><input class="soc-input soc-hidden" id="username" placeholder="Юзернейм — можно по-русски" maxlength="20" autocomplete="off"><input class="soc-input soc-hidden" id="generatedLogin" readonly aria-label="Ваш логин KRP"><button type="submit" class="soc-btn primary" id="authSubmit">Войти</button><button type="button" class="soc-btn ghost" id="forgotPasswordBtn">Забыли пароль?</button><p class="soc-hint" id="authStatus" role="status" aria-live="polite"></p></form><section class="soc-form soc-hidden" id="passwordRecoveryPanel"><div class="soc-section-title">Восстановление пароля</div><p class="soc-hint">Введите логин KRP, секретный код из настроек профиля и новый пароль.</p><input class="soc-input" id="recoveryLoginId" placeholder="Логин KRP-XXXXX-XXXXX" autocomplete="username" autocapitalize="characters"><input class="soc-input" id="recoveryCodeInput" placeholder="Секретный код XXXXX-XXXXX-XXXXX-XXXXX" autocapitalize="characters"><input class="soc-input" id="recoveryNewPassword" type="password" placeholder="Новый пароль — минимум 10 символов" autocomplete="new-password" minlength="10"><button type="button" class="soc-btn primary" id="resetPasswordBtn">Сменить пароль</button><button type="button" class="soc-btn ghost" id="cancelPasswordRecovery">Назад ко входу</button><p class="soc-hint" id="passwordRecoveryStatus" role="status" aria-live="polite"></p></section><p class="soc-hint">Логин генерируется автоматически. Сохраните его вместе с паролем и секретным кодом восстановления.</p>';
  let mode="login";const modeUi=next=>{if(mode===next)return;mode=next;$("loginTab").classList.toggle("active",mode==="login");$("registerTab").classList.toggle("active",mode==="register");const reveal=mode==="register";["displayName","username","generatedLogin"].forEach(id=>{const el=$(id);el.classList.toggle("soc-hidden",!reveal);el.classList.remove("auth-reveal");if(reveal){void el.offsetWidth;el.classList.add("auth-reveal")}});$("loginIdInput").classList.toggle("soc-hidden",reveal);$("loginIdInput").required=!reveal;$("generatedLogin").value=reveal?($("generatedLogin").value||generateLoginId()):$("generatedLogin").value;if(!reveal)$("loginIdInput").value=localStorage.getItem("kerriplay-last-login")||localStorage.getItem("kerriplay-pending-login")||"";$("password").autocomplete=reveal?"new-password":"current-password";$("authSubmit").textContent=reveal?"Создать аккаунт":"Войти";$("forgotPasswordBtn").classList.toggle("soc-hidden",reveal);$("passwordRecoveryPanel").classList.add("soc-hidden");$("authForm").classList.remove("soc-hidden");$("authStatus").textContent=""};
  $("loginTab").onclick=()=>modeUi("login");$("registerTab").onclick=()=>modeUi("register");
  $("authForm").onsubmit=async e=>{e.preventDefault();const submit=$("authSubmit"),status=$("authStatus");submit.disabled=true;status.textContent=mode==="login"?"Входим…":"Создаём аккаунт…";try{const password=$("password").value;if(password.length<10)throw Error("Пароль должен содержать минимум 10 символов.");if(mode==="login"){const enteredLogin=$("loginIdInput").value.trim();const result=await SB.signInWithLogin(enteredLogin,password);localStorage.setItem("kerriplay-last-login",enteredLogin);state.user={...result.user,uid:result.user.id};state.profile=result.profile;let restored=false;try{restored=await restorePrivateKeyBackup(password)}catch(backupError){if(String(backupError?.message)==="RECOVERY_CODE_REQUIRED"){const recoveryCode=prompt("Пароль изменён. Введите секретный код восстановления, чтобы вернуть доступ к зашифрованным чатам:");if(!recoveryCode)throw Error("Для восстановления ключа чатов нужен секретный код.");restored=await restorePrivateKeyBackup(password,recoveryCode)}else throw backupError}if(!restored){state.key=await loadKey(state.user.uid);if(!state.key&&state.profile?.publicKey)throw Error("Для этого аккаунта нет резервной копии ключа, а локальный ключ на этом устройстве отсутствует.")}}else{const name=$("displayName").value.trim(),username=$("username").value.trim().replace(/^@/,"").toLocaleLowerCase("ru"),loginId=$("generatedLogin").value;if(name.length<2||!validUsername(username))throw Error("Проверьте никнейм и username (3–20 символов).");const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]),publicKey=await crypto.subtle.exportKey("jwk",pair.publicKey),pkcs8=await crypto.subtle.exportKey("pkcs8",pair.privateKey),backup=await makePrivateKeyBackup(password,pkcs8);const result=await SB.registerWithLogin({loginId,password,displayName:name,username,publicKey});state.user={...result.user,uid:result.user.id};state.profile=result.profile;state.key=await crypto.subtle.importKey("pkcs8",pkcs8,{name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]);await saveKey(state.user.uid,state.key);localStorage.removeItem("kerriplay-pending-login");localStorage.setItem("kerriplay-last-login",loginId);try{await SB.savePrivateKeyBackup(backup)}catch(backupError){console.error("Key backup:",backupError);toast("Аккаунт создан; резервная копия ключа не сохранена: "+authError(backupError))}toast("Аккаунт создан. Вы уже вошли. Логин сохранён в профиле.")}setAccountLabel();renderAccount();close("accountModal")}catch(err){console.error("KerriPlay Supabase account error:",err);const message=authError(err);status.textContent=message;toast(message)}finally{submit.disabled=false}};
  $("forgotPasswordBtn").onclick=()=>{$("recoveryLoginId").value=$("loginIdInput").value.trim();$("authForm").classList.add("soc-hidden");$("passwordRecoveryPanel").classList.remove("soc-hidden");$("passwordRecoveryStatus").textContent=""};
  $("cancelPasswordRecovery").onclick=()=>{$("passwordRecoveryPanel").classList.add("soc-hidden");$("authForm").classList.remove("soc-hidden")};
  $("resetPasswordBtn").onclick=async()=>{const button=$("resetPasswordBtn"),status=$("passwordRecoveryStatus"),loginId=$("recoveryLoginId").value.trim(),code=$("recoveryCodeInput").value.trim().toUpperCase(),newPassword=$("recoveryNewPassword").value;if(newPassword.length<10){status.textContent="Новый пароль должен содержать минимум 10 символов.";return}button.disabled=true;status.textContent="Проверяем код и меняем пароль…";try{await SB.resetPasswordWithRecoveryCode({loginId,code,newPassword});$("loginIdInput").value=loginId;$("password").value="";$("passwordRecoveryPanel").classList.add("soc-hidden");$("authForm").classList.remove("soc-hidden");$("authStatus").textContent="Пароль изменён. Теперь войдите с новым паролем.";toast("Пароль успешно изменён")}catch(error){status.textContent=authError(error)}finally{button.disabled=false}};
  return;
 }
 const p=state.profile||{};
 body.innerHTML=profileCardMarkup(p,true)+'<div class="soc-account-actions"><button class="soc-btn" id="editProfile">Настроить профиль</button><button class="soc-btn" id="addFriend">Добавить друга</button><button class="soc-btn" id="accountNotifications">Уведомления</button></div><section class="soc-friends-section"><div class="soc-section-head"><div><div class="soc-section-title">Друзья</div><div class="soc-section-sub">Ваш круг общения</div></div><span class="soc-friends-count" id="friendsCount">…</span></div><div id="friendsList" class="soc-list"></div></section>';
 bindProfileBanner();loadProfileStats(p.uid);$("editProfile").onclick=editProfile;$("addFriend").onclick=addFriend;$("accountNotifications").onclick=renderNotifications;loadFriends();
}
async function signInWithProvider(){toast("Вход через Google и Apple пока не подключён.")}
async function ensureOAuthProfile(){throw Error("OAuth отключён в текущей миграции.")}
async function createProfile(){throw Error("Создание профиля выполняется через Supabase Auth.")}
function authError(e){return SB.supabaseError(e)}
function saveKey(uid,key){return new Promise((resolve,reject)=>{const r=indexedDB.open("kerriplay-keys",1);r.onupgradeneeded=()=>r.result.createObjectStore("keys");r.onerror=()=>reject(r.error);r.onsuccess=()=>{const tx=r.result.transaction("keys","readwrite");tx.objectStore("keys").put(key,uid);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)}})}
function loadKey(uid){return new Promise((resolve,reject)=>{const r=indexedDB.open("kerriplay-keys",1);r.onupgradeneeded=()=>r.result.createObjectStore("keys");r.onerror=()=>reject(r.error);r.onsuccess=()=>{const g=r.result.transaction("keys","readonly").objectStore("keys").get(uid);g.onsuccess=()=>resolve(g.result||null);g.onerror=()=>reject(g.error)}})}
async function ensureKey(){
 if(state.key)return;
 state.key=await loadKey(state.user.uid);
 if(!state.key&&state.profile?.publicKey){
  const password=prompt("Для восстановления доступа к зашифрованным чатам введите пароль аккаунта:");
  if(!password)throw Error("Восстановление ключа отменено. Чат оставлен открытым.");
  let restored=false;
  try{restored=await restorePrivateKeyBackup(password)}
  catch(error){
   if(String(error?.message)!=="RECOVERY_CODE_REQUIRED")throw error;
   const code=prompt("Введите секретный код восстановления чатов:");
   if(!code)throw Error("Нужен секретный код восстановления. Чат оставлен открытым.");
   restored=await restorePrivateKeyBackup(password,code)
  }
  if(!restored)throw Error("Резервная копия ключа не найдена. Старые сообщения нельзя расшифровать без исходного ключа.");
  return;
 }
 if(!state.key){
  const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]),publicKey=await crypto.subtle.exportKey("jwk",pair.publicKey);
  state.key=pair.privateKey;await saveKey(state.user.uid,state.key);await SB.updateOwnProfile({publicKey});state.profile.publicKey=publicKey;toast("Создан ключ шифрования на этом устройстве.")
 }
}
async function deriveKey(friendUid,chatId){const cacheId=friendUid+":"+chatId;if(chatKeyCache.has(cacheId))return chatKeyCache.get(cacheId);await ensureKey();const p=await SB.readProfile(friendUid);if(!p?.publicKey)throw Error("У собеседника ещё нет ключа шифрования.");const pub=await crypto.subtle.importKey("jwk",p.publicKey,{name:"ECDH",namedCurve:"P-256"},false,[]),bits=await crypto.subtle.deriveBits({name:"ECDH",public:pub},state.key,256),material=await crypto.subtle.importKey("raw",bits,"HKDF",false,["deriveKey"]),salt=await crypto.subtle.digest("SHA-256",enc.encode(chatId)),key=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt,info:enc.encode("KerriPlay E2EE v1")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);chatKeyCache.set(cacheId,key);return key}
async function keyFingerprint(uid){const p=await SB.readProfile(uid);if(!p?.publicKey)return "неизвестен";const keys=[{uid:state.user.uid,key:state.profile.publicKey},{uid,key:p.publicKey}].sort((a,b)=>a.uid.localeCompare(b.uid)).map(x=>x.key),digest=await crypto.subtle.digest("SHA-256",enc.encode(JSON.stringify(keys)));return Array.from(new Uint8Array(digest).slice(0,12)).map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase().match(/.{1,4}/g).join(" ")}
async function encrypt(key,data){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,data);return{iv:b64(iv),cipher:b64(cipher)}}

async function makePrivateKeyBackup(password, pkcs8){
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]);
 const wrapping=await crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt"]);
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},wrapping,pkcs8);
 return {encryptedPrivateKey:b64(cipher),salt:b64(salt),iv:b64(iv)};
}
async function restorePrivateKeyBackup(password,recoveryCode=null){
 const backup=await SB.readPrivateKeyBackup();if(!backup)return false;let pkcs8;
 try{const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]),wrapping=await crypto.subtle.deriveKey({name:"PBKDF2",salt:unb64(backup.salt),iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["decrypt"]);pkcs8=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(backup.iv)},wrapping,unb64(backup.encrypted_private_key))}
 catch(error){if(!recoveryCode)throw new Error("RECOVERY_CODE_REQUIRED");const recoveryBackup=await SB.readPrivateKeyRecoveryBackup();if(!recoveryBackup)throw new Error("Резервная копия ключа по секретному коду не найдена.");try{const material=await crypto.subtle.importKey("raw",enc.encode(recoveryCode.toUpperCase()),"PBKDF2",false,["deriveKey"]),wrapping=await crypto.subtle.deriveKey({name:"PBKDF2",salt:unb64(recoveryBackup.salt),iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["decrypt"]);pkcs8=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(recoveryBackup.iv)},wrapping,unb64(recoveryBackup.encrypted_private_key))}catch{throw new Error("Секретный код неверен или резервная копия повреждена.")}await SB.savePrivateKeyBackup(await makePrivateKeyBackup(password,pkcs8))}
 state.key=await crypto.subtle.importKey("pkcs8",pkcs8,{name:"ECDH",namedCurve:"P-256"},false,["deriveBits"]);await saveKey(state.user.uid,state.key);return true;
}
async function decrypt(key,p){return crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(p.iv)},key,unb64(p.cipher))}
async function editProfile(){const p=state.profile||{};let selectedAvatarFrame=p.avatarFrame||"none";const current=p.avatarUrl?'<img src="'+safe(p.avatarUrl)+'" alt="Предпросмотр аватарки">':safe((p.displayName||"U").slice(0,1).toUpperCase());$("accountBody").innerHTML='<div class="soc-form"><section class="soc-private-login"><div class="soc-private-login-title">Приватный логин</div><div class="soc-private-login-value">'+safe(state.profile?.loginId||"Не указан")+'</div><div class="soc-private-login-note">Виден только вам в настройках профиля. В публичной карточке и профилях друзей не отображается.</div></section><section class="soc-private-login"><div class="soc-private-login-title">Секретный код восстановления</div><div class="soc-private-login-note">Создайте код сейчас и сохраните отдельно. Он понадобится, если забудете пароль. Для защиты ключа чатов потребуется текущий пароль.</div><input class="soc-input" id="recoveryCurrentPassword" type="password" placeholder="Текущий пароль" autocomplete="current-password"><button class="soc-btn" id="generateRecoveryCode">Создать секретный код</button><div class="soc-hidden" id="recoveryCodeResult"><input class="soc-input" id="recoveryCodeValue" readonly aria-label="Секретный код восстановления"><button class="soc-btn ghost" id="copyRecoveryCode">Скопировать код</button></div><p class="soc-hint" id="recoveryCodeStatus">На сервере хранится только хеш кода.</p></section><div class="soc-avatar-preview" id="avatarPreview">'+current+avatarFrameMarkup(selectedAvatarFrame)+'</div><label class="soc-frame-label">Рамка аватара<select class="soc-input" id="avatarFrameSelect"><option value="none"'+(selectedAvatarFrame==="none"?" selected":"")+' >Без рамки</option><option value="ivory"'+(selectedAvatarFrame==="ivory"?" selected":"")+' >Жемчужная</option><option value="lace"'+(selectedAvatarFrame==="lace"?" selected":"")+' >Кружевная</option></select></label><button class="soc-btn" id="avatarBtn">Выбрать аватарку — сохранится автоматически</button><p class="soc-hint" id="avatarStatus">После выбора фото загрузка начнётся автоматически.</p><input class="soc-input" id="newName" maxlength="24" value="'+safe(p.displayName||"")+'" placeholder="Никнейм"><input class="soc-input" id="newUsername" maxlength="20" value="'+safe(p.username||"")+'" placeholder="Юзернейм — можно по-русски"><div class="soc-profile-editor-status">'+creatorStatusMarkup(p)+'</div><textarea class="soc-input" id="newBio" maxlength="160" rows="3" placeholder="Описание профиля">'+safe(profileBio(p))+'</textarea><button class="soc-btn primary" id="saveName">Сохранить профиль</button><button class="soc-btn ghost soc-logout" id="logout">Выйти из аккаунта</button><button class="soc-btn ghost" id="profileBack">Назад</button></div>';const recoveryAlphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";$("generateRecoveryCode").onclick=async()=>{const button=$("generateRecoveryCode"),status=$("recoveryCodeStatus"),password=$("recoveryCurrentPassword").value;if(password.length<10){status.textContent="Введите текущий пароль (минимум 10 символов).";return}if(!confirm("Будет создан новый код. Старый код, если он был, перестанет работать. Продолжить?"))return;button.disabled=true;status.textContent="Создаём защищённую копию ключа и код…";try{const backup=await SB.readPrivateKeyBackup();if(!backup)throw Error("Резервная копия ключа чатов не найдена. Сначала войдите с устройства, где ключ доступен.");const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]),wrapping=await crypto.subtle.deriveKey({name:"PBKDF2",salt:unb64(backup.salt),iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["decrypt"]),pkcs8=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(backup.iv)},wrapping,unb64(backup.encrypted_private_key));const bytes=crypto.getRandomValues(new Uint8Array(20)),code=Array.from(bytes,b=>recoveryAlphabet[b&31]).join("").match(/.{1,5}/g).join("-"),recoveryBackup=await makePrivateKeyBackup(code,pkcs8);await SB.savePrivateKeyRecoveryBackup(recoveryBackup);await SB.createPasswordRecoveryCode(code);$("recoveryCodeValue").value=code;$("recoveryCodeResult").classList.remove("soc-hidden");$("recoveryCurrentPassword").value="";status.textContent="Код создан. Сохраните его: повторно показать этот же код нельзя."}catch(error){status.textContent=authError(error)}finally{button.disabled=false}};$("copyRecoveryCode").onclick=async()=>{try{await navigator.clipboard.writeText($("recoveryCodeValue").value);toast("Секретный код скопирован")}catch{toast("Не удалось скопировать. Выделите код и скопируйте вручную.")}};$("avatarBtn").onclick=()=>$("avatarPicker").click();$("avatarFrameSelect").onchange=()=>{selectedAvatarFrame=$("avatarFrameSelect").value;$("avatarPreview").innerHTML=current+avatarFrameMarkup(selectedAvatarFrame)};$("saveName").onclick=async()=>{const name=$("newName").value.trim(),username=$("newUsername").value.trim().replace(/^@/,"").toLocaleLowerCase("ru"),bio=$("newBio").value.trim();if(name.length<2||name.length>24)return toast("Никнейм должен содержать 2–24 символа");if(!validUsername(username))return toast("Юзернейм: 3–20 букв, цифр или _.");try{await SB.updateOwnProfile({displayName:name,username,bio,avatarFrame:selectedAvatarFrame==="none"?null:selectedAvatarFrame});state.profile=await SB.readProfile(state.user.uid);renderAccount();toast("Профиль обновлён")}catch(e){toast(authError(e))}};$("logout").onclick=async()=>{if(!confirm("Выйти из аккаунта? Для повторного входа понадобятся логин и пароль."))return;try{await SB.signOutAccount();close("accountModal")}catch(e){toast(authError(e))}};$("profileBack").onclick=()=>{const picker=$("avatarPicker");picker.value="";renderAccount()}}
async function uploadAvatar(e){const file=e.target.files?.[0];if(!file)return;const picker=e.target,preview=$("avatarPreview"),status=$("avatarStatus");if(!file.type.startsWith("image/")||file.size>5*1024*1024){picker.value="";toast("Выберите изображение до 5 МБ");return}if(preview){const url=URL.createObjectURL(file);if(state.avatarPreviewUrl)URL.revokeObjectURL(state.avatarPreviewUrl);state.avatarPreviewUrl=url;preview.innerHTML='<img src="'+url+'" alt="Предпросмотр аватарки">';preview.animate([{transform:"scale(.92)",opacity:.65},{transform:"scale(1)",opacity:1}],{duration:420,easing:"cubic-bezier(.22,1,.36,1)"})}if(status)status.textContent="Загружаем и сохраняем аватарку…";const button=$("avatarBtn");if(button){button.disabled=true;button.textContent="Сохраняем…"}try{await SB.uploadAvatarFile(file);state.profile=await SB.readProfile(state.user.uid);if(preview&&state.profile?.avatarUrl)preview.innerHTML='<img src="'+safe(state.profile.avatarUrl)+'" alt="Аватар сохранён">';if(status)status.textContent="Аватарка сохранена и уже привязана к профилю.";toast("Аватарка сохранена")}catch(err){if(status)status.textContent="Не удалось сохранить: "+authError(err);toast("Ошибка сохранения аватарки: "+authError(err))}finally{picker.value="";if(button){button.disabled=false;button.textContent="Выбрать аватарку — сохранится автоматически"}}}async function addFriend(){const raw=prompt("Введите username человека (можно с @):");if(!raw)return;const username=raw.trim().replace(/^@/,"").toLocaleLowerCase("ru");if(!validUsername(username))return toast("Username должен содержать 3–20 букв, цифр или _.");try{const p=await SB.findProfileByUsername(username);if(!p)return toast("Пользователь с таким username не найден.");if(p.uid===state.user?.uid)return toast("Нельзя отправить заявку самому себе.");const friends=await SB.listFriends();if(friends.some(f=>f.uid===p.uid))return toast("Этот пользователь уже у вас в друзьях.");await SB.sendFriendRequest(p.uid);toast("Заявка отправлена пользователю @"+p.username);if($("accountModal")?.classList.contains("open"))loadFriendRequests()}catch(e){const message=authError(e);toast(/duplicate|unique|already exists/i.test(message)?"Заявка этому пользователю уже отправлена или ожидает ответа.":message)}}
function listenRequests(){if(state.unsubRequests)state.unsubRequests();state.unsubRequests=SB.subscribeToTable("friend_requests",null,p=>{if((p.eventType==="INSERT"||p.eventType==="UPDATE")&&p.new?.to_uid===state.user?.uid&&p.new?.status==="pending"){showFriendRequest(p.new);if($("accountModal")?.classList.contains("open")&&$("friendRequests"))$("friendRequests").textContent="Заявки на дружбу • новая"}if(p.eventType==="UPDATE"&&p.new?.status==="accepted"&&p.new.from_uid===state.user?.uid){toast("Заявку в друзья приняли");if($("accountModal")?.classList.contains("open"))loadFriends()}})}
async function acceptFriend(id){try{await SB.respondFriendRequest(id,true);toast("Друг добавлен");if($("accountModal")?.classList.contains("open"))loadFriends()}catch(e){toast(authError(e))}}
function chatId(a,b){return[a,b].sort().join("_")}
async function openChat(friend,knownChat=null){
 try{
  const chatRecord=knownChat||await SB.getOrCreateChat(friend.uid),id=chatRecord.id;
  const prefs=chatListPrefs();
  if(prefs.hidden.includes(id)){prefs.hidden=prefs.hidden.filter(x=>x!==id);saveChatListPrefs(prefs)}
  state.chat={id,friend};state.aes=null;state.replyTo=null;
  close("accountModal");open("chatsModal");renderChat();
  const profilePromise=SB.readProfile(friend.uid).catch(()=>null);
  const aes=await deriveKey(friend.uid,id);
  if(state.chat?.id!==id)return;
  state.aes=aes;
  listenMessages();
  const latest=await profilePromise;
  if(state.chat?.id!==id||!latest)return;
  state.chat.friend={...friend,...latest};
  const avatar=$("chatPeerAvatar"),name=$("chatPeerName"),username=$("chatPeerUsername");
  if(avatar)avatar.innerHTML=(latest.avatarUrl?'<span class="soc-avatar-letter">'+safe((latest.displayName||"U").slice(0,1).toUpperCase())+'</span><img class="soc-avatar-photo" src="'+safe(latest.avatarUrl)+'" alt="Аватар" loading="eager" decoding="async" fetchpriority="high" referrerpolicy="no-referrer" onload="this.classList.add(\'is-loaded\')" onerror="this.remove()">':'<span class="soc-avatar-letter">'+safe((latest.displayName||"U").slice(0,1).toUpperCase())+'</span>')+avatarFrameMarkup(latest.avatarFrame);
  if(name)name.innerHTML=safe(latest.displayName||"")+profileBadge(latest);
  if(username)username.textContent="@"+(latest.username||"");
 }catch(e){
  console.error("KerriPlay chat open failed:",e);
  const detail=String(e?.message||authError(e)||"Неизвестная ошибка"),list=$("messages");
  if(state.chat?.id&&list){
   list.innerHTML='<div class="soc-empty">Не удалось открыть переписку.<br>'+safe(detail)+'</div><button type="button" class="soc-btn" id="retryChatOpen">Повторить попытку</button>';
   const retry=$("retryChatOpen"),friend=state.chat.friend,chatRecord={id:state.chat.id};
   if(retry)retry.onclick=()=>openChat(friend,chatRecord);
  }else toast("Не удалось открыть чат: "+detail);
 }
}
function renderFriendProfile(p){const body=$("accountBody");body.innerHTML=profileCardMarkup(p,false)+'<div class="soc-profile-actions"><button class="soc-btn primary" id="profileChat">Написать</button><button class="soc-btn ghost" id="profileBack">Назад к друзьям</button></div>';bindProfileBanner();loadProfileStats(p.uid);$("profileChat").onclick=()=>openChat(p);$("profileBack").onclick=()=>renderAccount()}
async function loadFriendRequests(){const body=$("accountBody");if(!body||!state.user)return;body.innerHTML='<div class="soc-requests-head"><button class="soc-btn ghost" id="requestsBack">‹ Назад</button><div class="soc-section-title">Заявки на дружбу</div></div><div id="requestsList" class="soc-list"><div class="soc-empty">Загружаем заявки…</div></div>'; $("requestsBack").onclick=renderAccount;const list=$("requestsList");try{const rows=await SB.listIncomingRequests();list.innerHTML="";if(!rows.length){list.innerHTML='<div class="soc-empty">Входящих заявок пока нет.</div>';return}const requestProfiles=await SB.readProfiles(rows.map(request=>request.from_uid)),requestProfileMap=new Map(requestProfiles.map(profile=>[profile.uid,profile]));for(const request of rows){const p=requestProfileMap.get(request.from_uid);if(!p)continue;const row=document.createElement("div");row.className="soc-row";row.dataset.requestId=request.id;row.innerHTML=avatarMarkup(p,false)+'<div class="soc-main"><div class="soc-name">'+safe(p.displayName||"Пользователь")+'</div><div class="soc-meta">@'+safe(p.username||"")+'</div></div><button class="soc-small soc-request-accept">Принять</button><button class="soc-small soc-request-reject">Отклонить</button>';row.querySelector(".soc-request-accept").onclick=async()=>{try{await SB.respondFriendRequest(request.id,true);toast("Теперь вы друзья с @"+p.username);loadFriendRequests()}catch(e){toast(authError(e))}};row.querySelector(".soc-request-reject").onclick=async()=>{try{await SB.respondFriendRequest(request.id,false);toast("Заявка отклонена");loadFriendRequests()}catch(e){toast(authError(e))}};list.append(row)}}catch(e){list.innerHTML='<div class="soc-empty">Не удалось загрузить заявки: '+safe(authError(e))+'</div>'}}
async function loadFriends(){const list=$("friendsList"),count=$("friendsCount");if(!list||!state.user)return;const key=chatCacheKey("friends","all");const draw=friends=>{if(count)count.textContent=String(friends.length);list.innerHTML="";if(!friends.length){list.innerHTML='<div class="soc-empty">Пока нет друзей. Добавьте человека по username.</div>';return}for(const d of friends){const row=document.createElement("div");row.className="soc-row";row.setAttribute("role","button");row.tabIndex=0;row.innerHTML=avatarMarkup(d,false)+'<div class="soc-main"><div class="soc-name">'+safe(d.displayName||"")+profileBadge(d)+'</div><div class="soc-meta">@'+safe(d.username||"")+'</div></div><button class="soc-small">Чат</button>';row.onclick=()=>renderFriendProfile(d);row.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();renderFriendProfile(d)}};row.querySelector("button").onclick=e=>{e.stopPropagation();openChat(d)};bindFriendHold(row,d);list.append(row)}};const cached=cacheRead(key);if(cached)draw(cached);try{const friends=await SB.listFriends();cacheWrite(key,friends);draw(friends)}catch(e){if(!cached)list.innerHTML='<div class="soc-empty">Не удалось загрузить друзей: '+safe(authError(e))+'</div>'}}async function renderNotifications(){const body=$("accountBody");if(!body)return;if(!state.user){body.innerHTML='<div class="soc-empty">Войдите в аккаунт, чтобы получать уведомления.</div>';return}body.innerHTML='<div class="soc-requests-head"><button class="soc-btn ghost" id="notificationsBack">‹ Назад</button><div class="soc-section-title">Уведомления</div></div>';$("notificationsBack").onclick=renderAccount;const content=document.createElement("div");content.className="soc-notifications-content animated-list";content.innerHTML='<div class="soc-empty">Загружаем уведомления…</div>';body.append(content);try{const [requests,invites]=await Promise.all([SB.listIncomingRequests(),SB.listGameInvites()]);content.innerHTML="";if(!requests.length&&!invites.length){content.innerHTML=""}if(requests.length){const title=document.createElement("div");title.className="soc-section-title";title.textContent="Заявки на дружбу";content.append(title);const requestProfiles=await SB.readProfiles(requests.map(request=>request.from_uid)),requestProfileMap=new Map(requestProfiles.map(profile=>[profile.uid,profile]));for(const request of requests){const p=requestProfileMap.get(request.from_uid);if(!p)continue;const row=document.createElement("div");row.className="soc-row animated-list-item";row.style.setProperty("--notice-index",String(content.querySelectorAll(".animated-list-item").length));row.innerHTML=avatarMarkup(p,false)+'<div class="soc-main"><div class="soc-name">'+safe(p.displayName||"Пользователь")+'</div><div class="soc-meta">Хочет добавить вас в друзья</div></div><button class="soc-small" data-accept>Принять</button><button class="soc-small" data-reject>Отклонить</button>';row.querySelector("[data-accept]").onclick=async()=>{const btn=row.querySelector("[data-accept]");btn.disabled=true;btn.textContent="Принимаем…";try{await SB.respondFriendRequest(request.id,true);toast("Теперь вы друзья с @"+(p.username||p.displayName||"пользователем"));renderNotifications()}catch(e){btn.disabled=false;btn.textContent="Принять";toast(authError(e))}};row.querySelector("[data-reject]").onclick=async()=>{const btn=row.querySelector("[data-reject]");btn.disabled=true;btn.textContent="Отклоняем…";try{await SB.respondFriendRequest(request.id,false);toast("Заявка отклонена");renderNotifications()}catch(e){btn.disabled=false;btn.textContent="Отклонить";toast(authError(e))}};content.append(row)}}if(invites.length){const title=document.createElement("div");title.className="soc-section-title";title.style.marginTop="18px";title.textContent="Приглашения в игру";content.append(title);const inviteProfiles=await SB.readProfiles(invites.map(invite=>invite.from_uid)),inviteProfileMap=new Map(inviteProfiles.map(profile=>[profile.uid,profile]));for(const invite of invites){const p=inviteProfileMap.get(invite.from_uid);const row=document.createElement("div");row.className="soc-row animated-list-item";row.style.setProperty("--notice-index",String(content.querySelectorAll(".animated-list-item").length));row.innerHTML='<div class="soc-main"><div class="soc-name">'+safe(p?.displayName||"Игрок")+'</div><div class="soc-meta">Приглашает в комнату '+safe(invite.room_code)+'</div></div><button class="soc-small" data-copy>Скопировать код</button><button class="soc-small" data-dismiss>Скрыть</button>';row.querySelector("[data-copy]").onclick=async()=>{try{await navigator.clipboard.writeText(invite.room_code);toast("Код комнаты скопирован")}catch(e){$("roomInput").value=invite.room_code;toast("Код комнаты: "+invite.room_code)}};row.querySelector("[data-dismiss]").onclick=async()=>{try{await SB.deleteGameInvite(invite.id);renderNotifications()}catch(e){toast(authError(e))}};content.append(row)}}const [chats,chatSummaries]=await Promise.all([SB.listMyChats(),SB.listMyChatSummaries()]);const unread=[];for(const summary of chatSummaries){const chat=chats.find(item=>item.id===summary.chat_id),latest=summary.last_message;if(!chat||!latest||latest.sender_uid===state.user.uid)continue;const peerUid=chat.user_a===state.user.uid?chat.user_b:chat.user_a;if(localStorage.getItem("kerriplay-seen-"+chat.id)!==latest.id)unread.push({chat,peerUid,message:latest})}if(unread.length){const unreadProfiles=await SB.readProfiles(unread.map(item=>item.peerUid)),unreadProfileMap=new Map(unreadProfiles.map(profile=>[profile.uid,profile]));const title=document.createElement("div");title.className="soc-section-title";title.style.marginTop="18px";title.textContent="Новые сообщения";content.append(title);for(const item of unread){const p=unreadProfileMap.get(item.peerUid);if(!p)continue;const row=document.createElement("div");row.className="soc-row animated-list-item";row.style.setProperty("--notice-index",String(content.querySelectorAll(".animated-list-item").length));row.innerHTML=avatarMarkup(p,false)+'<div class="soc-main"><div class="soc-name">'+safe(p.displayName||"Пользователь")+'</div><div class="soc-meta">Новое личное сообщение</div></div><button class="soc-small">Открыть</button>';row.onclick=()=>{localStorage.setItem("kerriplay-seen-"+item.chat.id,item.message.id);openChat(p)};content.append(row)}}if(!content.children.length)content.innerHTML='<div class="soc-empty">Новых уведомлений пока нет.</div>'}catch(e){content.innerHTML='<div class="soc-empty">Не удалось загрузить уведомления: '+safe(authError(e))+'</div>'}}

function cacheRead(key){try{return JSON.parse(localStorage.getItem("kerri-cache-"+key)||"null")}catch(e){return null}}
function cacheWrite(key,value){try{localStorage.setItem("kerri-cache-"+key,JSON.stringify(value))}catch(e){}}
function chatCacheKey(kind,id){return kind+":"+state.user.uid+":"+id}
const avatarImagePreloadCache=new Map();
function preloadAvatarImages(profiles){
 const list=Array.isArray(profiles)?profiles:Object.values(profiles||{});
 for(const profile of list){
  for(const url of [profile?.avatarUrl,profile?.bannerUrl]){if(!url||typeof url!=="string"||avatarImagePreloadCache.has(url))continue;
  const image=new Image();image.decoding="async";image.referrerPolicy="no-referrer";image.fetchPriority="low";
  avatarImagePreloadCache.set(url,image);image.onerror=()=>avatarImagePreloadCache.delete(url);image.src=url;
  if(typeof image.decode==="function")image.decode().catch(()=>{});
 }}
}
function showReplyPreview(label,author){const preview=$("replyPreview");if(!preview)return;preview.querySelector(".soc-reply-author").textContent="Ответ: "+(author||"сообщение");preview.querySelector(".soc-reply-text").textContent=label||"Сообщение";preview.classList.remove("soc-hidden")}function clearReplyPreview(){state.replyTo=null;$("replyPreview")?.classList.add("soc-hidden")}async function setReplyForMessage(m){if(m.sender_uid===state.user.uid)return;let label="Сообщение";try{const data=JSON.parse(dec.decode(await decrypt(state.aes,m.payload)));label=data.type==="text"?(data.text||"Сообщение"):(String(data.mime||"").startsWith("video/")?"Видео":"Фото")}catch(e){}state.replyTo={id:m.id,text:label};showReplyPreview(label,state.chat?.friend?.displayName||"собеседник");$("messageText")?.focus()}
function renderHeartReaction(bubble,reactions){bubble.querySelector(".soc-reaction")?.remove();if(!reactions||typeof reactions!=="object"||Array.isArray(reactions))return;const ids=Object.keys(reactions).filter(id=>typeof id==="string"&&id&&reactions[id]==="❤️");if(!ids.length)return;const chip=document.createElement("div");chip.className="soc-reaction"+(ids.includes(state.user?.uid)?" mine":"");chip.innerHTML="<span>❤️</span><span>"+ids.length+"</span>";const stamp=bubble.querySelector(".soc-message-time");if(stamp)bubble.insertBefore(chip,stamp);else bubble.append(chip)}
async function toggleHeart(m,bubble){if(!state.user||!m?.id)return;const reactions={...(m.reactions||{})};if(reactions[state.user.uid])delete reactions[state.user.uid];else reactions[state.user.uid]="❤️";m.reactions=reactions;renderHeartReaction(bubble,reactions);try{const saved=await SB.updateChatMessage(m.id,{reactions});m.reactions=saved.reactions||reactions;const ck=chatCacheKey("messages",state.chat.id),rows=cacheRead(ck)||[];cacheWrite(ck,rows.map(x=>x.id===m.id?saved:x));renderHeartReaction(bubble,m.reactions)}catch(e){toast("Не удалось сохранить реакцию: "+authError(e))}}
function animateChatView(){const body=$('chatsBody');if(!body)return;body.classList.remove('soc-view-enter');void body.offsetWidth;body.classList.add('soc-view-enter')}
function formatMessageTime(value){const d=new Date(value||Date.now());return Number.isNaN(d.getTime())?"":new Intl.DateTimeFormat(undefined,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d)}
function formatLastSeen(value){if(!value)return "Не в сети";const d=new Date(value);if(Number.isNaN(d.getTime()))return "Не в сети";const now=new Date(),time=formatMessageTime(d);if(d.toDateString()===now.toDateString())return "Был(а) в сети сегодня в "+time;const yesterday=new Date(now);yesterday.setDate(now.getDate()-1);if(d.toDateString()===yesterday.toDateString())return "Был(а) в сети вчера в "+time;return "Был(а) в сети "+new Intl.DateTimeFormat("ru",{day:"numeric",month:"short"}).format(d)+" в "+time}
function updateFriendPresence(){const friend=state.chat?.friend,el=$("chatsBody")?.querySelector(".soc-presence");if(!friend||!el)return;const online=state.onlineUsers.has(friend.uid);el.textContent=online?"В сети":formatLastSeen(friend.lastSeenAt);el.classList.toggle("online",online)}
function stopUserPresence(){if(state.presenceUnsub){state.presenceUnsub();state.presenceUnsub=null}if(state.presenceHeartbeat){clearInterval(state.presenceHeartbeat);state.presenceHeartbeat=null}if(state.presenceVisibilityHandler){document.removeEventListener("visibilitychange",state.presenceVisibilityHandler);state.presenceVisibilityHandler=null}state.onlineUsers=new Set()}
function startUserPresence(uid){stopUserPresence();const touch=()=>{if(!document.hidden&&state.user?.uid===uid)SB.touchLastSeen().catch(e=>console.warn("Last-seen update:",e))};touch();state.presenceHeartbeat=setInterval(touch,60000);state.presenceVisibilityHandler=touch;document.addEventListener("visibilitychange",touch);SB.subscribeUserPresence(ids=>{if(state.user?.uid!==uid)return;const previous=state.onlineUsers;state.onlineUsers=new Set(ids);const friendUid=state.chat?.friend?.uid;if(friendUid&&previous.has(friendUid)&&!state.onlineUsers.has(friendUid))SB.readProfile(friendUid).then(profile=>{if(profile&&state.chat?.friend?.uid===friendUid){state.chat.friend.lastSeenAt=profile.lastSeenAt;updateFriendPresence()}}).catch(e=>console.warn("Last-seen refresh:",e));updateFriendPresence();document.querySelectorAll(".soc-row[data-peer]").forEach(row=>row.classList.toggle("kp-online",state.onlineUsers.has(row.dataset.peer)))}).then(unsub=>{if(state.user?.uid===uid)state.presenceUnsub=unsub;else unsub()}).catch(e=>console.warn("User presence subscription:",e))} async function getChatPreview(chat,peerUid,summary=null){
 try{
  const ck=chatCacheKey("messages",chat.id),cached=cacheRead(ck),stale=!!summary?.last_message?.deleted,rows=stale?await SB.listMessages(chat.id,30):summary?null:(cached||await SB.listMessages(chat.id,1));
  if(!summary&&!cached)cacheWrite(ck,rows);
  const last=(!stale&&summary?.last_message)||[...(rows||[])].reverse().find(m=>!m.deleted&&!(m.deleted_for||[]).includes(state.user.uid));
  if(!last)return "Пока нет сообщений";
  const key=await deriveKey(peerUid,chat.id),raw=await decrypt(key,last.payload),data=JSON.parse(dec.decode(raw));
  if(data.type==="text")return String(data.text||"").replace(/\s+/g," ").trim().slice(0,90)||"Сообщение";
  if(data.type==="media")return String(data.mime||"").startsWith("video/")?"Видео":"Фото";
  return "Сообщение";
 }catch(e){console.warn("Chat preview decrypt failed:",chat.id,e);return "Откройте чат, чтобы посмотреть сообщение"}
}
function chatListPrefs(){try{const p=JSON.parse(localStorage.getItem("kerriplay-chat-prefs-"+state.user.uid)||"{}");return{pinned:Array.isArray(p.pinned)?p.pinned:[],hidden:Array.isArray(p.hidden)?p.hidden:[]}}catch(e){return{pinned:[],hidden:[]}}}
function saveChatListPrefs(p){try{localStorage.setItem("kerriplay-chat-prefs-"+state.user.uid,JSON.stringify(p))}catch(e){toast("Не удалось сохранить настройки чатов")}}
function openChatActions(chat,profile){let overlay=$("chatActionsOverlay");if(!overlay){overlay=document.createElement("div");overlay.id="chatActionsOverlay";overlay.className="soc-chat-actions-overlay";overlay.innerHTML='<div class="soc-chat-actions-card" role="dialog" aria-modal="true" aria-label="Действия с чатом"><div class="soc-chat-actions-title"></div><button type="button" data-chat-action="pin"></button><button type="button" data-chat-action="delete">Удалить чат</button></div>';document.body.append(overlay)}const prefs=chatListPrefs(),pinned=prefs.pinned.includes(chat.id);overlay.querySelector(".soc-chat-actions-title").textContent=profile?.displayName||"Чат";const pin=overlay.querySelector('[data-chat-action="pin"]');pin.textContent=pinned?"Открепить чат":"Закрепить чат";const remove=overlay.querySelector('[data-chat-action="delete"]');if(overlay.classList.contains("open"))return;overlay.classList.add("open");kpChatOpen(overlay);const dismiss=()=>{if(!overlay.classList.contains("open"))return;overlay.classList.remove("open");queueMicrotask(()=>kpExit(overlay,overlay.querySelector(".kp-lift"),overlay._source))};overlay.onclick=e=>{if(e.target===overlay)dismiss()};pin.onclick=()=>{const next=chatListPrefs();next.pinned=next.pinned.filter(id=>id!==chat.id);if(!pinned)next.pinned.unshift(chat.id);saveChatListPrefs(next);dismiss();renderChats()};remove.onclick=async()=>{if(!confirm("Удалить переписку полностью? Все сообщения будут удалены у вас и собеседника. Это действие нельзя отменить."))return;remove.disabled=true;remove.textContent="Удаляем…";try{await SB.deleteChat(chat.id);const uid=state.user.uid;localStorage.removeItem("kerri-cache-"+chatCacheKey("messages",chat.id));localStorage.removeItem("kerri-cache-"+chatCacheKey("unread",chat.id));localStorage.removeItem("kerri-cache-"+chatCacheKey("chats","all"));localStorage.removeItem("kerri-cache-chat-summaries:"+uid);localStorage.removeItem("kerriplay-seen-"+chat.id);const next=chatListPrefs();next.hidden=next.hidden.filter(id=>id!==chat.id);next.pinned=next.pinned.filter(id=>id!==chat.id);saveChatListPrefs(next);dismiss();renderChats();toast("Переписка и все сообщения удалены")}catch(e){console.error("Chat deletion failed:",e);toast("Не удалось удалить переписку: "+authError(e))}finally{remove.disabled=false;remove.textContent="Удалить чат"}}}
async function warmFriendsCache(uid){
 if(!state.user||state.user.uid!==uid)return;
 try{
  const friends=await SB.listFriends();
  if(state.user?.uid!==uid)return;
  cacheWrite(chatCacheKey("friends","all"),friends);
  const profiles=cacheRead(chatCacheKey("profiles","all"))||{};
  friends.forEach(profile=>{profiles[profile.uid]=profile});
  cacheWrite(chatCacheKey("profiles","all"),profiles);
  preloadAvatarImages(friends);
 }catch(e){console.warn("Friends avatar warmup:",e)}
}
async function warmChatListCache(uid){
 if(!state.user||state.user.uid!==uid)return;const key="chats:"+uid+":all",profilesKey="profiles:"+uid+":all";
 try{
  const chats=await SB.listMyChats();if(state.user?.uid!==uid)return;cacheWrite(key,chats);
  const profiles=cacheRead(profilesKey)||{},ids=[...new Set(chats.map(c=>c.user_a===uid?c.user_b:c.user_a))];
   preloadAvatarImages(profiles);
  const [fresh,summaries]=await Promise.all([SB.readProfiles(ids).catch(()=>[]),SB.listMyChatSummaries().catch(()=>[])]);
  if(state.user?.uid!==uid)return;
  fresh.forEach(profile=>{profiles[profile.uid]=profile});cacheWrite(profilesKey,profiles);preloadAvatarImages(fresh);
  cacheWrite("chat-summaries:"+uid,Object.fromEntries(summaries.map(row=>[row.chat_id,row])));
  const history=await Promise.all(chats.map(chat=>SB.listMessages(chat.id,15).catch(()=>null)));
  if(state.user?.uid!==uid)return;
  chats.forEach((chat,i)=>{if(history[i])cacheWrite("messages:"+uid+":"+chat.id,history[i])});
 }catch(e){console.warn("Chat cache warmup:",e)}
}
function renderChats(){$("chatsBody").classList.remove("soc-chat-layout");const exit=$("messagesExit");if(exit)exit.hidden=!!state.chat;if(!state.user){$("chatsBody").innerHTML='<div class="soc-empty">Войдите или зарегистрируйтесь, чтобы пользоваться чатами.</div><button class="soc-btn primary" id="chatLogin">Аккаунт</button>';$("chatLogin").onclick=()=>{close("chatsModal");open("accountModal");renderAccount()};return}if(state.chat)return renderChat();$("chatsBody").innerHTML='<div class="soc-row"><div class="soc-main"><div class="soc-name">Ваши переписки</div><div class="soc-meta">Чаты с друзьями</div></div></div><div id="chatList" class="soc-list"></div>';animateChatView();const list=$("chatList"),key=chatCacheKey("chats","all"),profilesKey=chatCacheKey("profiles","all"),summaryKey="chat-summaries:"+state.user.uid,cachedProfiles=cacheRead(profilesKey)||{},cachedSummaries=cacheRead(summaryKey)||{};preloadAvatarImages(cachedProfiles);const draw=(chats,profiles,summaries=cachedSummaries)=>{if(!list?.isConnected)return;const prefs=chatListPrefs();chats=[...chats].filter(chat=>!prefs.hidden.includes(chat.id)).sort((a,b)=>Number(prefs.pinned.includes(b.id))-Number(prefs.pinned.includes(a.id)));list.innerHTML="";if(!chats.length){list.innerHTML='<div class="soc-empty">Чатов пока нет. Добавьте друга в аккаунте.</div>';return}for(let i=0;i<chats.length;i++){const chat=chats[i],peerUid=chat.user_a===state.user.uid?chat.user_b:chat.user_a,p=profiles[peerUid]||{uid:peerUid,displayName:"Чат"};const row=document.createElement("div");row.className="soc-row"+(prefs.pinned.includes(chat.id)?" soc-chat-pinned":"");row.dataset.chatId=chat.id;row.dataset.peerUid=peerUid;row.innerHTML='<div class="soc-avatar">'+(p.avatarUrl?'<span class="soc-avatar-letter">'+safe((p.displayName||"U").slice(0,1).toUpperCase())+'</span><img class="soc-avatar-photo" src="'+safe(p.avatarUrl)+'" alt="" loading="eager" decoding="async" fetchpriority="high" referrerpolicy="no-referrer" onload="this.classList.add(\'is-loaded\')" onerror="this.remove()">':'<span class="soc-avatar-letter">'+safe((p.displayName||"U").slice(0,1).toUpperCase())+'</span>')+''+avatarFrameMarkup(p.avatarFrame)+'</div><div class="soc-main"><div class="soc-name">'+safe(p.displayName||"")+'</div><div class="soc-meta chat-last-message"></div></div><span class="soc-unread-badge" hidden></span>';let pressTimer=null,pressX=0,pressY=0,longPressed=false;row.onpointerdown=e=>{pressX=e.clientX;pressY=e.clientY;longPressed=false;kpRow=row;row.classList.add("kp-hold");clearTimeout(pressTimer);pressTimer=setTimeout(()=>{longPressed=true;openChatActions(chat,p)},650)};row.onpointermove=e=>{if(Math.abs(e.clientX-pressX)>12||Math.abs(e.clientY-pressY)>12){clearTimeout(pressTimer);row.classList.remove("kp-hold")}};["pointerup","pointerleave","pointercancel"].forEach(type=>row.addEventListener(type,()=>{clearTimeout(pressTimer);row.classList.remove("kp-hold")}));row.oncontextmenu=e=>{e.preventDefault();kpRow=row;clearTimeout(pressTimer);longPressed=true;openChatActions(chat,p)};row.onclick=()=>{if(longPressed){longPressed=false;return}kpUnread.set(chat.id,0);kpApplyUnread();openChat(p,chat)};row.dataset.peer=peerUid;row.dataset.chat=chat.id;row.classList.toggle("kp-online",!!state.onlineUsers?.has(peerUid));list.append(row);getChatPreview(chat,peerUid,summaries[chat.id]||null).then(preview=>{const target=row.querySelector(".chat-last-message");if(target&&row.isConnected)target.textContent=preview});kpApplyUnread();window.__kpRefreshUnread?.()}};const cachedChats=cacheRead(key);if(cachedChats)draw(cachedChats,cachedProfiles,cachedSummaries);else list.innerHTML='<div class="soc-empty soc-chat-loading">Загружаем переписки…</div>';const refresh=async()=>{try{const chats=await SB.listMyChats();cacheWrite(key,chats);const ids=chats.map(c=>c.user_a===state.user.uid?c.user_b:c.user_a),missing=ids;const [summaryRows,fresh]=await Promise.all([SB.listMyChatSummaries().catch(summaryError=>{console.warn("Chat summaries unavailable; using message fallback:",summaryError);return []}),SB.readProfiles(missing).catch(profileError=>{console.warn("Chat profiles unavailable:",profileError);return []})]);const summaryMap=Object.fromEntries((summaryRows||[]).map(row=>[row.chat_id,row]));cacheWrite(summaryKey,summaryMap);if(document.visibilityState==="visible")SB.markMessagesDeliveredForChats(chats.map(chat=>chat.id)).catch(e=>console.warn("Chat delivery sync:",e));fresh.forEach(profile=>{cachedProfiles[profile.uid]=profile});cacheWrite(profilesKey,cachedProfiles);preloadAvatarImages(fresh);
const sameChats=Array.isArray(cachedChats)&&cachedChats.length===chats.length&&cachedChats.every(oldChat=>chats.some(newChat=>newChat.id===oldChat.id));
if(sameChats){
 for(const row of list.querySelectorAll(".soc-row[data-chat-id]")){
  const chat=chats.find(item=>item.id===row.dataset.chatId),profile=cachedProfiles[row.dataset.peerUid];
  if(!chat||!profile)continue;
  const avatar=row.querySelector(".soc-avatar"),currentAvatar=avatar?.querySelector(".soc-avatar-photo"),currentSrc=currentAvatar?.getAttribute("src");
  if(avatar&&profile.avatarUrl&&currentSrc!==profile.avatarUrl)avatar.innerHTML='<span class="soc-avatar-letter">'+safe((profile.displayName||"U").slice(0,1).toUpperCase())+'</span><img class="soc-avatar-photo" src="'+safe(profile.avatarUrl)+'" alt="" loading="lazy" decoding="async" fetchpriority="auto" referrerpolicy="no-referrer" onload="this.classList.add(\'is-loaded\')" onerror="this.remove()">';
  else if(avatar&&!profile.avatarUrl&&currentAvatar)avatar.innerHTML='<span class="soc-avatar-letter">'+safe((profile.displayName||"U").slice(0,1).toUpperCase())+'</span>';
  const name=row.querySelector(".soc-name");if(name)name.textContent=profile.displayName||"";
  row.onclick=()=>{cacheWrite(chatCacheKey("unread",chat.id),0);openChat(profile,chat)};
  getChatPreview(chat,profile.uid,summaryMap[chat.id]||null).then(preview=>{const target=row.querySelector(".chat-last-message");if(target&&row.isConnected)target.textContent=preview});
 }
}else draw(chats,cachedProfiles,summaryMap)}catch(e){console.error("Chat list refresh failed:",e);if(!Array.isArray(cachedChats)||cachedChats.length===0)list.innerHTML='<div class="soc-empty">Не удалось загрузить список чатов. Проверьте соединение и откройте раздел ещё раз.</div>'}};if(state.unsubChats)state.unsubChats();refresh();state.unsubChats=SB.subscribeToTable("chats",null,refresh)}function renderChat(){$('chatsBody').classList.add('soc-chat-layout');const exit=$('messagesExit');if(exit)exit.hidden=true;const f=state.chat.friend;$("chatsBody").innerHTML='<div class="soc-row"><button class="soc-small" id="backChats">‹</button><div class="soc-avatar" id="chatPeerAvatar">'+(f.avatarUrl?'<span class="soc-avatar-letter">'+safe((f.displayName||"U").slice(0,1).toUpperCase())+'</span><img class="soc-avatar-photo" src="'+safe(f.avatarUrl)+'" alt="Аватар" loading="eager" decoding="async" fetchpriority="high" referrerpolicy="no-referrer" onload="this.classList.add(\'is-loaded\')" onerror="this.remove()">':'<span class="soc-avatar-letter">'+safe((f.displayName||"U").slice(0,1).toUpperCase())+'</span>')+avatarFrameMarkup(f.avatarFrame)+'</div><div class="soc-main"><div class="soc-name" id="chatPeerName">'+safe(f.displayName||"")+profileBadge(f)+'</div><div class="soc-meta" id="chatPeerUsername">@'+safe(f.username||"")+'</div><div class="soc-meta soc-presence" aria-live="polite">Проверяем статус…</div></div></div><div id="messages" class="soc-messages"></div><div class="soc-composer"><div id="replyPreview" class="soc-reply-preview soc-hidden"><div class="soc-reply-accent"></div><div class="soc-reply-copy"><div class="soc-reply-author">Ответ на сообщение</div><div class="soc-reply-text"></div></div><button type="button" class="soc-reply-close" id="replyCancel" aria-label="Отменить ответ">×</button></div><button class="soc-icon" id="attach" aria-label="Фото или видео">＋</button><textarea class="soc-input" id="messageText" rows="1" placeholder="Сообщение…"></textarea><button class="soc-icon soc-send" id="send" aria-label="Отправить">➤</button></div>';animateChatView();$("replyCancel").onclick=clearReplyPreview;updateFriendPresence();syncChatViewport();$("backChats").onclick=kpBack(()=>{const chatId=state.chat?.id;state.chat=null;state.aes=null;state.replyTo=null;$("chatsBody").classList.remove("soc-chat-layout");state.objectUrls.forEach(URL.revokeObjectURL);state.objectUrls=[];if(state.unsubMessages){state.unsubMessages();state.unsubMessages=null}if(state.messageRefreshTimer){clearTimeout(state.messageRefreshTimer);state.messageRefreshTimer=null}if(state.readReceiptTimer){clearInterval(state.readReceiptTimer);state.readReceiptTimer=null}renderChats();if(chatId)SB.markChatMessagesRead(chatId).catch(e=>console.warn("Read receipt after chat exit:",e))});$("attach").onclick=()=>$("mediaPicker").click();$("send").onclick=sendText;$("messageText").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendText()}};if(state.aes)listenMessages();else{$("messages").innerHTML='<div class="soc-empty soc-chat-loading">Открываем переписку…</div>'}}
function listenMessages(){if(state.unsubMessages)state.unsubMessages();if(state.messageRefreshTimer)clearTimeout(state.messageRefreshTimer);if(state.readReceiptTimer)clearInterval(state.readReceiptTimer);state.renderedMessageIds=new Set();const chatId=state.chat.id,key=chatCacheKey("messages",chatId),cached=cacheRead(key);if(cached)renderMessages(cached);else{const list=$("messages");if(list)list.innerHTML='<div class="soc-empty soc-chat-loading">Загружаем сообщения…</div>'}let receiptErrorShown=false;let receiptRefreshBusy=false;const refresh=async()=>{if(receiptRefreshBusy||document.visibilityState!=="visible"||state.chat?.id!==chatId)return;receiptRefreshBusy=true;try{const rows=await SB.listMessages(chatId,100);if(state.chat?.id!==chatId)return;const marked=await SB.markChatMessagesRead(chatId);if(state.chat?.id!==chatId)return;let merged=rows;if(marked?.length){const byId=new Map(marked.map(m=>[m.id,m]));merged=rows.map(m=>byId.has(m.id)?{...m,...byId.get(m.id)}:m)}cacheWrite(key,merged);await renderMessages(merged);receiptErrorShown=false}catch(e){console.warn("Chat receipt sync:",e);if(!receiptErrorShown){receiptErrorShown=true;toast("Не удалось подтвердить прочтение: "+authError(e))}}finally{receiptRefreshBusy=false}};refresh();state.unsubMessages=SB.subscribeToTable("messages","chat_id=eq."+chatId,p=>{if(p.eventType==="INSERT"&&p.new){const rows=cacheRead(key)||[];if(!rows.some(x=>x.id===p.new.id))cacheWrite(key,[...rows,p.new].slice(-100));if(p.new.sender_uid!==state.user?.uid){SB.markChatMessagesRead(chatId).then(marked=>{const current=cacheRead(key)||[];if(marked?.length){const byId=new Map(marked.map(m=>[m.id,m]));cacheWrite(key,current.map(m=>byId.has(m.id)?{...m,...byId.get(m.id)}:m))}return renderMessages(cacheRead(key)||current)}).catch(e=>{console.warn("Incoming read receipt:",e);toast("Не удалось отметить входящее сообщение прочитанным: "+authError(e))});appendIncomingMessage(p.new)}return}if(state.messageRefreshTimer)clearTimeout(state.messageRefreshTimer);state.messageRefreshTimer=setTimeout(refresh,220)})}function updateMessageEditedLabel(bubble,m){const stamp=bubble?.querySelector(".soc-message-time");if(!stamp)return;let label=stamp.querySelector(".soc-edited-label");if(m?.edited_at){if(!label){label=document.createElement("span");label.className="soc-edited-label";label.textContent="Изменено";stamp.prepend(label)}}else label?.remove()}
function updateMessageStatus(bubble,m){if(!bubble||m?.sender_uid!==state.user?.uid)return;const stamp=bubble.querySelector('.soc-message-time');if(!stamp)return;let status=stamp.querySelector('.soc-message-status');if(!status){status=document.createElement('span');status.className='soc-message-status';stamp.append(status)}const read=!!m.read_at;status.hidden=false;status.classList.toggle('read',read);const minecraft=document.body.classList.contains('minecraft');status.innerHTML=minecraft?(read?'<svg viewBox="0 0 22 14" aria-hidden="true"><path d="M1 7h3v3h3v-3h3v-3h3v-3h3v3h-3v3h-3v3H9v3H6v-3H3v-3H1z"/><path d="M9 7h3v3h3v-3h3v-3h3v-3h1v3h-3v3h-3v3h-3v3h-3v-3H9z"/></svg>':'<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 7h3v3h3V7h3V4h3V1h1v4h-3v3h-3v3H5V8H2V7z"/></svg>'):(read?'<svg viewBox="0 0 22 14" aria-hidden="true"><path d="M2 7l4 4 9-9"/><path d="M9 7l4 4 7-8"/></svg>':'<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7l4 4 7-9"/></svg>');status.title=read?'Прочитано '+new Date(m.read_at).toLocaleString():m.delivered_at?'Доставлено '+new Date(m.delivered_at).toLocaleString():'Отправлено'}
async function buildMessageBubble(m,aes=state.aes,userId=state.user?.uid,chatId=state.chat?.id){if(!userId||!aes||(m.deleted_for||[]).includes(userId))return null;const mine=m.sender_uid===userId,b=document.createElement("div");b.className="soc-bubble"+(mine?" mine":"");b.dataset.id=m.id;b.dataset.rev=messageRev(m);if(m.deleted){b.textContent="Сообщение удалено"}else{try{const raw=await decrypt(aes,m.payload),data=JSON.parse(dec.decode(raw));if(data.replyTo){const quote=document.createElement("div");quote.className="soc-meta";quote.textContent="Ответ: "+data.replyTo;b.append(quote)}if(data.type==="text"){const t=document.createElement("div");t.textContent=data.text;b.append(t)}else if(data.type==="media"){const placeholder=document.createElement("div");placeholder.className="soc-media-placeholder";placeholder.textContent=String(data.mime||"").startsWith("video/")?"Видео":"Фото";b.append(placeholder);const loadMedia=async()=>{try{const blob=await SB.downloadEncryptedChatMedia(data.path),cipher=b64(await blob.arrayBuffer()),bytes=await decrypt(aes,{iv:data.iv,cipher}),url=URL.createObjectURL(new Blob([bytes],{type:data.mime}));if(state.chat?.id!==chatId){URL.revokeObjectURL(url);return}state.objectUrls.push(url);let media;if(data.mime.startsWith("video/")){media=document.createElement("video");media.controls=true;media.preload="metadata";media.src=url}else{media=document.createElement("img");media.loading="lazy";media.decoding="async";media.src=url}placeholder.replaceWith(media)}catch(e){placeholder.textContent="Не удалось загрузить медиа"}};if("IntersectionObserver" in window){const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();loadMedia()}},{root:$("messages"),rootMargin:"180px"});observer.observe(b)}else loadMedia()}}catch(e){b.textContent="Не удалось расшифровать"}}const stamp=document.createElement("div");stamp.className="soc-message-time";stamp.textContent=formatMessageTime(m.created_at);stamp.title=m.created_at?new Date(m.created_at).toLocaleString():"";b.append(stamp);updateMessageEditedLabel(b,m);if(mine)updateMessageStatus(b,m);b.oncontextmenu=e=>{e.preventDefault();messageMenu(m.id,m,mine)};renderHeartReaction(b,m.reactions||{});let sx=0,sy=0,lastTap=0,swiped=false;b.onpointerdown=e=>{sx=e.clientX;sy=e.clientY;swiped=false;const now=Date.now();if(now-lastTap<330){clearTimeout(state.press);lastTap=0;toggleHeart(m,b);return}lastTap=now;b.classList.add("soc-pressing");clearTimeout(state.press);state.press=setTimeout(()=>{state.press=null;messageMenu(m.id,m,mine)},520)};b.onpointermove=e=>{const dx=e.clientX-sx,dy=e.clientY-sy;if(!mine&&!swiped&&dx< -58&&Math.abs(dx)>Math.abs(dy)*1.25){swiped=true;clearTimeout(state.press);b.classList.remove("soc-pressing");b.classList.add("soc-swipe-reply");setReplyForMessage(m).finally(()=>setTimeout(()=>b.classList.remove("soc-swipe-reply"),520))}else if(Math.abs(dx)>12||Math.abs(dy)>12)clearTimeout(state.press)};["pointerup","pointerleave","pointercancel"].forEach(ev=>b.addEventListener(ev,()=>{clearTimeout(state.press);b.classList.remove("soc-pressing")}));return b}
async function appendIncomingMessage(m){
 const chatId=state.chat?.id,userId=state.user?.uid;if(!chatId||!userId||!$("messages")||m.chat_id!==chatId)return;
 const key="messages:"+userId+":"+chatId,rows=cacheRead(key)||[];if(!rows.some(row=>row.id===m.id))rows.push(m);
 cacheWrite(key,rows.slice(-200));await renderMessages(rows.slice(-200));
}
async function renderMessages(rows){
 const list=$("messages"),chatId=state.chat?.id,userId=state.user?.uid;if(!list||!chatId||!userId)return;
 const seq=++state.messageRenderSeq,wasAtBottom=list.scrollHeight-list.scrollTop-list.clientHeight<90,firstRender=list.dataset.initialized!=="1";
 const visible=rows.filter(m=>!m.deleted&&!(m.deleted_for||[]).includes(userId)),wanted=new Set(visible.map(m=>m.id));
 const existing=new Map(Array.from(list.querySelectorAll(".soc-bubble[data-id]")).map(node=>[node.dataset.id,node]));
 for(const [id,node] of existing){if(!wanted.has(id)&&!node.classList.contains("soc-pending"))node.remove()}
 const renderAes=state.aes,renderChatId=chatId,renderUserId=userId;const missing=visible.filter(m=>!existing.has(m.id)||(existing.get(m.id).dataset.rev||"|0")!==messageRev(m)),built=await Promise.all(missing.map(m=>buildMessageBubble(m,renderAes,renderUserId,renderChatId)));
 if(seq!==state.messageRenderSeq||!list.isConnected||$("messages")!==list||state.chat?.id!==chatId||state.user?.uid!==userId)return;
 const liveExisting=new Map(Array.from(list.querySelectorAll(".soc-bubble[data-id]")).map(node=>[node.dataset.id,node]));
 const byId=new Map(missing.map((m,i)=>[m.id,built[i]])),fragment=document.createDocumentFragment();
 for(const m of visible){const bubble=byId.get(m.id)||existing.get(m.id)||liveExisting.get(m.id);if(!bubble)continue;
 if(existing.has(m.id)||liveExisting.has(m.id)){updateMessageEditedLabel(bubble,m);updateMessageStatus(bubble,m);renderHeartReaction(bubble,m.reactions||{})}
 else if(!firstRender)bubble.classList.add("soc-new-message");fragment.append(bubble)}
 const pending=Array.from(list.querySelectorAll(".soc-pending"));list.replaceChildren(fragment,...pending);
 if(visible.length)list.querySelector(".soc-empty")?.remove();else if(!list.querySelector(".soc-bubble")){const p=document.createElement("div");p.className="soc-empty";p.textContent="Начните переписку.";list.append(p)}
 state.renderedMessageIds=new Set(visible.map(m=>m.id));list.dataset.initialized="1";if(firstRender||wasAtBottom)list.scrollTop=list.scrollHeight;
}
async function sendText(){
 const input=$("messageText"),chatId=state.chat?.id,aes=state.aes,userId=state.user?.uid,text=input?.value.trim();
 if(!chatId||!aes||!userId||!text)return;const replyState=state.replyTo,reply=replyState?.text||"",localId="pending-"+crypto.randomUUID(),list=$("messages"),send=$("send");
 const bubble=document.createElement("div");bubble.className="soc-bubble mine soc-pending soc-new-message";bubble.dataset.id=localId;
 if(reply){const quote=document.createElement("div");quote.className="soc-meta";quote.textContent="Ответ: "+reply;bubble.append(quote)}
 const content=document.createElement("div");content.textContent=text;bubble.append(content);
 const stamp=document.createElement("div");stamp.className="soc-message-time";stamp.textContent=formatMessageTime(new Date().toISOString());bubble.append(stamp);
 updateMessageStatus(bubble,{sender_uid:userId});list?.querySelector(".soc-empty")?.remove();list?.append(bubble);if(list)list.scrollTop=list.scrollHeight;
 input.value="";clearReplyPreview();if(send)send.disabled=true;
 try{const payload=await encrypt(aes,enc.encode(JSON.stringify({type:"text",text,replyTo:reply}))),saved=await SB.sendChatMessage(chatId,payload);
 bubble.dataset.id=saved.id;bubble.classList.remove("soc-pending");bubble.classList.add("soc-message-sent");updateMessageStatus(bubble,saved);
 const ck="messages:"+userId+":"+chatId,cr=cacheRead(ck)||[];cacheWrite(ck,[...cr.filter(x=>x.id!==saved.id),saved].slice(-200));if(state.chat?.id===chatId)state.renderedMessageIds.add(saved.id);
 }catch(e){bubble.remove();if(state.chat?.id===chatId&&state.user?.uid===userId){input.value=text;state.replyTo=replyState;if(replyState)showReplyPreview(replyState.text,state.chat?.friend?.displayName||"собеседник")}toast(authError(e))}
 finally{if(send)send.disabled=false;if(state.chat?.id===chatId&&state.user?.uid===userId)input.focus()}
}
async function sendMedia(e){
 const f=e.target.files?.[0];e.target.value="";if(!f)return;if(f.size>20*1024*1024)return toast("Максимум 20 МБ");
 if(!f.type.startsWith("image/")&&!f.type.startsWith("video/"))return toast("Поддерживаются фото и видео.");
 const chatId=state.chat?.id,aes=state.aes,userId=state.user?.uid,reply=state.replyTo?.text||"",attach=$("attach"),list=$("messages");
 if(!chatId||!aes||!userId)return;if(attach)attach.disabled=true;
 const pending=document.createElement("div");pending.className="soc-bubble mine soc-pending soc-new-message";pending.textContent=f.type.startsWith("video/")?"Отправка видео…":"Отправка фото…";
 list?.querySelector(".soc-empty")?.remove();list?.append(pending);if(list)list.scrollTop=list.scrollHeight;
 try{const id=crypto.randomUUID(),packet=await encrypt(aes,await f.arrayBuffer()),path=await SB.uploadEncryptedChatMedia(chatId,id,unb64(packet.cipher));
 const payload=await encrypt(aes,enc.encode(JSON.stringify({type:"media",mime:f.type,iv:packet.iv,path,replyTo:reply}))),saved=await SB.sendChatMessage(chatId,payload,id);
 const ck="messages:"+userId+":"+chatId,cr=cacheRead(ck)||[];cacheWrite(ck,[...cr.filter(x=>x.id!==saved.id),saved].slice(-200));pending.remove();
 if(state.chat?.id===chatId&&state.user?.uid===userId)await renderMessages(cacheRead(ck)||[saved]);if(state.chat?.id===chatId)clearReplyPreview();
 }catch(err){pending.remove();console.error("KerriPlay media upload:",err);toast("Не удалось отправить вложение: "+authError(err))}
 finally{if(attach)attach.disabled=false}
}
async function messageMenu(id,m,mine){if($("messageContext")?.classList.contains("open"))return;const source=document.querySelector(".soc-bubble[data-id='"+id+"']");const preview=$("contextPreview");if(preview){preview.innerHTML="";if(source){const clone=source.cloneNode(true);clone.id="focusedMessage";clone.classList.remove("soc-pressing","soc-pending");clone.style.cssText="pointer-events:none;align-self:center;";preview.append(clone)}}let data=null;try{if(m.payload)data=JSON.parse(dec.decode(await decrypt(state.aes,m.payload)))}catch(e){console.warn("KerriPlay message menu decode:",e)}const image=source?.querySelector("img");const card=$("contextCard");card.innerHTML=(mine&&m.read_at?'<div class="soc-read-meta">Прочитано собеседником: '+safe(new Date(m.read_at).toLocaleString())+'</div>':mine&&m.delivered_at?'<div class="soc-read-meta">Доставлено: '+safe(new Date(m.delivered_at).toLocaleString())+'</div>':'')+'<button id="replyOption">Ответить</button>'+(data?.type==="text"?'<button id="copyOption">Скопировать</button>':'')+(data?.type==="media"&&String(data.mime||"").startsWith("image/")&&image?'<button id="savePhotoOption">Сохранить фото</button>':'')+(mine?'<button id="editOption">Изменить</button><button id="deleteAllOption">Удалить у всех</button>':'<button id="deleteMeOption">Удалить у себя</button>');open("messageContext");kpMsgOpen(source);$("replyOption").onclick=async()=>{close("messageContext");try{const value=data||JSON.parse(dec.decode(await decrypt(state.aes,m.payload)));state.replyTo={id,text:value.text||"Вложение"};showReplyPreview(state.replyTo.text,mine?"вы":(state.chat?.friend?.displayName||"собеседник"));$("messageText").focus()}catch(e){toast("Не удалось открыть сообщение")}};if($("copyOption"))$("copyOption").onclick=async()=>{close("messageContext");const value=String(data?.text||"");try{await navigator.clipboard.writeText(value);toast("Текст скопирован")}catch(e){const area=document.createElement("textarea");area.value=value;area.style.position="fixed";area.style.opacity="0";document.body.append(area);area.select();const ok=document.execCommand("copy");area.remove();toast(ok?"Текст скопирован":"Не удалось скопировать текст")}};if($("savePhotoOption"))$("savePhotoOption").onclick=async()=>{close("messageContext");try{const response=await fetch(image.src);const blob=await response.blob();const ext=(blob.type.split("/")[1]||"jpg").replace("jpeg","jpg");const file=new File([blob],"kerriplay-photo."+ext,{type:blob.type||"image/jpeg"});if(navigator.share&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:"Фото"})}else{const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1800);toast("Фото подготовлено для сохранения")}}catch(e){if(e?.name!=="AbortError")toast("Не удалось сохранить фото")}};if(mine){$("editOption").onclick=async()=>{close("messageContext");try{const d=data||JSON.parse(dec.decode(await decrypt(state.aes,m.payload)));if(d.type!=="text")return toast("Можно изменить только текст");const next=prompt("Изменить сообщение",d.text);if(next===null||!next.trim())return;const payload=await encrypt(state.aes,enc.encode(JSON.stringify({type:"text",text:next.trim()})));const saved=await SB.updateChatMessage(id,{payload,edited_at:new Date().toISOString()});applyEditedMessage(saved)}catch(e){toast(authError(e))}};$("deleteAllOption").onclick=async()=>{close("messageContext");if(confirm("Удалить сообщение у всех?"))try{await removeMessageForAll(id)}catch(e){toast(authError(e))}}}else{$("deleteMeOption").onclick=async()=>{close("messageContext");try{const ids=[...(m.deleted_for||[]),state.user.uid];await SB.updateChatMessage(id,{deleted_for:[...new Set(ids)]})}catch(e){toast(authError(e))}}}}async function openInviteFriends(){if(!state.user){toast("Сначала войдите в аккаунт");open("accountModal");renderAccount();return}open("inviteModal");const body=$("inviteBody");body.innerHTML="";try{const friends=await SB.listFriends();body.innerHTML="";if(!friends.length){body.innerHTML='<div class="soc-empty">Сначала добавьте друзей.</div>';return}const code=$("waitingCode")?.textContent?.trim()||"";for(const p of friends){const row=document.createElement("div");row.className="soc-row";row.innerHTML='<div class="soc-main"><div class="soc-name">'+safe(p.displayName||"")+'</div><div class="soc-meta">@'+safe(p.username||"")+'</div></div><button class="soc-small">Пригласить</button>';row.querySelector("button").onclick=async()=>{const btn=row.querySelector("button");btn.disabled=true;btn.textContent="Отправляем…";try{if(!code)throw new Error("Не найден код ожидающей комнаты.");await SB.sendGameInvite(p.uid,code);btn.textContent="Отправлено";toast("Приглашение отправлено");setTimeout(()=>close("inviteModal"),450)}catch(e){btn.disabled=false;btn.textContent="Пригласить";toast(authError(e))}};body.append(row)}}catch(e){toast(authError(e))}}
function listenInvites(){if(state.unsubInvites)state.unsubInvites();const seen=new Set();const handle=v=>{if(!v?.id||v.target_uid!==state.user?.uid||seen.has(v.id))return;seen.add(v.id);$("inviteBody").innerHTML='<div class="soc-empty">Приглашение в игру.<br>Код: <strong>'+safe(v.room_code)+'</strong></div><button class="soc-btn primary" id="acceptInvite">Присоединиться</button><button class="soc-btn ghost" id="laterInvite">Позже</button>';open("inviteModal");$("acceptInvite").onclick=async()=>{close("inviteModal");$("showJoinBtn")?.click();setTimeout(()=>{$("roomInput").value=v.room_code;$("joinBtn").click()},300);try{await SB.deleteGameInvite(v.id)}catch(e){toast(authError(e))}};$("laterInvite").onclick=()=>close("inviteModal")};SB.listGameInvites().then(rows=>rows.forEach(handle)).catch(e=>toast(authError(e)));state.unsubInvites=SB.subscribeToTable("game_invites",null,p=>{if(p.eventType==="INSERT")handle(p.new)})}

function listenIncomingMessages(){
 if(state.unsubIncomingMessages)state.unsubIncomingMessages();
 if(!state.user)return;
 const uid=state.user.uid;
 const processing=new Set();
 const handle=async payload=>{
  const message=payload?.new;
  if(!message?.id||!message.chat_id||message.sender_uid===uid||state.user?.uid!==uid||processing.has(message.id))return;
  processing.add(message.id);
  try{
   let chats=cacheRead(chatCacheKey("chats","all"));
   if(!Array.isArray(chats))chats=await SB.listMyChats();
   const chat=chats.find(item=>item.id===message.chat_id);
   if(!chat)return;
   const prefs=chatListPrefs();if(prefs.hidden.includes(message.chat_id)){prefs.hidden=prefs.hidden.filter(id=>id!==message.chat_id);saveChatListPrefs(prefs)}
   if(state.chat?.id===message.chat_id)return;
   await SB.markMessagesDeliveredForChats([message.chat_id]);
   const rows=await SB.listMessages(message.chat_id,100);
   cacheWrite(chatCacheKey("messages",message.chat_id),rows);
   const count=await SB.countUnreadMessages(message.chat_id);
   cacheWrite(chatCacheKey("unread",message.chat_id),count);
   const peerUid=chat.user_a===uid?chat.user_b:chat.user_a;
   let profile=(cacheRead(chatCacheKey("profiles","all"))||{})[peerUid];
   if(!profile)profile=await SB.readProfile(peerUid);
   const key=await deriveKey(peerUid,message.chat_id);
   const latest=[...rows].reverse().find(item=>!(item.deleted_for||[]).includes(uid));
   let preview="Новое сообщение";
   if(latest){
    if(latest.deleted)preview="Сообщение удалено";
    else try{const raw=await decrypt(key,latest.payload),data=JSON.parse(dec.decode(raw));preview=data.type==="text"?String(data.text||"Сообщение").replace(/\s+/g," ").trim().slice(0,90):(String(data.mime||"").startsWith("video/")?"Видео":"Фото")}catch(e){preview="Новое сообщение"}
   }
   const row=document.querySelector('.soc-row[data-chat-id="'+CSS.escape(message.chat_id)+'"]');
   if(row){
    const target=row.querySelector(".chat-last-message"),badge=row.querySelector(".soc-unread-badge");
    if(target)target.textContent=preview;
    window.__kpRefreshUnread?.();
   }
   if(document.visibilityState==="visible"&&!$("chatsModal")?.classList.contains("open"))toast("Новое сообщение от "+(profile?.displayName||"друга"));
  }catch(e){console.warn("Incoming message background sync:",e)}
  finally{processing.delete(message.id)}
 };
 state.unsubIncomingMessages=SB.subscribeToTable("messages",null,handle);
 SB.listMyChats().then(chats=>{
  if(state.user?.uid!==uid)return;
  cacheWrite(chatCacheKey("chats","all"),chats);
  return SB.markMessagesDeliveredForChats(chats.map(chat=>chat.id));
 }).catch(e=>console.warn("Initial message delivery sync:",e));
}
async function prepareSocialCrypto(){
 const user=await SB.currentUser();if(!user)throw Error("Сначала войдите в аккаунт.");
 if(state.user?.uid!==user.id){state.user={...user,uid:user.id};state.profile=await SB.readProfile(user.id);state.key=await loadKey(user.id)}
 if(!state.profile)state.profile=await SB.readProfile(user.id);
 if(!state.profile)throw Error("Профиль не найден.");
 await ensureKey();
}
export async function getGameChatKey(roomCode,peerUid){
 await prepareSocialCrypto();const cacheId=roomCode+":"+peerUid;
 if(!gameKeyCache.has(cacheId))gameKeyCache.set(cacheId,await deriveKey(peerUid,"KerriPlay game chat:"+roomCode));
 return gameKeyCache.get(cacheId);
}
export async function encryptGameMessage(roomCode,peerUid,text){
 const key=await getGameChatKey(roomCode,peerUid);
 return encrypt(key,enc.encode(JSON.stringify({text:String(text).slice(0,1000)})));
}
export async function decryptGameMessage(roomCode,peerUid,payload){
 const key=await getGameChatKey(roomCode,peerUid);
 const raw=await decrypt(key,payload);return JSON.parse(dec.decode(raw)).text||"";
}
SB.onAccountChange(async user=>{gameKeyCache.clear();stopUserPresence();state.user=user?{...user,uid:user.id}:null;[state.unsubChats,state.unsubRequests,state.unsubInvites,state.unsubMessages,state.unsubIncomingMessages].forEach(fn=>fn&&fn());state.unsubIncomingMessages=null;state.profile=null;state.key=null;state.aes=null;state.chat=null;if(!user){close("chatsModal");close("inviteModal")}state.objectUrls.forEach(URL.revokeObjectURL);state.objectUrls=[];if(user){startUserPresence(user.id);try{state.profile=await SB.readOwnProfile();preloadAvatarImages([state.profile]);if(!state.key)state.key=await loadKey(user.id);if(state.profile){listenRequests();SB.listIncomingFriendRequests().then(rows=>rows.forEach(showFriendRequest)).catch(e=>console.warn("Friend requests:",e));listenInvites();listenIncomingMessages();warmFriendsCache(user.id).catch(e=>console.warn("Friends cache warmup:",e));warmChatListCache(user.id).catch(e=>console.warn("Chat cache warmup:",e));warmProfileStatsCache(user.id).catch(e=>console.warn("Stats cache warmup:",e))}}catch(e){console.error(e);toast(authError(e))}}setAccountLabel();if($("accountModal")?.classList.contains("open"))renderAccount()});
function syncChatViewport(){const modal=$("chatsModal");if(!modal)return;const vv=window.visualViewport,focused=$("messageText")===document.activeElement,keyboardOpen=!!(focused&&vv&&vv.height<Math.max(window.innerHeight,kpBaseHeight())-110),height=keyboardOpen?vv.height:0,top=keyboardOpen?Math.max(0,vv.offsetTop):0;height?modal.style.setProperty("--kerri-chat-height",Math.round(height)+"px"):modal.style.removeProperty("--kerri-chat-height");modal.style.setProperty("--kerri-chat-top",Math.round(top)+"px");modal.classList.toggle("keyboard-open",keyboardOpen)}
function installChatViewportSync(){const schedule=()=>{syncChatViewport();[100,260,520,900,1400].forEach(delay=>setTimeout(syncChatViewport,delay))};document.addEventListener("focusin",event=>{if(event.target?.id==="messageText")schedule()});document.addEventListener("focusout",event=>{if(event.target?.id==="messageText")schedule()});window.visualViewport?.addEventListener("resize",syncChatViewport,{passive:true});window.visualViewport?.addEventListener("scroll",syncChatViewport,{passive:true});window.addEventListener("resize",syncChatViewport,{passive:true});window.addEventListener("orientationchange",schedule,{passive:true});window.addEventListener("pageshow",schedule);document.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule()});schedule()}
installChatViewportSync();setup();setAccountLabel();

function kpBack(go){return()=>{const body=document.getElementById('chatsBody');
if(!body?.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return go();
if(body.dataset.leaving)return;body.dataset.leaving='1';
const out=body.animate([{opacity:1,translate:'0 0',filter:'blur(0px)'},{opacity:0,translate:'90px 0',filter:'blur(14px)'}],{duration:380,easing:'cubic-bezier(.5,0,.8,.4)',fill:'forwards'});
out.onfinish=()=>{delete body.dataset.leaving;go();out.cancel()}}}

// ——— Меню по удержанию и плавные анимации ———
var kpRow=null,kpSource=null,kpTimer=0;
function kpStill(){return matchMedia('(prefers-reduced-motion: reduce)').matches}
function kpIcons(card){
  const d={replyOption:'M9 7L4 12l5 5M4 12h10a6 6 0 016 6',copyOption:'M9 9h11v11H9zM5 15H4V4h11v1',savePhotoOption:'M12 4v11m-5-5l5 5 5-5M5 20h14',editOption:'M4 20l4-1L19 8l-3-3L5 16z',del:'M5 7h14M9 7V4h6v3m-8 0l1 13h8l1-13',pin:'M9 4h6l-1 6 4 4H6l4-4zM12 14v6',cancel:'M6 6l12 12M18 6L6 18'};
  card.querySelectorAll('button').forEach((b,i)=>{
    const a=b.dataset.chatAction,k=a==='delete'||/^delete/.test(b.id)?'del':a||b.id;
    b.querySelector('svg')?.remove();
    b.insertAdjacentHTML('beforeend','<svg class="kp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(d[k]||'')+'"/></svg>');
    b.style.setProperty('--i',i);
  });
}
function kpFly(el,from,back,ms){
  if(!el?.animate||!from?.width||kpStill())return;
  const to=el.getBoundingClientRect(),start={translate:(from.left-to.left)+'px '+(from.top-to.top)+'px',scale:'.96'},end={translate:'0 0',scale:'1'};
  el.animate(back?[end,start]:[start,end],{duration:ms||(back?420:440),easing:back?'cubic-bezier(.4,0,.2,1)':ms?'cubic-bezier(.22,1,.36,1)':'cubic-bezier(.2,1.15,.3,1)',fill:back?'forwards':'none'});
}
function kpMsgOpen(source){
  kpReset($('messageContext'));
  clearTimeout(kpTimer);if(kpSource)kpSource.style.visibility='';
  kpSource=source;kpIcons($('contextCard'));navigator.vibrate?.(12);
  const clone=$('focusedMessage');if(!clone||!source)return;
  clone.classList.remove('soc-new-message','soc-message-sent');
  kpFly(clone,source.getBoundingClientRect());source.style.visibility='hidden';
}
function kpMsgClose(){
  const source=kpSource;kpExit($('messageContext'),$('focusedMessage'),()=>source);
  clearTimeout(kpTimer);kpTimer=setTimeout(()=>{if(source)source.style.visibility='';kpSource=null;const p=$('contextPreview');if(p)p.innerHTML=''},560);
}
function kpChatOpen(overlay){
  const card=overlay.querySelector('.soc-chat-actions-card'),row=kpRow;
  kpReset(overlay);overlay.querySelector('.kp-lift')?.remove();kpIcons(card);navigator.vibrate?.(12);
  row?.classList.remove('kp-hold');
  card.classList.toggle('kp-has-lift',!!row?.isConnected);
  if(!row?.isConnected)return;
  const lift=row.cloneNode(true);lift.classList.add('kp-lift');lift.removeAttribute('id');
  lift.style.width=row.offsetWidth+'px';overlay.insertBefore(lift,card);kpFly(lift,row.getBoundingClientRect(),false,650);row.style.visibility='hidden';
  const id=row.dataset.chatId;
  overlay._source=()=>document.querySelector('#chatList .soc-row[data-chat-id="'+id+'"]');
}
function kpReset(o){
  if(!o)return;clearTimeout(o._timer);o._anims?.forEach(a=>a.cancel());o._anims=[];o.classList.remove('kp-exit');
  const src=o._source?.();if(src)src.style.visibility='';o._source=null;
}
// Уход меню: фон растворяется, карточка уезжает вниз, сообщение или чат летит на своё место
function kpExit(o,lifted,getSource){
  if(!o?.animate||kpStill()){const s=getSource?.();if(s)s.style.visibility='';return}
  const cs=getComputedStyle(o),bg=cs.backgroundColor,bf=cs.backdropFilter||'blur(14px)';
  o.classList.add('kp-exit');
  const opt={duration:520,easing:'cubic-bezier(.45,0,.15,1)',fill:'forwards'},src=getSource?.();
  const a=[o.animate([{visibility:'visible',opacity:1,backgroundColor:bg,backdropFilter:bf},{visibility:'visible',opacity:1,backgroundColor:'transparent',backdropFilter:'blur(0px)'}],opt)];
  o.querySelectorAll('.soc-context-card,.soc-chat-actions-card').forEach(c=>a.push(c.animate([{opacity:1,translate:'0 0',scale:'1',filter:'blur(0px)'},{opacity:0,translate:'0 90px',scale:'.9',filter:'blur(16px)'}],{...opt,duration:420})));
  if(lifted){
    const from=lifted.getBoundingClientRect(),to=src?.getBoundingClientRect();
    if(to?.width){src.style.visibility='hidden';
      if(lifted.classList.contains('kp-lift')){const x=getComputedStyle(lifted),y=getComputedStyle(src),look=(c,sh)=>({boxShadow:sh,backgroundColor:x.backgroundColor,borderColor:c.borderTopColor});a.push(lifted.animate([look(x,x.boxShadow),look(y,'0 0 0 0 rgba(0,0,0,0)')],opt))}a.push(lifted.animate([{translate:'0 0'},{translate:(to.left+to.width/2-from.left-from.width/2)+'px '+(to.top+to.height/2-from.top-from.height/2)+'px'}],opt))}
    else a.push(lifted.animate([{opacity:1,scale:'1',filter:'blur(0px)'},{opacity:0,scale:'.8',filter:'blur(14px)'}],opt));
  }
  o._anims=a;
  o._timer=setTimeout(()=>{if(src)src.style.visibility='';lifted?.classList.contains('kp-lift')&&lifted.remove();a.forEach(x=>x.cancel());o.classList.remove('kp-exit')},540);
}
// Убираем классы после анимации, чтобы перерисовка списка не проигрывала её повторно
document.addEventListener('animationend',e=>{if(e.target.matches?.('.soc-bubble'))e.target.classList.remove('soc-new-message','soc-message-sent')});
document.head.insertAdjacentHTML('beforeend',`<style>
.soc-bubble,#chatList .soc-row{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
#messages .soc-bubble{transition:transform .25s cubic-bezier(.2,1.4,.4,1),box-shadow .25s,opacity .25s}
#messages .soc-bubble.soc-pressing{transform:scale(.93);box-shadow:0 10px 30px #0005;transition:transform .45s cubic-bezier(.3,0,.3,1) .08s,box-shadow .45s .08s}
#chatList .soc-row{transition:transform .25s cubic-bezier(.2,1.4,.4,1),background .25s}
#chatList .soc-row.kp-hold{transform:scale(.95);background:#8883;transition:transform .45s cubic-bezier(.3,0,.3,1) .08s,background .45s .08s}
.soc-context,.soc-chat-actions-overlay{-webkit-backdrop-filter:blur(14px);transition:opacity .26s ease,visibility 0s .26s}
.soc-context.open,.soc-chat-actions-overlay.open{transition:opacity .26s ease}
.soc-chat-actions-overlay{flex-direction:column;justify-content:flex-end;align-items:center;gap:12px}
.soc-context .soc-context-preview,.soc-context.open .soc-context-preview{opacity:1;transform:none;transition:none}
.soc-context-card,.soc-chat-actions-card{transform-origin:50% 0;transform:translateY(28px) scale(.92);transition:transform .25s ease,opacity .25s}
.soc-context.open .soc-context-card,.soc-chat-actions-overlay.open .soc-chat-actions-card{transform:none;transition:transform .48s cubic-bezier(.2,1.25,.3,1),opacity .2s}
.soc-context-card button,.soc-chat-actions-card button{display:flex!important;align-items:center;justify-content:space-between;gap:12px;transition:transform .15s,background .15s}
.soc-context-card button:active,.soc-chat-actions-card button:active{transform:scale(.97);background:#8882}
.kp-ico{width:19px;height:19px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.soc-context.open button,.soc-chat-actions-overlay.open button{animation:kpItem .36s cubic-bezier(.22,1,.36,1) backwards;animation-delay:calc(var(--i)*35ms + 60ms)}
#chatsModal #chatList .soc-row{box-sizing:border-box;border:1px solid #ffffff12;border-radius:18px;padding:12px 14px;margin:0 0 8px;background:#ffffff0d}
#chatsModal #chatList .soc-row.kp-hold{transform:scale(.955);background:#ffffff1c;box-shadow:0 10px 28px #0004;transition:transform .7s cubic-bezier(.4,0,.2,1) .08s,background .7s ease .08s,box-shadow .7s ease .08s}
#chatsModal #chatList .soc-row{transition:transform .4s cubic-bezier(.22,1,.36,1),background .4s,box-shadow .4s}
body.sakura #chatsModal #chatList .soc-row,body.mc-pink #chatsModal #chatList .soc-row{background:#fff4f7aa;border-color:#d991a555}
.soc-chat-actions-overlay.open{transition:opacity .4s ease,background .4s ease,backdrop-filter .4s ease}
.soc-chat-actions-overlay.open .soc-chat-actions-card{transition:transform .65s cubic-bezier(.22,1,.36,1),opacity .35s}
.soc-chat-actions-overlay.open button{animation-duration:.5s;animation-delay:calc(var(--i)*55ms + 120ms)}
@keyframes kpItem{from{opacity:0;translate:0 12px}}
.kp-lift{width:min(100%,430px);box-sizing:border-box;flex:none;pointer-events:none;padding:12px 14px;border-radius:18px;background:#24252b;box-shadow:0 16px 44px #0006}
body.sakura .kp-lift,body.mc-pink .kp-lift{background:#fff4f7;color:#654452}
body.minecraft:not(.mc-pink) .kp-lift{background:#203b29}
.kp-has-lift .soc-chat-actions-title{display:none}
#messages .soc-bubble.soc-new-message{animation:kpIn .4s cubic-bezier(.2,1.1,.3,1) both}
#messages .soc-bubble.soc-message-sent{animation:kpSent .3s ease}
@keyframes kpIn{from{opacity:0;translate:0 14px;scale:.94;filter:blur(8px)}}
@keyframes kpSent{50%{scale:1.015}}
#chatsModal .soc-view-enter{animation:kpView .34s cubic-bezier(.22,1,.36,1) both}
@keyframes kpView{from{opacity:0;translate:18px 0;filter:blur(10px)}}
/* X и O неподвижны вне Minecraft */
body:not(.minecraft) .logo-symbols,body:not(.minecraft) .logo-x,body:not(.minecraft) .logo-o{animation:none!important;translate:none!important;rotate:none!important;scale:none!important}
/* чаты: без полосок, ровные карточки, фото внутри кружка */
#chatsModal #chatsBody>.soc-row:first-child{border:0!important;box-shadow:none!important}
#chatsModal #chatList{display:flex;flex-direction:column;gap:10px}
#chatsModal #chatList .soc-row{flex:0 0 auto;width:100%;margin:0!important}
#chatList .soc-row::before,#chatList .soc-row::after,#chatsModal #chatsBody>.soc-row:first-child::after{content:none!important}
.soc-row .soc-avatar{position:relative}
.soc-row .soc-avatar:not(.kf-host):not(:has(.soc-avatar-frame)){overflow:hidden!important}
.soc-row .soc-avatar.kf-host,.soc-row .soc-avatar:has(.soc-avatar-frame){overflow:visible!important}
.soc-row .soc-avatar>.soc-avatar-photo{position:absolute!important;inset:0;margin:0}
.soc-avatar>.soc-avatar-photo{position:absolute!important;inset:0;margin:0}
#avatarPreview{display:none!important}
.soc-chat-actions-overlay .kp-lift{border:1px solid #ffffff22}
#chatPeerAvatar{margin-left:8px;margin-right:4px}
/* плавный размытый вход и выход */
@media(prefers-reduced-motion:no-preference){
.soc-context,.soc-chat-actions-overlay{transition:opacity .42s ease,background-color .42s ease,backdrop-filter .42s ease,visibility 0s .42s!important}
.soc-context.open,.soc-chat-actions-overlay.open{transition:opacity .42s ease,background-color .42s ease,backdrop-filter .42s ease,visibility 0s!important}
.soc-context-card,.soc-chat-actions-card,.kp-lift{opacity:0;filter:blur(14px);translate:0 34px;scale:.95;transition:opacity .34s ease,filter .4s ease,translate .42s,scale .42s,transform .42s!important}
.open>.soc-context-card,.open>.soc-chat-actions-card,.open>.kp-lift{opacity:1;filter:none;translate:none;scale:none;transition:opacity .45s ease,filter .55s ease,translate .65s cubic-bezier(.22,1,.36,1),scale .65s cubic-bezier(.22,1,.36,1),transform .65s cubic-bezier(.22,1,.36,1)!important}
.soc-context:not(.open) .soc-context-preview{opacity:0;filter:blur(8px);transition:opacity .4s ease .05s,filter .4s ease}
}
.kp-exit,.kp-exit *{transition:none!important;pointer-events:none!important}
.soc-context.kp-exit .soc-context-preview{opacity:1!important;filter:none!important}
.kp-exit .kp-lift{opacity:1!important;filter:none!important;translate:none;scale:none}
.kp-exit button{animation:none!important}
#chatsModal .soc-view-enter,#messages .soc-bubble.soc-new-message,#messages .soc-bubble.soc-message-sent{animation:none!important}
@media(prefers-reduced-motion:reduce){.soc-context *,.soc-chat-actions-overlay *,#messages .soc-bubble,#chatsModal .soc-view-enter{animation:none!important;transition:none!important}}
</style>`);

/* === Правки интерфейса === */
function kpBaseHeight(){const w=window.innerWidth;if(window.__kpW!==w){window.__kpW=w;window.__kpH=0}if(!/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName||''))window.__kpH=window.innerHeight;return window.__kpH||window.innerHeight}
(()=>{
 kpBaseHeight();window.addEventListener('resize',kpBaseHeight,{passive:true});
 document.head.insertAdjacentHTML('beforeend',`<style>
#settingsClose{font-family:inherit}
body.minecraft:not(.mc-pink) #settingsClose,body.minecraft:not(.mc-pink) #accountHeaderExit{border-color:transparent!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important}
#friendsList .soc-row{padding:12px 8px!important}
#chatsModal #messages{margin-left:-16px;margin-right:-16px;padding-left:16px!important;padding-right:16px!important}
#chatsModal #messages .soc-bubble.soc-pressing{box-shadow:0 6px 16px #0004}
#chatPeerAvatar,#chatPeerName,#chatPeerUsername{cursor:pointer}
@media (max-width:650px){#chatsModal .social-sheet{width:100%!important;max-width:none!important;height:100%!important;max-height:100%!important;margin:0!important;border:0!important;border-radius:0!important;padding-top:calc(env(safe-area-inset-top) + 16px)!important}}
 #chatsModal .social-sheet{box-sizing:border-box!important;min-height:0!important}
 #chatsModal .soc-messages-exit:not([hidden]){display:flex!important;flex:0 0 46px!important;min-height:46px!important;margin:10px 0 max(10px,env(safe-area-inset-bottom))!important;position:relative!important;z-index:30!important;visibility:visible!important;opacity:1!important}
 #chatsModal .soc-messages-exit[hidden]{display:none!important}
</style>`);
 /* Нажатие на собеседника открывает его профиль */
 document.addEventListener('click',e=>{
  const header=e.target.closest?.('#chatsBody>.soc-row:first-child');
  if(!header||!header.querySelector('#chatPeerName')||e.target.closest('button')||!state.chat?.friend)return;
  e.preventDefault();e.stopPropagation();document.activeElement?.blur();
  renderFriendProfile(state.chat.friend);
  const modal=$('accountModal'),back=$('profileBack'),write=$('profileChat');
  modal.style.zIndex='41';
  if(back){back.textContent='Назад в чат';back.onclick=()=>close('accountModal')}
  if(write)write.onclick=()=>close('accountModal');
  open('accountModal');
 },true);
 /* Клавиатура: фокус без прыжка страницы */
 const FIELDS='#messageText,#gameChatInput';let startY=0,moved=false;
 document.addEventListener('touchstart',e=>{startY=e.touches[0].clientY;moved=false},{passive:true});
 document.addEventListener('touchmove',e=>{if(Math.abs(e.touches[0].clientY-startY)>10)moved=true},{passive:true});
 document.addEventListener('touchend',e=>{const f=e.target.closest?.(FIELDS);if(!f||moved||document.activeElement===f)return;e.preventDefault();f.focus({preventScroll:true})},{passive:false});
 document.addEventListener('focusin',e=>{const f=e.target;if(!f.matches?.(FIELDS))return;
  [350,700,1200].forEach(ms=>setTimeout(()=>{if(document.activeElement!==f)return;
   if(f.id!=='gameChatInput')window.scrollTo(0,0)},ms))});
})();

/* === Цвет фокуса, заливка под вводом, чат партии над клавиатурой === */
(()=>{
 document.head.insertAdjacentHTML('beforeend',`<style>
body{--kp-fill:#0e0f13;--kp-ring:#d8d8e0}
body.nothing-ui{--kp-fill:#111;--kp-ring:#fff}
body.minecraft:not(.mc-pink){--kp-fill:#0f1f16;--kp-ring:#a9d183}
body.sakura,body.minecraft.mc-pink{--kp-fill:#ffedf3;--kp-ring:#e9a1b3}
#messageText:focus,#gameChatInput:focus,.soc-input:focus{outline:none!important;animation:none!important;border-color:var(--kp-ring)!important;box-shadow:0 0 0 2px var(--kp-ring)!important}
#chatsModal.keyboard-open{box-shadow:0 100vh 0 0 var(--kp-fill)}
#chatsModal.keyboard-open .social-sheet{background:var(--kp-fill)!important}
.kp-anc{transform:none!important;translate:none!important;scale:none!important;filter:none!important;backdrop-filter:none!important;contain:none!important;will-change:auto!important}
#gameChat.kp-typing{position:fixed!important;z-index:1000;left:0;right:0;top:var(--kp-top);height:var(--kp-h);width:auto;margin:0!important;border:0!important;border-radius:0!important;display:flex!important;flex-direction:column;contain:none!important;transform:none!important;translate:none!important;scale:none!important;filter:none!important;background:var(--kp-fill)!important;box-shadow:0 100vh 0 0 var(--kp-fill),0 -100vh 0 0 var(--kp-fill);padding:calc(env(safe-area-inset-top) + 10px) 14px 8px!important}
#gameChat.kp-typing .game-chat-messages{flex:1;min-height:0;max-height:none}
</style>`);
 const vv=window.visualViewport,chat=()=>document.getElementById('gameChat');
 const place=()=>{const c=chat();if(!c?.classList.contains('kp-typing'))return;c.style.setProperty('--kp-top',(vv?.offsetTop||0)+'px');c.style.setProperty('--kp-h',(vv?.height||window.innerHeight)+'px')};
 document.addEventListener('focusin',e=>{if(e.target.id!=='gameChatInput')return;const c=chat();
  for(let n=c.parentElement;n&&n!==document.body;n=n.parentElement)n.classList.add('kp-anc');
  c.classList.add('kp-typing');place();[300,700,1200].forEach(ms=>setTimeout(place,ms));
  const list=document.getElementById('gameChatMessages');setTimeout(()=>list.scrollTop=list.scrollHeight,350)});
 document.addEventListener('focusout',e=>{if(e.target.id!=='gameChatInput')return;setTimeout(()=>{if(document.activeElement===e.target&&!e.target.disabled)return;
  chat().classList.remove('kp-typing');document.querySelectorAll('.kp-anc').forEach(n=>n.classList.remove('kp-anc'));chat().scrollIntoView({block:'nearest'})},150)});
 /* кнопка отправки не должна закрывать клавиатуру */
 document.addEventListener('mousedown',e=>{if(e.target.closest?.('#gameChatSend'))e.preventDefault()});
 vv?.addEventListener('resize',place);vv?.addEventListener('scroll',place);
})();

/* === Предзагрузка рамок, фонов, аватарок и баннеров во время заставки === */
(()=>{
 const urls=['avatar-frame-ivory','avatar-frame-lace','profile-sakura','profile-minecraft-pink','profile-minecraft-green'].map(n=>'./assets/'+n+'.webp?v=20261226-assets1');
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key.startsWith('kerri-cache-'))continue;
  const found=(localStorage.getItem(key)||'').match(/"(?:avatarUrl|bannerUrl)":"https:[^"]+"/g)||[];
  for(const item of found)preloadAvatarImages([{avatarUrl:JSON.parse('{'+item+'}')[item.split('"')[1]]}]);
 }}catch(e){}
 window.__kpPreloaded=urls.map(src=>{const image=new Image();image.src=src;return image});
})();

/* === Обновление изменённых сообщений === */
function messageRev(m){return String(m?.edited_at||"")+"|"+(m?.deleted?1:0)}
function applyEditedMessage(saved){
 if(!saved?.id||!state.chat?.id||saved.chat_id!==state.chat.id)return;
 const key=chatCacheKey("messages",saved.chat_id),rows=(cacheRead(key)||[]).map(m=>m.id===saved.id?{...m,...saved}:m);
 cacheWrite(key,rows);renderMessages(rows);
}
/* === Счётчик новых сообщений в главном меню и точка «в сети» === */
(()=>{
 document.head.insertAdjacentHTML('beforeend',`<style>
.kp-menu-badge{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:21px;height:21px;margin-left:7px;padding:0 5px;vertical-align:middle;border-radius:7px;font-size:11px;line-height:1;background:var(--kp-ring);color:var(--kp-fill);box-shadow:0 3px 0 #0005,0 0 12px var(--kp-ring);animation:kpBadgeIn .7s cubic-bezier(.2,1.6,.35,1) both,kpBadgeFloat 2.4s ease-in-out .7s infinite}
.kp-menu-badge[hidden]{display:none}
#chatsModal .soc-row .soc-unread-badge{box-sizing:border-box;min-width:21px;height:21px;padding:0 5px;border-radius:7px;font-size:11px;line-height:1;background:var(--kp-ring)!important;color:var(--kp-fill)!important;box-shadow:0 3px 0 #0005,0 0 12px var(--kp-ring);animation:kpBadgeIn .7s cubic-bezier(.2,1.6,.35,1) both,kpBadgeFloat 2.4s ease-in-out .7s infinite}
@keyframes kpBadgeIn{0%{opacity:0;transform:translateY(-12px) scale(.2) rotate(-25deg)}100%{opacity:1;transform:none}}
@keyframes kpBadgeFloat{50%{transform:translateY(-2px)}}
.soc-row[data-peer].kp-online .soc-name::after{content:" — В сети";color:var(--kp-ring);font-size:.85em;white-space:nowrap}
.soc-row[data-peer].kp-online .soc-name{white-space:normal}
body.sakura .soc-row.kp-online .soc-name::after,body.minecraft.mc-pink .soc-row.kp-online .soc-name::after{color:#c0607a}
@media (prefers-reduced-motion:reduce){.kp-menu-badge{animation:none}}
</style>`);
 const button=document.getElementById('chatsOpen');if(!button)return;
 const badge=document.createElement('span');badge.className='kp-menu-badge';badge.hidden=true;button.append(badge);
 let uid=null,unsubscribe=null,timer=0,run=0;
 const show=count=>{const text=count>99?'99+':String(count);if(badge.textContent===text&&badge.hidden===!count)return;
  badge.textContent=text;badge.hidden=true;if(count){void badge.offsetWidth;badge.hidden=false}};
 const count=async()=>{const id=state.user?.uid,current=++run;if(!id){show(0);return}
  if(document.getElementById('intro')){schedule(300);return}
  try{const [chats,rows]=await Promise.all([SB.listMyChats(),SB.listUnreadMessages()]);
   if(current!==run||state.user?.uid!==id)return;
   kpUnread.clear();chats.forEach(c=>kpUnread.set(c.id,0));
   for(const m of rows)if(kpUnread.has(m.chat_id)&&!m.deleted&&!(m.deleted_for||[]).includes(id))kpUnread.set(m.chat_id,kpUnread.get(m.chat_id)+1);
   kpApplyUnread();show([...kpUnread.values()].reduce((sum,n)=>sum+n,0));
  }catch(e){console.warn('Menu unread count:',e)}};
 window.__kpRefreshUnread=()=>schedule(200);
 function schedule(ms=500){clearTimeout(timer);timer=setTimeout(count,ms)}
 setInterval(()=>{const id=state.user?.uid||null;if(id===uid)return;uid=id;unsubscribe?.();unsubscribe=null;show(0);
  if(id){unsubscribe=SB.subscribeToTable('messages',null,()=>schedule(900));schedule(0)}},700);
 setInterval(()=>{if(!document.hidden)schedule(0)},4000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
 const modal=document.getElementById('chatsModal');if(modal)new MutationObserver(()=>{if(!modal.classList.contains('open'))schedule()}).observe(modal,{attributes:true,attributeFilter:['class']});
})();

/* === Полное удаление своего сообщения === */
async function removeMessageForAll(id){
 const chatId=state.chat?.id;
 await SB.updateChatMessage(id,{deleted:true,payload:null}); /* собеседник сразу получает обновление */
 try{await SB.deleteChatMessage(id)}catch(e){console.warn('Message row delete:',e)}
 if(!chatId||state.chat?.id!==chatId)return;
 const key=chatCacheKey("messages",chatId),rows=(cacheRead(key)||[]).filter(m=>m.id!==id);
 cacheWrite(key,rows);renderMessages(rows);
}

/* Числа у чатов берутся из того же подсчёта, что и число в главном меню */
var kpUnread=kpUnread||new Map();
function kpApplyUnread(){
 document.querySelectorAll('.soc-row[data-chat]').forEach(row=>{const el=row.querySelector('.soc-unread-badge');if(!el)return;
  const n=kpUnread.get(row.dataset.chat)||0;el.hidden=!n;el.textContent=n>99?'99+':n?String(n):''});
}

/* === Главное меню не просвечивает под клавиатурой === */
document.head.insertAdjacentHTML('beforeend',`<style>
html:has(#chatsModal.open),body:has(#chatsModal.open),html:has(#gameChat.kp-typing),body:has(#gameChat.kp-typing){background:var(--kp-page,#0e0f13)!important}
html:has(body.nothing-ui){--kp-page:#111}
html:has(body.minecraft:not(.mc-pink)){--kp-page:#0f1f16}
html:has(body.sakura),html:has(body.minecraft.mc-pink){--kp-page:#ffedf3}
body:has(#chatsModal.open) .app,body:has(#gameChat.kp-typing) .app{visibility:hidden!important}
body:has(#gameChat.kp-typing) #gameChat.kp-typing{visibility:visible!important}
body:has(#chatsModal.open)::before,body:has(#chatsModal.open)::after{display:none!important}
#chatsModal.open{box-shadow:0 0 0 200vmax var(--kp-page,#0e0f13)!important}
</style>`);

/* === Заявка в друзья: такое же окно, как приглашение в комнату === */
const seenRequests=new Set();
async function showFriendRequest(request){
 if(!request?.id||request.to_uid!==state.user?.uid||seenRequests.has(request.id))return;seenRequests.add(request.id);
 setTimeout(()=>seenRequests.delete(request.id),10000);
 const from=await SB.readProfile(request.from_uid).catch(()=>null);
 if($("inviteModal").classList.contains("open")||$("personModal")?.classList.contains("open")){toast("У вас новая заявка в друзья");return}
 const person=from||await SB.readProfile(request.from_uid).catch(()=>null)||{displayName:"Игрок",username:""};
 openPersonCard(person,"Заявка в друзья","Добавить",()=>{close("personModal");acceptFriend(request.id)});
}
/* === Сердечко в чате комнаты и последнее сообщение при клавиатуре === */
document.head.insertAdjacentHTML('beforeend',`<style>
.game-chat-message{position:relative;contain:none!important;content-visibility:visible!important;overflow:visible!important;flex-shrink:0}
.game-chat-message:has(>.soc-reaction){margin-bottom:14px}
.game-chat-message>.soc-reaction{position:absolute!important;left:6px;right:auto;top:auto;bottom:-13px;margin:0!important;padding:2px 7px;border-radius:12px;font-size:11px;line-height:1.3;white-space:nowrap;background:var(--kp-fill);color:var(--kp-ring);border:1px solid var(--kp-ring);z-index:2}
</style>`);
(()=>{
 const pairs={gameChatInput:'gameChatMessages',messageText:'messages'};
 const toLast=()=>{const id=pairs[document.activeElement?.id],list=id&&document.getElementById(id);if(list)list.scrollTop=list.scrollHeight};
 const later=()=>[60,400,750,1300].forEach(ms=>setTimeout(toLast,ms));
 document.addEventListener('focusin',e=>{if(pairs[e.target.id])later()});
 window.visualViewport?.addEventListener('resize',later);
})();

/* === Удержание друга: «Удалить из друзей» с подтверждением === */
document.head.insertAdjacentHTML('beforeend',`<style>
#friendsList .soc-row{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;transition:scale .35s cubic-bezier(.22,1,.36,1)}
#friendsList .soc-row.kp-holding{scale:.97}
#inviteModal.kp-smooth{transition:opacity .45s ease,visibility .45s,background .45s ease,backdrop-filter .45s ease!important}
#inviteModal.kp-smooth.open .social-sheet{animation:kpSmooth .55s cubic-bezier(.22,1,.36,1) both!important}
@keyframes kpSmooth{from{opacity:0;transform:translateY(28px) scale(.94);filter:blur(10px)}to{opacity:1;transform:none;filter:blur(0)}}
</style>`);
function bindFriendHold(row,friend){
 let timer=0,x=0,y=0,held=false;
 const stop=()=>{clearTimeout(timer);row.classList.remove('kp-holding')};
 row.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;held=false;x=e.clientX;y=e.clientY;row.classList.add('kp-holding');
  timer=setTimeout(()=>{held=true;row.classList.remove('kp-holding');navigator.vibrate?.(15);askFriendRemoval(friend,false)},500)});
 row.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)stop()});
 for(const type of ['pointerup','pointercancel','pointerleave'])row.addEventListener(type,stop);
 row.addEventListener('contextmenu',e=>e.preventDefault());
 row.addEventListener('click',e=>{if(held){held=false;e.preventDefault();e.stopImmediatePropagation()}},true);
 row.onclick=()=>renderFriendProfile(friend);
}
function askFriendRemoval(friend){
 let armed=false;
 openPersonCard(friend,"Друг","Удалить из друзей",async button=>{
  if(!armed){armed=true;button.textContent="Точно удалить?";button.classList.remove("kp-pulse");void button.offsetWidth;button.classList.add("kp-pulse");return}
  close("personModal");
  try{await SB.removeFriend(friend.uid);const key=chatCacheKey("friends","all");cacheWrite(key,(cacheRead(key)||[]).filter(f=>f.uid!==friend.uid));toast("Удалён из друзей");loadFriends()}
  catch(e){console.warn("Remove friend:",e);toast("Не удалось удалить из друзей")}
 });
}
/* === Окно с профилем человека === */
function openPersonCard(person,title,actionText,onAction){
 let modal=$("personModal");
 if(!modal){
  $("inviteModal").insertAdjacentHTML("afterend",'<div class="social-overlay" id="personModal" aria-hidden="true"><section class="social-sheet"><div class="soc-head"><div class="soc-title" id="personTitle"></div><button type="button" class="soc-profile-exit" id="personExit">Выйти</button></div><div id="personBody"></div><button type="button" class="soc-btn primary" id="personAction"></button></section></div>');
  modal=$("personModal");
 }
 const opened=Date.now(),ready=()=>Date.now()-opened>450; /* отпускание пальца не нажимает кнопки */
 $("personTitle").textContent=title;
 $("personBody").innerHTML=profileCardMarkup(person,false).split('<section class="soc-public-stats">')[0];
 const banner=modal.querySelector("#profileBannerImage");if(banner)banner.onerror=()=>banner.remove();
 const action=$("personAction");action.textContent=actionText;action.classList.remove("kp-pulse");
 action.onclick=()=>{if(ready())onAction(action)};
 $("personExit").onclick=()=>{if(ready())close("personModal")};
 modal.onclick=e=>{if(e.target===modal&&ready())close("personModal")};
 modal.style.zIndex="42";open("personModal");
}
document.head.insertAdjacentHTML('beforeend',`<style>
body.minecraft:not(.mc-pink) #personExit{border-color:transparent!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important}
#personExit{font-family:inherit}
#personModal .soc-head{gap:10px}
#personAction{display:block;width:100%;margin-top:16px}
#personModal{transition:opacity .45s ease,visibility .45s,background .45s ease,backdrop-filter .45s ease!important}
#personModal .social-sheet{transition:opacity .3s ease,transform .4s cubic-bezier(.4,0,.2,1)!important}
#personModal.open .social-sheet{animation:kpSheet .65s cubic-bezier(.2,1.25,.35,1) both!important}
#personModal.open .soc-head{animation:kpRise .5s cubic-bezier(.22,1,.36,1) .1s both}
#personModal.open #personBody{animation:kpRise .55s cubic-bezier(.22,1,.36,1) .18s both}
#personModal.open #personAction{animation:kpRise .55s cubic-bezier(.22,1,.36,1) .28s both}
#personModal.open #personAction.kp-pulse{animation:kpPulse .45s ease}
@keyframes kpSheet{from{opacity:0;transform:translateY(60px) scale(.9)}to{opacity:1;transform:none}}
@keyframes kpRise{from{opacity:0;transform:translateY(16px);filter:blur(6px)}to{opacity:1;transform:none;filter:blur(0)}}
@keyframes kpPulse{40%{transform:scale(1.05)}}
@media (prefers-reduced-motion:reduce){#personModal *{animation:none!important}}
</style>`);
