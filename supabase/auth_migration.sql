-- ==============================================================================
-- FILM STREAMING — MIGRATION NÂNG CẤP AUTH (USERNAME + PASSWORD) & BẢO MẬT VPS
-- Hướng dẫn: Mở Supabase Dashboard -> SQL Editor -> Dán toàn bộ nội dung này -> RUN
-- Lưu ý: Thay email & username của bạn vào câu lệnh INSERT ở cuối file!
-- ==============================================================================

-- 1. Tạo bảng lưu tài khoản Quản trị viên (map Username -> Email khôi phục, không hardcode ở FE)
create table if not exists public.admin_users (
  email text primary key,
  username text unique,
  role text not null default 'admin',
  note text,
  created_at timestamp with time zone not null default now()
);

-- Bổ sung cột username nếu bảng đã được tạo từ trước
alter table public.admin_users add column if not exists username text;
create unique index if not exists idx_admin_users_username_lower
  on public.admin_users (lower(username))
  where username is not null;

alter table public.admin_users enable row level security;

-- Chỉ cho phép người dùng đã đăng nhập kiểm tra chính bản ghi của họ (không lộ danh sách admin)
drop policy if exists "Admin check own record" on public.admin_users;
create policy "Admin check own record"
  on public.admin_users
  for select
  to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- 2. Hàm SQL tra cứu Email từ Username để đăng nhập & gửi email Quên mật khẩu (SECURITY DEFINER)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language sql
security definer
stable
set search_path = public
as $$
  select email
  from public.admin_users
  where lower(username) = lower(trim(coalesce(p_identifier, '')))
     or lower(email) = lower(trim(coalesce(p_identifier, '')))
  limit 1;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 3. Hàm SQL kiểm tra quyền Admin an toàn (SECURITY DEFINER)
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

grant execute on function public.is_admin() to anon, authenticated;

-- 4. Hàm SQL dành riêng cho Nginx `auth_request` trên Oracle Cloud VPS:
--    - Trả về HTTP 200 (true) nếu Bearer JWT thuộc tài khoản Admin hợp lệ
--    - Ném lỗi SQLSTATE 42501 (PostgREST tự trả HTTP 403 Forbidden) nếu không phải Admin!
create or replace function public.verify_admin_http()
returns boolean
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if public.is_admin() then
    return true;
  end if;
  raise insufficient_privilege using message = 'Admin access required';
end;
$$;

grant execute on function public.verify_admin_http() to anon, authenticated;

-- 5. Hàm SQL nhẹ trả về số lượng phụ đề cho Admin Portal (chỉ ~1KB thay vì tải hàng MB JSONB)
create or replace function public.get_video_subtitle_counts()
returns table (id uuid, sub_count integer)
language sql
security definer
stable
set search_path = public
as $$
  select
    v.id,
    case
      when v.subtitles is not null and jsonb_typeof(v.subtitles) = 'array' and jsonb_array_length(v.subtitles) > 0
        then jsonb_array_length(v.subtitles)
      when v.subtitle_url is not null and length(trim(v.subtitle_url)) > 0
        then 1
      else 0
    end as sub_count
  from public.videos v;
$$;

grant execute on function public.get_video_subtitle_counts() to authenticated;

-- 6. Siết chặt Row Level Security (RLS) cho bảng public.videos
-- Ai cũng có thể XEM phim, nhưng CHỈ ADMIN đã đăng nhập hợp lệ mới được Thêm / Sửa / Xóa!
alter table public.videos enable row level security;

drop policy if exists "Allow all videos" on public.videos;
drop policy if exists "Cho phep doc video cong khai" on public.videos;
drop policy if exists "Cho phep dev them video moi" on public.videos;
drop policy if exists "Cho phep dev cap nhat video" on public.videos;
drop policy if exists "Cho phep dev xoa video" on public.videos;
drop policy if exists "Public read videos" on public.videos;
drop policy if exists "Admin insert videos" on public.videos;
drop policy if exists "Admin update videos" on public.videos;
drop policy if exists "Admin delete videos" on public.videos;

create policy "Public read videos"
  on public.videos for select
  using (true);

create policy "Admin insert videos"
  on public.videos for insert
  to authenticated
  with check (public.is_admin());

create policy "Admin update videos"
  on public.videos for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin delete videos"
  on public.videos for delete
  to authenticated
  using (public.is_admin());

-- 7. Siết chặt Row Level Security (RLS) cho bảng public.topics
alter table public.topics enable row level security;

drop policy if exists "Allow all topics" on public.topics;
drop policy if exists "Public read topics" on public.topics;
drop policy if exists "Admin insert topics" on public.topics;
drop policy if exists "Admin update topics" on public.topics;
drop policy if exists "Admin delete topics" on public.topics;

create policy "Public read topics"
  on public.topics for select
  using (true);

create policy "Admin insert topics"
  on public.topics for insert
  to authenticated
  with check (public.is_admin());

create policy "Admin update topics"
  on public.topics for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin delete topics"
  on public.topics for delete
  to authenticated
  using (public.is_admin());

-- 8. Nâng cấp Favorites & Watch History hỗ trợ tách biệt theo từng user_id
alter table public.favorites add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.watch_history add column if not exists user_id uuid references auth.users(id) on delete cascade;

alter table public.favorites drop constraint if exists favorites_video_id_key;

create unique index if not exists idx_favorites_user_video_unique
  on public.favorites (user_id, video_id)
  where user_id is not null;

create unique index if not exists idx_favorites_anon_video_unique
  on public.favorites (video_id)
  where user_id is null;

create index if not exists idx_favorites_user_id on public.favorites (user_id);
create index if not exists idx_watch_history_user_id on public.watch_history (user_id, watched_at desc);

alter table public.favorites enable row level security;
drop policy if exists "Allow all favorites" on public.favorites;
drop policy if exists "Scoped favorites access" on public.favorites;
create policy "Scoped favorites access"
  on public.favorites for all
  using (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  )
  with check (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  );

alter table public.watch_history enable row level security;
drop policy if exists "Allow all history" on public.watch_history;
drop policy if exists "Scoped watch_history access" on public.watch_history;
create policy "Scoped watch_history access"
  on public.watch_history for all
  using (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  )
  with check (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  );

-- ==============================================================================
-- 9. TẠO TÀI KHOẢN QUẢN TRỊ VIÊN CỦA BẠN (MAP USERNAME <-> EMAIL KHÔI PHỤC)
-- Bước 1: Tạo user trong Supabase Dashboard -> Authentication -> Users -> Add user
--         (nhập Email thật để nhận link Quên mật khẩu + Mật khẩu ban đầu + tích Auto Confirm User)
-- Bước 2: Bỏ comment 3 dòng dưới, thay Email & Username mong muốn rồi bấm RUN:
-- ==============================================================================
-- insert into public.admin_users (email, username, role, note)
-- values ('your-email@gmail.com', 'admin', 'admin', 'Chủ rạp phim')
-- on conflict (email) do update set username = excluded.username;
