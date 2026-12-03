// Webhook бота @shi_media_bot.
// 1) /start: приветствие (обложка SHI + кнопки разделов).
// 2) Приёмная (30.11): клиент пишет боту или отправляет корзину из приложения,
//    всё попадает в рабочую группу с темами: одна ветка на клиента.
//    Ответ менеджера в ветке бот передаёт клиенту от имени SHI.
//    Сообщение в ветке, которое начинается с точки, клиенту не уходит (заметка для своих).
// Токен из секрета SHI_BOT_TOKEN. Запросы от Telegram проверяются по заголовку secret_token.
// Заказ из приложения (?order=1) проверяется по подписи initData, цены берутся из базы.
const TOKEN = Deno.env.get("SHI_BOT_TOKEN") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const APP = "https://sgt4vpm5jg-coder.github.io/shi-miniapp/";
const ORIGINS = ["https://sgt4vpm5jg-coder.github.io"];
// 26.11: обложка с цветком по её макету вместо кадра с девушкой
const COVER = APP + "media/bot/shi_bot_banner_1280x720.jpg";
const BOT_ID = Number(TOKEN.split(":")[0] || 0);
// 01.12: направления заявок. Метка в сообщении (по нажатию в группе видны все такие заявки) и значок в названии ветки.
type Src = "shop" | "buyer" | "vip" | "other";
const TAG: Record<Src, string> = { shop: "#магазин", buyer: "#байер", vip: "#vip", other: "#вопрос" };
const ICON: Record<Src | "direct", string> = { shop: "🛍", buyer: "✈️", vip: "💎", other: "💬", direct: "💬" };
// 03.12: откуда пришёл клиент. Ссылка t.me/shi_media_bot?start=ig → в его ветке метка #instagram.
const FROM: Record<string, [string, string]> = { ig: ["#instagram", "Instagram"], tg: ["#канал", "Telegram-канал"], app: ["#приложение", "приложение SHI"], site: ["#сайт", "сайт"] };
const ALIAS: Record<string, string> = { instagram: "ig", inst: "ig", insta: "ig", channel: "tg", telegram: "tg", kanal: "tg", miniapp: "app", web: "site" };
const fromCode = (raw: unknown) => { const x = String(raw || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16); const k = ALIAS[x] || x; return FROM[k] ? k : ""; };
const fromLine = (code?: string | null) => (code && FROM[code] ? `Откуда: ${FROM[code][1]} ${FROM[code][0]}` : "");

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] as string));
const rub = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " ₽";

async function secret(): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode("shi:" + TOKEN));
  return hex(d).slice(0, 48);
}
async function tg(method: string, body: unknown) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return await r.json();
  } catch (e) { return { ok: false, description: "network: " + String(e).slice(0, 80) }; }
}
async function settings(): Promise<Record<string, string>> {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/settings?select=key,value`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    const j = await r.json();
    const o: Record<string, string> = {};
    for (const x of j || []) o[x.key] = x.value;
    return o;
  } catch { return {}; }
}
// Закрытые таблицы desk_* (только service role).
async function sdb(path: string, init: RequestInit = {}) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "content-type": "application/json", Prefer: "return=representation", ...((init.headers as Record<string, string>) || {}) },
    });
    const t = await r.text();
    return { ok: r.ok, data: t ? JSON.parse(t) : null };
  } catch { return { ok: false, data: null }; }
}
async function deskConf(): Promise<Record<string, string>> {
  const r = await sdb("desk_config?select=key,value");
  const o: Record<string, string> = {};
  for (const x of r.data || []) o[x.key] = x.value;
  return o;
}
async function deskChatId(): Promise<number> {
  const r = await sdb("desk_config?select=key,value&key=eq.chat_id");
  const v = Number(r.data?.[0]?.value || 0);
  return Number.isFinite(v) ? v : 0;
}
type Client = { tg_id: number; topic_id: number | null; greeted_at: string | null; last_order_at: string | null; orders: number; src?: string | null };
type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };

async function getClient(id: number): Promise<Client | null> {
  await sdb("desk_clients", { method: "POST", body: JSON.stringify({ tg_id: id }), headers: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
  const r = await sdb(`desk_clients?select=*&tg_id=eq.${id}`);
  return r.data?.[0] ?? null;
}
const userName = (u: TgUser) => (`${u.first_name || ""} ${u.last_name || ""}`.trim() || "Клиент");
const userLink = (u: TgUser) => `<a href="tg://user?id=${u.id}">${esc(userName(u))}</a>${u.username ? " @" + esc(u.username) : ""}`;

// Ветка клиента: берём готовую или создаём. Если две заявки пришли разом, лишняя ветка удаляется.
const topicName = (u: TgUser, src: Src | "direct") => (ICON[src] + " " + userName(u) + (u.username ? " @" + u.username : "")).slice(0, 120);
async function ensureTopic(chat: number, u: TgUser, c: Client, src: Src | "direct" = "direct"): Promise<number | null> {
  if (c.topic_id) return c.topic_id;
  const name = topicName(u, src);
  const t = await tg("createForumTopic", { chat_id: chat, name });
  const id = Number(t?.result?.message_thread_id || 0);
  if (!t.ok || !id) { console.log("desk topic fail", String(t.description || "").slice(0, 120)); return null; }
  const claim = await sdb(`desk_clients?tg_id=eq.${u.id}&topic_id=is.null`, { method: "PATCH", body: JSON.stringify({ topic_id: id }) });
  if (!claim.data?.length) {
    await tg("deleteForumTopic", { chat_id: chat, message_thread_id: id });
    const again = await sdb(`desk_clients?select=topic_id&tg_id=eq.${u.id}`);
    return Number(again.data?.[0]?.topic_id || 0) || null;
  }
  c.topic_id = id;
  await tg("sendMessage", {
    chat_id: chat, message_thread_id: id, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    text: `👤 ${userLink(u)}\n${c.src && FROM[c.src] ? fromLine(c.src) + "\n" : ""}Клиент SHI. Отвечайте в этой ветке, ответ уйдёт клиенту от имени SHI.\nСообщение с точкой в начале клиент не увидит, это заметка для своих.`,
  });
  return id;
}
const threadGone = (d: unknown) => /thread not found|topic_deleted|topic_closed|message thread/i.test(String(d || ""));
// Отправка в ветку клиента. Если ветку удалили, создаём новую и повторяем один раз.
// Перед отправкой проверяем, что ветка жива: в удалённую ветку Telegram молча кладёт сообщение в общий раздел.
// Заодно закрытая менеджером ветка открывается заново, когда клиент пишет снова.
async function toTopic(chat: number, u: TgUser, c: Client, send: (thread: number) => Promise<{ ok: boolean; description?: string }>, src: Src | "direct" = "direct") {
  if (c.topic_id) {
    const probe = await tg("reopenForumTopic", { chat_id: chat, message_thread_id: c.topic_id });
    const d = String(probe.description || "");
    if (!probe.ok && !/not_modified/i.test(d)) {
      console.log("desk probe", d.slice(0, 100));
      if (/invalid|not found|deleted/i.test(d)) {
        await sdb(`desk_clients?tg_id=eq.${u.id}&topic_id=eq.${c.topic_id}`, { method: "PATCH", body: JSON.stringify({ topic_id: null }) });
        c.topic_id = null;
      }
    }
  }
  for (let i = 0; i < 2; i++) {
    const thread = await ensureTopic(chat, u, c, src);
    if (!thread) return { ok: false, description: "no topic" };
    const r = await send(thread);
    if (r.ok) return r;
    if (i === 0 && threadGone(r.description)) {
      await sdb(`desk_clients?tg_id=eq.${u.id}&topic_id=eq.${thread}`, { method: "PATCH", body: JSON.stringify({ topic_id: null }) });
      c.topic_id = null;
      continue;
    }
    return r;
  }
  return { ok: false, description: "retry" };
}

// Проверка подписи Telegram WebApp initData.
async function checkInit(initData: string): Promise<TgUser | null> {
  try {
    if (!initData || initData.length > 4096) return null;
    const p = new URLSearchParams(initData);
    const hash = p.get("hash");
    if (!hash) return null;
    p.delete("hash");
    const data = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
    const k1 = await crypto.subtle.importKey("raw", enc.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sk = await crypto.subtle.sign("HMAC", k1, enc.encode(TOKEN));
    const k2 = await crypto.subtle.importKey("raw", sk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = hex(await crypto.subtle.sign("HMAC", k2, enc.encode(data)));
    if (sig.length !== hash.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ hash.charCodeAt(i);
    if (diff) return null;
    const auth = Number(p.get("auth_date") || 0);
    if (!auth || Date.now() / 1000 - auth > 86400) return null;
    const u = JSON.parse(p.get("user") || "null");
    return u && Number.isFinite(Number(u.id)) ? { id: Number(u.id), first_name: u.first_name, last_name: u.last_name, username: u.username } : null;
  } catch { return null; }
}

type Item = { id: string; qty: number };
type Product = { id: string; title: string; brand: string | null; price: number | null; is_gift: boolean; photos: string[] };

async function handleOrder(req: Request, json: (o: unknown, s?: number) => Response): Promise<Response> {
  const body = await req.json().catch(() => null);
  if (!body) return json({ ok: false, error: "bad" }, 400);
  const u = await checkInit(String(body.initData || ""));
  if (!u) return json({ ok: false, error: "auth" }, 401);
  const chat = await deskChatId();
  if (!chat) return json({ ok: false, error: "off" }, 503);
  const kind = body.kind === "ask" ? "ask" : body.kind === "note" ? "note" : "order";
  const src: Src = kind !== "note" ? "shop" : (["buyer", "vip"].includes(body.src) ? body.src : "other");
  const comment = String(body.comment || "").trim().slice(0, 1000);
  const seen = new Set<string>();
  const items: Item[] = [];
  for (const x of Array.isArray(body.items) ? body.items.slice(0, 60) : []) {
    const id = String(x?.id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, qty: Math.min(20, Math.max(1, Math.floor(Number(x?.qty) || 1))) });
    if (items.length >= 30) break;
  }
  if (kind !== "note" && !items.length) return json({ ok: false, error: "empty" }, 400);
  if (kind !== "order" && !comment) return json({ ok: false, error: "empty" }, 400);

  let rows: { p: Product; qty: number }[] = [];
  if (kind !== "note") {
    const pr = await fetch(`${SUPABASE_URL}/rest/v1/products?select=id,title,brand,price,is_gift,photos&visible=eq.true&id=in.(${items.map((i) => i.id).join(",")})`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    const found: Product[] = pr.ok ? await pr.json() : [];
    const byId = new Map(found.map((p) => [p.id, p]));
    rows = items.filter((i) => byId.has(i.id)).map((i) => ({ p: byId.get(i.id)!, qty: kind === "ask" ? 1 : i.qty }));
    if (!rows.length) return json({ ok: false, error: "gone" }, 400);
  }

  const c = await getClient(u.id);
  if (!c) return json({ ok: false, error: "db" }, 500);
  if (c.last_order_at && Date.now() - Date.parse(c.last_order_at) < 15000) return json({ ok: false, error: "wait" }, 429);

  let total = 0, byRequest = 0;
  const lines = rows.map(({ p, qty }, i) => {
    let price: string;
    if (p.price == null) { price = p.is_gift ? "подарок" : "цена по запросу"; byRequest++; }
    else { total += p.price * qty; price = rub(p.price * qty); }
    return `${rows.length > 1 ? `${i + 1}. ` : ""}${esc((p.brand ? p.brand + " " : "") + p.title)}${qty > 1 ? ` × ${qty}` : ""} · ${price}`;
  });
  const sum = kind === "order" ? `\n<b>Итого: ${rub(total)}</b>${byRequest ? " + позиции по запросу" : ""}` : "";
  const note = comment ? `\n\n💬 ${esc(comment)}` : "";
  const head = (kind === "order" ? "🛍 <b>Заказ из приложения</b>" : kind === "ask" ? "❓ <b>Вопрос о товаре</b>"
    : src === "vip" ? "💎 <b>Заявка SHI BUYER VIP</b>" : src === "buyer" ? "✈️ <b>Заявка SHI BUYER</b>" : "✉️ <b>Сообщение из приложения</b>") + " " + TAG[src];
  const topicText = kind === "note" ? `${head}\n${esc(comment)}` : `${head}\n${lines.join("\n")}${sum}${note}`;
  const pmHead = kind === "order" ? "<b>Заказ принят</b> ✨" : kind === "ask" ? "<b>Вопрос передали менеджеру SHI</b> ✨" : "<b>Сообщение передали менеджеру SHI</b> ✨";
  const pmBody = kind === "note" ? esc(comment) : `${lines.join("\n")}${sum}${note}`;

  const sent = await toTopic(chat, u, c, (thread) => tg("sendMessage", {
    chat_id: chat, message_thread_id: thread, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    text: topicText,
  }), src);
  // VIP-заявка от клиента, у которого ветка уже была: значок ветки меняем на 💎, чтобы VIP было видно в списке
  if (sent.ok && src === "vip" && c.topic_id) await tg("editForumTopic", { chat_id: chat, message_thread_id: c.topic_id, name: topicName(u, "vip") });
  if (!sent.ok) { console.log("desk order fail", String(sent.description || "").slice(0, 120)); return json({ ok: false, error: "send" }, 502); }
  // Дальше три дела разом: отметка в базе, фото товаров в ветку (первое фото каждого, до 10) и подтверждение клиенту.
  const photos = rows.map((r) => (r.p.photos || [])[0]).filter((x) => /^https:\/\//.test(String(x || ""))).slice(0, 10);
  const tail = kind === "order"
    ? "Менеджер SHI ответит вам здесь. Если есть вопросы, пишите прямо в этот чат."
    : "Ответим вам здесь, в этом чате.";
  const [, , pm] = await Promise.all([
    sdb(`desk_clients?tg_id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ last_order_at: new Date().toISOString(), orders: (c.orders || 0) + 1 }), headers: { Prefer: "return=minimal" } }),
    !c.topic_id || !photos.length ? Promise.resolve(null)
      : photos.length === 1 ? tg("sendPhoto", { chat_id: chat, message_thread_id: c.topic_id, photo: photos[0] })
      : tg("sendMediaGroup", { chat_id: chat, message_thread_id: c.topic_id, media: photos.map((ph) => ({ type: "photo", media: ph })) }),
    tg("sendMessage", { chat_id: u.id, parse_mode: "HTML", link_preview_options: { is_disabled: true }, text: `${pmHead}\n\n${pmBody}\n\n${tail}` }),
  ]);
  if (!pm.ok && c.topic_id) {
    await tg("sendMessage", {
      chat_id: chat, message_thread_id: c.topic_id, parse_mode: "HTML",
      text: `⚠️ Клиент ещё не открыл чат с ботом, ответ из этой ветки до него не дойдёт. Напишите ему напрямую: ${userLink(u)}`,
    });
  }
  return json({ ok: true, pm: !!pm.ok });
}

// Сообщение менеджера в ветке → клиенту.
// deno-lint-ignore no-explicit-any
async function fromDesk(m: any, chat: number) {
  if (m.from?.id === BOT_ID) return;
  if (!m.message_thread_id || !m.is_topic_message) return; // общий раздел группы: только для своих
  if (m.forum_topic_created || m.forum_topic_edited || m.forum_topic_closed || m.forum_topic_reopened || m.new_chat_members || m.left_chat_member || m.pinned_message) return;
  if (String(m.text || m.caption || "").trimStart().startsWith(".")) return; // заметка для своих
  const r = await sdb(`desk_clients?select=tg_id&topic_id=eq.${Number(m.message_thread_id)}`);
  const to = Number(r.data?.[0]?.tg_id || 0);
  if (!to) return;
  const c = await tg("copyMessage", { chat_id: to, from_chat_id: chat, message_id: m.message_id });
  if (c.ok) {
    await tg("setMessageReaction", { chat_id: chat, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👌" }] });
  } else {
    await tg("sendMessage", {
      chat_id: chat, message_thread_id: m.message_thread_id, reply_parameters: { message_id: m.message_id },
      text: "⚠️ Не доставлено. Клиент ещё не открыл чат с ботом или остановил его.",
    });
  }
}

// 03.12: комментарии из группы обсуждений канала → одна ветка «Комментарии канала» в рабочей группе.
// Менеджер видит автора, текст и кнопку, которая открывает сам комментарий. Отвечают там же, под постом.
const COMMENTS_TOPIC = "💬 Комментарии канала";
async function commentsTopic(chat: number, conf: Record<string, string>, fresh = false): Promise<number | null> {
  const have = Number(conf.comments_topic_id || 0);
  if (have && !fresh) return have;
  const t = await tg("createForumTopic", { chat_id: chat, name: COMMENTS_TOPIC });
  const id = Number(t?.result?.message_thread_id || 0);
  if (!t.ok || !id) { console.log("comments topic fail", String(t.description || "").slice(0, 120)); return null; }
  if (fresh) {
    await sdb("desk_config?key=eq.comments_topic_id", { method: "PATCH", body: JSON.stringify({ value: String(id) }), headers: { Prefer: "return=minimal" } });
  } else {
    const ins = await sdb("desk_config", { method: "POST", body: JSON.stringify({ key: "comments_topic_id", value: String(id) }), headers: { Prefer: "resolution=ignore-duplicates,return=representation" } });
    if (!ins.data?.length) { // вторую ветку, созданную одновременно, убираем
      await tg("deleteForumTopic", { chat_id: chat, message_thread_id: id });
      const again = await sdb("desk_config?select=value&key=eq.comments_topic_id");
      return Number(again.data?.[0]?.value || 0) || null;
    }
  }
  conf.comments_topic_id = String(id);
  await tg("sendMessage", { chat_id: chat, message_thread_id: id, text: "Сюда приходят комментарии из группы канала. Кнопка под сообщением открывает сам комментарий, отвечайте там. Сообщения в этой ветке никуда не уходят." });
  return id;
}
// deno-lint-ignore no-explicit-any
async function fromComments(m: any, chat: number, conf: Record<string, string>) {
  if (m.is_automatic_forward) return; // сам пост канала, не комментарий
  if (m.new_chat_members || m.left_chat_member || m.pinned_message || m.new_chat_title || m.new_chat_photo || m.delete_chat_photo || m.video_chat_started || m.video_chat_ended || m.forum_topic_created) return;
  if (m.from?.id === BOT_ID) return;
  if (m.sender_chat) return; // пишут от имени канала или группы: это свои
  if (!m.from?.id || m.from.is_bot) return;
  const u: TgUser = { id: m.from.id, first_name: m.from.first_name, last_name: m.from.last_name, username: m.from.username };
  const body = String(m.text || m.caption || "").slice(0, 3000);
  const thread = Number(m.message_thread_id || 0);
  const base = m.chat.username ? `https://t.me/${m.chat.username}/` : `https://t.me/c/${String(m.chat.id).replace(/^-100/, "")}/`;
  const link = base + m.message_id + (thread ? `?thread=${thread}` : "");
  const send = (topic: number) => tg("sendMessage", {
    chat_id: chat, message_thread_id: topic, parse_mode: "HTML", link_preview_options: { is_disabled: true },
    text: `💬 <b>Комментарий в канале</b> #канал\n${userLink(u)}${body ? "\n\n" + esc(body) : ""}`,
    reply_markup: { inline_keyboard: [[{ text: "Открыть комментарий", url: link }]] },
  });
  let topic = await commentsTopic(chat, conf);
  if (!topic) return;
  // В удалённую ветку Telegram молча кладёт сообщение в общий раздел, поэтому сначала проверяем, что ветка жива.
  const probe = await tg("reopenForumTopic", { chat_id: chat, message_thread_id: topic });
  if (!probe.ok && /invalid|not found|deleted/i.test(String(probe.description || ""))) { topic = await commentsTopic(chat, conf, true); if (!topic) return; }
  let r = await send(topic);
  if (!r.ok && threadGone(r.description)) { topic = await commentsTopic(chat, conf, true); if (!topic) return; r = await send(topic); }
  if (!r.ok) { console.log("comments fail", String(r.description || "").slice(0, 120)); return; }
  if (!m.text) await tg("copyMessage", { chat_id: chat, message_thread_id: topic, from_chat_id: m.chat.id, message_id: m.message_id }); // фото, видео, стикер
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const origin = req.headers.get("origin") || "";
  const cors: Record<string, string> = ORIGINS.includes(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type, authorization, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "86400", vary: "Origin" }
    : {};
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...cors } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!TOKEN) return json({ ok: false, error: "SHI_BOT_TOKEN is not set" }, 500);

  if (req.method === "GET" && url.searchParams.get("setup") === "1") {
    const hook = `${SUPABASE_URL}/functions/v1/shi-bot`;
    const r = await tg("setWebhook", { url: hook, secret_token: await secret(), allowed_updates: ["message"], drop_pending_updates: true });
    const c = await tg("setMyCommands", { commands: [{ command: "start", description: "Открыть SHI" }] });
    const me = await tg("getMe", {});
    return json({ ok: r.ok, description: r.description, commands: c.ok, bot: me?.result?.username });
  }
  if (req.method !== "POST") return new Response("ok");
  if (url.searchParams.get("order") === "1") {
    try { return await handleOrder(req, json); } catch (e) { console.log("desk order error", String(e).slice(0, 160)); return json({ ok: false, error: "server" }, 500); }
  }
  if (req.headers.get("x-telegram-bot-api-secret-token") !== (await secret())) return new Response("forbidden", { status: 403 });

  const update = await req.json().catch(() => null);
  const m = update?.message;
  if (!m?.chat?.id) return new Response("ok");
  try {
    const conf = await deskConf();
    const chat = Number(conf.chat_id || 0) || 0;
    if (m.chat.type !== "private") {
      if (chat && m.chat.id === chat) await fromDesk(m, chat);
      else if (chat && Number(conf.comments_chat_id || 0) === m.chat.id) await fromComments(m, chat, conf);
      return new Response("ok");
    }
    const text = String(m.text || "").trim();
    const s = await settings();
    const contact = (s.contact_username || "zakaz_sb").replace(/^@/, "");
    const insta = s.instagram_url || "https://instagram.com/shi.with.me";
    const app = (sec?: string) => ({ url: sec ? `${APP}?s=${sec}` : APP });

    if (text.startsWith("/start")) {
      const kb = { inline_keyboard: [
        [{ text: "✦ Открыть SHI", web_app: app() }],
        [{ text: "SHI SHOP", web_app: app("shop") }, { text: "SHI BUYER", web_app: app("buyer") }],
        [{ text: "SHI PARTNERS", web_app: app("partners") }, { text: "Instagram", url: insta }],
      ] };
      const caption = "<b>SHI</b> · <i>independent beauty media</i>\nМедиа, косметика и байер в одном приложении.";
      const r = await tg("sendPhoto", { chat_id: m.chat.id, photo: COVER, caption, parse_mode: "HTML", reply_markup: kb });
      if (!r.ok) await tg("sendMessage", { chat_id: m.chat.id, text: caption, parse_mode: "HTML", reply_markup: kb });
      // Пришёл по ссылке с меткой (Instagram, канал…): запоминаем источник и зовём написать менеджеру.
      const code = fromCode(text.split(/\s+/)[1]);
      if (code && chat && m.from?.id && !m.from.is_bot) {
        const c = await getClient(m.from.id);
        if (c && c.src !== code) {
          await sdb(`desk_clients?tg_id=eq.${m.from.id}`, { method: "PATCH", body: JSON.stringify({ src: code }), headers: { Prefer: "return=minimal" } });
          if (c.topic_id) await tg("sendMessage", { chat_id: chat, message_thread_id: c.topic_id, text: `↪️ Клиент пришёл по ссылке. ${fromLine(code)}` });
        }
        await tg("sendMessage", { chat_id: m.chat.id, text: "Здравствуйте! Напишите ваш вопрос прямо сюда, менеджер SHI ответит вам в этом чате." });
      }
      return new Response("ok");
    }
    if (text === "/desk_test") { // проверка нового вида «магазин первым» до включения для всех
      await tg("sendMessage", { chat_id: m.chat.id, text: "Новый вид SHI (тест)", reply_markup: { inline_keyboard: [[{ text: "Открыть", web_app: { url: `${APP}?home=shop` } }]] } });
      return new Response("ok");
    }
    // Приёмная: любое сообщение клиента уходит в его ветку рабочей группы.
    if (chat && m.from?.id && !m.from.is_bot) {
      const u: TgUser = { id: m.from.id, first_name: m.from.first_name, last_name: m.from.last_name, username: m.from.username };
      const c = await getClient(u.id);
      if (c) {
        const r = await toTopic(chat, u, c, (thread) => tg("copyMessage", { chat_id: chat, message_thread_id: thread, from_chat_id: m.chat.id, message_id: m.message_id }));
        if (r.ok) {
          if (!c.greeted_at || Date.now() - Date.parse(c.greeted_at) > 12 * 3600 * 1000) {
            await tg("sendMessage", { chat_id: m.chat.id, text: "Передали менеджеру SHI. Ответим вам здесь, в этом чате." });
            await sdb(`desk_clients?tg_id=eq.${u.id}`, { method: "PATCH", body: JSON.stringify({ greeted_at: new Date().toISOString() }), headers: { Prefer: "return=minimal" } });
          }
          return new Response("ok");
        }
        console.log("desk forward fail", String(r.description || "").slice(0, 120));
      }
    }
    await tg("sendMessage", {
      chat_id: m.chat.id, parse_mode: "HTML",
      text: `Откройте приложение <b>SHI</b> кнопкой ниже.\nПо вопросам пишите @${contact}.`,
      reply_markup: { inline_keyboard: [[{ text: "✦ Открыть SHI", web_app: app() }]] },
    });
  } catch (e) { console.log("bot error", String(e).slice(0, 160)); }
  return new Response("ok");
});
