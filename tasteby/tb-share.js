// TASTE BY: окно «Поделиться» как у Linktree: ссылка, копирование, QR-код, отправка, куда вставить ссылку.
// Нужен qr.js (TBQR). Работает на странице автора и в кабинете.
const TBShare = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let box = null;

  function ensure() {
    if (box) return box;
    box = document.createElement("div");
    box.className = "shr";
    box.hidden = true;
    box.innerHTML = `<div class="shade" data-x></div><div class="shr-b" role="dialog" aria-modal="true" aria-labelledby="shr-h"></div>`;
    document.body.appendChild(box);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.hidden) close(); });
    return box;
  }
  function close() { if (!box) return; box.hidden = true; document.body.style.overflow = ""; }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    // Запасной путь для старых браузеров и встроенных окон мессенджеров
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }

  // QR в PNG: рисуем клетки прямо на холсте, 16 px на клетку
  function downloadPng(url, name) {
    const m = TBQR.matrix(url, "M"), n = m.length, pad = 4, s = 16, size = (n + pad * 2) * s;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, size, size);
    x.fillStyle = "#111";
    m.forEach((row, r) => row.forEach((dark, col) => { if (dark) x.fillRect((col + pad) * s, (r + pad) * s, s, s); }));
    c.toBlob((b) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }, "image/png");
  }

  const TIPS = `<div class="shr-tips"><b>Куда вставить ссылку</b><ul>
    <li><span>Instagram</span>Профиль → Редактировать профиль → Ссылки → Добавить внешнюю ссылку</li>
    <li><span>Telegram</span>В описание канала или в закреплённый пост</li>
    <li><span>TikTok</span>Профиль → Редактировать профиль → поле «Сайт», если оно у вас есть</li>
    <li><span>Сторис</span>Стикер «Ссылка» в сторис Instagram</li></ul></div>`;

  // o = { url, kind: "page" | "item", name, title, handle, draft }
  function open(o) {
    ensure();
    const item = o.kind === "item";
    const b = box.querySelector(".shr-b");
    b.innerHTML = `<button class="x" data-x aria-label="Закрыть">×</button>
      <h2 id="shr-h">${item ? "Ссылка на находку" : "Поделиться страницей"}</h2>
      <p class="shr-sub">${esc(item ? o.title : o.name)}</p>
      ${o.draft ? `<p class="shr-warn">Страница пока не опубликована: по ссылке её видите только вы. Опубликуйте её в кабинете, тогда ссылка заработает для всех.</p>` : ""}
      <div class="shr-link"><input readonly value="${esc(o.url)}" aria-label="Ссылка"><button class="btn fill sm" data-copy>Скопировать</button></div>
      <div class="shr-qr">${TBQR.svg(o.url, { margin: 2 })}<div><b>QR-код</b><p>${item ? "Наведите камеру телефона, и сразу откроется эта находка." : "Наведите камеру телефона, и откроется ваша страница. Удобно для визиток, упаковки и встреч."}</p><button class="btn sm" data-png>Скачать QR</button></div></div>
      ${navigator.share ? `<button class="btn wide" data-native>Отправить в мессенджер</button>` : ""}
      ${item ? "" : TIPS}
      <p class="shr-help"><a href="help.html#${item ? "item-link" : "share"}">Подробнее в справке</a></p>`;
    box.querySelectorAll("[data-x]").forEach((x) => (x.onclick = close));
    const inp = b.querySelector("input");
    inp.onfocus = () => inp.select();
    const cp = b.querySelector("[data-copy]");
    cp.onclick = async () => {
      const ok = await copy(o.url);
      cp.textContent = ok ? "Скопировано" : "Выделите и скопируйте";
      if (!ok) { inp.focus(); inp.select(); }
      setTimeout(() => (cp.textContent = "Скопировать"), 2200);
    };
    b.querySelector("[data-png]").onclick = () => downloadPng(o.url, "tasteby-" + (o.handle || "page") + (item ? "-nahodka" : "") + "-qr.png");
    const nat = b.querySelector("[data-native]");
    if (nat) nat.onclick = async () => {
      try { await navigator.share({ title: (item ? o.title : o.name) + " — TASTE by", url: o.url }); } catch {}
    };
    box.hidden = false;
    document.body.style.overflow = "hidden";
  }

  // Короткий код находки для ссылки: первые 8 знаков id
  const itemCode = (id) => String(id || "").replace(/-/g, "").slice(0, 8).toLowerCase();
  const itemUrl = (pageUrl, id) => pageUrl + (pageUrl.includes("?") ? "&" : "?") + "i=" + itemCode(id);

  return { open, close, copy, itemCode, itemUrl };
})();
