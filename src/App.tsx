import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ToastContainer, toast } from 'react-toastify';
import { Sparkles } from 'lucide-react';
import {
  PlaylistTab,
  ThemeMode,
  TimestampBookmark,
  UITheme,
  Video,
  VideoProgress,
  WatchHistoryItem,
} from './types/video';
import {
  fetchVideos,
  fetchVideoDetails,
  fetchBackgroundVideoDetails,
  getCachedVideos,
  fetchTopicsDb,
  addTopicDb,
  removeTopicDb,
  renameTopicDb,
  fetchFavoritesDb,
  toggleFavoriteDb,
  fetchWatchHistoryDb,
  createWatchSessionDb,
  updateWatchSessionProgressDb,
  removeWatchHistoryItemDb,
  clearAllWatchHistoryDb,
} from './lib/supabase';
import {
  AuthUser,
  checkAdminAccess,
  getInitialAuthUser,
  signOutAccount,
  subscribeAuthState,
} from './lib/auth';
import {
  addVideoTimestampBookmark,
  clearVideoProgress,
  formatSeconds,
  getAllVideoProgressMap,
  getVideoTimestampBookmarks,
  removeVideoTimestampBookmark,
} from './lib/progress';
import { Header } from './components/ui/Header';
import { YouTubeSidebar } from './components/ui/YouTubeSidebar';
import { HomeBentoGrid } from './components/ui/HomeBentoGrid';
import { VideoDetails } from './components/ui/VideoDetails';
import { PlaylistSidebar } from './components/ui/PlaylistSidebar';
import { MobileBottomNav } from './components/ui/MobileBottomNav';
import type { SettingsSubTab } from './components/settings/SettingsPage';

// Lazy-load các module nặng (ArtPlayer, Settings/Admin, Canva & PowerPoint Themes)
// giúp giảm mạnh kích thước bundle trang chủ ban đầu
const CustomArtPlayer = lazy(() =>
  import('./components/player/CustomArtPlayer').then((m) => ({ default: m.CustomArtPlayer }))
);
const SettingsPage = lazy(() =>
  import('./components/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const CanvaThemeHome = lazy(() =>
  import('./components/themes/canva/CanvaThemeHome').then((m) => ({ default: m.CanvaThemeHome }))
);
const CanvaThemeEditor = lazy(() =>
  import('./components/themes/canva/CanvaThemeEditor').then((m) => ({ default: m.CanvaThemeEditor }))
);
const PowerPointThemeHome = lazy(() =>
  import('./components/themes/powerpoint/PowerPointThemeHome').then((m) => ({
    default: m.PowerPointThemeHome,
  }))
);
const PowerPointThemeEditor = lazy(() =>
  import('./components/themes/powerpoint/PowerPointThemeEditor').then((m) => ({
    default: m.PowerPointThemeEditor,
  }))
);

const THEME_STORAGE_KEY = 'film_theme_mode_v1';
const UI_THEME_STORAGE_KEY = 'film_ui_theme_v1';

// Chuẩn hóa chuỗi thành Slug URL chuẩn (vd: "Harry Potter" -> "harry-potter")
export const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');

export default function App() {
  // Đọc danh sách phim từ Local Cache (Stale-While-Revalidate) để hiển thị trong 0ms
  const initialCachedVideos = useMemo(() => getCachedVideos(), []);
  const [videos, setVideos] = useState<Video[]>(initialCachedVideos);
  const [currentPage, setCurrentPage] = useState<'home' | 'watch' | 'settings'>('home');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('general');
  const currentWatchSessionIdRef = React.useRef<string | null>(null);
  const [currentVideoId, setCurrentVideoId] = useState<string>('');

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'light';
  });

  // Giao diện hiển thị (3 themes: 'default' | 'canva' | 'powerpoint')
  const [uiTheme, setUiTheme] = useState<UITheme>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
      if (saved === 'default' || saved === 'canva' || saved === 'powerpoint') {
        return saved as UITheme;
      }
    }
    return 'default';
  });

  const [isSwitchingTheme, setIsSwitchingTheme] = useState<boolean>(false);

  // Đồng bộ class `dark` trên thẻ <html> để toàn bộ biến Tailwind `dark:` hoạt động chuẩn xác
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', themeMode === 'dark');
    }
  }, [themeMode]);

  // Trạng thái xác thực tài khoản qua Supabase Auth (Username + Password, không hardcode ở FE)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminUsername, setAdminUsername] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [needsAdminSetup, setNeedsAdminSetup] = useState<boolean>(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);

  const lastVerifiedUserKeyRef = React.useRef<string | null>(null);
  const lastSyncedUserKeyRef = React.useRef<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const verifyUserRole = async (user: AuthUser | null) => {
      if (!isMounted) return;
      const userKey = user ? `${user.id}:${user.email}` : 'anon';
      if (lastVerifiedUserKeyRef.current === userKey) {
        return;
      }
      lastVerifiedUserKeyRef.current = userKey;

      setAuthUser(user);
      if (!user) {
        setIsAdmin(false);
        setAdminUsername(null);
        setNeedsAdminSetup(false);
        setAuthLoading(false);
        return;
      }
      const res = await checkAdminAccess(user);
      if (!isMounted) return;
      setIsAdmin(res.isAdmin);
      setAdminUsername(res.username);
      setNeedsAdminSetup(res.needsSetup);
      setAuthLoading(false);
    };

    getInitialAuthUser().then((user) => verifyUserRole(user));
    const unsubscribe = subscribeAuthState((user, event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setCurrentPage('settings');
        setSettingsSubTab('admin');
      }
      if (event === 'SIGNED_OUT') {
        lastVerifiedUserKeyRef.current = null;
        lastSyncedUserKeyRef.current = null;
      }
      verifyUserRole(user);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutAccount();
      setAuthUser(null);
      setIsAdmin(false);
      setAdminUsername(null);
      setNeedsAdminSetup(false);
      setIsPasswordRecovery(false);
      toast.info('Đã đăng xuất tài khoản.');
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi đăng xuất!');
    }
  }, []);

  // Tự động chuyển về giao diện Mặc định nếu người dùng truy cập bằng thiết bị di động (Mobile)
  useEffect(() => {
    const handleCheckMobile = () => {
      if (typeof window === 'undefined') return;
      if (window.innerWidth < 768 && uiTheme !== 'default') {
        setUiTheme('default');
        try {
          window.localStorage.setItem(UI_THEME_STORAGE_KEY, 'default');
        } catch {}
      }
    };
    handleCheckMobile();
    window.addEventListener('resize', handleCheckMobile);
    return () => window.removeEventListener('resize', handleCheckMobile);
  }, [uiTheme]);

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [playlistTab, setPlaylistTab] = useState<PlaylistTab>('all');
  const [isLoading, setIsLoading] = useState<boolean>(() => initialCachedVideos.length === 0);

  // Dữ liệu đồng bộ trực tiếp từ Supabase
  const [customTopics, setCustomTopics] = useState<string[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [timestampBookmarks, setTimestampBookmarks] = useState<TimestampBookmark[]>([]);
  const [externalSeekTime, setExternalSeekTime] = useState<{ time: number; nonce: number } | null>(null);

  // ==========================================
  // BỘ ĐIỀU HƯỚNG ROUTING TỰ ĐỘNG THEO SLUG URL
  // ==========================================
  const syncRouteFromLocation = useCallback(() => {
    if (typeof window === 'undefined') return;
    const { pathname, search } = window.location;
    const params = new URLSearchParams(search);
    const vId = params.get('v');

    if (pathname === '/admin' || pathname === '/settings/admin') {
      setCurrentPage('settings');
      setSettingsSubTab('admin');
      setIsSidebarOpen(false);
    } else if (pathname === '/settings' || pathname === '/settings/general' || pathname === '/settings/theme') {
      setCurrentPage('settings');
      setSettingsSubTab('general');
      setIsSidebarOpen(false);
    } else if (vId || pathname === '/watch') {
      if (vId) setCurrentVideoId(vId);
      setCurrentPage('watch');
      setIsSidebarOpen(false);
    } else if (pathname === '/history') {
      setCurrentPage('home');
      setPlaylistTab('history');
      setActiveCategory('ALL');
    } else if (pathname === '/favorites' || pathname === '/bookmarked') {
      setCurrentPage('home');
      setPlaylistTab('favorites');
      setActiveCategory('ALL');
    } else if (pathname.startsWith('/tags/')) {
      const rawSlug = pathname.replace('/tags/', '').trim();
      setCurrentPage('home');
      setPlaylistTab('all');
      const matched = customTopics.find((t) => slugify(t) === rawSlug);
      setActiveCategory(matched || rawSlug);
    } else {
      setCurrentPage('home');
      setPlaylistTab('all');
      setActiveCategory('ALL');
    }
  }, [customTopics]);

  // Chuyển trang và cập nhật URL mượt mà
  const navigateTo = useCallback(
    (targetPath: string) => {
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', targetPath);
        syncRouteFromLocation();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [syncRouteFromLocation]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => window.removeEventListener('popstate', syncRouteFromLocation);
  }, [syncRouteFromLocation]);

  useEffect(() => {
    syncRouteFromLocation();
  }, [syncRouteFromLocation]);

  // ==========================================
  // TẢI TOÀN BỘ DỮ LIỆU TỪ SUPABASE (PROMISE.ALL)
  // Tối ưu hóa: Nếu đã có cache thì cập nhật ngầm, không block UI
  // ==========================================
  useEffect(() => {
    let isMounted = true;
    if (videos.length === 0) {
      setIsLoading(true);
    }

    Promise.all([
      fetchVideos(),
      fetchTopicsDb(),
    ])
      .then(([videosRes, topics]) => {
        if (!isMounted) return;
        const loadedVideos = videosRes.videos || [];
        // Merge thông minh để không ghi đè mất video_url / description / subtitles đã nạp trước đó
        setVideos((prev) => {
          const prevMap = new Map(prev.map((v) => [v.id, v]));
          return loadedVideos.map((fresh) => {
            const existing = prevMap.get(fresh.id);
            if (!existing) return fresh;
            return {
              ...fresh,
              video_url: fresh.video_url || existing.video_url,
              description: fresh.description ?? existing.description,
              subtitle_url: fresh.subtitle_url || existing.subtitle_url,
              subtitles:
                fresh.subtitles && fresh.subtitles.length > 0
                  ? fresh.subtitles
                  : existing.subtitles,
            };
          });
        });
        setCustomTopics(topics);
        setIsLoading(false);

        // Kiểm tra link xem video nếu có sẵn trên URL
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const requestedId = params.get('v');
          if (requestedId && loadedVideos.some((v) => v.id === requestedId)) {
            setCurrentVideoId(requestedId);
            setCurrentPage('watch');
          } else if (loadedVideos.length > 0 && !currentVideoId) {
            setCurrentVideoId(loadedVideos[0].id);
          }
        }

        // TẢI XUỐNG NGẦM (BACKGROUND FETCH):
        // Sau khi trang chủ đã render tức thì trong < 100ms, tải ngầm description và video_url
        // để khi người dùng click vào bất kỳ phim nào cũng có sẵn dữ liệu ngay lập tức!
        const runBackgroundFetch = () => {
          fetchBackgroundVideoDetails().then((detailsList) => {
            if (!isMounted || !detailsList || detailsList.length === 0) return;
            const detailsMap = new Map(detailsList.map((d) => [d.id, d]));
            setVideos((prev) =>
              prev.map((v) => {
                const details = detailsMap.get(v.id);
                if (!details) return v;
                return {
                  ...v,
                  description: v.description || details.description,
                  video_url: v.video_url || details.video_url,
                };
              })
            );
          });
        };

        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          (window as any).requestIdleCallback(runBackgroundFetch, { timeout: 1500 });
        } else {
          setTimeout(runBackgroundFetch, 200);
        }
      })
      .catch((err) => {
        console.error('Lỗi khi nạp dữ liệu Supabase:', err);
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Tự động đồng bộ Yêu thích & Lịch sử xem theo tài khoản đang đăng nhập (mỗi session chỉ gọi 1 lần)
  useEffect(() => {
    if (authLoading) return;
    const uid = authUser?.id || null;
    const syncKey = uid || 'anon';
    if (lastSyncedUserKeyRef.current === syncKey) return;
    lastSyncedUserKeyRef.current = syncKey;

    let isMounted = true;

    Promise.all([fetchFavoritesDb(uid), fetchWatchHistoryDb(uid)]).then(
      ([favs, history]) => {
        if (!isMounted) return;
        setFavoriteIds(favs);
        setWatchHistory(history);
      }
    );

    return () => {
      isMounted = false;
    };
  }, [authUser?.id, authLoading]);

  const loadedDetailIdsRef = React.useRef<Set<string>>(new Set());
  const inFlightDetailIdsRef = React.useRef<Set<string>>(new Set());

  // Khi đang xem một bộ phim, tải ngay phụ đề và chi tiết (video_url, description, subtitles) nếu chưa có
  useEffect(() => {
    if (currentPage !== 'watch' || !currentVideoId) return;

    const current = videos.find((v) => v.id === currentVideoId);
    if (!current) return;

    const hasSubtitles = (current.subtitles && current.subtitles.length > 0) || Boolean(current.subtitle_url);
    const isMissingData = !current.video_url || !current.description || !hasSubtitles;

    if (
      isMissingData &&
      !loadedDetailIdsRef.current.has(currentVideoId) &&
      !inFlightDetailIdsRef.current.has(currentVideoId)
    ) {
      inFlightDetailIdsRef.current.add(currentVideoId);
      fetchVideoDetails(currentVideoId)
        .then((details) => {
          if (details) {
            loadedDetailIdsRef.current.add(currentVideoId);
            setVideos((prev) =>
              prev.map((v) => (v.id === currentVideoId ? { ...v, ...details } : v))
            );
          }
        })
        .finally(() => {
          inFlightDetailIdsRef.current.delete(currentVideoId);
        });
    }
  }, [currentPage, currentVideoId, videos]);

  useEffect(() => {
    const ids = videos.map((v) => v.id);
    setProgressMap(getAllVideoProgressMap(ids));
  }, [videos]);

  useEffect(() => {
    if (currentPage !== 'watch' || !currentVideoId) return;
    setTimestampBookmarks(getVideoTimestampBookmarks(currentVideoId));
  }, [currentPage, currentVideoId]);

  // ==========================================
  // CÁC HÀM XỬ LÝ NGHIỆP VỤ (ĐÃ ĐỒNG BỘ SUPABASE)
  // ==========================================
  const handleToggleThemeMode = useCallback(() => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {}
      }
      return next;
    });
  }, []);

  const handleAddTopic = useCallback(async (topic: string) => {
    await addTopicDb(topic);
    setCustomTopics((prev) => (prev.includes(topic) ? prev : [...prev, topic]));
  }, []);

  const handleRemoveTopic = useCallback(async (topic: string) => {
    await removeTopicDb(topic);
    setCustomTopics((prev) => prev.filter((t) => t.toLowerCase() !== topic.toLowerCase()));
    setActiveCategory((prev) => (prev.toLowerCase() === topic.toLowerCase() ? 'ALL' : prev));
  }, []);

  const handleRenameTopic = useCallback(
    async (oldName: string, newName: string) => {
      const cleanOld = oldName.trim();
      const cleanNew = newName.trim();
      if (!cleanOld || !cleanNew || cleanOld.toLowerCase() === cleanNew.toLowerCase()) return;

      await renameTopicDb(cleanOld, cleanNew);

      // Cập nhật customTopics
      setCustomTopics((prev) =>
        prev.map((t) => (t.toLowerCase() === cleanOld.toLowerCase() ? cleanNew : t))
      );

      // Cập nhật videos state
      setVideos((prev) =>
        prev.map((v) => {
          if ((v.tags || []).some((t) => t.toLowerCase() === cleanOld.toLowerCase())) {
            return {
              ...v,
              tags: (v.tags || []).map((t) =>
                t.toLowerCase() === cleanOld.toLowerCase() ? cleanNew : t
              ),
            };
          }
          return v;
        })
      );
    },
    []
  );

  const handleResetTopics = useCallback(async () => {
    await addTopicDb('Harry Potter');
    await addTopicDb('Phim Hay');
    setCustomTopics(['Harry Potter', 'Phim Hay']);
  }, []);

  const handleChangeTheme = useCallback((newTheme: UITheme) => {
    setIsSwitchingTheme(true);
    setUiTheme(newTheme);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(UI_THEME_STORAGE_KEY, newTheme);
      } catch {}
    }
    window.setTimeout(() => {
      setIsSwitchingTheme(false);
    }, 280);
  }, []);

  const handleSearchSubmit = useCallback(
    (query: string) => {
      setSearchQuery(query);
      if (currentPage !== 'home') {
        navigateTo('/');
      }
    },
    [currentPage, navigateTo]
  );

  const handleSelectVideo = useCallback(
    (video: Video) => {
      // Reset phiên xem cũ khi đổi phim
      currentWatchSessionIdRef.current = null;
      setCurrentVideoId(video.id);
      navigateTo(`/watch?v=${video.id}`);

      // Ngay khi bấm chọn phim, nếu phim chưa có video_url/mô tả/phụ đề thì tải ngay lập tức trong 30ms
      const hasSubtitles = (video.subtitles && video.subtitles.length > 0) || Boolean(video.subtitle_url);
      if (!video.video_url || !video.description || !hasSubtitles) {
        fetchVideoDetails(video.id).then((details) => {
          if (details) {
            loadedDetailIdsRef.current.add(video.id);
            setVideos((prev) =>
              prev.map((v) => (v.id === video.id ? { ...v, ...details } : v))
            );
          }
        });
      }
    },
    [navigateTo]
  );

  const handleSelectSidebarItem = useCallback(
    (tab: PlaylistTab, category?: string) => {
      if (tab === 'favorites') {
        navigateTo('/favorites');
      } else if (tab === 'history') {
        navigateTo('/history');
      } else if (category && category !== 'ALL') {
        navigateTo(`/tags/${slugify(category)}`);
      } else {
        navigateTo('/');
      }
    },
    [navigateTo]
  );

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const availableVideos = videos.filter((v) => !v.deleted_at);

    let baseList: Video[] = [];
    if (playlistTab === 'favorites') {
      baseList = favoriteIds
        .map((id) => availableVideos.find((v) => v.id === id))
        .filter((v): v is Video => Boolean(v));
    } else if (playlistTab === 'history') {
      baseList = watchHistory
        .map((h) => availableVideos.find((v) => v.id === h.videoId))
        .filter((v): v is Video => Boolean(v));
    } else {
      baseList = availableVideos;
    }

    return baseList.filter((video) => {
      const matchesCategory =
        playlistTab !== 'all' ||
        activeCategory === 'ALL' ||
        (video.tags || []).some(
          (t) =>
            t.toLowerCase() === activeCategory.toLowerCase() ||
            slugify(t) === slugify(activeCategory)
        );

      if (!matchesCategory) return false;
      if (!q) return true;

      const inTitle = video.title.toLowerCase().includes(q);
      const inTags = (video.tags || []).some((t) => t.toLowerCase().includes(q));
      return inTitle || inTags;
    });
  }, [videos, playlistTab, favoriteIds, watchHistory, searchQuery, activeCategory]);

  const currentVideo = useMemo(() => {
    return (
      videos.find((v) => v.id === currentVideoId) ||
      filteredVideos[0] ||
      videos[0]
    );
  }, [videos, currentVideoId, filteredVideos]);

  // Chuỗi phim thuộc cùng Phân Loại với phim đang xem (để xem liền mạch từ Tập 1 -> Tập N)
  const seriesVideos = useMemo(() => {
    if (!currentVideo) return [];
    const currentCategory =
      currentVideo.tags && currentVideo.tags.length > 0 ? currentVideo.tags[0] : '';
    const available = videos.filter((v) => !v.deleted_at);

    let list = available;
    if (currentCategory) {
      const matched = available.filter((v) =>
        (v.tags || []).some(
          (t) =>
            t.toLowerCase() === currentCategory.toLowerCase() ||
            slugify(t) === slugify(currentCategory)
        )
      );
      if (matched.length > 0) list = matched;
    }

    // Sắp xếp theo sort_order nếu có, fallback theo ngày phát hành / ngày tạo cũ nhất -> mới nhất (Tập 1 -> Tập N)
    return [...list].sort((a, b) => {
      if (
        typeof a.sort_order === 'number' &&
        typeof b.sort_order === 'number' &&
        a.sort_order !== b.sort_order
      ) {
        return a.sort_order - b.sort_order;
      }
      const dateA = a.event_date ? new Date(a.event_date).getTime() : 0;
      const dateB = b.event_date ? new Date(b.event_date).getTime() : 0;
      if (dateA !== dateB) return dateA - dateB;
      const createA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const createB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return createA - createB;
    });
  }, [videos, currentVideo]);

  // Tải ngầm trước (Prefetch) tập tiếp theo trong series để khi chuyển tập xem được ngay 0ms!
  useEffect(() => {
    if (currentPage !== 'watch' || !currentVideoId || seriesVideos.length === 0) return;
    const currentIndex = seriesVideos.findIndex((v) => v.id === currentVideoId);
    if (currentIndex >= 0 && currentIndex < seriesVideos.length - 1) {
      const nextVideo = seriesVideos[currentIndex + 1];
      const nextHasSub = (nextVideo.subtitles && nextVideo.subtitles.length > 0) || Boolean(nextVideo.subtitle_url);
      if (nextVideo && (!nextVideo.video_url || !nextVideo.description || !nextHasSub)) {
        if (!loadedDetailIdsRef.current.has(nextVideo.id)) {
          fetchVideoDetails(nextVideo.id).then((details) => {
            if (details) {
              loadedDetailIdsRef.current.add(nextVideo.id);
              setVideos((prev) =>
                prev.map((v) => (v.id === nextVideo.id ? { ...v, ...details } : v))
              );
            }
          });
        }
      }
    }
  }, [currentPage, currentVideoId, seriesVideos]);

  const lastSavedHistoryTimeRef = React.useRef<number>(0);

  const handleProgressUpdate = useCallback(
    async (updated: VideoProgress) => {
      setProgressMap((prev) => ({
        ...prev,
        [updated.videoId]: updated,
      }));
  
      if (updated.currentTime < 3) return;
  
      if (!currentWatchSessionIdRef.current) {
        const newSessionId = await createWatchSessionDb(
          updated.videoId,
          updated.currentTime,
          formatSeconds(updated.duration),
          authUser?.id || null
        );
        currentWatchSessionIdRef.current = newSessionId;
        lastSavedHistoryTimeRef.current = updated.currentTime;
        const history = await fetchWatchHistoryDb(authUser?.id || null);
        setWatchHistory(history);
      } else {
        const timeDiff = Math.abs(updated.currentTime - lastSavedHistoryTimeRef.current);
        if (timeDiff >= 15) {
          lastSavedHistoryTimeRef.current = updated.currentTime;
          await updateWatchSessionProgressDb(
            currentWatchSessionIdRef.current,
            updated.currentTime
          );
        }
      }
    },
    [authUser?.id]
  );

  const handleResetProgress = useCallback((videoId: string) => {
    clearVideoProgress(videoId);
    setProgressMap((prev) => {
      const next = { ...prev };
      delete next[videoId];
      return next;
    });
    setExternalSeekTime({ time: 0, nonce: Date.now() });
  }, []);

  const handleToggleFavorite = useCallback(
    async (videoId: string) => {
      const isFav = favoriteIds.includes(videoId);
      await toggleFavoriteDb(videoId, isFav, authUser?.id || null);
      setFavoriteIds((prev) =>
        isFav ? prev.filter((id) => id !== videoId) : [...prev, videoId]
      );
    },
    [favoriteIds, authUser?.id]
  );

  const handleRemoveHistoryItem = useCallback(async (historyId: string) => {
    setWatchHistory((prev) => prev.filter((h) => h.id !== historyId));
    await removeWatchHistoryItemDb(historyId);
  }, []);

  const handleClearAllHistory = useCallback(async () => {
    await clearAllWatchHistoryDb(authUser?.id || null);
    setWatchHistory([]);
  }, [authUser?.id]);

  const handleAddTimestampBookmark = useCallback(
    (time: number, label: string) => {
      if (!currentVideo) return;
      const next = addVideoTimestampBookmark(currentVideo.id, time, label);
      setTimestampBookmarks(next);
    },
    [currentVideo]
  );

  const handleQuickBookmarkFromPlayer = useCallback(
    (currentTime: number) => {
      if (!currentVideo) return;
      const label = `Khoảnh khắc tại ${formatSeconds(currentTime)}`;
      const next = addVideoTimestampBookmark(currentVideo.id, currentTime, label);
      setTimestampBookmarks(next);
    },
    [currentVideo]
  );

  const handleRemoveTimestampBookmark = useCallback(
    (bookmarkId: string) => {
      if (!currentVideo) return;
      const next = removeVideoTimestampBookmark(currentVideo.id, bookmarkId);
      setTimestampBookmarks(next);
    },
    [currentVideo]
  );

  const handleSeekTo = useCallback((seconds: number) => {
    setExternalSeekTime({ time: seconds, nonce: Date.now() });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleVideoAdded = useCallback(
    (newVideo: Video) => {
      setVideos((prev) => [newVideo, ...prev]);
      handleSelectVideo(newVideo);
    },
    [handleSelectVideo]
  );

  const handleVideoUpdated = useCallback((updated: Video) => {
    if (updated.deleted_at === 'permanently_deleted') {
      setVideos((prev) => prev.filter((v) => v.id !== updated.id));
    } else {
      setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    }
  }, []);

  const isLight = themeMode === 'light';

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors duration-150 ${
        isLight ? 'bg-[#FAF7F9] text-slate-900' : 'bg-[#0f0f0f] text-zinc-100'
      }`}
    >
      {/* 1. SETTINGS DEDICATED PAGE (/settings, /settings/general, /settings/theme, /settings/admin) */}
      <Suspense
        fallback={
          <div className="flex-1 flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
      {currentPage === 'settings' ? (
        <SettingsPage
          initialSubTab={settingsSubTab}
          currentTheme={uiTheme}
          onChangeTheme={handleChangeTheme}
          themeMode={themeMode}
          onToggleThemeMode={handleToggleThemeMode}
          videos={videos}
          customTopics={customTopics}
          isLoading={isLoading}
          authUser={authUser}
          isAdmin={isAdmin}
          adminUsername={adminUsername}
          authLoading={authLoading}
          needsAdminSetup={needsAdminSetup}
          isPasswordRecovery={isPasswordRecovery}
          onClearPasswordRecovery={() => setIsPasswordRecovery(false)}
          onSignOut={handleSignOut}
          onVideoAdded={handleVideoAdded}
          onVideoUpdated={handleVideoUpdated}
          onAddTopic={handleAddTopic}
          onRemoveTopic={handleRemoveTopic}
          onRenameTopic={handleRenameTopic}
          onVideosReordered={(updated) => setVideos(updated)}
          onGoHome={() => navigateTo('/')}
          onNavigateSubTab={(sub) => navigateTo(`/settings/${sub}`)}
        />
      ) : uiTheme === 'canva' ? (
        /* 2. CANVA THEME VIEW */
        currentPage === 'home' ? (
          <CanvaThemeHome
            videos={filteredVideos}
            allVideos={videos}
            themeMode={themeMode}
            progressMap={progressMap}
            favoriteIds={favoriteIds}
            customTopics={customTopics}
            activeCategory={activeCategory}
            searchQuery={searchQuery}
            isLoading={isLoading}
            onSelectVideo={handleSelectVideo}
            onCategoryChange={(cat) => {
              if (cat === 'ALL') navigateTo('/');
              else navigateTo(`/tags/${slugify(cat)}`);
            }}
            onSearchChange={setSearchQuery}
            onToggleFavorite={handleToggleFavorite}
            onOpenSettings={() => navigateTo('/settings/general')}
            onToggleThemeMode={handleToggleThemeMode}
            onOpenEditor={() => {
              if (currentVideo) handleSelectVideo(currentVideo);
              else if (videos.length > 0) handleSelectVideo(videos[0]);
            }}
          />
        ) : currentVideo ? (
          <CanvaThemeEditor
            video={currentVideo}
            seriesVideos={seriesVideos}
            themeMode={themeMode}
            timestampBookmarks={timestampBookmarks}
            onProgressUpdate={handleProgressUpdate}
            onQuickBookmarkTime={handleQuickBookmarkFromPlayer}
            externalSeekTime={externalSeekTime}
            onSelectVideo={handleSelectVideo}
            onGoHome={() => navigateTo('/')}
            onOpenSettings={() => navigateTo('/settings/general')}
            onToggleThemeMode={handleToggleThemeMode}
            isFavorite={favoriteIds.includes(currentVideo.id)}
            onToggleFavorite={handleToggleFavorite}
            onResetProgress={handleResetProgress}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )
      ) : uiTheme === 'powerpoint' ? (
        /* 3. POWERPOINT THEME VIEW */
        currentPage === 'home' ? (
          <PowerPointThemeHome
            videos={filteredVideos}
            allVideos={videos}
            themeMode={themeMode}
            progressMap={progressMap}
            favoriteIds={favoriteIds}
            customTopics={customTopics}
            activeCategory={activeCategory}
            searchQuery={searchQuery}
            isLoading={isLoading}
            onSelectVideo={handleSelectVideo}
            onCategoryChange={(cat) => {
              if (cat === 'ALL') navigateTo('/');
              else navigateTo(`/tags/${slugify(cat)}`);
            }}
            onSearchChange={setSearchQuery}
            onToggleFavorite={handleToggleFavorite}
            onOpenSettings={() => navigateTo('/settings/general')}
            onToggleThemeMode={handleToggleThemeMode}
            onOpenEditor={() => {
              if (currentVideo) handleSelectVideo(currentVideo);
              else if (videos.length > 0) handleSelectVideo(videos[0]);
            }}
          />
        ) : currentVideo ? (
          <PowerPointThemeEditor
            video={currentVideo}
            seriesVideos={seriesVideos}
            themeMode={themeMode}
            timestampBookmarks={timestampBookmarks}
            onProgressUpdate={handleProgressUpdate}
            onQuickBookmarkTime={handleQuickBookmarkFromPlayer}
            externalSeekTime={externalSeekTime}
            onSelectVideo={handleSelectVideo}
            onGoHome={() => navigateTo('/')}
            onOpenSettings={() => navigateTo('/settings/general')}
            onToggleThemeMode={handleToggleThemeMode}
            isFavorite={favoriteIds.includes(currentVideo.id)}
            onToggleFavorite={handleToggleFavorite}
            onResetProgress={handleResetProgress}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )
      ) : (
        /* 4. DEFAULT THEME VIEW (YouTube Style) */
        <>
          <Header
            themeMode={themeMode}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onGoHome={() => {
              setSearchQuery('');
              navigateTo('/');
            }}
            videos={videos}
            customTopics={customTopics}
            onSearchSubmit={handleSearchSubmit}
            onSelectVideo={handleSelectVideo}
            onSelectCategory={(cat) => {
              navigateTo(`/tags/${slugify(cat)}`);
            }}
            authUser={authUser}
            isAdmin={isAdmin}
            adminUsername={adminUsername}
            authLoading={authLoading}
            onSignOut={handleSignOut}
            onOpenAdmin={() => navigateTo('/settings/admin')}
            onOpenSettings={() => navigateTo('/settings/general')}
          />

          <div className="flex-1 flex w-full">
            <YouTubeSidebar
              isOpen={isSidebarOpen}
              currentPage={currentPage}
              themeMode={themeMode}
              onToggleThemeMode={handleToggleThemeMode}
              playlistTab={playlistTab}
              activeCategory={activeCategory}
              favoritesCount={favoriteIds.length}
              historyCount={watchHistory.length}
              customTopics={customTopics}
              onSelectHomeTab={handleSelectSidebarItem}
              onCloseMobile={() => setIsSidebarOpen(false)}
              onOpenDevManage={() => navigateTo('/settings/admin')}
              onOpenSettings={() => navigateTo('/settings/general')}
            />

            {currentPage === 'home' ? (
              <HomeBentoGrid
                videos={filteredVideos}
                allVideos={videos}
                themeMode={themeMode}
                progressMap={progressMap}
                favoriteIds={favoriteIds}
                watchHistory={watchHistory}
                playlistTab={playlistTab}
                activeCategory={activeCategory}
                searchQuery={searchQuery}
                customTopics={customTopics}
                isLoading={isLoading}
                onSelectVideo={handleSelectVideo}
                onToggleFavorite={handleToggleFavorite}
                onPlaylistTabChange={(tab) => {
                  if (tab === 'favorites') navigateTo('/favorites');
                  else if (tab === 'history') navigateTo('/history');
                  else navigateTo('/');
                }}
                onCategoryChange={(cat) => {
                  if (cat === 'ALL') navigateTo('/');
                  else navigateTo(`/tags/${slugify(cat)}`);
                }}
                onRemoveHistoryItem={handleRemoveHistoryItem}
                onClearAllHistory={handleClearAllHistory}
                onClearFilters={() => navigateTo('/')}
              />
            ) : (
              <main className="flex-1 w-full min-w-0 px-2 sm:px-3 lg:px-4 py-2 sm:py-3 pb-20 md:pb-6">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 lg:gap-5 items-start w-full">
                  <div className="lg:col-span-8 min-w-0 w-full space-y-3">
                    {currentVideo && (() => {
                      const currentIndex = seriesVideos.findIndex((v) => v.id === currentVideo.id);
                      const hasPrev = currentIndex > 0;
                      const hasNext = currentIndex >= 0 && currentIndex < seriesVideos.length - 1;
                    
                      return (
                        <>
                          <CustomArtPlayer
                            video={currentVideo}
                            themeMode={themeMode}
                            timestampBookmarks={timestampBookmarks}
                            onProgressUpdate={handleProgressUpdate}
                            onQuickBookmarkTime={handleQuickBookmarkFromPlayer}
                            externalSeekTime={externalSeekTime}
                            hasPrev={hasPrev}
                            hasNext={hasNext}
                            onPrevVideo={() => {
                              if (hasPrev) handleSelectVideo(seriesVideos[currentIndex - 1]);
                            }}
                            onNextVideo={() => {
                              if (hasNext) handleSelectVideo(seriesVideos[currentIndex + 1]);
                            }}
                            onEndedNext={() => {
                              if (hasNext) handleSelectVideo(seriesVideos[currentIndex + 1]);
                            }}
                          />
                          <VideoDetails  
                            video={currentVideo}
                            themeMode={themeMode}
                            progress={progressMap[currentVideo.id] || null}
                            isFavorite={favoriteIds.includes(currentVideo.id)}
                            timestampBookmarks={timestampBookmarks}
                            activeTag={activeCategory}
                            onToggleFavorite={handleToggleFavorite}
                            onAddTimestampBookmark={handleAddTimestampBookmark}
                            onRemoveTimestampBookmark={handleRemoveTimestampBookmark}
                            onTagClick={(tag) => navigateTo(`/tags/${slugify(tag)}`)}
                            onSeekTo={handleSeekTo}
                            onResetProgress={handleResetProgress}
                          />
                        </>
                      );
                    })()}
                  </div>

                  <div className="lg:col-span-4 min-w-0 w-full">
                    <PlaylistSidebar
                      videos={seriesVideos}
                      allVideosCount={videos.length}
                      currentVideoId={currentVideo?.id || ''}
                      themeMode={themeMode}
                      progressMap={progressMap}
                      favoriteIds={favoriteIds}
                      watchHistory={watchHistory}
                      playlistTab={playlistTab}
                      searchQuery={searchQuery}
                      activeCategory={activeCategory}
                      categoryName={
                        currentVideo?.tags && currentVideo.tags.length > 0
                          ? currentVideo.tags[0]
                          : undefined
                      }
                      isLoading={isLoading}
                      onPlaylistTabChange={(tab) => {
                        if (tab === 'favorites') navigateTo('/favorites');
                        else if (tab === 'history') navigateTo('/history');
                        else navigateTo('/');
                      }}
                      onSelectVideo={handleSelectVideo}
                      onToggleFavorite={handleToggleFavorite}
                      onRemoveHistoryItem={handleRemoveHistoryItem}
                      onClearAllHistory={handleClearAllHistory}
                      onClearFilters={() => navigateTo('/')}
                      onGoHome={() => navigateTo('/')}
                    />
                  </div>
                </div>
              </main>
            )}
          </div>

          <MobileBottomNav
            currentPage={currentPage}
            themeMode={themeMode}
            playlistTab={playlistTab}
            favoritesCount={favoriteIds.length}
            historyCount={watchHistory.length}
            onSelectTab={(tab) => {
              if (tab === 'favorites') navigateTo('/favorites');
              else if (tab === 'history') navigateTo('/history');
              else navigateTo('/');
            }}
            onToggleTheme={handleToggleThemeMode}
          />
        </>
      )}
      </Suspense>

      {/* 5. SMOOTH BLUR TRANSITION LAYER WHEN SWITCHING THEMES */}
      {isSwitchingTheme && (
        <div className="fixed inset-0 z-[70000] bg-black/60 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none transition-opacity duration-300">
          <div className="w-12 h-12 rounded-2xl bg-rose-600/20 text-rose-500 border border-rose-500/30 flex items-center justify-center animate-spin mb-3 shadow-lg">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="text-white font-bold text-sm tracking-wide shadow-xs">
            Đang chuyển đổi giao diện...
          </div>
        </div>
      )}

      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme={themeMode}
      />
    </div>
  );
}
