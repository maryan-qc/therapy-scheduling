-- Чернетки карток клієнтів (ADR 0004): чернетка з тексту звернення (зріз 4, openspec/specs/intake-draft) зберігається
-- автоматично й видна в списку клієнтів з позначкою «Draft», доки людина не створить з неї картку або не відкине її.
-- Окрема таблиця, а не статус у public.clients: чернетка буває неповною (AC-INTAKE-04, 05), а clients вимагає всі поля
-- анкети й унікальний email (AC-CARD-01…03, 13). До того ж утримання й сеанси посилаються лише на clients, тож
-- чернетку неможливо забронювати.
-- Текст звернення тут НЕ зберігається — лише поля, які помічник витягнув і перевірив код (finalizeDraft).
-- Права — як у створення картки (AC-CARD-06, AC-INTAKE-09): читати, створювати й видаляти чернетки можуть лише
-- планувальник і адміністратор; терапевт, користувач без ролі й відвідувач без входу — ні. update — без GRANT і без
-- політики: чернетку не редагують, а відкривають у формі й зберігають як картку (або відкидають).

create table public.client_drafts (
  id               uuid primary key default gen_random_uuid(),
  client_type      text,
  name             text,
  date_of_birth    date,
  session_language text,
  email            text,
  guardian_name    text,
  guardian_email   text,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint client_drafts_type_check check (client_type in ('adult', 'child')),
  constraint client_drafts_language_check check (session_language in ('English', 'Spanish')),
  -- Межі довжин: чернетка — не сховище довільного тексту (поле звернення — до 2000 символів, AC-INTAKE).
  constraint client_drafts_name_length check (char_length(name) <= 200),
  constraint client_drafts_email_length check (char_length(email) <= 320),
  constraint client_drafts_guardian_name_length check (char_length(guardian_name) <= 200),
  constraint client_drafts_guardian_email_length check (char_length(guardian_email) <= 320)
);

create index client_drafts_created_at_idx on public.client_drafts (created_at desc);

alter table public.client_drafts enable row level security;
revoke all on table public.client_drafts from anon, authenticated;
-- Серверні скрипти (бекап, users:demo, UAT-прибирання) працюють як service_role — як і з іншими таблицями.
grant select, insert, update, delete on table public.client_drafts to service_role;

-- Колонковий grant: id, created_by і created_at користувач не передає (автор — завжди auth.uid()).
grant select, delete on table public.client_drafts to authenticated;
grant insert (client_type, name, date_of_birth, session_language, email, guardian_name, guardian_email)
  on table public.client_drafts to authenticated;

create policy client_drafts_select_staff
  on public.client_drafts
  for select
  to authenticated
  using ((select private.is_staff()));

create policy client_drafts_insert_staff
  on public.client_drafts
  for insert
  to authenticated
  with check ((select private.is_staff()) and created_by = (select auth.uid()));

create policy client_drafts_delete_staff
  on public.client_drafts
  for delete
  to authenticated
  using ((select private.is_staff()));
