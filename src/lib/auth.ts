import type { User } from '@supabase/supabase-js';
import { supabase, isSupabaseConnected } from './supabase';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  username?: string | null;
}

export interface AdminCheckResult {
  isAdmin: boolean;
  username: string | null;
  needsSetup: boolean;
}

export type AuthEventType =
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'PASSWORD_RECOVERY'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | 'INITIAL_SESSION';

export function mapSupabaseUser(user: User | null | undefined): AuthUser | null {
  if (!user || !user.email) return null;
  const meta = user.user_metadata || {};
  return {
    id: user.id,
    email: user.email,
    name:
      meta.username ||
      meta.full_name ||
      meta.name ||
      user.email.split('@')[0] ||
      'Quản trị viên',
    username: meta.username || null,
  };
}

/**
 * Lấy Access Token (JWT) của phiên đăng nhập hiện tại để gửi kèm
 * khi gọi các API bảo vệ (như PUT / DELETE lên Oracle Cloud VPS Nginx).
 */
export async function getAccessToken(): Promise<string | null> {
  if (!isSupabaseConnected) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
}

/**
 * Quy đổi Username (hoặc Email) thành Email đăng nhập thông qua RPC phía Supabase.
 * Frontend hoàn toàn không lưu hay hardcode bất kỳ email/username/password nào.
 */
async function resolveEmailForLogin(identifier: string): Promise<string | null> {
  const clean = identifier.trim();
  if (!clean) return null;

  if (clean.includes('@')) {
    return clean.toLowerCase();
  }

  const { data, error } = await supabase.rpc('resolve_login_email', {
    p_identifier: clean,
  });

  if (error) {
    console.warn('Lỗi khi tra cứu username:', error.message);
    return null;
  }

  return typeof data === 'string' && data.trim() ? data.trim().toLowerCase() : null;
}

/**
 * Đăng nhập bằng Tên đăng nhập (Username hoặc Email) + Mật khẩu qua Supabase Auth.
 */
export async function signInWithUsernamePassword(
  identifier: string,
  password: string
): Promise<AuthUser> {
  if (!isSupabaseConnected) {
    throw new Error('Chưa cấu hình kết nối Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
  }

  const cleanId = identifier.trim();
  if (!cleanId || !password) {
    throw new Error('Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu.');
  }

  const resolvedEmail = await resolveEmailForLogin(cleanId);
  if (!resolvedEmail) {
    throw new Error('Tên đăng nhập hoặc mật khẩu không chính xác!');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password,
  });

  if (error || !data.user) {
    throw new Error('Tên đăng nhập hoặc mật khẩu không chính xác!');
  }

  const mapped = mapSupabaseUser(data.user);
  if (!mapped) {
    throw new Error('Không thể đọc thông tin tài khoản sau khi đăng nhập.');
  }
  return mapped;
}

/**
 * Gửi email khôi phục mật khẩu (Forgot Password) tới email đã cấu hình trong Supabase.
 * Người dùng chỉ cần nhập Username (hoặc Email), hệ thống tự tra cứu phía DB và gửi link reset.
 */
export async function requestPasswordReset(
  identifier: string
): Promise<{ maskedEmail: string | null }> {
  if (!isSupabaseConnected) {
    throw new Error('Chưa cấu hình kết nối Supabase.');
  }

  const cleanId = identifier.trim();
  if (!cleanId) {
    throw new Error('Vui lòng nhập Tên đăng nhập hoặc Email đã cấu hình.');
  }

  const resolvedEmail = await resolveEmailForLogin(cleanId);
  if (!resolvedEmail) {
    return { maskedEmail: null };
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const redirectTo = `${origin}/settings/admin`;

  const { error } = await supabase.auth.resetPasswordForEmail(resolvedEmail, {
    redirectTo,
  });

  if (error) {
    throw new Error(`Không thể gửi email đặt lại mật khẩu: ${error.message}`);
  }

  const [localPart, domain] = resolvedEmail.split('@');
  const maskedLocal =
    localPart.length <= 2
      ? `${localPart[0] || '*'}***`
      : `${localPart.slice(0, 2)}***${localPart.slice(-1)}`;

  return { maskedEmail: domain ? `${maskedLocal}@${domain}` : null };
}

/**
 * Cập nhật mật khẩu mới trực tiếp (dùng trong luồng Recovery sau khi bấm link từ Email).
 */
export async function updateUserPassword(newPassword: string): Promise<void> {
  if (!isSupabaseConnected) {
    throw new Error('Chưa cấu hình kết nối Supabase.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
  }

  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) {
    throw new Error(`Không thể cập nhật mật khẩu: ${error.message}`);
  }
}

/**
 * Đổi mật khẩu khi đang đăng nhập (có xác minh lại mật khẩu cũ trước khi đổi).
 */
export async function changePasswordWithVerify(
  currentEmail: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!isSupabaseConnected) {
    throw new Error('Chưa cấu hình kết nối Supabase.');
  }
  if (!currentPassword) {
    throw new Error('Vui lòng nhập mật khẩu hiện tại.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
  }
  if (currentPassword === newPassword) {
    throw new Error('Mật khẩu mới phải khác mật khẩu hiện tại.');
  }

  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email: currentEmail,
    password: currentPassword,
  });

  if (verifyErr) {
    throw new Error('Mật khẩu hiện tại không chính xác!');
  }

  await updateUserPassword(newPassword);
}

/**
 * Đăng xuất tài khoản khỏi phiên Supabase Auth hiện tại.
 */
export async function signOutAccount(): Promise<void> {
  if (!isSupabaseConnected) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(`Lỗi khi đăng xuất: ${error.message}`);
  }
}

/**
 * Kiểm tra quyền Quản trị viên hoàn toàn từ phía Database (PostgreSQL RPC `is_admin()`).
 */
export async function checkAdminAccess(user: AuthUser | null): Promise<AdminCheckResult> {
  if (!user || !isSupabaseConnected) {
    return { isAdmin: false, username: null, needsSetup: false };
  }

  try {
    const { data, error } = await supabase.rpc('is_admin');

    if (!error) {
      let username: string | null = user.username || null;
      if (data) {
        const { data: adminRow } = await supabase
          .from('admin_users')
          .select('username')
          .ilike('email', user.email)
          .maybeSingle();
        if (adminRow?.username) username = adminRow.username;
      }
      return { isAdmin: Boolean(data), username, needsSetup: false };
    }

    const isMissingRpc =
      error.code === 'PGRST202' ||
      error.code === '42883' ||
      String(error.message).includes('is_admin');

    if (isMissingRpc) {
      const fallback = await supabase
        .from('admin_users')
        .select('email, username')
        .ilike('email', user.email)
        .maybeSingle();

      if (!fallback.error) {
        return {
          isAdmin: Boolean(fallback.data),
          username: (fallback.data as any)?.username || null,
          needsSetup: false,
        };
      }

      const isMissingTable =
        fallback.error.code === '42P01' ||
        fallback.error.code === 'PGRST205' ||
        String(fallback.error.message).includes('admin_users');

      return { isAdmin: false, username: null, needsSetup: isMissingTable };
    }

    console.warn('Lỗi kiểm tra quyền Admin:', error.message);
    return { isAdmin: false, username: null, needsSetup: false };
  } catch (err: any) {
    console.warn('Lỗi ngoại lệ khi kiểm tra quyền Admin:', err?.message);
    return { isAdmin: false, username: null, needsSetup: false };
  }
}

/**
 * Lấy phiên đăng nhập hiện tại khi khởi động ứng dụng.
 */
export async function getInitialAuthUser(): Promise<AuthUser | null> {
  if (!isSupabaseConnected) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      console.warn('Không thể đọc phiên đăng nhập:', error.message);
      return null;
    }
    return mapSupabaseUser(data.session?.user);
  } catch {
    return null;
  }
}

/**
 * Đăng ký lắng nghe thay đổi trạng thái đăng nhập (bao gồm sự kiện PASSWORD_RECOVERY).
 */
export function subscribeAuthState(
  callback: (user: AuthUser | null, event: AuthEventType) => void
): () => void {
  if (!isSupabaseConnected) return () => {};
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    callback(mapSupabaseUser(session?.user), event as AuthEventType);
  });
  return () => {
    subscription.unsubscribe();
  };
}
