/**
 * Vercel Serverless Function: GET /api/keepalive
 *
 * Tại sao cần endpoint này?
 * - Gắn URL trang chủ SPA (https://domain.vercel.app) vào UptimeRobot chỉ tải file index.html tĩnh
 *   và KHÔNG chạy JavaScript nên KHÔNG gửi truy vấn nào lên Supabase -> DB vẫn bị đóng băng sau 7 ngày!
 * - Endpoint `/api/keepalive` thực thi 1 truy vấn SQL siêu nhẹ (`SELECT id FROM videos LIMIT 1`)
 *   trực tiếp lên Supabase PostgreSQL để giữ kết nối sống (reset bộ đếm 7 ngày không hoạt động).
 *
 * Cách dùng:
 * - Gắn URL `https://<your-domain>.vercel.app/api/keepalive` vào UptimeRobot (mỗi 12h hoặc 24h)
 * - Hoặc bật GitHub Actions `.github/workflows/keepalive-supabase.yml` (tự chạy mỗi 3 ngày miễn phí).
 */
export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({
      ok: false,
      error: 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables on Vercel.',
    });
  }

  const startedAt = Date.now();
  try {
    const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/videos?select=id&limit=1`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
        Accept: 'application/json',
      },
    });

    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return res.status(502).json({
        ok: false,
        status: response.status,
        latencyMs,
        error: text.slice(0, 200) || 'Supabase ping failed',
        checkedAt: new Date().toISOString(),
      });
    }

    const rows = await response.json().catch(() => []);
    return res.status(200).json({
      ok: true,
      database: 'alive',
      sampleRows: Array.isArray(rows) ? rows.length : 0,
      latencyMs,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Unexpected error while pinging Supabase',
      checkedAt: new Date().toISOString(),
    });
  }
}
