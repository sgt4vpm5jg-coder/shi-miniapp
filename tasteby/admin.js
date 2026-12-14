// TASTE BY: админка (этап 4). Авторы и их страницы, просмотры и переходы, скрыть страницу, заявки брендов и авторов, аккаунты.
TB.init({ noFooter: true });
(() => {
  const sb = TB.sb, esc = TB.esc, $ = (s, el = document) => el.querySelector(s);
  const main = $("#main"), toastEl = $("#toast");
  const S = { d: null, tab: "authors", q: "", sort: "new", hiding: null };
  const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");
  const dt = (d) => (d ? new Date(d).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" }) : "—");
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  function toast(t, bad) { toastEl.textContent = t; toastEl.className = "toast on" + (bad ? " bad" : ""); clearTimeout(toast.t); toast.t = setTimeout(() => (toastEl.className = "toast"), 2600); }
  const out = (extra = "") => `<p class="cab-out">${extra}<button class="txt" data-logout>Выйти</button></p>`;
  const bindOut = () => main.querySelectorAll("[data-logout]").forEach((b) => (b.onclick = TB.logout));

  async function load() {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) {
      main.innerHTML = `<h1>Админка</h1><p class="lead">Войдите аккаунтом администратора TASTE by.</p><a class="btn fill" href="login.html?next=admin.html">Войти</a>`;
      return;
    }
    const { data, error } = await sb.rpc("admin_overview");
    if (error || !data) {
      const denied = error && /forbidden|42501|permission/i.test(String(error.message) + String(error.code));
      main.innerHTML = `<h1>Админка</h1><p class="lead">${denied ? "У этого аккаунта нет доступа к админке." : "Не получилось загрузить данные. Обновите страницу."}</p>${out(`<a class="txt" href="account.html">В кабинет</a> · `)}`;
      return bindOut();
    }
    S.d = data;
    draw();
  }

  function draw() {
    const d = S.d, t = d.totals || {}, r = d.roles || {}, A = d.authors || [];
    const pub = A.filter((a) => a.published && !a.hidden).length, hid = A.filter((a) => a.hidden).length;
    main.innerHTML = `
      <div class="cab-head"><h1>Админка</h1><p class="adm-sub">TASTE by · ${dt(new Date())}</p></div>
      <div class="st-tiles adm-tiles">
        <div><b>${fmt(A.length)}</b><span>авторов: ${fmt(pub)} на виду${hid ? ", " + fmt(hid) + " скрыто" : ""}</span></div>
        <div><b>${fmt(t.items)}</b><span>находок</span></div>
        <div><b>${fmt(r.shopper)}</b><span>покупателей</span></div>
        <div><b>${fmt(r.brand)}</b><span>брендов</span></div>
        <div><b>${fmt(t.views30)}</b><span>просмотров за 30 дней</span></div>
        <div><b>${fmt(t.clicks30)}</b><span>переходов в магазины за 30 дней</span></div>
      </div>
      <div class="cab-tabs adm-tabs" role="tablist">${[["authors", "Авторы"], ["apps", "Заявки" + (t.apps ? " · " + fmt(t.apps) : "")], ["people", "Аккаунты"], ["help", "Инструкция"]]
        .map(([k, l]) => `<button role="tab" class="${S.tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>
      <div id="tab"></div>
      ${out(`<a class="txt" href="cabinet.html">Мой кабинет</a> · <a class="txt" href="help.html">Справка</a> · `)}`;
    main.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; S.hiding = null; draw(); }));
    bindOut();
    ({ authors: tabAuthors, apps: tabApps, people: tabPeople, help: tabHelp })[S.tab]();
  }

  // ---------- Авторы ----------
  function status(a) {
    if (a.hidden) return `<span class="st hid">Скрыта</span>`;
    return a.published ? `<span class="st on">Опубликована</span>` : `<span class="st">Черновик</span>`;
  }
  function tabAuthors() {
    const t = $("#tab"), q = S.q.trim().toLowerCase();
    const key = { new: (a) => -new Date(a.created_at), views: (a) => -a.views30, clicks: (a) => -a.clicks30, items: (a) => -a.items }[S.sort];
    const list = (S.d.authors || [])
      .filter((a) => !q || [a.name, a.handle, a.email].some((v) => String(v || "").toLowerCase().includes(q)))
      .sort((a, b) => key(a) - key(b));
    t.innerHTML = `<div class="adm-tools">
        <input type="search" placeholder="Имя, ник или email" value="${esc(S.q)}" aria-label="Поиск авторов" data-q>
        <select aria-label="Сортировка" data-sort>${[["new", "Сначала новые"], ["views", "По просмотрам"], ["clicks", "По переходам"], ["items", "По находкам"]].map(([k, l]) => `<option value="${k}" ${S.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      ${list.length ? `<ul class="adm-list">${list.map((a) => `<li data-id="${esc(a.id)}">
          <div class="adm-top">
            ${TBPage.bg(a.avatar_url) ? `<div class="av" style="${esc(TBPage.bg(a.avatar_url))}"></div>` : `<div class="av">${esc(TBPage.initials(a.name))}</div>`}
            <div class="tx"><b>${esc(a.name)}</b><small>@${esc(a.handle)}${a.email ? " · " + esc(a.email) : ""}</small></div>
            ${status(a)}
          </div>
          <div class="adm-n">
            <div><b>${fmt(a.items)}</b><span>находок</span></div>
            <div><b>${fmt(a.views30)}</b><span>просмотров, 30 дн.</span></div>
            <div><b>${fmt(a.clicks30)}</b><span>переходов, 30 дн.</span></div>
            <div><b>${fmt(a.views)} / ${fmt(a.clicks)}</b><span>всего: просм. / перех.</span></div>
          </div>
          <small class="adm-meta">С нами с ${dt(a.created_at)}${a.last_item ? " · последняя правка находок " + dt(a.last_item) : ""}</small>
          ${a.hidden && a.hidden_reason ? `<p class="adm-reason">Причина скрытия: ${esc(a.hidden_reason)}</p>` : ""}
          ${S.hiding === a.id ? `<form class="adm-hide" data-hideform>
              <label class="field"><span>Причина (её увидит автор в кабинете, можно не писать)</span><input name="reason" maxlength="300" placeholder="Например: ссылки на запрещённые товары"></label>
              <div class="ac"><button class="btn sm fill" type="submit">Скрыть страницу</button><button class="btn sm" type="button" data-cancel>Отмена</button></div></form>`
            : `<div class="ac"><a class="btn sm" href="page.html?u=${encodeURIComponent(a.handle)}" target="_blank" rel="noopener">Открыть страницу</a>
              ${a.hidden ? `<button class="btn sm" data-show>Вернуть на сайт</button>` : `<button class="btn sm" data-hide>Скрыть</button>`}</div>`}
        </li>`).join("")}</ul>` : `<p class="empty">${q ? "Никого не нашли." : "Авторов пока нет."}</p>`}`;
    const qi = $("[data-q]", t);
    qi.oninput = () => { S.q = qi.value; const pos = qi.selectionStart; tabAuthors(); const n = $("[data-q]"); n.focus(); n.setSelectionRange(pos, pos); };
    $("[data-sort]", t).onchange = (e) => { S.sort = e.target.value; tabAuthors(); };
    t.querySelectorAll(".adm-list li").forEach((li) => {
      const id = li.dataset.id;
      const hb = $("[data-hide]", li), sb2 = $("[data-show]", li), f = $("[data-hideform]", li);
      if (hb) hb.onclick = () => { S.hiding = id; tabAuthors(); $("[data-hideform] input")?.focus(); };
      if (sb2) sb2.onclick = () => setHidden(id, false, "", sb2);
      if (f) {
        $("[data-cancel]", f).onclick = () => { S.hiding = null; tabAuthors(); };
        f.onsubmit = (e) => { e.preventDefault(); setHidden(id, true, f.reason.value.trim(), $("button[type=submit]", f)); };
      }
    });
  }
  async function setHidden(id, hide, reason, btn) {
    if (btn) btn.disabled = true;
    const { error } = await sb.rpc("admin_set_hidden", { a: id, hide, reason });
    if (error) { if (btn) btn.disabled = false; return toast("Не сохранилось, попробуйте ещё раз", true); }
    const a = S.d.authors.find((x) => x.id === id);
    if (a) { a.hidden = hide; a.hidden_reason = hide ? reason : null; }
    S.hiding = null; toast(hide ? "Страница скрыта" : "Страница снова на сайте"); draw();
  }

  // ---------- Заявки с формы «Брендам и магазинам» ----------
  function tabApps() {
    const t = $("#tab"), L = S.d.apps || [];
    t.innerHTML = L.length ? `<ul class="adm-list adm-apps">${L.map((x) => `<li>
        <div class="adm-top"><div class="tx"><b>${esc(x.name)}</b><small>${x.kind === "brand" ? "Бренд" : x.kind === "creator" ? "Автор" : esc(x.kind)} · ${dt(x.created_at)}</small></div></div>
        <p class="adm-c">Контакт: <b>${esc(x.contact)}</b>${safeUrl(x.link) ? ` · <a href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener nofollow">${esc(x.link.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 60))}</a>` : x.link ? " · " + esc(x.link) : ""}</p>
        ${x.message ? `<p class="adm-msg">${esc(x.message)}</p>` : ""}</li>`).join("")}</ul>`
      : `<p class="empty">Заявок пока нет. Они приходят с формы на странице «Брендам и магазинам».</p>`;
  }

  // ---------- Аккаунты покупателей и брендов ----------
  function tabPeople() {
    const t = $("#tab"), L = S.d.people || [];
    t.innerHTML = `<p class="hint" style="margin:0 0 12px">Покупатели и бренды, которые зарегистрировались. Авторы на вкладке «Авторы».</p>
      ${L.length ? `<ul class="rows adm-people">${L.map((p) => `<li><div class="tx"><b>${esc(p.name || "Без имени")}</b><small>${esc(TB.ROLE[p.role] || p.role)}${p.email ? " · " + esc(p.email) : ""}</small></div><small class="d">${dt(p.created_at)}</small></li>`).join("")}</ul>` : `<p class="empty">Пока никого.</p>`}`;
  }

  // ---------- Инструкция ----------
  function tabHelp() {
    $("#tab").innerHTML = `<div class="adm-help">
      <h3>Что здесь есть</h3>
      <p>Сверху общие цифры: сколько авторов и находок, сколько людей открыли страницы и перешли в магазины за последние 30 дней.</p>
      <h3>Авторы</h3>
      <p>Все, кто завёл страницу. У каждого видно статус (опубликована, черновик или скрыта), число находок, просмотры и переходы. Поиск работает по имени, нику и email. Сортировка помогает найти самых активных.</p>
      <h3>Скрыть страницу</h3>
      <p>Если на странице что-то не так, нажмите «Скрыть» и при желании напишите причину. Страница сразу перестаёт открываться по ссылке, автор видит в кабинете, что она скрыта, и причину. Находки и настройки не удаляются. «Вернуть на сайт» открывает страницу обратно.</p>
      <h3>Как считаются цифры</h3>
      <p>Просмотр засчитывается, когда человек открыл страницу автора. Переход засчитывается, когда нажали на фото находки или «На сайт». Один человек считается один раз в день, чтобы цифры нельзя было накрутить обновлением страницы. Заходы самого автора и администраторов не считаются. Сами адреса посетителей мы не храним.</p>
      <h3>Заявки и аккаунты</h3>
      <p>«Заявки» приходят с формы на странице «Брендам и магазинам». «Аккаунты» показывают покупателей и бренды, которые зарегистрировались.</p>
      <h3>Кто видит админку</h3>
      <p>Только аккаунты из списка администраторов. Добавить человека может разработчик по вашей просьбе: нужен email, с которым он зарегистрирован в TASTE by.</p></div>`;
  }

  load();
})();
