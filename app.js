(() => {
const CFG = window.DUO_CONFIG;
const $ = (id) => document.getElementById(id);
const sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

let user = null, me = null, couple = null, partner = null;
let chatSub = null, moodSub = null, coupleSub = null;
let signup = false;
const urlCache = {};
const ICONS = {"Happy": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M8 14q4 4 8 0M9 9.500v.500M15 9.500v.500\"/></svg>", "Loved": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z\"/></svg>", "Okay": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M8 15h8M9 9.500v.500M15 9.500v.500\"/></svg>", "Tired": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z\"/></svg>", "Sad": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M8 16q4-4 8 0M9 9.500v.500M15 9.500v.500\"/></svg>", "Angry": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M8 16q4-3 8 0M7.500 8l3 1.500M16.500 8l-3 1.500\"/></svg>", "Stressed": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M7 15l2-1.500 2 1.500 2-1.500 2 1.500 2-1.500M9 9v1M15 9v1\"/></svg>", "Unwell": "<svg class=\"i\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M14 14.500V5a2 2 0 0 0-4 0v9.500a4 4 0 1 0 4 0zM12 10v7\"/></svg>"};
const MOODS = Object.keys(ICONS);
const moodName = (s) => s.replace(/^[^A-Za-z]+/, "");
const TAGS = ["Missing you","Want to meet","Call me","Need a hug","Hungry","Sleepy","Busy","Need some alone time","Headache","Period pain","Want to talk","Just listen to me"];
let selMood = null, selTags = new Set();

function show(id) {
  ["splash", "auth", "home"].forEach((s) => $(s).classList.toggle("hide", s !== id));
}
/* Only ever called once we know there is no saved session (or on
   sign-out), so the login form never flashes for a logged-in user. */
function showAuth() {
  ["a-email", "a-pass", "a-toggle"].forEach((id) => $(id).classList.remove("hide"));
  $("a-name").classList.toggle("hide", !signup);
  $("a-go").textContent = signup ? "Create account" : "Sign in";
  $("a-go").onclick = authGo;
  show("auth");
}
function toast(t) {
  const d = document.createElement("div");
  d.className = "toast"; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 2800);
}
function initial(n) { return (n || "?").trim().charAt(0).toUpperCase(); }
function setAvatar(el, p) {
  el.innerHTML = "";
  if (p && p.avatar_url) { const i = document.createElement("img"); i.src = p.avatar_url; el.appendChild(i); }
  else el.textContent = initial(p && p.name);
}
function fmt(t) { return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
function rid() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); }

/* ---------- AUTH ---------- */
$("a-toggle").onclick = () => {
  signup = !signup;
  $("a-name").classList.toggle("hide", !signup);
  $("a-go").textContent = signup ? "Create account" : "Sign in";
  $("a-toggle").textContent = signup ? "I have an account, sign in" : "Create a new account";
  $("a-err").textContent = "";
};
async function authGo() {
  const email = $("a-email").value.trim(), password = $("a-pass").value;
  $("a-err").textContent = "";
  if (!email || password.length < 6) { $("a-err").textContent = "Email and a password of 6+ characters needed"; return; }
  $("a-go").disabled = true;
  let r;
  if (signup) r = await sb.auth.signUp({ email, password, options: { data: { name: $("a-name").value.trim() } } });
  else r = await sb.auth.signInWithPassword({ email, password });
  $("a-go").disabled = false;
  if (r.error) { $("a-err").textContent = r.error.message; return; }
  if (signup && !r.data.session) { $("a-err").textContent = "Verify your email, then sign in"; return; }
  boot();
}
$("a-go").onclick = authGo;
async function logout() { await sb.auth.signOut(); cleanup(); showAuth(); }
$("p-logout").onclick = logout;

function cleanup() {
  [chatSub, moodSub, coupleSub].forEach((s) => s && sb.removeChannel(s));
  chatSub = moodSub = coupleSub = null; user = me = couple = partner = null;
  $("chat").innerHTML = ""; $("ai-log").innerHTML = "";
}

/* ---------- BOOT ---------- */
function showStartError(msg) {
  ["a-name", "a-email", "a-pass", "a-toggle"].forEach((id) => $(id).classList.add("hide"));
  $("a-err").textContent = "Could not open: " + msg;
  $("a-go").textContent = "Try again";
  $("a-go").onclick = () => { $("a-err").textContent = ""; boot(); };
  show("auth");
}
async function boot() {
  /* Splash (already the first paint in index.html) stays up while the
     saved session is restored — login form only if truly logged out. */
  show("splash");
  try {
    let { data } = await sb.auth.getSession();
    if (!data.session) { showAuth(); return; }
    user = data.session.user;
    let { data: p } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (!p) { await sb.from("profiles").insert({ id: user.id, name: user.user_metadata?.name || "" }); p = { id: user.id, name: "" }; }
    me = p;
    await loadCouple();
  } catch (e) {
    showStartError((e && e.message) || "network error");
  }
}
async function loadCouple() {
  const { data } = await sb.from("couples").select("*").or(`user_a.eq.${user.id},user_b.eq.${user.id}`);
  couple = (data || []).find((c) => c.user_b) || (data && data[0]) || null;
  await enterHome();
  if (!(couple && couple.user_b)) {
    if (coupleSub) sb.removeChannel(coupleSub);
    coupleSub = sb.channel("couple-wait").on("postgres_changes", { event: "UPDATE", schema: "public", table: "couples" },
      (pl) => { if (pl.new.user_b && (pl.new.user_a === user.id || pl.new.user_b === user.id)) loadCouple(); }).subscribe();
  }
}
function renderConnect() {
  const box = $("connect-body"); if (!box) return; box.innerHTML = "";
  const p = (t) => { const e = document.createElement("p"); e.textContent = t; e.style.color = "var(--mute)"; box.append(e); return e; };
  const btn = (label, fn, ghost) => { const b = document.createElement("button"); b.className = "btn" + (ghost ? " ghost" : ""); b.style.marginBottom = "8px"; b.textContent = label; b.onclick = fn; box.append(b); return b; };
  if (couple && couple.user_b) { p("Connected with " + (partner.name || "your partner") + " ✓"); return; }
  if (couple && couple.invite_key) {
    p("Share this key with your partner. They can enter it under Profile > Partner connection.");
    const k = document.createElement("div"); k.className = "keybox"; k.textContent = couple.invite_key; box.append(k);
    btn("Share key", async () => {
      const text = "Join me on DUO: https://s4su97-ctrl.github.io/Duo/  Our key: " + couple.invite_key;
      if (navigator.share) { try { await navigator.share({ text }); } catch (e) {} }
      else { try { await navigator.clipboard.writeText(text); toast("Copied"); } catch (e) {} }
    });
    p("Waiting for your partner… the app will update automatically once connected.");
    return;
  }
  p("Create a key and share it to connect with your partner, or enter the key your partner gave you.");
  btn("Create my key", async () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let key = ""; const a = new Uint8Array(8); crypto.getRandomValues(a);
    a.forEach((n) => (key += alphabet[n % alphabet.length]));
    const { data, error } = await sb.from("couples").insert({ user_a: user.id, invite_key: key }).select().single();
    if (error) return toast(error.message);
    couple = data; renderConnect(); loadCouple();
  });
  const input = document.createElement("input"); input.className = "field"; input.placeholder = "Enter your partner’s key"; input.maxLength = 8;
  input.style.cssText = "text-transform:uppercase;text-align:center;letter-spacing:4px"; box.append(input);
  btn("Connect with this key", async () => {
    const k = input.value.trim().toUpperCase();
    if (k.length < 6) return toast("Enter the key");
    const { error } = await sb.rpc("redeem_key", { k });
    if (error) return toast(error.message.includes("invalid") ? "Wrong or already used key" : error.message);
    toast("Connected ✓"); loadCouple();
  }, true);
}
/* ---------- HOME ---------- */
async function enterHome() {
  const connected = !!(couple && couple.user_b);
  if (connected && coupleSub) { sb.removeChannel(coupleSub); coupleSub = null; }
  if (connected) {
    const pid = couple.user_a === user.id ? couple.user_b : couple.user_a;
    const { data } = await sb.from("profiles").select("*").eq("id", pid).maybeSingle();
    partner = data || { id: pid, name: "" };
  } else partner = { id: null, name: "Partner" };
  show("home");
  renderHeader(); renderProfile(); renderConnect(); renderAccount();
  buildMoodUI();
  if (connected) {
    /* Land straight in chat on open, like a messaging app. */
    document.querySelector('nav button[data-v="chat"]').click();
    subscribeAll(); loadMemories(); setTimeout(()=>{loadChat();loadPartnerMood();loadHomeExtras();},350);
  }
  else {
    $("chat").innerHTML = "";
    const w = document.createElement("div"); w.className = "wait";
    w.textContent = "Your partner is not connected yet. Go to Profile > Partner connection to share your key or enter your partner’s key.";
    $("chat").append(w); renderPartnerMood(null);
  }
  loadAI();
  /* native push only after user taps notifications, avoids APK crash on some phones */
  if (!nativePush && canPush && Notification.permission === "granted") enablePush().catch(() => {});
}
function renderHeader() {
  setAvatar($("h-av"), partner);
  $("h-name").textContent = partner.name || "Partner";
  const lines=["two hearts, one little world","closer, even when apart","your person, your home","small moments, big love"]; $("h-sub").textContent = lines[new Date().getDate()%lines.length];
}

function renderAccount() {
  const box = $("account-body"); if (!box) return; box.innerHTML = "";
  const p = document.createElement("p"); p.style.color = "var(--mute)";
  if (user && user.email) {
    p.textContent = "Logged in as " + user.email + ". Sign in with this email on another phone to get your data.";
    box.append(p); return;
  }
  p.textContent = "This is your old account on this device. Set an email and password to move the same data to email login. Nothing will be lost.";
  box.append(p);
  const email = document.createElement("input"); email.className = "field"; email.type = "email"; email.placeholder = "Email"; email.autocomplete = "email";
  const pass = document.createElement("input"); pass.className = "field"; pass.type = "password"; pass.placeholder = "Password (6+ characters)"; pass.autocomplete = "new-password";
  const btn = document.createElement("button"); btn.className = "btn"; btn.textContent = "Save email login";
  btn.onclick = async () => {
    if (!email.value.trim() || pass.value.length < 6) return toast("Email and a password of 6+ characters are needed");
    btn.disabled = true;
    const { data, error } = await sb.auth.updateUser({ email: email.value.trim(), password: pass.value });
    btn.disabled = false;
    if (error) return toast(error.message);
    user = data.user; renderAccount(); renderProfile();
    toast(user.email ? "Email login ready ✓" : "Verify your email, check your inbox");
  };
  box.append(email, pass, btn);
}
function renderProfile() {
  setAvatar($("p-av"), me); $("p-name").value = me.name || ""; $("p-email").textContent = user.email;
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + b.dataset.v));
  document.body.classList.toggle("chat-on",b.dataset.v==="chat"); if (b.dataset.v === "chat") { scrollBottom("chat"); markSeen(); }
  if (b.dataset.v === "ai") scrollBottom("ai-log");
  if (b.dataset.v === "mood") refreshMoodTab();
}));
function scrollBottom(id) { const e = $(id); requestAnimationFrame(() => (e.scrollTop = e.scrollHeight)); }

/* ---------- PROFILE ---------- */
$("p-save").onclick = async () => {
  const name = $("p-name").value.trim();
  const { error } = await sb.from("profiles").update({ name }).eq("id", user.id);
  if (error) return toast(error.message);
  me.name = name; renderProfile(); toast("Saved");
};
$("p-pick").onclick = () => $("p-file").click();
$("p-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const blob = await shrink(f, 512);
  const path = `${user.id}/avatar-${Date.now()}.jpg`;
  const up = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg" });
  if (up.error) return toast(up.error.message);
  const url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  await sb.from("profiles").update({ avatar_url: url }).eq("id", user.id);
  me.avatar_url = url; renderProfile(); toast("Photo changed");
};
function shrink(file, max) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(u); b ? res(b) : rej(new Error("img")); }, "image/jpeg", 0.85);
    };
    img.onerror = () => rej(new Error("img")); img.src = u;
  });
}

/* ---------- NOTIFICATIONS ---------- */
const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked in phone settings");
  const { data, error } = await sb.functions.invoke("push", { body: { action: "key" } });
  if (error || !data.publicKey) throw new Error("Could not set up notifications");
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(data.publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) }));
  const { error: e2 } = await sb.from("push_tokens").upsert({ token: JSON.stringify(sub), user_id: user.id }, { onConflict: "token" });
  if (e2) throw e2;
}
const notifyHandler = async () => {
  if (nativePush) { try { await enableNativePush(); toast("Notifications on"); } catch (e) { toast(e.message); } return; }
  if (!canPush) return toast("iPhone: Share > Add to Home Screen, then open DUO from there. Android: open the web link in Chrome.");
  try { await enablePush(); toast("Notifications on"); } catch (e) { toast(e.message); }
};
$("p-notify").onclick = notifyHandler; const nt=$("p-notify-top"); if(nt) nt.onclick = notifyHandler;

// Android APK: notifications through Firebase (the WebView has no web push)
const nativePush = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins.PushNotifications;
let nativeReady = false;
async function enableNativePush() {
  if (!nativeReady) {
    nativeReady = true;
    await nativePush.addListener("registration", async (t) => {
      const { error } = await sb.from("push_tokens").upsert({ token: t.value, user_id: user.id }, { onConflict: "token" });
      if (error) toast("Notification setup failed: " + error.message);
    });
    await nativePush.addListener("registrationError", (e) => toast("Notification setup failed: " + e.error));
  }
  if ((await nativePush.requestPermissions()).receive !== "granted") throw new Error("Notifications are blocked in phone settings");
  await nativePush.register();
}

/* ---------- CHAT ---------- */
async function loadChat() {
  const { data } = await sb.from("messages").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }).limit(50);
  $("chat").innerHTML = "";
  const rows=(data||[]).reverse(), deleted=new Set(rows.filter(x=>x.kind==="delete").map(x=>x.body));
  window.__reactions={}; rows.filter(x=>x.kind==="reaction").forEach(x=>{try{const r=JSON.parse(x.body);window.__reactions[r.id]=r.emoji;}catch(e){}});
  for (const m of rows) if(!["memory","daily","note","countdown","reaction","delete"].includes(m.kind)&&!deleted.has(String(m.id))) await addMsg(m);
  scrollBottom("chat");
  markSeen();
}
function ticks(m) { return m.seen_at ? " ✓✓ Seen" : m.delivered_at ? " ✓✓" : " ✓"; }
function setStatus(m) {
  const t = document.querySelector(`[data-id="${m.id}"] small`);
  if (t && m.sender_id === user.id) t.textContent = fmt(m.created_at) + ticks(m);
}
function markSeen() {
  if (!couple || !couple.user_b) return;
  const open = !document.hidden && $("v-chat").classList.contains("on");
  sb.rpc("mark_messages", { c: couple.id, seen: open }).then(() => {}, () => {});
}
// fallback when realtime is slow or off: fetch recent rows and update
let syncing = false;
async function sync() {
  if (!couple || !couple.user_b || document.hidden || syncing) return;
  syncing = true;
  try {
    const { data } = await sb.from("messages").select("*").eq("couple_id", couple.id).not("kind","in","(memory,daily,note,countdown,reaction,delete)").order("created_at", { ascending: false }).limit(30);
    let fresh = false;
    for (const m of (data || []).reverse()) {
      if (document.querySelector(`[data-id="${m.id}"]`)) setStatus(m);
      else { addMsg(m); fresh = true; }
    }
    if (fresh) { scrollBottom("chat"); markSeen(); }
  } finally { syncing = false; }
}
setInterval(sync, 30000);
document.addEventListener("visibilitychange", sync);
window.addEventListener("online", sync);
window.addEventListener("focus", sync);
async function signed(path) {
  if (urlCache[path]) return urlCache[path];
  const { data } = await sb.storage.from("media").createSignedUrl(path, 3600);
  return (urlCache[path] = data && data.signedUrl);
}
async function addMsg(m) {
  if (document.querySelector(`[data-id="${m.id}"]`)) return;
  const d = document.createElement("div");
  d.className = "msg " + (m.sender_id === user.id ? "me" : "them"); d.dataset.id = m.id;
  $("chat").appendChild(d); // add first so a second copy is never created while media loads
  if (m.kind === "text") d.append(document.createTextNode(m.body));
  else if (m.kind === "photo") { const i = document.createElement("img"); i.src = await signed(m.media_path); d.append(i); }
  else if (m.kind === "voice") { const a = document.createElement("audio"); a.controls = true; a.src = await signed(m.media_path); d.append(a); }
  const t = document.createElement("small"); t.textContent = fmt(m.created_at) + (m.sender_id === user.id ? ticks(m) : ""); d.append(t);
  if(window.__reactions&&window.__reactions[m.id]){const r=document.createElement("span");r.className="reaction";r.textContent=window.__reactions[m.id];d.append(r);}
  let press; const menu=()=>{document.querySelector(".react-bar")?.remove();const bar=document.createElement("div");bar.className="react-bar";["👍","❤️","😂","😮","😢","🙏","💯"].forEach(e=>{const btn=document.createElement("button");btn.textContent=e;btn.onclick=async()=>{bar.remove();await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"reaction",body:JSON.stringify({id:m.id,emoji:e})});loadChat();};bar.append(btn);});if(m.sender_id===user.id){const del=document.createElement("button");del.textContent="🗑";del.onclick=async()=>{bar.remove();if(!confirm("Delete for everyone?"))return;await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"delete",body:String(m.id)});d.remove();};bar.append(del);}document.body.append(bar);const menu2=document.createElement("div");menu2.className="react-menu";const mk=(label,fn)=>{const b=document.createElement("button");b.textContent=label;b.onclick=fn;menu2.append(b);};mk("↩ Reply",()=>{bar.remove();menu2.remove();$("c-text").value="↩ "+String(m.body||"").slice(0,60)+"\n";$("c-text").focus();});mk("⧉ Copy",async()=>{bar.remove();menu2.remove();try{await navigator.clipboard.writeText(m.body||"");toast("Copied");}catch{}});if(m.sender_id===user.id)mk("🗑 Delete",async()=>{bar.remove();menu2.remove();if(!confirm("Delete for everyone?"))return;await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"delete",body:String(m.id)});d.remove();});document.body.append(menu2);setTimeout(()=>{bar.remove();menu2.remove();},8000);};
  d.addEventListener("touchstart",()=>press=setTimeout(menu,450),{passive:true}); d.addEventListener("touchend",()=>clearTimeout(press)); d.addEventListener("dblclick",menu);
}
async function sendMsg(row) {
  if (!couple || !couple.user_b) { toast("Connect with your partner first (Profile tab)"); return false; }
  const temp={id:"temp-"+Date.now(),sender_id:user.id,created_at:new Date().toISOString(),...row};
  addMsg(temp); scrollBottom("chat");
  const { data, error } = await sb.from("messages").insert({ couple_id: couple.id, sender_id: user.id, receiver_id: partner.id, ...row }).select().single();
  const el=document.querySelector(`[data-id="${temp.id}"]`);
  if (error) { if(el)el.remove(); toast(error.message); return false; }
  if(el){el.dataset.id=data.id; const t=el.querySelector("small"); if(t)t.textContent=fmt(data.created_at)+ticks(data);}
  sb.functions.invoke("push", { body: { action: "send", message_id: data.id } }).catch(() => {});
  return true;
}
$("c-send").onclick = async () => {
  const body = $("c-text").value.trim(); if (!body) return;
  $("c-text").value = ""; autosize($("c-text"));
  if (!(await sendMsg({ kind: "text", body }))) { $("c-text").value = body; autosize($("c-text")); }
};
$("c-text").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && window.innerWidth > 700) { e.preventDefault(); $("c-send").click(); } });
$("c-text").addEventListener("input", (e) => autosize(e.target));
function autosize(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 110) + "px"; }

$("c-photo").onclick = () => $("c-file").click();
$("c-file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const blob = await shrink(f, 1280);
    const path = `${couple.id}/${rid()}.jpg`;
    const up = await sb.storage.from("media").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) return toast(up.error.message);
    await sendMsg({ kind: "photo", media_path: path });
  } catch (err) { toast("Could not send photo"); }
};

/* recorder */
let rec = null;
async function startRec(btn) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    const chunks = [];
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: mr.mimeType || "audio/webm" })); }));
    mr.start(); btn.classList.add("rec"); btn.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';
    rec = { mr, done, btn };
  } catch (e) { toast("Microphone permission needed"); }
}
async function stopRec() {
  const r = rec; rec = null; r.mr.stop(); r.btn.classList.remove("rec"); r.btn.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  return r.done;
}
$("c-mic").onclick = async () => {
  if (!rec) return startRec($("c-mic"));
  const blob = await stopRec();
  if (blob.size < 1000) return;
  const ext = blob.type.includes("mp4") ? "m4a" : "webm";
  const path = `${couple.id}/${rid()}.${ext}`;
  const up = await sb.storage.from("media").upload(path, blob, { contentType: blob.type });
  if (up.error) return toast(up.error.message);
  await sendMsg({ kind: "voice", media_path: path });
};


/* ---------- MEMORIES ---------- */
let memories = [], memIndex = 0;
async function loadMemories() {
  if (!couple || !couple.user_b) return renderMemory();
  const { data } = await sb.from("messages").select("*").eq("couple_id", couple.id).eq("kind", "memory").order("created_at", { ascending: false }).limit(60);
  memories = data || []; memIndex = 0; renderMemory();
}
async function renderMemory() {
  const box = $("mem-slide"); if (!box) return; box.innerHTML = "";
  if (!memories.length) {
    box.innerHTML = '<div class="mem-empty"><div class="big">♡</div><h2>Your memories</h2><p>Add your first photo below. It will appear here as a slide, just for the two of you.</p></div>';
    $("mem-grid").innerHTML = ""; return;
  }
  const m = memories[memIndex % memories.length];
  let meta = {}; try { meta = JSON.parse(m.body || "{}"); } catch (e) {}
  const img = document.createElement("img"); img.src = await signed(m.media_path); box.append(img);
  const cap = document.createElement("div"); cap.className = "mem-cap";
  const date = meta.date ? new Date(meta.date + "T00:00:00").toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }) : "";
  cap.innerHTML = "<b></b><small></small>";
  const onThisDay = meta.date && meta.date.slice(5) === new Date().toISOString().slice(5,10);
  if (onThisDay) cap.querySelector("b").textContent = "On this day · " + (meta.caption || "A memory together");
  const actions=document.createElement("div"); actions.className="mem-bar";
  const edit=document.createElement("button"); edit.className="chip"; edit.textContent="Edit";
  edit.onclick=async()=>{const caption=prompt("Caption",meta.caption||""); if(caption===null)return; const date=prompt("Date (YYYY-MM-DD)",meta.date||"")||meta.date; const place=prompt("Place",meta.place||"")||""; const {error}=await sb.from("messages").update({body:JSON.stringify({caption,date,place})}).eq("id",m.id); toast(error?error.message:"Memory updated"); loadMemories();};
  const del=document.createElement("button"); del.className="chip"; del.textContent="Delete";
  del.onclick=async()=>{if(!confirm("Delete this memory?"))return; await sb.storage.from("media").remove([m.media_path]); const {error}=await sb.from("messages").delete().eq("id",m.id); toast(error?error.message:"Memory deleted"); loadMemories();};
  actions.append(edit,del); cap.append(actions);
  cap.querySelector("b").textContent = meta.caption || "A memory together";
  cap.querySelector("small").textContent = [date, meta.place].filter(Boolean).join(" · ");
  box.append(cap);
  const grid = $("mem-grid"); grid.innerHTML = "";
  grid.dataset.ready="";
}
$("mem-prev").onclick = () => { if (memories.length) { memIndex = (memIndex - 1 + memories.length) % memories.length; renderMemory(); } };
$("mem-next").onclick = () => { if (memories.length) { memIndex = (memIndex + 1) % memories.length; renderMemory(); } };
$("mem-collage").onclick = async () => { const g=$("mem-grid"); g.classList.toggle("hide"); if(!g.dataset.ready){g.dataset.ready="1"; for(const item of memories.slice(0,12)){const i=document.createElement("img"); i.loading="lazy"; i.src=await signed(item.media_path); g.append(i);}} };
$("mem-add").onclick = () => {
  if (!couple || !couple.user_b) return toast("Connect with your partner first (Profile tab)");
  $("mem-file").click();
};
$("mem-file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const blob = await shrink(f, 1280);
    const path = `${couple.id}/memory-${rid()}.jpg`;
    const up = await sb.storage.from("media").upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) return toast(up.error.message);
    const meta = { caption: $("mem-caption").value.trim(), date: $("mem-date").value, place: $("mem-place").value.trim() };
    const { error } = await sb.from("messages").insert({ couple_id: couple.id, sender_id: user.id, receiver_id: partner.id, kind: "memory", body: JSON.stringify(meta), media_path: path });
    if (error) return toast(error.message);
    $("mem-caption").value = ""; $("mem-place").value = "";
    toast("Memory added"); loadMemories();
  } catch (err) { toast("Could not add memory"); }
};
let touchX=null;
$("mem-slide").addEventListener("touchstart",e=>touchX=e.touches[0].clientX,{passive:true});
$("mem-slide").addEventListener("touchend",e=>{if(touchX===null||!memories.length)return; const dx=e.changedTouches[0].clientX-touchX; touchX=null; if(Math.abs(dx)<40)return; memIndex=(memIndex+(dx<0?1:-1)+memories.length)%memories.length; renderMemory();},{passive:true});
const QUESTIONS=["What made you smile today?","What is one small thing you want us to do together?","When did you feel closest to me recently?","What should we cook or eat together next?","What is one dream you want us to chase?","What did I do recently that made you feel loved?","Where should our next trip be?"];
async function loadHomeExtras(){
 if(!couple||!couple.user_b)return;
 const day=new Date().toISOString().slice(0,10), q=QUESTIONS[Math.floor(Date.now()/86400000)%QUESTIONS.length];
 const {data}=await sb.from("messages").select("*").eq("couple_id",couple.id).in("kind",["daily","note","countdown"]).order("created_at",{ascending:false}).limit(50);
 const rows=data||[], daily=rows.filter(x=>x.kind==="daily"&&x.body&&JSON.parse(x.body).day===day);
 const dc=$("daily-card"); dc.innerHTML="<h3>Daily question</h3><p></p>"; dc.querySelector("p").textContent=q;
 const mine=daily.find(x=>x.sender_id===user.id), theirs=daily.find(x=>x.sender_id===partner.id);
 if(mine&&theirs){const p=document.createElement("p");p.textContent="You: "+JSON.parse(mine.body).answer+" · "+(partner.name||"Partner")+": "+JSON.parse(theirs.body).answer;dc.append(p);}
 else if(mine){const p=document.createElement("p");p.textContent="Your answer is saved. Partner answer will reveal when both answer.";dc.append(p);}
 else{const i=document.createElement("input");i.className="field";i.placeholder="Your answer";const b=document.createElement("button");b.className="btn";b.textContent="Answer";b.onclick=async()=>{if(!i.value.trim())return;await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"daily",body:JSON.stringify({day,answer:i.value.trim()})});loadHomeExtras();};dc.append(i,b);}
 const cc=$("count-card"); const cd=rows.find(x=>x.kind==="countdown"); cc.innerHTML="<h3>Countdown</h3>";
 if(cd){const m=JSON.parse(cd.body),days=Math.ceil((new Date(m.date)-new Date())/86400000);const p=document.createElement("p");p.textContent=m.title+": "+(days>0?days+" days to go":days===0?"Today":"Done");cc.append(p);}
 const ci=document.createElement("input");ci.className="field";ci.placeholder="Next meet / anniversary";const cdate=document.createElement("input");cdate.className="field";cdate.type="date";const cb=document.createElement("button");cb.className="btn ghost";cb.textContent="Set countdown";cb.onclick=async()=>{if(!ci.value||!cdate.value)return;await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"countdown",body:JSON.stringify({title:ci.value,date:cdate.value})});loadHomeExtras();};cc.append(ci,cdate,cb);
 const nc=$("note-card"); const note=rows.find(x=>x.kind==="note"&&x.sender_id===partner.id); nc.innerHTML="<h3>Love note</h3>";const np=document.createElement("p");np.textContent=note?note.body:"No note yet";nc.append(np);
 const ni=document.createElement("input");ni.className="field";ni.placeholder="Write a note for your partner";const nb=document.createElement("button");nb.className="btn";nb.textContent="Leave note";nb.onclick=async()=>{if(!ni.value.trim())return;await sb.from("messages").insert({couple_id:couple.id,sender_id:user.id,receiver_id:partner.id,kind:"note",body:ni.value.trim()});toast("Note left");ni.value="";};nc.append(ni,nb);
}
$("backup").onclick=async()=>{const {data}=await sb.from("messages").select("*").eq("couple_id",couple.id).order("created_at",{ascending:true}).limit(1000);const blob=new Blob([JSON.stringify(data||[],null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="duo-backup.json";a.click();};
/* ---------- MOOD ---------- */
function buildMoodUI() {
  const g = $("mood-grid"); g.innerHTML = "";
  MOODS.forEach((n) => {
    const b = document.createElement("button"); b.innerHTML = `${ICONS[n]}<small>${n}</small>`;
    b.onclick = () => { selMood = n; [...g.children].forEach((x) => x.classList.toggle("on", x === b)); };
    g.appendChild(b);
  });
  const c = $("tag-chips"); c.innerHTML = "";
  TAGS.forEach((t) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = t;
    b.onclick = () => { selTags.has(t) ? selTags.delete(t) : selTags.add(t); b.classList.toggle("on"); };
    c.appendChild(b);
  });
}
$("mood-save").onclick = async () => {
  if (!couple || !couple.user_b) return toast("Connect with your partner first (Profile tab)");
  if (!selMood) return toast("Pick a mood");
  const { error } = await sb.from("moods").insert({ couple_id: couple.id, user_id: user.id, mood: selMood, note: $("mood-note").value.trim(), tags: [...selTags] });
  if (error) return toast(error.message);
  toast("Shared"); $("mood-note").value = ""; loadMoodHistory();
};
async function loadPartnerMood() {
  const { data } = await sb.from("moods").select("*").eq("couple_id", couple.id).eq("user_id", partner.id).order("created_at", { ascending: false }).limit(1);
  renderPartnerMood(data && data[0]);
}
function renderPartnerMood(m) {
  const box = $("partner-mood"); box.innerHTML = "";
  const h = document.createElement("h3"); h.textContent = (partner.name || "Partner") + " right now"; box.append(h);
  if (!m) { const w = document.createElement("div"); w.className = "wait"; w.textContent = "Nothing shared yet"; box.append(w); return; }
  const big = document.createElement("div"); big.className = "big"; big.innerHTML = ICONS[moodName(m.mood)] || ""; box.append(big);
  const l = document.createElement("div"); l.style.textAlign = "center"; l.style.fontWeight = "700"; l.textContent = moodName(m.mood); box.append(l);
  (m.tags || []).forEach((t) => { const c = document.createElement("span"); c.className = "chip on tag"; c.textContent = t; box.append(c); });
  if (m.note) { const n = document.createElement("p"); n.textContent = m.note; box.append(n); }
  const careMap = { Sad: "Sit with them and listen for a while. Do not try to fix it, just let them feel you are there.", Angry: "Do not argue right now. Talk calmly after some time.", Stressed: "Give them tea or water, and ask what you can do to lighten today’s load.", Tired: "Let them rest. Take care of the small things yourself.", Unwell: "Check water, food and medicine. Ask if they need a doctor.", Loved: "This is the best moment. Do not forget a small reply or a hug.", Happy: "Share the happiness, ask what is special today.", Okay: "A normal day. A small check-in is enough." };
  const care = document.createElement("div"); care.className = "care";
  care.textContent = "💛 " + (careMap[moodName(m.mood)] || "Koode undennu ariyikku.");
  box.append(care);
  const s = document.createElement("small"); s.style.color = "var(--mute)"; s.textContent = new Date(m.created_at).toLocaleString(); box.append(s);
}

/* ---------- PERIOD TRACKER + MOOD HISTORY ---------- */
const DAY = 86400000;
const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAY);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nice = (n) => new Date(n * DAY).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
function el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
function card(id) {
  let c = $(id);
  if (!c) { c = el("div", "", "card"); c.id = id; $("v-mood").querySelector(".scroll").append(c); }
  c.innerHTML = ""; return c;
}
async function loadPeriods() {
  const c = card("period-card");
  c.append(el("h3", "Period tracker"));
  const { data, error } = await sb.from("periods").select("*").eq("couple_id", couple.id).order("start_date", { ascending: false }).limit(12);
  if (error) return c.append(el("div", error.message, "err"));
  c.innerHTML = ""; c.append(el("h3", "Period tracker"));
  // one person's cycle: whoever logged the latest entry
  const rows = data.length ? data.filter((r) => r.user_id === data[0].user_id) : [], last = rows[0];
  if (!last) c.append(el("p", "No dates yet. Add the first day of the last period."));
  else {
    const gaps = rows.slice(0, -1).map((r, i) => dayNum(r.start_date) - dayNum(rows[i + 1].start_date)).filter((g) => g >= 15 && g <= 60);
    const cycle = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 28;
    const start = dayNum(last.start_date), next = start + cycle, now = dayNum(today()), left = next - now;
    c.append(el("p", (last.user_id === user.id ? "You" : partner.name || "Partner") + " · last started " + nice(start) + (last.end_date ? ", ended " + nice(dayNum(last.end_date)) : "")));
    if (!last.end_date && now - start < 10) c.append(el("p", "Day " + (now - start + 1) + " of period"));
    c.append(el("p", "Next expected: " + nice(next) + (left > 0 ? " (in " + left + " days)" : left === 0 ? " (today)" : " (" + -left + " days late)")));
    const strip = el("div", "", "cycle-strip");
    for (let i = 0; i < cycle; i++) {
      const d = start + i, span = el("span", String(new Date(d * DAY).getUTCDate()));
      const periodLen = last.end_date ? dayNum(last.end_date) - start + 1 : 5;
      if (i < periodLen) span.className = "period";
      if (d === next) span.className = "expected";
      if (d === now) span.classList.add("today");
      span.title = nice(d); strip.append(span);
    }
    c.append(strip);
    c.append(el("p", "Cycle day " + Math.min(now - start + 1, cycle) + " of about " + cycle + " days."));
    const s = el("small", "Estimate only, using a " + cycle + "-day cycle. Not for preventing or planning pregnancy."); s.style.color = "var(--mute)"; c.append(s);
  }
  const input = el("input", "", "field"); input.type = "date"; input.max = today(); input.value = today(); c.append(input);
  const button = (label, fn) => { const b = el("button", label, "btn ghost"); b.style.marginBottom = "8px"; b.onclick = async () => { if (!input.value) return; b.disabled = true; const r = await fn(input.value); b.disabled = false; if (r.error) return toast(r.error.message); loadPeriods(); }; c.append(b); };
  button("Period started on this date", (d) => sb.from("periods").upsert({ couple_id: couple.id, user_id: user.id, start_date: d }, { onConflict: "user_id,start_date" }));
  if (last && last.user_id === user.id) {
    button("Period ended on this date", (d) => d < last.start_date ? { error: { message: "End date is before the start date" } } : sb.from("periods").update({ end_date: d }).eq("id", last.id));
    button("Delete last entry", () => confirm("Delete the last entry?") ? sb.from("periods").delete().eq("id", last.id) : {});
  }
}
async function loadMoodHistory() {
  const { data } = await sb.from("moods").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }).limit(14);
  const c = card("mood-history");
  c.append(el("h3", "Feelings history"));
  if (!data || !data.length) return c.append(el("p", "Nothing yet"));
  data.forEach((m) => c.append(el("p", new Date(m.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " · " + (m.user_id === user.id ? "You" : partner.name || "Partner") + " · " + moodName(m.mood) + (m.tags && m.tags.length ? " · " + m.tags.join(", ") : ""))));
}
async function refreshMoodTab() {
  if (!couple || !couple.user_b) {
    renderPartnerMood(null);
    const c = card("period-card"); c.append(el("h3", "Period tracker"), el("p", "Connect with your partner to save dates. Connect in the Profile tab."));
    const h = card("mood-history"); h.append(el("h3", "Feelings history"), el("p", "Partner connect cheythal feelings ivide kaanam."));
    return;
  }
  await loadPartnerMood(); await loadMoodHistory(); await loadPeriods();
}

/* ---------- ASSISTANT ---------- */
let aiHistory = [];
/* AI chats clear after a rolling 24 hours; a compact memory note is kept
   server-side. The UI only ever shows the last 24h, and opening the app
   triggers the backend cleanup (summarise to memory, then delete raw). */
const aiCutoff = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
let aiCleanupAt = 0;
async function cleanupAIChats() {
  if (!user || Date.now() - aiCleanupAt < 10 * 60 * 1000) return;
  aiCleanupAt = Date.now();
  try {
    const { count } = await sb.from("assistant_messages").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).in("role", ["user", "assistant"]).lt("created_at", aiCutoff());
    if (count > 0) await sb.functions.invoke("assistant", { body: { action: "cleanup" } });
  } catch (e) { /* cleanup retries next open; UI already hides old chats */ }
}
async function loadAI() {
  const { data } = await sb.from("assistant_messages").select("*").eq("user_id", user.id)
    .in("role", ["user", "assistant"]).gte("created_at", aiCutoff())
    .order("created_at", { ascending: false }).limit(30);
  aiHistory = (data || []).reverse().map((r) => ({ role: r.role, content: r.content }));
  cleanupAIChats();
  $("ai-log").innerHTML = "";
  if (!aiHistory.length) aiBubble("them", "Hi, what is on your mind? Tell me, I am listening.");
  renderAIChips();
  aiHistory.forEach((h) => aiBubble(h.role === "user" ? "me" : "them", h.content));
  scrollBottom("ai-log");
}
function aiBubble(who, text) {
  const d = document.createElement("div"); d.className = "msg " + who; d.textContent = text;
  $("ai-log").appendChild(d); scrollBottom("ai-log"); return d;
}
let aiBusy = false;
function renderAIChips() {
  const box = $("ai-chips"); if (!box) return; box.innerHTML = "";
  ["I want to tell my partner something, but I cannot explain it well", "I am feeling a little sad", "We have a small issue between us", "Write a good message for my partner"].forEach((t) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = t;
    b.onclick = () => { if (aiBusy) return; aiBubble("me", t); askAI({ text: t }, false); };
    box.appendChild(b);
  });
}
async function askAI(payload, spoken) {
  if (aiBusy) return; aiBusy = true;
  const sendBtn = $("ai-send"); if (sendBtn) sendBtn.disabled = true;
  const wait = aiBubble("them", "…");
  const { data, error } = await sb.functions.invoke("assistant", { body: { ...payload, history: aiHistory } });
  if (error || !data || data.error) {
    let why = (data && data.error) || (error && error.message) || "error";
    try { const j = await error.context.json(); why = `${error.context.status}: ${j.error || j.message || why}`; } catch (e) {}
    wait.textContent = "Sorry, I could not reply just now. Please try once more."; aiBusy = false; if (sendBtn) sendBtn.disabled = false; return;
  }
  wait.textContent = data.reply;
  const note = (data.partner_message || "").trim();
  if (couple && note) {
    const box = document.createElement("div"); box.className = "msg them"; box.style.maxWidth = "92%";
    const title = document.createElement("b"); title.textContent = "Review before sending to " + (partner.name || "your partner");
    const edit = document.createElement("textarea"); edit.className = "review"; edit.rows = 4; edit.value = note;
    const actions = document.createElement("div"); actions.className = "review-actions";
    const mk = (label, fn) => { const btn = document.createElement("button"); btn.className = "chip"; btn.textContent = label; btn.onclick = fn; actions.append(btn); return btn; };
    const send = mk("Send to partner", async () => {
      const finalNote = edit.value.trim(); if (!finalNote) return toast("The message is empty");
      send.disabled = true;
      if (await sendMsg({ kind: "text", body: finalNote })) { send.textContent = "Sent ✓"; edit.disabled = true; toast("Sent"); }
      else send.disabled = false;
    });
    mk("Regenerate", async () => { box.remove(); actions.remove(); await askAI({ text: "I want to tell my partner this. Please write it again in a better way: " + (data.transcript || payload.text || "") }, false); });
    mk("Cancel", () => { box.remove(); actions.remove(); });
    box.append(title, edit); wait.after(box); box.after(actions); scrollBottom("ai-log");
  }
  if (payload.audio_b64) { const last = [...$("ai-log").querySelectorAll(".msg.me")].pop(); if (last) last.textContent = data.transcript; }
  aiHistory.push({ role: "user", content: data.transcript }, { role: "assistant", content: data.reply });
  await sb.from("assistant_messages").insert([{ user_id: user.id, role: "user", content: data.transcript }, { user_id: user.id, role: "assistant", content: data.reply }]);
  if (spoken && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(data.reply); u.lang = /[\u0D00-\u0D7F]/.test(data.reply) ? "ml-IN" : "en-IN"; speechSynthesis.speak(u); }
  aiBusy = false; if (sendBtn) sendBtn.disabled = false;
}
$("ai-send").onclick = async () => {
  const text = $("ai-text").value.trim(); if (!text) return;
  $("ai-text").value = ""; autosize($("ai-text"));
  aiBubble("me", text); await askAI({ text }, false);
};
$("ai-mic").onclick = async () => {
  if (!rec) return startRec($("ai-mic"));
  const blob = await stopRec();
  if (blob.size < 1000) return;
  const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.readAsDataURL(blob); });
  aiBubble("me", "Voice message…");
  await askAI({ audio_b64: b64, mime: blob.type }, true);
};

/* ---------- REALTIME ---------- */
function subscribeAll() {
  chatSub = sb.channel("msgs").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `couple_id=eq.${couple.id}` },
    async (pl) => { if (pl.new.sender_id !== user.id) { await addMsg(pl.new); scrollBottom("chat"); markSeen(); } })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `couple_id=eq.${couple.id}` },
    (pl) => setStatus(pl.new)).subscribe((status) => { if (status === "SUBSCRIBED") sync(); });
  moodSub = sb.channel("moods").on("postgres_changes", { event: "INSERT", schema: "public", table: "moods", filter: `couple_id=eq.${couple.id}` },
    (pl) => { if (pl.new.user_id === partner.id) { renderPartnerMood(pl.new); toast((partner.name || "Partner") + ": " + moodName(pl.new.mood)); } }).subscribe();
}

setInterval(() => { if (user) { cleanupAIChats(); if (document.getElementById("v-ai")?.classList.contains("on")) loadAI(); } }, 30 * 60 * 1000);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  const hadController = !!navigator.serviceWorker.controller;
  let swReloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController && !swReloaded) { swReloaded = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js?v=20261230b").then((r) => r.update()).catch(() => {});
}
boot();
})();

$("fb-send").onclick=()=>{const text=$("fb-text").value.trim(); if(!text)return toast("Write feedback first"); const subject=encodeURIComponent("DUO feedback: "+$("fb-type").value+" ("+$("fb-rating").value+"/5)"); const body=encodeURIComponent(text+"\n\nFrom: "+(user&&user.email||"DUO user")); location.href="mailto:shameemkarattuchali@gmail.com?subject="+subject+"&body="+body;};

document.querySelector(".head-center").onclick=()=>{const m=document.createElement("div");m.className="partner-modal";const c=document.createElement("div");c.className="partner-card";const src=document.querySelector("#h-av img")?.src||partner.avatar_url; if(src){const i=document.createElement("img");i.src=src;c.append(i);}const h=document.createElement("h2");h.textContent=partner.name||"Partner";const p=document.createElement("p");p.textContent="Your person in DUO · connected"; const mood=document.createElement("p"); mood.textContent="Tap Chat to talk, Home for memories, Mood to see how she feels today."; const b=document.createElement("button");b.className="btn";b.textContent="Close";b.onclick=()=>m.remove();c.append(h,p,mood,b);m.append(c);m.onclick=e=>{if(e.target===m)m.remove();};document.body.append(m);};


$("menu-btn").onclick=()=>$("side-menu").classList.toggle("on");
document.querySelectorAll("#side-menu button").forEach(b=>b.onclick=()=>{document.querySelector(`nav button[data-v="${b.dataset.go.slice(2)}"]`)?.click();$("side-menu").classList.remove("on");});
$("back-btn").onclick=()=>{const cur=document.querySelector(".view.on")?.id; document.querySelector(`nav button[data-v="${cur==="v-chat"?"home":"chat"}"]`)?.click();};
