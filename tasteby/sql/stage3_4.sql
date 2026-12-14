-- Этапы 3 и 4 TASTE BY: просмотры страниц, переходы в магазины, статистика автора, админка (Supabase tscsjsenfsnafqyhmovv)

-- Отпечаток посетителя на один день: хэш адреса и браузера с датой. Сам адрес не храним.
create or replace function public.tb_vh(extra text) returns text language plpgsql volatile set search_path = public as $$
declare hd json; ip text; ua text;
begin
  begin hd := nullif(current_setting('request.headers', true), '')::json; exception when others then hd := null; end;
  ip := coalesce(hd->>'cf-connecting-ip', hd->>'x-real-ip', split_part(coalesce(hd->>'x-forwarded-for', ''), ',', 1));
  ua := coalesce(hd->>'user-agent', '');
  if coalesce(trim(ip), '') = '' then ip := gen_random_uuid()::text; end if;
  return md5(trim(ip) || '|' || ua || '|' || ((now() at time zone 'Europe/Moscow')::date)::text || '|' || extra);
end $$;

-- Просмотры страниц: один человек в день считается один раз
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  vh text not null,
  src text not null default 'other',
  created_at timestamptz not null default now()
);
create unique index if not exists page_views_vh_uq on public.page_views(author_id, vh);
create index if not exists page_views_author_idx on public.page_views(author_id, created_at desc);

-- Переходы в магазин: один человек по одной находке в день считается один раз
create table if not exists public.item_clicks (
  id bigint generated always as identity primary key,
  item_id uuid references public.items(id) on delete set null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  vh text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists item_clicks_vh_uq on public.item_clicks(item_id, vh);
create index if not exists item_clicks_author_idx on public.item_clicks(author_id, created_at desc);
create index if not exists item_clicks_item_idx on public.item_clicks(item_id);

-- Админы и скрытые администрацией страницы
create table if not exists public.tb_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.tb_hidden (
  author_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now()
);

-- Таблицы закрыты: читать и писать только через функции ниже
alter table public.page_views enable row level security;
alter table public.item_clicks enable row level security;
alter table public.tb_admins enable row level security;
alter table public.tb_hidden enable row level security;

create or replace function public.tb_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tb_admins where user_id = (select auth.uid()))
$$;

-- Учёт просмотра страницы (свои заходы и заходы админов не считаем)
create or replace function public.track_view(h text, src text default '') returns void language plpgsql security definer set search_path = public as $$
declare a uuid; s text := lower(coalesce(src, ''));
begin
  select p.id into a from public.profiles p
   where p.handle = lower(h) and p.role = 'creator' and p.published
     and not exists (select 1 from public.tb_hidden x where x.author_id = p.id);
  if a is null or a = (select auth.uid()) or public.tb_is_admin() then return; end if;
  if s not in ('instagram','telegram','tiktok','vk','youtube','pinterest','facebook','google','yandex','direct','other') then s := 'other'; end if;
  insert into public.page_views(author_id, vh, src) values (a, public.tb_vh('v' || a::text), s) on conflict do nothing;
end $$;

-- Учёт перехода в магазин по находке
create or replace function public.track_click(item uuid) returns void language plpgsql security definer set search_path = public as $$
declare a uuid;
begin
  select i.user_id into a from public.items i join public.profiles p on p.id = i.user_id
   where i.id = item and p.published and not exists (select 1 from public.tb_hidden x where x.author_id = p.id);
  if a is null or a = (select auth.uid()) or public.tb_is_admin() then return; end if;
  insert into public.item_clicks(item_id, author_id, vh) values (item, a, public.tb_vh('c' || item::text)) on conflict do nothing;
end $$;

-- Статистика автора для кабинета
create or replace function public.get_my_stats() returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select (select auth.uid()) as id),
  today as (select (now() at time zone 'Europe/Moscow')::date as d),
  v as (select created_at, src from public.page_views where author_id = (select id from me)),
  c as (select item_id, created_at from public.item_clicks where author_id = (select id from me)),
  days as (select generate_series((select d from today) - 13, (select d from today), interval '1 day')::date as d)
  select jsonb_build_object(
    'hidden', exists (select 1 from public.tb_hidden x where x.author_id = (select id from me)),
    'hidden_reason', (select reason from public.tb_hidden x where x.author_id = (select id from me)),
    'since', (select min(created_at) from v),
    'views', jsonb_build_object(
      'd7', (select count(*) from v where created_at > now() - interval '7 days'),
      'd30', (select count(*) from v where created_at > now() - interval '30 days'),
      'all', (select count(*) from v)),
    'clicks', jsonb_build_object(
      'd7', (select count(*) from c where created_at > now() - interval '7 days'),
      'd30', (select count(*) from c where created_at > now() - interval '30 days'),
      'all', (select count(*) from c)),
    'days', (select jsonb_agg(jsonb_build_object('d', days.d,
        'v', (select count(*) from v where (v.created_at at time zone 'Europe/Moscow')::date = days.d),
        'c', (select count(*) from c where (c.created_at at time zone 'Europe/Moscow')::date = days.d)) order by days.d) from days),
    'src', (select coalesce(jsonb_agg(jsonb_build_object('s', s.src, 'd7', s.d7, 'd30', s.d30, 'all', s.n) order by s.n desc), '[]'::jsonb) from (
        select src, count(*) filter (where created_at > now() - interval '7 days') d7,
               count(*) filter (where created_at > now() - interval '30 days') d30, count(*) n
        from v group by src) s),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', t.item_id, 'd7', t.d7, 'd30', t.d30, 'all', t.n) order by t.n desc), '[]'::jsonb) from (
        select item_id, count(*) filter (where created_at > now() - interval '7 days') d7,
               count(*) filter (where created_at > now() - interval '30 days') d30, count(*) n
        from c where item_id is not null group by item_id) t)
  )
  where (select id from me) is not null
$$;

-- Админка: авторы, их страницы, просмотры, переходы, заявки брендов
create or replace function public.admin_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.tb_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'roles', (select coalesce(jsonb_object_agg(r.role, r.n), '{}'::jsonb) from (select role, count(*) n from public.profiles group by role) r),
    'totals', jsonb_build_object(
      'items', (select count(*) from public.items),
      'views30', (select count(*) from public.page_views where created_at > now() - interval '30 days'),
      'views', (select count(*) from public.page_views),
      'clicks30', (select count(*) from public.item_clicks where created_at > now() - interval '30 days'),
      'clicks', (select count(*) from public.item_clicks),
      'apps', (select count(*) from public.applications)),
    'authors', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (
        select p.id, p.handle, p.name, u.email, p.published, p.created_at, p.avatar_url,
               (x.author_id is not null) as hidden, x.reason as hidden_reason,
               (select count(*) from public.items i where i.user_id = p.id) as items,
               (select max(i.updated_at) from public.items i where i.user_id = p.id) as last_item,
               (select count(*) from public.page_views v where v.author_id = p.id and v.created_at > now() - interval '30 days') as views30,
               (select count(*) from public.page_views v where v.author_id = p.id) as views,
               (select count(*) from public.item_clicks c where c.author_id = p.id and c.created_at > now() - interval '30 days') as clicks30,
               (select count(*) from public.item_clicks c where c.author_id = p.id) as clicks
        from public.profiles p
        left join auth.users u on u.id = p.id
        left join public.tb_hidden x on x.author_id = p.id
        where p.role = 'creator') t),
    'people', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) from (
        select p.role, p.name, u.email, p.created_at from public.profiles p left join auth.users u on u.id = p.id
        where p.role <> 'creator' order by p.created_at desc limit 500) t),
    'apps', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb) from (
        select id, kind, name, contact, link, message, created_at from public.applications order by created_at desc limit 300) a)
  );
end $$;

-- Скрыть страницу автора (или вернуть). Скрытую видит только сам автор и админы
create or replace function public.admin_set_hidden(a uuid, hide boolean, reason text default '') returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tb_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if hide then
    insert into public.tb_hidden(author_id, reason) values (a, left(coalesce(reason, ''), 300))
    on conflict (author_id) do update set reason = excluded.reason, created_at = now();
  else
    delete from public.tb_hidden where author_id = a;
  end if;
end $$;

-- Публичная страница: опубликованные и не скрытые; автор видит свою всегда; админ видит любую
create or replace function public.get_page(h text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'handle', p.handle, 'name', p.name, 'bio', p.bio, 'avatar_url', p.avatar_url, 'published', p.published, 'own', (p.id = (select auth.uid())),
    'hidden', (x.author_id is not null), 'admin', public.tb_is_admin(),
    'collections', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) order by c.sort, c.created_at) from public.collections c where c.user_id = p.id), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'collection_id', i.collection_id, 'title', i.title, 'url', i.url, 'shop', i.shop, 'photo_url', i.photo_url, 'comment', i.comment) order by i.sort, i.created_at) from public.items i where i.user_id = p.id), '[]'::jsonb)
  )
  from public.profiles p
  left join public.tb_hidden x on x.author_id = p.id
  where p.handle = lower(h) and p.role = 'creator'
    and ((p.published and x.author_id is null) or p.id = (select auth.uid()) or public.tb_is_admin())
$$;

revoke all on function public.tb_vh(text) from public, anon, authenticated;
revoke all on function public.tb_is_admin() from public, anon;
revoke all on function public.track_view(text, text) from public;
revoke all on function public.track_click(uuid) from public;
revoke all on function public.get_my_stats() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_set_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.tb_is_admin() to authenticated;
grant execute on function public.track_view(text, text) to anon, authenticated;
grant execute on function public.track_click(uuid) to anon, authenticated;
grant execute on function public.get_my_stats() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_set_hidden(uuid, boolean, text) to authenticated;
grant execute on function public.get_page(text) to anon, authenticated;

-- Первый админ: аккаунт владелицы TASTE by
insert into public.tb_admins(user_id) select id from auth.users where email = 'shiwithme@icloud.com' on conflict do nothing;
