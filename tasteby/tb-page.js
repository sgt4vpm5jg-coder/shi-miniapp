// TASTE BY: отрисовка страницы автора (общая для page.html и живого превью в кабинете)
const TBPage = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
  // Фон-картинка: только https, без символов, которыми можно выйти из url() в CSS
  const bg = (u) => (/^https:\/\//i.test(u || "") ? `background-image:url("${String(u).replace(/["'()\\\s<>]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))}")` : "");
  const initials = (n) => String(n || "").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "T";
  const code = (id) => String(id || "").replace(/-/g, "").slice(0, 8).toLowerCase(); // как TBShare.itemCode
  const SHARE_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';

  // d = { handle, name, bio, avatar_url, collections:[{id,title}], items:[{id,collection_id,title,url,shop,photo_url,comment}] }
  function render(root, d, opt = {}) {
    let col = opt.col || "all";
    const cols = (d.collections || []).filter((c) => (d.items || []).some((i) => i.collection_id === c.id));
    const loose = (d.items || []).some((i) => !i.collection_id || !cols.find((c) => c.id === i.collection_id));
    const addr = "tasteby.ru/" + (d.handle || "");
    root.innerHTML = `
      <section class="d-top">
        ${bg(d.avatar_url) ? `<div class="d-av img" style="${esc(bg(d.avatar_url))}"></div>` : `<div class="d-av">${esc(initials(d.name))}</div>`}
        <small class="d-by">taste by</small>
        <h1>${esc(d.name || "Ваше имя")}</h1>
        ${d.bio ? `<p>${esc(d.bio)}</p>` : ""}
        <button class="d-addr" data-share>${esc(addr)} <span>Поделиться</span></button>
      </section>
      ${cols.length ? `<div class="chips2 d-cols" data-cols></div>` : ""}
      <div class="d-grid" data-grid></div>`;
    const grid = root.querySelector("[data-grid]");
    const chips = root.querySelector("[data-cols]");
    // Вкладок-подборок больше пяти: показываем пять и кнопку «Ещё», по нажатию все вкладки раскрываются в несколько строк
    const MAX = 5;
    let more = false;
    const draw = () => {
      if (chips) {
        const all = [...cols, ...(loose && cols.length ? [{ id: "none", title: "Другое" }] : [])];
        let shown = all;
        if (all.length > MAX && !more) {
          shown = all.slice(0, MAX);
          const cur = all.find((c) => c.id === col);
          if (cur && !shown.includes(cur)) shown[MAX - 1] = cur;
        }
        chips.classList.toggle("wrap", more);
        chips.innerHTML = [{ id: "all", title: "Все" }, ...shown].map((c) => `<button class="${c.id === col ? "on" : ""}" data-c="${esc(c.id)}">${esc(c.title)}</button>`).join("")
          + (all.length > MAX ? `<button class="more" data-more>${more ? "Свернуть" : "Ещё " + (all.length - MAX)}</button>` : "");
      }
      const items = (d.items || []).filter((i) => col === "all" || (col === "none" ? (!i.collection_id || !cols.find((c) => c.id === i.collection_id)) : i.collection_id === col));
      grid.innerHTML = items.length ? items.map((x) => `<div class="d-it" data-id="${esc(x.id)}" data-code="${esc(code(x.id))}">
          <a class="ph" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener nofollow" style="${esc(bg(x.photo_url))}" aria-label="${esc(x.title)}">${bg(x.photo_url) ? "" : `<i>${esc((x.shop || "taste by").slice(0, 18))}</i>`}</a>
          <b>${esc(x.title)}</b><span class="shop">${esc(x.shop)}</span>
          ${x.comment ? `<p class="cm">${esc(x.comment)}</p>` : ""}
          <div class="acts"><a class="go" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener nofollow">На сайт ↗</a>
          <button class="sh" data-ish aria-label="Ссылка на эту находку" title="Ссылка на эту находку">${SHARE_IC}</button></div></div>`).join("")
        : `<p class="d-empty">${opt.preview ? "Здесь появятся ваши находки" : "Пока здесь пусто"}</p>`;
      if (opt.preview) grid.querySelectorAll("a").forEach((a) => a.addEventListener("click", (e) => e.preventDefault()));
      // Ссылка на одну находку: окно с адресом, QR и кнопкой «Скопировать»
      grid.querySelectorAll("[data-ish]").forEach((b) => (b.onclick = () => {
        const it = (d.items || []).find((i) => i.id === b.closest(".d-it").dataset.id);
        if (!it) return;
        if (opt.preview || typeof TBShare === "undefined") return flash(b);
        TBShare.open({ kind: "item", url: TBShare.itemUrl(opt.shareUrl || location.href, it.id), title: it.title, handle: d.handle });
      }));
    };
    // В превью кабинета кнопки не работают, просто подсказываем
    const flash = (b) => { b.classList.add("pv"); setTimeout(() => b.classList.remove("pv"), 1200); };
    chips?.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-more")) more = !more; else col = b.dataset.c; draw(); });
    root.querySelector("[data-share]").onclick = async (e) => {
      const s = e.currentTarget.querySelector("span");
      if (opt.preview) { s.textContent = "Это превью"; return setTimeout(() => (s.textContent = "Поделиться"), 1500); }
      const url = opt.shareUrl || location.href;
      if (typeof TBShare !== "undefined") return TBShare.open({ kind: "page", url, name: d.name, handle: d.handle, draft: d.published === false });
      try {
        if (navigator.share && matchMedia("(pointer:coarse)").matches) await navigator.share({ title: d.name + " — TASTE by", url });
        else { await navigator.clipboard.writeText(url); s.textContent = "Ссылка скопирована"; }
      } catch { s.textContent = "Скопируйте адрес из строки браузера"; }
      setTimeout(() => (s.textContent = "Поделиться"), 2500);
    };
    draw();
    // Открыли ссылку на одну находку (?i=код): показываем все находки, листаем к ней и подсвечиваем
    if (opt.focus) {
      const c = String(opt.focus).toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 8);
      const it = c.length >= 6 && (d.items || []).find((i) => code(i.id) === c);
      if (it) {
        col = "all"; draw();
        const el = grid.querySelector(`[data-code="${c}"]`);
        if (el) {
          el.classList.add("hl");
          requestAnimationFrame(() => el.scrollIntoView({ block: "center", behavior: "smooth" }));
          setTimeout(() => el.classList.remove("hl"), 3500);
        }
      }
      return !!it;
    }
    return true;
  }
  return { render, esc, initials, bg, code };
})();
