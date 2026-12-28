import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NewVideoInput, SubtitleTrack, UpdateVideoInput, Video, WatchHistoryItem } from '../types/video';

// 1. KHỞI TẠO CLIENT KẾT NỐI SUPABASE
const supabaseUrl =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_URL) ||
  '';

const supabaseAnonKey =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
  '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    'CẢNH BÁO BẢO MẬT: Chưa cấu hình VITE_SUPABASE_URL hoặc VITE_SUPABASE_ANON_KEY trong file .env!'
  );
}

export const isSupabaseConnected: boolean = Boolean(supabaseUrl && supabaseAnonKey);

// Khởi tạo an toàn tránh crash ứng dụng nếu chưa khai báo .env
export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

/**
 * Chuyển đổi chuỗi thời lượng ("HH:MM:SS" hoặc "MM:SS") thành tổng số giây.
 */
export function parseDurationToSeconds(duration?: string | number | null): number {
  if (typeof duration === 'number') return Number.isFinite(duration) ? duration : 0;
  if (!duration || typeof duration !== 'string') return 0;
  const parts = duration.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

/**
 * Chống gọi trùng lặp HTTP request đang bay (In-Flight Request Deduplication).
 * Nếu nhiều nơi/effect cùng gọi 1 API đồng thời, tất cả sẽ dùng chung 1 Promise duy nhất
 * để giảm tải một nửa cho Supabase mà không làm chậm UI hay thay đổi dữ liệu.
 */
const inFlightRequests = new Map<string, Promise<any>>();

function dedupeRequest<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) return existing as Promise<T>;

  const promise = fetcher().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

// (SQL Schema đầy đủ và Migration Google Auth nằm tại `supabase/schema.sql` và `supabase/auth_migration.sql`)

// =========================================================================
// 3. DATA ACCESS LAYER: VIDEOS (QUẢN LÝ PHIM TRỰC TIẾP TRÊN DATABASE)
// =========================================================================

// Key lưu cache danh sách phim trên LocalStorage (Stale-While-Revalidate)
const VIDEOS_CACHE_KEY = 'film_videos_cache_v2';

export function getCachedVideos(): Video[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIDEOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Video[]) : [];
  } catch {
    return [];
  }
}

export function setCachedVideos(videos: Video[]): void {
  if (typeof window === 'undefined' || !Array.isArray(videos)) return;
  try {
    // Chỉ lưu các trường cần thiết vào cache để dung lượng LocalStorage siêu nhẹ
    // Tuyệt đối KHÔNG lưu subtitle_url (nặng hàng megabytes data URI) vào LocalStorage
    const lightweight = videos.map((v) => ({
      id: v.id,
      title: v.title,
      event_date: v.event_date,
      duration: v.duration,
      video_url: v.video_url,
      thumbnail_url: v.thumbnail_url,
      tags: v.tags,
      sort_order: v.sort_order,
      deleted_at: v.deleted_at,
      created_at: v.created_at,
      updated_at: v.updated_at,
      description: v.description,
    }));
    window.localStorage.setItem(VIDEOS_CACHE_KEY, JSON.stringify(lightweight));
  } catch (err) {
    console.warn('Không thể lưu cache video:', err);
  }
}

/**
 * Tải toàn bộ danh sách phim cho Trang chủ (Bento Grid, Category Chips, Lọc/Tìm kiếm).
 * SIÊU TỐI ƯU HÓA TỐC ĐỘ (Zero-Bloat Query):
 * Chỉ truy vấn chính xác các trường cần thiết để hiển thị card phim:
 * - id: định danh & routing
 * - title: tên phim
 * - thumbnail_url: ảnh bìa
 * - duration: thời lượng
 * - event_date: ngày phát hành
 * - tags: danh mục phân loại phim
 * - sort_order: thứ tự các tập phim trong series
 * - deleted_at: lọc xóa tạm
 * - created_at: sắp xếp mới nhất
 * - updated_at: mốc cập nhật
 *
 * Tuyệt đối KHÔNG tải subtitle_url (nặng hàng megabytes do chứa raw VTT/SRT data URI),
 * và KHÔNG tải description/subtitles/video_url khi chỉ đang duyệt trang chủ.
 * Toàn bộ các trường này sẽ được tải ngầm sau (background) hoặc tải ngay lập tức khi bấm xem phim!
 */
export async function fetchVideos(): Promise<{
  videos: Video[];
  source: 'supabase';
}> {
  return dedupeRequest('videos:list', async () => {
    try {
      const { data, error } = await supabase
        .from('videos')
        .select('id, title, thumbnail_url, duration, event_date, tags, sort_order, deleted_at, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Lỗi khi truy vấn videos từ Supabase:', error.message);
        return { videos: getCachedVideos(), source: 'supabase' };
      }

      const loadedVideos = (data as Video[]) || [];
      setCachedVideos(loadedVideos);

      return {
        videos: loadedVideos,
        source: 'supabase',
      };
    } catch (err: any) {
      console.error('Lỗi kết nối Supabase:', err.message);
      return { videos: getCachedVideos(), source: 'supabase' };
    }
  });
}

/**
 * Tải đầy đủ thông tin chi tiết (video_url, description, subtitle_url, subtitles)
 * cho ĐÚNG 1 bộ phim đang xem hoặc đang chỉnh sửa.
 * Query theo Primary Key `id` siêu nhanh (~30-50ms), giúp video phát tức thì mà không làm chậm trang chủ!
 */
export async function fetchVideoDetails(videoId: string): Promise<Partial<Video> | null> {
  if (!videoId) return null;
  try {
    // 1. Truy vấn đầy đủ gồm cả mảng đa phụ đề `subtitles` (JSONB) lẫn `subtitle_url`
    let { data, error } = await supabase
      .from('videos')
      .select('id, video_url, description, subtitle_url, subtitles')
      .eq('id', videoId)
      .maybeSingle();

    // 2. Fallback an toàn nếu DB chưa có cột subtitles
    if (error && (error.code === '42703' || String(error.message).includes('subtitles'))) {
      const fallback = await supabase
        .from('videos')
        .select('id, video_url, description, subtitle_url')
        .eq('id', videoId)
        .maybeSingle();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error || !data) {
      console.warn(`Lỗi khi nạp chi tiết phim ${videoId}:`, error?.message);
      return null;
    }

    // Chuẩn hóa danh sách phụ đề: Ưu tiên mảng đa phụ đề subtitles (Tiếng Việt, English,...)
    let normalizedSubtitles: SubtitleTrack[] = [];
    if (Array.isArray(data.subtitles) && data.subtitles.length > 0) {
      normalizedSubtitles = data.subtitles as SubtitleTrack[];
    } else if (data.subtitle_url) {
      normalizedSubtitles = [{ name: 'Tiếng Việt', url: data.subtitle_url, default: true }];
    }

    return {
      id: data.id,
      video_url: data.video_url,
      description: data.description,
      subtitle_url: data.subtitle_url,
      subtitles: normalizedSubtitles,
    };
  } catch (err: any) {
    console.warn(`Lỗi ngoại lệ khi tải chi tiết phim ${videoId}:`, err?.message);
    return null;
  }
}

/**
 * Tải xuống ngầm (Background Fetch) các trường không xuất hiện tại trang chủ
 * (description, video_url) sau khi giao diện trang chủ đã hiển thị.
 * Nhờ đó:
 * 1. Trang chủ hiển thị tức thì trong 50ms (không bị chặn bởi dữ liệu nặng).
 * 2. Khi người dùng click vào bất kỳ phim nào, link stream video_url và mô tả đã có sẵn trong bộ nhớ!
 */
export async function fetchBackgroundVideoDetails(
  videoIds?: string[]
): Promise<Array<{ id: string; description: string | null; video_url: string }>> {
  try {
    let query = supabase
      .from('videos')
      .select('id, description, video_url');

    if (videoIds && videoIds.length > 0) {
      query = query.in('id', videoIds);
    }

    const { data, error } = await query;
    if (error || !data) return [];
    return data as Array<{ id: string; description: string | null; video_url: string }>;
  } catch (err: any) {
    console.warn('Lỗi tải ngầm chi tiết video:', err?.message);
    return [];
  }
}

/**
 * Tải danh sách đa phụ đề riêng biệt cho ĐÚNG 1 bộ phim đang xem.
 * Giúp trang chủ tải cực nhanh và chỉ load phụ đề khi bấm PLAY phim!
 */
export async function fetchVideoSubtitles(videoId: string): Promise<SubtitleTrack[]> {
  if (!videoId) return [];
  try {
    let { data, error } = await supabase
      .from('videos')
      .select('subtitles, subtitle_url')
      .eq('id', videoId)
      .maybeSingle();

    if (error && (error.code === '42703' || String(error.message).includes('subtitles'))) {
      const fallback = await supabase
        .from('videos')
        .select('subtitle_url')
        .eq('id', videoId)
        .maybeSingle();
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error || !data) return [];

    if (Array.isArray(data.subtitles) && data.subtitles.length > 0) {
      return data.subtitles as SubtitleTrack[];
    }
    if (data.subtitle_url) {
      return [{ name: 'Tiếng Việt', url: data.subtitle_url, default: true }];
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Tải nhanh số lượng phụ đề của từng phim cho Admin Portal qua RPC `get_video_subtitle_counts()` (~1KB).
 * Tự động fallback về `fetchAdminVideoSubtitles()` nếu DB chưa chạy migration RPC.
 */
export async function fetchAdminVideoSubtitleCounts(): Promise<Map<string, number>> {
  const countsMap = new Map<string, number>();
  if (!isSupabaseConnected) return countsMap;

  try {
    const { data, error } = await supabase.rpc('get_video_subtitle_counts');
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ id: string; sub_count: number }>) {
        countsMap.set(row.id, Number(row.sub_count) || 0);
      }
      return countsMap;
    }

    // Fallback nếu chưa tạo hàm RPC
    const fallbackList = await fetchAdminVideoSubtitles();
    for (const item of fallbackList) {
      countsMap.set(item.id, item.subtitles?.length || (item.subtitle_url ? 1 : 0));
    }
    return countsMap;
  } catch (err: any) {
    console.warn('Lỗi khi tải số lượng phụ đề cho Admin:', err?.message);
    return countsMap;
  }
}

/**
 * Tải danh sách phụ đề (subtitles JSONB và subtitle_url) cho toàn bộ danh sách phim trong Admin Dev Portal.
 * Dùng làm fallback nếu DB chưa có hàm RPC `get_video_subtitle_counts`.
 */
export async function fetchAdminVideoSubtitles(): Promise<Array<{ id: string; subtitles?: SubtitleTrack[]; subtitle_url?: string }>> {
  try {
    let { data, error } = await supabase
      .from('videos')
      .select('id, subtitles, subtitle_url');

    if (error && (error.code === '42703' || String(error.message).includes('subtitles'))) {
      const fallback = await supabase
        .from('videos')
        .select('id, subtitle_url');
      data = fallback.data as any;
      error = fallback.error;
    }

    if (error || !data) return [];
    return data.map((item: any) => {
      let subs: SubtitleTrack[] = [];
      if (Array.isArray(item.subtitles) && item.subtitles.length > 0) {
        subs = item.subtitles;
      } else if (item.subtitle_url) {
        subs = [{ name: 'Tiếng Việt', url: item.subtitle_url, default: true }];
      }
      return {
        id: item.id,
        subtitles: subs,
        subtitle_url: item.subtitle_url,
      };
    });
  } catch (err: any) {
    console.warn('Lỗi khi nạp phụ đề cho Admin:', err?.message);
    return [];
  }
}

/**
 * Thêm một bộ phim mới vào Supabase
 */
export async function createVideoRecord(input: NewVideoInput): Promise<Video> {
  const insertPayload: any = {
    title: input.title.trim(),
    description: input.description.trim() || null,
    event_date: input.event_date,
    duration: input.duration.trim() || '00:00:00',
    video_url: input.video_url.trim(),
    thumbnail_url: input.thumbnail_url?.trim() || null,
    subtitle_url: input.subtitle_url?.trim() || null,
    subtitles: (input as any).subtitles || [], // <-- LƯU ĐA PHỤ ĐỀ JSONB
    tags: input.tags,
  };

  if (typeof input.sort_order === 'number') {
    insertPayload.sort_order = input.sort_order;
  }

  const { data, error } = await supabase
    .from('videos')
    .insert([insertPayload])
    .select()
    .single();

  if (error || !data) throw new Error(error?.message || 'Lỗi lưu phim');
  return data as Video;
}

/**
 * Cập nhật thông tin bộ phim hiện có
 */
export async function updateVideoRecord(input: UpdateVideoInput): Promise<Video> {
  const updatePayload: any = {
    title: input.title.trim(),
    description: input.description.trim() || null,
    event_date: input.event_date,
    duration: input.duration.trim() || '00:00:00',
    video_url: input.video_url.trim(),
    thumbnail_url: input.thumbnail_url?.trim() || null,
    subtitle_url: input.subtitle_url?.trim() || null,
    subtitles: (input as any).subtitles || [], // <-- CẬP NHẬT ĐA PHỤ ĐỀ
    tags: input.tags,
    updated_at: new Date().toISOString(),
  };

  if (typeof input.sort_order === 'number') {
    updatePayload.sort_order = input.sort_order;
  }

  const { data, error } = await supabase
    .from('videos')
    .update(updatePayload)
    .eq('id', input.id)
    .select()
    .single();

  if (error || !data) throw new Error(error?.message || 'Lỗi cập nhật');
  return data as Video;
}

/**
 * Cập nhật thứ tự sắp xếp cho danh sách phim (lưu trực tiếp lên Supabase)
 */
export async function updateVideoSortOrders(
  items: { id: string; sort_order: number }[]
): Promise<{ success: boolean; needsSqlMigration?: boolean; message?: string }> {
  let hasMissingColumnError = false;
  let lastErrorMessage = '';

  for (const item of items) {
    const { error } = await supabase
      .from('videos')
      .update({ sort_order: item.sort_order })
      .eq('id', item.id);

    if (error) {
      console.error(`Lỗi Supabase khi cập nhật sort_order cho phim ${item.id}:`, error.message);
      lastErrorMessage = error.message;
      if (
        error.message.includes('sort_order') ||
        error.message.includes('does not exist') ||
        (error as any).code === '42703'
      ) {
        hasMissingColumnError = true;
      }
    }
  }

  if (hasMissingColumnError) {
    return {
      success: false,
      needsSqlMigration: true,
      message:
        'Bảng "videos" trên Supabase chưa có cột "sort_order". Bạn chỉ cần mở SQL Editor trên Supabase và chạy lệnh: ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS sort_order integer DEFAULT 0; CREATE INDEX IF NOT EXISTS idx_videos_sort_order ON public.videos (sort_order ASC);',
    };
  }

  if (lastErrorMessage) {
    throw new Error(`Lỗi cập nhật thứ tự trên Supabase: ${lastErrorMessage}`);
  }

  return { success: true };
}

/**
 * Xóa tạm một bộ phim (Soft Delete - lưu timestamp deleted_at)
 */
export async function softDeleteVideoRecord(id: string): Promise<void> {
  const { error } = await supabase
    .from('videos')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    throw new Error(`Lỗi xóa tạm video: ${error.message}`);
  }
}

/**
 * Khôi phục bộ phim đã xóa tạm (Đặt deleted_at về null)
 */
export async function restoreVideoRecord(id: string): Promise<void> {
  const { error } = await supabase
    .from('videos')
    .update({ deleted_at: null })
    .eq('id', id);

  if (error) {
    throw new Error(`Lỗi khôi phục video: ${error.message}`);
  }
}

/**
 * Xóa vĩnh viễn một bộ phim khỏi database (Hard Delete)
 */
export async function hardDeleteVideoRecord(id: string): Promise<void> {
  const { error } = await supabase
    .from('videos')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(`Lỗi xóa vĩnh viễn video: ${error.message}`);
  }
}

// =========================================================================
// 4. DATA ACCESS LAYER: TOPICS / CHỦ ĐỀ
// =========================================================================

export async function fetchTopicsDb(): Promise<string[]> {
  return dedupeRequest('topics:list', async () => {
    try {
      const { data, error } = await supabase
        .from('topics')
        .select('name')
        .order('created_at', { ascending: true });

      if (error || !data) return [];
      return data.map((t) => t.name);
    } catch {
      return [];
    }
  });
}

export async function addTopicDb(name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return;

  const { error } = await supabase
    .from('topics')
    .insert([{ name: clean }]);

  if (error && !error.message.includes('duplicate')) {
    throw new Error(`Không thể thêm chủ đề: ${error.message}`);
  }
}

export async function removeTopicDb(name: string): Promise<void> {
  const { error } = await supabase
    .from('topics')
    .delete()
    .eq('name', name.trim());

  if (error) {
    throw new Error(`Không thể xóa chủ đề: ${error.message}`);
  }
}

export async function renameTopicDb(oldName: string, newName: string): Promise<void> {
  const cleanOld = oldName.trim();
  const cleanNew = newName.trim();
  if (!cleanOld || !cleanNew || cleanOld.toLowerCase() === cleanNew.toLowerCase()) return;

  // 1. Cập nhật trong bảng topics
  const { error: topicError } = await supabase
    .from('topics')
    .update({ name: cleanNew })
    .eq('name', cleanOld);

  if (topicError) {
    try {
      await supabase.from('topics').insert([{ name: cleanNew }]);
      await supabase.from('topics').delete().eq('name', cleanOld);
    } catch {}
  }

  // 2. Cập nhật tất cả các video đang có tags chứa oldName
  try {
    const { data: matchedVideos } = await supabase
      .from('videos')
      .select('id, tags')
      .contains('tags', [cleanOld]);

    if (matchedVideos && matchedVideos.length > 0) {
      for (const v of matchedVideos) {
        const nextTags = (v.tags || []).map((t: string) =>
          t.toLowerCase() === cleanOld.toLowerCase() ? cleanNew : t
        );
        await supabase
          .from('videos')
          .update({ tags: nextTags })
          .eq('id', v.id);
      }
    }
  } catch (err: any) {
    console.warn('Lỗi cập nhật tags video khi đổi tên phân loại:', err?.message);
  }
}

// =========================================================================
// 5. DATA ACCESS LAYER: FAVORITES / YÊU THÍCH (HỖ TRỢ TÁCH BIỆT THEO USER GOOGLE)
// =========================================================================

export async function fetchFavoritesDb(userId?: string | null): Promise<string[]> {
  if (!isSupabaseConnected) return [];
  const key = `favorites:${userId || 'anon'}`;
  return dedupeRequest(key, async () => {
    try {
      let query = supabase.from('favorites').select('video_id');
      if (userId) {
        query = query.eq('user_id', userId);
      } else {
        query = query.is('user_id', null);
      }

      let { data, error } = await query;

      // Fallback tương thích ngược nếu bảng favorites chưa có cột user_id
      if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
        const fallback = await supabase.from('favorites').select('video_id');
        data = fallback.data;
        error = fallback.error;
      }

      if (error || !data) return [];
      return data.map((f) => f.video_id);
    } catch {
      return [];
    }
  });
}

export async function toggleFavoriteDb(
  videoId: string,
  isFav: boolean,
  userId?: string | null
): Promise<void> {
  if (!isSupabaseConnected) return;
  if (isFav) {
    let query = supabase.from('favorites').delete().eq('video_id', videoId);
    query = userId ? query.eq('user_id', userId) : query.is('user_id', null);

    let { error } = await query;
    if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
      const fallback = await supabase.from('favorites').delete().eq('video_id', videoId);
      error = fallback.error;
    }
    if (error) console.error('Lỗi gỡ yêu thích:', error.message);
  } else {
    const payload: Record<string, any> = { video_id: videoId };
    if (userId) payload.user_id = userId;

    let { error } = await supabase.from('favorites').insert([payload]);
    if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
      const fallback = await supabase.from('favorites').insert([{ video_id: videoId }]);
      error = fallback.error;
    }
    if (error && !error.message.includes('duplicate')) {
      console.error('Lỗi thêm yêu thích:', error.message);
    }
  }
}

// =========================================================================
// 6. DATA ACCESS LAYER: WATCH HISTORY / LỊCH SỬ XEM (HỖ TRỢ TÁCH BIỆT THEO USER GOOGLE)
// =========================================================================

export async function fetchWatchHistoryDb(userId?: string | null): Promise<WatchHistoryItem[]> {
  if (!isSupabaseConnected) return [];
  const key = `watch_history:${userId || 'anon'}`;
  return dedupeRequest(key, async () => {
    try {
      let query = supabase
        .from('watch_history')
        .select('id, video_id, watched_seconds, duration, watched_at')
        .order('watched_at', { ascending: false })
        .limit(100);

      if (userId) {
        query = query.eq('user_id', userId);
      } else {
        query = query.is('user_id', null);
      }

      let { data, error } = await query;

      if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
        const fallback = await supabase
          .from('watch_history')
          .select('id, video_id, watched_seconds, duration, watched_at')
          .order('watched_at', { ascending: false })
          .limit(100);
        data = fallback.data;
        error = fallback.error;
      }

      if (error || !data) return [];

      return data.map((h) => ({
        id: h.id,
        videoId: h.video_id,
        lastPosition: h.watched_seconds ?? 0,
        duration: parseDurationToSeconds(h.duration),
        lastWatchedAt: new Date(h.watched_at).getTime(),
      }));
    } catch {
      return [];
    }
  });
}

export async function createWatchSessionDb(
  videoId: string,
  seconds = 0,
  duration = '00:00:00',
  userId?: string | null
): Promise<string | null> {
  if (!isSupabaseConnected) return null;
  try {
    const payload: Record<string, any> = {
      video_id: videoId,
      watched_seconds: Math.floor(seconds),
      duration: duration || '00:00:00',
      watched_at: new Date().toISOString(),
    };
    if (userId) payload.user_id = userId;

    let { data, error } = await supabase
      .from('watch_history')
      .insert([payload])
      .select('id')
      .single();

    if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
      delete payload.user_id;
      const fallback = await supabase
        .from('watch_history')
        .insert([payload])
        .select('id')
        .single();
      data = fallback.data;
      error = fallback.error;
    }

    if (!error && data) return data.id;
  } catch (err: any) {
    console.error('Lỗi tạo phiên xem:', err.message);
  }
  return null;
}

// 2. Cập nhật số giây đã xem cho chính phiên đó (Không tạo thêm lượt mới)
export async function updateWatchSessionProgressDb(
  sessionId: string,
  seconds: number
): Promise<void> {
  if (!isSupabaseConnected) return;
  try {
    await supabase
      .from('watch_history')
      .update({
        watched_seconds: Math.floor(seconds),
      })
      .eq('id', sessionId);
  } catch (err: any) {
    console.error('Lỗi cập nhật tiến độ xem:', err.message);
  }
}

export async function removeWatchHistoryItemDb(id: string): Promise<void> {
  if (!isSupabaseConnected) return;
  const { error } = await supabase
    .from('watch_history')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Lỗi xóa mục lịch sử:', error.message);
  }
}

export async function clearAllWatchHistoryDb(userId?: string | null): Promise<void> {
  if (!isSupabaseConnected) return;
  let query = supabase
    .from('watch_history')
    .delete()
    .neq('video_id', '___empty___');

  query = userId ? query.eq('user_id', userId) : query.is('user_id', null);

  let { error } = await query;

  if (error && (error.code === '42703' || String(error.message).includes('user_id'))) {
    const fallback = await supabase
      .from('watch_history')
      .delete()
      .neq('video_id', '___empty___');
    error = fallback.error;
  }

  if (error) {
    console.error('Lỗi làm sạch lịch sử:', error.message);
  }
}
