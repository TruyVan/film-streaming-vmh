import React, { useEffect, useMemo, useState } from 'react';
import {
  Home,
  Bookmark,
  History,
  X,
  FolderHeart,
  Settings,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { PlaylistTab, ThemeMode } from '../../types/video';

interface YouTubeSidebarProps {
  isOpen: boolean;
  currentPage: 'home' | 'watch' | 'admin' | 'settings';
  themeMode: ThemeMode;
  onToggleThemeMode?: () => void;
  playlistTab: PlaylistTab;
  activeCategory: string;
  favoritesCount: number;
  historyCount: number;
  customTopics?: string[];
  onSelectHomeTab: (tab: PlaylistTab, category?: string) => void;
  onCloseMobile: () => void;
  onOpenDevManage?: () => void;
  onOpenSettings?: () => void;
}

export const YouTubeSidebar: React.FC<YouTubeSidebarProps> = ({
  isOpen,
  currentPage,
  themeMode,
  onToggleThemeMode,
  playlistTab,
  activeCategory,
  favoritesCount,
  historyCount,
  customTopics = [],
  onSelectHomeTab,
  onCloseMobile,
  onOpenDevManage,
  onOpenSettings,
}) => {
  const isLight = themeMode === 'light';
  const [topicFilter, setTopicFilter] = useState('');
  const [showAllTopics, setShowAllTopics] = useState(false);

  const filteredTopics = useMemo(() => {
    const q = topicFilter.trim().toLowerCase();
    if (!q) return customTopics;
    return customTopics.filter((t) => t.toLowerCase().includes(q));
  }, [customTopics, topicFilter]);

  const SIDEBAR_TOPIC_LIMIT = 10;
  const visibleTopics =
    topicFilter.trim() || showAllTopics
      ? filteredTopics
      : filteredTopics.slice(0, SIDEBAR_TOPIC_LIMIT);
  const hasMoreTopics =
    !topicFilter.trim() && filteredTopics.length > SIDEBAR_TOPIC_LIMIT;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCloseMobile]);

  const navItemClass = (isActive: boolean) =>
    `w-full flex items-center gap-4 px-3.5 py-2.5 rounded-xl text-sm transition-colors cursor-pointer select-none ${
      isActive
        ? isLight
          ? 'bg-[#F2BBC9]/45 text-slate-950 font-bold'
          : 'bg-white/10 text-white font-bold'
        : isLight
        ? 'text-slate-700 hover:bg-slate-200/70 font-medium'
        : 'text-zinc-300 hover:bg-white/[0.06] font-medium'
    }`;

  const renderNavLinks = (onItemClick?: () => void) => (
    <div className="flex-1 flex flex-col justify-between">
      <div>
        <div className="space-y-1">
          {/* TRANG CHỦ */}
          <button
            type="button"
            onClick={() => {
              onSelectHomeTab('all', 'ALL');
              onItemClick?.();
            }}
            className={navItemClass(
              currentPage === 'home' && playlistTab === 'all' && activeCategory === 'ALL'
            )}
          >
            <Home className="w-5 h-5 shrink-0" />
            <span className="truncate">Trang chủ</span>
          </button>

          {/* VIDEO YÊU THÍCH (/favorites) */}
          <button
            type="button"
            onClick={() => {
              onSelectHomeTab('favorites');
              onItemClick?.();
            }}
            className={navItemClass(currentPage === 'home' && playlistTab === 'favorites')}
          >
            <Bookmark className="w-5 h-5 shrink-0" />
            <span className="flex-1 text-left truncate">Video yêu thích</span>
            {favoritesCount > 0 && (
              <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-500 font-bold">
                {favoritesCount}
              </span>
            )}
          </button>

          {/* LỊCH SỬ XEM (/history) */}
          <button
            type="button"
            onClick={() => {
              onSelectHomeTab('history');
              onItemClick?.();
            }}
            className={navItemClass(currentPage === 'home' && playlistTab === 'history')}
          >
            <History className="w-5 h-5 shrink-0" />
            <span className="flex-1 text-left truncate">Lịch sử xem</span>
            {historyCount > 0 && (
              <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-500 font-bold">
                {historyCount}
              </span>
            )}
          </button>
        </div>

        <hr className={`my-3.5 ${isLight ? 'border-slate-200' : 'border-white/10'}`} />

        <div className="px-3 py-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-60">
          <span>Khám phá chủ đề</span>
          {customTopics.length > 0 && (
            <span className="font-mono text-[10px] opacity-80">{customTopics.length}</span>
          )}
        </div>

        {/* Ô tìm nhanh chủ đề khi có nhiều hơn 6 phân loại */}
        {customTopics.length > 6 && (
          <div className="px-2 mt-1 mb-1.5 relative">
            <Search className="w-3.5 h-3.5 opacity-45 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              placeholder="Lọc chủ đề..."
              className={`w-full pl-7 pr-6 py-1.5 rounded-lg border text-xs focus:outline-none transition-colors ${
                isLight
                  ? 'bg-slate-100 border-slate-200 focus:border-rose-400 text-slate-900'
                  : 'bg-white/[0.05] border-white/10 focus:border-rose-500 text-zinc-100'
              }`}
            />
            {topicFilter && (
              <button
                type="button"
                onClick={() => setTopicFilter('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 cursor-pointer"
                aria-label="Xóa lọc chủ đề"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {/* DANH SÁCH PHÂN LOẠI (/tags/:slug) - giới hạn chiều cao & cuộn độc lập */}
        <div className="space-y-1 mt-1 max-h-[42vh] overflow-y-auto pr-0.5">
          {visibleTopics.length === 0 ? (
            <div className="px-3 py-3 text-xs opacity-50 text-center">
              Không tìm thấy chủ đề.
            </div>
          ) : (
            visibleTopics.map((topic) => {
              const isActive =
                currentPage === 'home' &&
                playlistTab === 'all' &&
                activeCategory.toLowerCase() === topic.toLowerCase();

              return (
                <button
                  key={topic}
                  type="button"
                  title={topic}
                  onClick={() => {
                    onSelectHomeTab('all', topic);
                    onItemClick?.();
                  }}
                  className={navItemClass(isActive)}
                >
                  <FolderHeart className="w-4 h-4 shrink-0 opacity-75" />
                  <span className="truncate text-xs sm:text-sm">{topic}</span>
                </button>
              );
            })
          )}
        </div>

        {hasMoreTopics && (
          <button
            type="button"
            onClick={() => setShowAllTopics((prev) => !prev)}
            className={`w-full mt-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
              isLight
                ? 'text-slate-600 hover:bg-slate-200/70'
                : 'text-zinc-400 hover:bg-white/[0.06]'
            }`}
          >
            {showAllTopics ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Thu gọn</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Xem thêm {filteredTopics.length - SIDEBAR_TOPIC_LIMIT} chủ đề</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* FOOTER: Cài đặt hệ thống (Toàn bộ theme, sáng/tối & dev nằm tại đây) */}
      <div className="pt-4 mt-4 border-t border-black/10 dark:border-white/10 space-y-2">
        {onOpenSettings && (
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onItemClick?.();
            }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isLight
                ? 'bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 border border-rose-500/20'
                : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/20'
            }`}
            title="Cài đặt hệ thống & Đổi giao diện"
          >
            <Settings className="w-4 h-4 text-rose-500 shrink-0" />
            <div className="flex-1 text-left">
              <div>Cài Đặt Hệ Thống</div>
              <div className="text-[10px] font-normal opacity-75">Đổi theme, sáng/tối & quản trị</div>
            </div>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* 1. MOBILE DRAWER */}
      <div className={`md:hidden fixed inset-0 z-[9999] flex sidebar-drawer-overlay ${isOpen ? 'drawer-open' : ''}`}>
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs cursor-pointer" onClick={onCloseMobile} aria-hidden="true" />
        <aside
          className={`relative z-[10000] w-72 max-w-[85vw] h-full flex flex-col p-4 shadow-2xl overflow-y-auto sidebar-drawer-panel ${
            isOpen ? 'drawer-open' : ''
          } ${isLight ? 'bg-white border-r border-slate-200 text-slate-900' : 'bg-[#0f0f0f] border-r border-white/10 text-zinc-100'}`}
        >
          <div className="flex items-center justify-between pb-3 mb-2 border-b border-black/5 dark:border-white/10">
            <div className="flex items-center gap-2">
              <span className="w-7 h-5 rounded-md bg-[#ff0033] text-white flex items-center justify-center">
                <span className="w-0 h-0 border-y-[4px] border-y-transparent border-l-[7px] border-l-white ml-0.5" />
              </span>
              <span className="font-display text-base font-extrabold tracking-tight">Harry Potter Tube</span>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isLight ? 'hover:bg-slate-200' : 'hover:bg-white/10'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {renderNavLinks(onCloseMobile)}
        </aside>
      </div>

      {/* 2. DESKTOP NON-HOME DRAWER */}
      {currentPage !== 'home' && (
        <div className={`hidden md:flex fixed inset-0 z-[9999] sidebar-drawer-overlay ${isOpen ? 'drawer-open' : ''}`}>
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs cursor-pointer" onClick={onCloseMobile} aria-hidden="true" />
          <aside
            className={`relative z-[10000] w-72 h-full flex flex-col p-4 shadow-2xl overflow-y-auto sidebar-drawer-panel ${
              isOpen ? 'drawer-open' : ''
            } ${isLight ? 'bg-white border-r border-slate-200 text-slate-900' : 'bg-[#0f0f0f] border-r border-white/10 text-zinc-100'}`}
          >
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-black/5 dark:border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-7 h-5 rounded-md bg-[#ff0033] text-white flex items-center justify-center">
                  <span className="w-0 h-0 border-y-[4px] border-y-transparent border-l-[7px] border-l-white ml-0.5" />
                </span>
                <span className="font-display text-base font-extrabold tracking-tight">Harry Potter Tube</span>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isLight ? 'hover:bg-slate-200' : 'hover:bg-white/10'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavLinks(onCloseMobile)}
          </aside>
        </div>
      )}

      {/* 3. DESKTOP HOME SIDEBAR */}
      {currentPage === 'home' && (
        <aside
          className={`hidden md:flex flex-col shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto select-none transition-all duration-150 ${
            isOpen ? 'w-64 px-3.5 py-3' : 'w-[72px] px-1.5 py-2'
          } ${isLight ? 'bg-[#FAF7F9] text-slate-900 border-r border-slate-200/70' : 'bg-[#0f0f0f] text-zinc-100 border-r border-white/[0.04]'}`}
        >
          {isOpen ? (
            renderNavLinks()
          ) : (
            <div className="flex-1 flex flex-col justify-between items-center py-1">
              <div className="flex flex-col items-center space-y-1 w-full">
                <button
                  type="button"
                  onClick={() => onSelectHomeTab('all', 'ALL')}
                  className={`w-full py-3 px-1 rounded-xl flex flex-col items-center gap-1.5 text-[10px] cursor-pointer transition-colors ${
                    playlistTab === 'all' && activeCategory === 'ALL'
                      ? isLight
                        ? 'bg-[#F2BBC9]/45 font-semibold'
                        : 'bg-white/10 font-semibold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <Home className="w-5 h-5" />
                  <span>Trang chủ</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectHomeTab('favorites')}
                  className={`w-full py-3 px-1 rounded-xl flex flex-col items-center gap-1.5 text-[10px] cursor-pointer transition-colors ${
                    playlistTab === 'favorites'
                      ? isLight
                        ? 'bg-[#F2BBC9]/45 font-semibold'
                        : 'bg-white/10 font-semibold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <Bookmark className="w-5 h-5" />
                  <span>Yêu thích</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectHomeTab('history')}
                  className={`w-full py-3 px-1 rounded-xl flex flex-col items-center gap-1.5 text-[10px] cursor-pointer transition-colors ${
                    playlistTab === 'history'
                      ? isLight
                        ? 'bg-[#F2BBC9]/45 font-semibold'
                        : 'bg-white/10 font-semibold'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <History className="w-5 h-5" />
                  <span>Lịch sử</span>
                </button>
              </div>

              {onOpenSettings && (
                <div className="flex flex-col items-center pt-2 border-t border-black/10 dark:border-white/10 w-full">
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-rose-500 hover:bg-rose-500/15 transition-colors cursor-pointer"
                    title="Cài Đặt Hệ Thống"
                  >
                    <Settings className="w-5 h-5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>
      )}
    </>
  );
};
