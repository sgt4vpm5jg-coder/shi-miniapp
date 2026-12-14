// TASTE BY: учёт просмотров страницы и переходов в магазин (этап 3).
// Запрос уходит с keepalive, чтобы не потеряться, если браузер сразу открывает магазин в этой же вкладке.
const TBStat = (() => {
  const call = (fn, body) => {
    try {
      return fetch(TB.SB_URL + "/rest/v1/rpc/" + fn, {
        method: "POST", keepalive: true,
        headers: { apikey: TB.SB_KEY, "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => {});
    } catch { return Promise.resolve(); }
  };
  // Откуда пришли: по браузеру внутри приложения или по адресу предыдущей страницы
  function src() {
    const ua = navigator.userAgent || "";
    if (/Instagram/i.test(ua)) return "instagram";
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "facebook";
    if (/TikTok|musical_ly|Bytedance/i.test(ua)) return "tiktok";
    if (/Telegram/i.test(ua)) return "telegram";
    let h = "";
    try { h = new URL(document.referrer).hostname.toLowerCase(); } catch {}
    if (!h || h === location.hostname) return "direct";
    const map = [["instagram", "instagram"], ["t.me", "telegram"], ["telegram", "telegram"], ["tiktok", "tiktok"], ["vk.com", "vk"], ["vk.ru", "vk"],
      ["youtube", "youtube"], ["youtu.be", "youtube"], ["pinterest", "pinterest"], ["facebook", "facebook"], ["google.", "google"], ["yandex.", "yandex"], ["ya.ru", "yandex"]];
    for (const [k, v] of map) if (h.includes(k)) return v;
    return "other";
  }
  // Один просмотр за сессию браузера (сервер дополнительно считает человека раз в день)
  function view(handle) {
    const k = "tb_v_" + handle;
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch {}
    return call("track_view", { h: handle, src: src() });
  }
  function click(id) { if (id) return call("track_click", { item: id }); }
  const SRC = { instagram: "Instagram", telegram: "Telegram", tiktok: "TikTok", vk: "ВКонтакте", youtube: "YouTube", pinterest: "Pinterest",
    facebook: "Facebook", google: "Google", yandex: "Яндекс", direct: "Прямые заходы и мессенджеры", other: "Другие сайты" };
  return { view, click, src, SRC };
})();
