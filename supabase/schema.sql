-- ============================================================
-- ميدياشير — مخطط قاعدة البيانات (Supabase / PostgreSQL)
-- شغّل الملف ده كامل في: Supabase Dashboard ← SQL Editor ← New query
-- ============================================================

-- ---------- 1) الجداول ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text unique not null,
  display_name  text not null,
  avatar_letter text,
  role          text not null default 'user' check (role in ('admin','user')),
  bio           text not null default '',
  created_at    timestamptz not null default now()
);

-- للترقيات: إضافة عمود النبذة لو الجدول موجود من قبل
alter table public.profiles add column if not exists bio text not null default '';

create table if not exists public.posts (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null,
  author_avatar text,
  body          text,
  media_url     text,
  media_type    text check (media_type in ('image','video')),
  created_at    timestamptz not null default now()
);

create table if not exists public.likes (
  post_id    uuid references public.posts(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id            uuid primary key default gen_random_uuid(),
  post_id       uuid not null references public.posts(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null,
  author_avatar text,
  body          text not null,
  created_at    timestamptz not null default now()
);

create table if not exists public.messages (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null,
  author_avatar text,
  body          text not null,
  created_at    timestamptz not null default now()
);

create table if not exists public.visits (
  id         bigserial primary key,
  page       text,
  user_agent text,
  referrer   text,
  created_at timestamptz not null default now()
);

create index if not exists posts_created_idx    on public.posts (created_at desc);
create index if not exists comments_post_idx    on public.comments (post_id, created_at);
create index if not exists messages_created_idx on public.messages (created_at desc);
create index if not exists visits_created_idx   on public.visits (created_at desc);

-- ---------- 2) إنشاء بروفايل تلقائي عند التسجيل ----------
-- أول حساب يسجل في الموقع بياخد صلاحية أدمن تلقائياً.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uname text;
  dname text;
  first_user boolean;
begin
  uname := lower(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)));
  dname := coalesce(new.raw_user_meta_data->>'display_name', uname);
  select (count(*) = 0) into first_user from public.profiles;

  insert into public.profiles (id, username, display_name, avatar_letter, role)
  values (
    new.id,
    uname,
    dname,
    upper(left(dname, 1)),
    case when first_user then 'admin' else 'user' end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 3) دالة مساعدة: هل المستخدم أدمن؟ ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------- 4) تشغيل الحماية (RLS) ----------
alter table public.profiles enable row level security;
alter table public.posts    enable row level security;
alter table public.likes    enable row level security;
alter table public.comments enable row level security;
alter table public.messages enable row level security;
alter table public.visits   enable row level security;

-- profiles
drop policy if exists "profiles_read"   on public.profiles;
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_read"   on public.profiles for select using (true);
create policy "profiles_update" on public.profiles for update using (auth.uid() = id);

-- منع أي مستخدم من تعديل صلاحيته أو اسم المستخدم بنفسه:
-- يُسمح بتعديل الاسم الظاهر والحرف الرمزي والنبذة فقط.
revoke update on public.profiles from anon, authenticated;
grant update (display_name, avatar_letter, bio) on public.profiles to authenticated;

-- posts: الجميع يقرأ، الأدمن فقط ينشر/يعدل/يحذف
drop policy if exists "posts_read"   on public.posts;
drop policy if exists "posts_insert" on public.posts;
drop policy if exists "posts_update" on public.posts;
drop policy if exists "posts_delete" on public.posts;
create policy "posts_read"   on public.posts for select using (true);
create policy "posts_insert" on public.posts for insert with check (public.is_admin() and author_id = auth.uid());
create policy "posts_update" on public.posts for update using (public.is_admin());
create policy "posts_delete" on public.posts for delete using (public.is_admin());

-- likes: كل مستخدم مسجل يعمل لايك لنفسه فقط
drop policy if exists "likes_read"   on public.likes;
drop policy if exists "likes_insert" on public.likes;
drop policy if exists "likes_delete" on public.likes;
create policy "likes_read"   on public.likes for select using (true);
create policy "likes_insert" on public.likes for insert with check (auth.uid() = user_id);
create policy "likes_delete" on public.likes for delete using (auth.uid() = user_id);

-- comments: أي مستخدم مسجل يعلّق، ويحذف تعليقه (أو الأدمن يحذف أي تعليق)
drop policy if exists "comments_read"   on public.comments;
drop policy if exists "comments_insert" on public.comments;
drop policy if exists "comments_delete" on public.comments;
create policy "comments_read"   on public.comments for select using (true);
create policy "comments_insert" on public.comments for insert with check (auth.uid() = author_id);
create policy "comments_delete" on public.comments for delete using (auth.uid() = author_id or public.is_admin());

-- messages: أي مستخدم مسجل يرسل ويقرأ
drop policy if exists "messages_read"   on public.messages;
drop policy if exists "messages_insert" on public.messages;
create policy "messages_read"   on public.messages for select using (true);
create policy "messages_insert" on public.messages for insert with check (auth.uid() = author_id);

-- visits: أي حد يسجل زيارة، الأدمن فقط يقرأ
drop policy if exists "visits_insert" on public.visits;
drop policy if exists "visits_read"   on public.visits;
create policy "visits_insert" on public.visits for insert with check (true);
create policy "visits_read"   on public.visits for select using (public.is_admin());

-- ---------- 5) التخزين (الصور والفيديوهات) ----------
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists "media_read"   on storage.objects;
drop policy if exists "media_insert" on storage.objects;
drop policy if exists "media_delete" on storage.objects;

create policy "media_read" on storage.objects
  for select using (bucket_id = 'media');

create policy "media_insert" on storage.objects
  for insert with check (bucket_id = 'media' and public.is_admin());

create policy "media_delete" on storage.objects
  for delete using (bucket_id = 'media' and public.is_admin());

-- ---------- 6) الريل تايم ----------
do $$
begin
  begin
    alter publication supabase_realtime add table public.posts;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.comments;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.likes;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.messages;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.profiles;
  exception when duplicate_object then null;
  end;
end $$;

-- ============================================================
-- خلص! ✅
-- ملاحظة: لو عايز تخلي حساب معين أدمن بعدين:
--   update public.profiles set role = 'admin' where username = 'اسم_المستخدم';
-- ============================================================
