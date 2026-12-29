import React, { useMemo, useRef, useState, useEffect } from 'react';
import { Check, ChevronDown, FolderHeart, Plus, Search, X } from 'lucide-react';

interface CategoryPickerProps {
  isLight: boolean;
  categories: string[];
  value: string;
  onChange: (category: string) => void;
  placeholder?: string;
  allowCreate?: boolean;
  onCreateNew?: (name: string) => void;
  countsMap?: Record<string, number>;
}

/**
 * Dropdown tìm kiếm & chọn Phân loại phim (hỗ trợ hàng chục/hàng trăm phân loại không bị vỡ form).
 */
export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  isLight,
  categories,
  value,
  onChange,
  placeholder = 'Chọn phân loại phim...',
  allowCreate = false,
  onCreateNew,
  countsMap,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEsc);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.toLowerCase().includes(q));
  }, [categories, query]);

  const exactExists = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return categories.some((c) => c.toLowerCase() === q);
  }, [categories, query]);

  const handleSelect = (cat: string) => {
    onChange(cat);
    setIsOpen(false);
    setQuery('');
  };

  const handleCreate = () => {
    const clean = query.trim();
    if (!clean) return;
    onChange(clean);
    onCreateNew?.(clean);
    setIsOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
          isOpen
            ? 'border-rose-500 ring-2 ring-rose-500/20'
            : isLight
            ? 'bg-slate-50 border-slate-300 hover:border-slate-400 text-slate-900'
            : 'bg-[#1a1a20] border-white/15 hover:border-white/25 text-white'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <FolderHeart className={`w-4 h-4 shrink-0 ${value ? 'text-rose-500' : 'opacity-40'}`} />
          <span className={`truncate ${value ? 'font-bold' : 'opacity-55'}`}>
            {value || placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 opacity-60 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute left-0 right-0 mt-1.5 z-50 rounded-xl border shadow-2xl overflow-hidden ${
            isLight
              ? 'bg-white border-slate-200 text-slate-900'
              : 'bg-[#18181d] border-white/15 text-zinc-100'
          }`}
        >
          {/* Search box */}
          <div
            className={`p-2 border-b flex items-center gap-2 ${
              isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.03]'
            }`}
          >
            <Search className="w-3.5 h-3.5 opacity-50 shrink-0 ml-1" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered.length > 0 && !query.trim()) return;
                  if (allowCreate && query.trim() && !exactExists) {
                    handleCreate();
                  } else if (filtered.length === 1) {
                    handleSelect(filtered[0]);
                  }
                }
              }}
              placeholder={allowCreate ? 'Tìm hoặc nhập tên phân loại mới...' : 'Tìm nhanh phân loại...'}
              className="flex-1 bg-transparent text-xs focus:outline-none py-1"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5 opacity-60" />
              </button>
            )}
          </div>

          {/* Options list */}
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {allowCreate && query.trim() && !exactExists && (
              <button
                type="button"
                onClick={handleCreate}
                className="w-full px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2 text-rose-500 hover:bg-rose-500/10 cursor-pointer text-left"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Tạo &amp; chọn: &quot;{query.trim()}&quot;</span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs opacity-55">
                Không tìm thấy phân loại phù hợp.
              </div>
            ) : (
              filtered.map((cat) => {
                const isSelected = value.toLowerCase() === cat.toLowerCase();
                const count = countsMap?.[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelect(cat)}
                    className={`w-full px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                      isSelected
                        ? 'bg-rose-600 text-white font-bold'
                        : isLight
                        ? 'hover:bg-slate-100 text-slate-800'
                        : 'hover:bg-white/10 text-zinc-200'
                    }`}
                  >
                    <span className="truncate flex items-center gap-2 min-w-0">
                      <span className="truncate">{cat}</span>
                      {typeof count === 'number' && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full shrink-0 ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-rose-500/10 text-rose-500'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
