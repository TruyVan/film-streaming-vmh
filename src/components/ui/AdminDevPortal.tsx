import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Plus,
  Check,
  Lock,
  KeyRound,
  Edit3,
  FileText,
  Upload,
  Trash2,
  Film,
  XCircle,
  RotateCcw,
  Image as ImageIcon,
  Calendar,
  CheckSquare,
  Square,
  AlertTriangle,
  Globe2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  FolderTree,
  RefreshCw,
  FolderPlus,
  Search,
  LogOut,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  Eye,
  EyeOff,
  User as UserIcon,
  Mail,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { NewVideoInput, SubtitleTrack, ThemeMode, UpdateVideoInput, Video } from '../../types/video';
import {
  AuthUser,
  changePasswordWithVerify,
  getAccessToken,
  requestPasswordReset,
  signInWithUsernamePassword,
  updateUserPassword,
} from '../../lib/auth';
import {
  createVideoRecord,
  hardDeleteVideoRecord,
  restoreVideoRecord,
  softDeleteVideoRecord,
  updateVideoRecord,
  updateVideoSortOrders,
  setCachedVideos,
  fetchVideoDetails,
  fetchAdminVideoSubtitleCounts,
} from '../../lib/supabase';
import {
  cancelMediaJob,
  fetchMediaJobStatus,
  inspectMediaFile,
  MediaInspectResult,
  MediaJobStatus,
  StartConvertPayload,
  startMediaConvert,
} from '../../lib/mediaProcessor';
import { MkvConvertPanel } from './MkvConvertPanel';
import { CategoryPicker } from './CategoryPicker';

interface AdminDevPortalProps {
  themeMode: ThemeMode;
  videos: Video[];
  customTopics: string[];
  isLoading?: boolean;
  hideHeader?: boolean;
  authUser: AuthUser | null;
  isAdmin: boolean;
  adminUsername?: string | null;
  authLoading: boolean;
  needsAdminSetup?: boolean;
  isPasswordRecovery?: boolean;
  onClearPasswordRecovery?: () => void;
  onSignOut: () => Promise<void> | void;
  onVideoAdded: (video: Video) => void;
  onVideoUpdated: (video: Video) => void;
  onAddTopic?: (topic: string) => Promise<void> | void;
  onRemoveTopic?: (topic: string) => Promise<void> | void;
  onRenameTopic?: (oldName: string, newName: string) => Promise<void> | void;
  onVideosReordered?: (updatedVideos: Video[]) => void;
  onGoHome: () => void;
}

const VOD_BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_ORACLE_VOD_BASE_URL) ||
  'https://158.101.153.49.sslip.io';

const AdminThumbnailPreview: React.FC<{
  src: string | null | undefined;
  title: string;
  isLight: boolean;
}> = ({ src, title }) => {
  const [hasError, setHasError] = useState(false);
  const [isBlackFrame, setIsBlackFrame] = useState(false);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    try {
      const img = e.currentTarget;
      if (!img.naturalWidth || !img.naturalHeight) return;

      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let totalLuma = 0;
        for (let i = 0; i < data.length; i += 4) {
          totalLuma += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        const avgLuma = totalLuma / (16 * 16);
        if (avgLuma < 18) {
          setIsBlackFrame(true);
        }
      }
    } catch {}
  };

  if (!src || hasError || isBlackFrame) {
    return (
      <div className="w-full h-full relative overflow-hidden bg-gradient-to-br from-slate-950 via-[#161622] to-[#25101d] flex flex-col items-center justify-between p-1.5 select-none text-center border border-white/5">
        <div className="w-full flex items-center justify-between opacity-50 text-[9px] font-mono text-zinc-300">
          <Film className="w-2.5 h-2.5 text-rose-500" />
          <span>Poster</span>
        </div>
        <span className="text-[10px] font-bold text-zinc-100 line-clamp-2 leading-tight px-0.5">
          {title}
        </span>
        <span className="text-[8px] text-rose-400 font-medium">
          Đang cập nhật
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      referrerPolicy="no-referrer"
      onLoad={handleImageLoad}
      onError={() => setHasError(true)}
      className="w-full h-full object-cover"
    />
  );
};

export const AdminDevPortal: React.FC<AdminDevPortalProps> = ({
  themeMode,
  videos,
  customTopics,
  isLoading = false,
  hideHeader = false,
  authUser,
  isAdmin,
  adminUsername = null,
  authLoading,
  needsAdminSetup = false,
  isPasswordRecovery = false,
  onClearPasswordRecovery,
  onSignOut,
  onVideoAdded,
  onVideoUpdated,
  onAddTopic,
  onRemoveTopic,
  onRenameTopic,
  onVideosReordered,
  onGoHome,
}) => {
  const isLight = themeMode === 'light';

  // Form Đăng nhập (Username/Email + Password - hoàn toàn xác thực qua Supabase Auth)
  const [authView, setAuthView] = useState<'login' | 'forgot'>('login');
  const [loginIdentifier, setLoginIdentifier] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState<boolean>(false);

  // Form Quên mật khẩu
  const [forgotIdentifier, setForgotIdentifier] = useState<string>('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string>('');

  // Form Đặt lại mật khẩu mới (sau khi bấm link từ Email khôi phục)
  const [recoveryNewPassword, setRecoveryNewPassword] = useState<string>('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState<string>('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState<boolean>(false);

  // Panel Đổi mật khẩu khi đã đăng nhập Admin
  const [showChangePasswordPanel, setShowChangePasswordPanel] = useState<boolean>(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState<string>('');
  const [newPasswordInput, setNewPasswordInput] = useState<string>('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState<string>('');
  const [showChangePasswordFields, setShowChangePasswordFields] = useState<boolean>(false);
  const [isChangingPassword, setIsChangingPassword] = useState<boolean>(false);

  const [subtitleCountsMap, setSubtitleCountsMap] = useState<Record<string, number>>({});

  const [activeTab, setActiveTab] = useState<'list' | 'add' | 'edit' | 'categories'>('list');
  const [listFilter, setListFilter] = useState<'active' | 'trash'>('active');
  const [adminSearchQuery, setAdminSearchQuery] = useState<string>('');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Form ADD
  const [addTitle, setAddTitle] = useState('');
  const [addVideoUrl, setAddVideoUrl] = useState('');
  const [addThumbnailUrl, setAddThumbnailUrl] = useState('');
  const [addEventDate, setAddEventDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [addDuration, setAddDuration] = useState('00:00:00');
  const [addCategory, setAddCategory] = useState<string>('');
  const [inlineNewCategory, setInlineNewCategory] = useState<string>('');
  const [addDescription, setAddDescription] = useState('');
  // DANH SÁCH ĐA PHỤ ĐỀ KHI THÊM
  const [addSubtitles, setAddSubtitles] = useState<SubtitleTrack[]>([]);

  // Upload States & Smart Thumbnail extraction
  const [activeVideoFile, setActiveVideoFile] = useState<File | null>(null);
  const [thumbnailSeekOffset, setThumbnailSeekOffset] = useState<number>(25);
  const [uploadedVideoFile, setUploadedVideoFile] = useState<{
    name: string;
    sizeMB: string;
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadSpeed, setUploadSpeed] = useState<string>('');
  const [uploadStatusText, setUploadStatusText] = useState<string>('');
  const activeXhrRef = useRef<XMLHttpRequest | null>(null);

  // MKV -> MP4 Inspection & Conversion States (chạy trực tiếp trên VPS qua ffmpeg/ffprobe)
  const [mkvFilename, setMkvFilename] = useState<string | null>(null);
  const [mkvInspecting, setMkvInspecting] = useState<boolean>(false);
  const [mkvInspectError, setMkvInspectError] = useState<string | null>(null);
  const [mkvInspectResult, setMkvInspectResult] = useState<MediaInspectResult | null>(null);
  const [mkvJob, setMkvJob] = useState<MediaJobStatus | null>(null);
  const mkvPollRef = useRef<number | null>(null);

  // Form EDIT
  const [editingVideoId, setEditingVideoId] = useState<string>('');
  const [editTitle, setEditTitle] = useState('');
  const [editVideoUrl, setEditVideoUrl] = useState('');
  const [editThumbnailUrl, setEditThumbnailUrl] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editCategory, setEditCategory] = useState<string>('');
  const [editDescription, setEditDescription] = useState('');
  // DANH SÁCH ĐA PHỤ ĐỀ KHI SỬA
  const [editSubtitles, setEditSubtitles] = useState<SubtitleTrack[]>([]);

  // Quản lý Phân Loại & Kéo Thả Thứ Tự Phim (Tab categories)
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [categorySearchQuery, setCategorySearchQuery] = useState<string>('');
  const [selectedCatForOrder, setSelectedCatForOrder] = useState<string>('');
  const [categoryVideosOrder, setCategoryVideosOrder] = useState<Video[]>([]);
  const [isSavingOrder, setIsSavingOrder] = useState<boolean>(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [adminCategoryFilter, setAdminCategoryFilter] = useState<string>('ALL');

  // Sửa tên phân loại
  const [editingCatName, setEditingCatName] = useState<string | null>(null);
  const [editingCatInput, setEditingCatInput] = useState<string>('');

  // Phân trang danh sách phim (Local Pagination: 5, 10, 25, 50)
  const [listPageSize, setListPageSize] = useState<number>(10);
  const [listCurrentPage, setListCurrentPage] = useState<number>(1);

  // Tự động quét và sửa các thumbnail bị đen
  const [isAutoFixingThumbnails, setIsAutoFixingThumbnails] = useState<boolean>(false);
  const [fixProgressText, setFixProgressText] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);

  const now = new Date().getTime();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const activeVideos = videos.filter((v) => !v.deleted_at);
  const trashedVideos = videos.filter((v) => {
    if (!v.deleted_at) return false;
    const deletedTime = new Date(v.deleted_at).getTime();
    return now - deletedTime <= thirtyDaysMs;
  });

  const categoryCountsMap = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const cat of customTopics) {
      map[cat] = activeVideos.filter((v) =>
        (v.tags || []).some((t) => t.toLowerCase() === cat.toLowerCase())
      ).length;
    }
    return map;
  }, [customTopics, activeVideos]);

  const filteredAdminCategories = React.useMemo(() => {
    const q = categorySearchQuery.trim().toLowerCase();
    if (!q) return customTopics;
    return customTopics.filter((c) => c.toLowerCase().includes(q));
  }, [customTopics, categorySearchQuery]);

  const currentDisplayList = listFilter === 'active' ? activeVideos : trashedVideos;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setIsAuthSubmitting(true);
    try {
      await signInWithUsernamePassword(loginIdentifier, loginPassword);
      setLoginPassword('');
      toast.success('Đăng nhập thành công!');
    } catch (err: any) {
      const msg = err?.message || 'Tên đăng nhập hoặc mật khẩu không chính xác!';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setForgotSuccessMsg('');
    setIsAuthSubmitting(true);
    try {
      const { maskedEmail } = await requestPasswordReset(forgotIdentifier);
      const msg = maskedEmail
        ? `Liên kết đặt lại mật khẩu đã được gửi tới email ${maskedEmail}. Vui lòng kiểm tra hộp thư (kể cả Spam) và bấm vào liên kết để tạo mật khẩu mới.`
        : 'Nếu tài khoản hợp lệ, liên kết đặt lại mật khẩu đã được gửi tới email đã cấu hình. Vui lòng kiểm tra hộp thư (kể cả Spam).';
      setForgotSuccessMsg(msg);
      toast.success('Đã gửi yêu cầu khôi phục mật khẩu!');
    } catch (err: any) {
      const msg = err?.message || 'Không thể gửi email đặt lại mật khẩu!';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleRecoveryResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (recoveryNewPassword.length < 6) {
      setAuthError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setAuthError('Mật khẩu xác nhận không khớp!');
      return;
    }
    setIsAuthSubmitting(true);
    try {
      await updateUserPassword(recoveryNewPassword);
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      onClearPasswordRecovery?.();
      toast.success('Đã đặt lại mật khẩu mới thành công!');
    } catch (err: any) {
      const msg = err?.message || 'Không thể đặt lại mật khẩu!';
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    if (newPasswordInput.length < 6) {
      toast.error('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (newPasswordInput !== confirmNewPasswordInput) {
      toast.error('Mật khẩu xác nhận không khớp!');
      return;
    }
    setIsChangingPassword(true);
    try {
      await changePasswordWithVerify(authUser.email, currentPasswordInput, newPasswordInput);
      setCurrentPasswordInput('');
      setNewPasswordInput('');
      setConfirmNewPasswordInput('');
      setShowChangePasswordPanel(false);
      toast.success('Đã đổi mật khẩu quản trị thành công!');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đổi mật khẩu!');
    } finally {
      setIsChangingPassword(false);
    }
  };

  // Tự động nạp số lượng phụ đề siêu nhẹ (~1KB qua RPC) cho bảng danh sách phim Admin
  useEffect(() => {
    if (!isAdmin || videos.length === 0) return;
    let isMounted = true;
    fetchAdminVideoSubtitleCounts().then((countsMap) => {
      if (!isMounted || countsMap.size === 0) return;
      const record: Record<string, number> = {};
      countsMap.forEach((val, key) => {
        record[key] = val;
      });
      setSubtitleCountsMap(record);
    });
    return () => {
      isMounted = false;
    };
  }, [isAdmin, videos.length]);

  // ==============================================================
  // THUẬT TOÁN TRÍCH XUẤT ẢNH BÌA THÔNG MINH (CHỐNG MÀN HÌNH ĐEN)
  // ==============================================================
  const generateThumbnailFromVideo = (file: File, customSeekTime?: number) => {
    setActiveVideoFile(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.src = URL.createObjectURL(file);
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      const dur = video.duration || 60;
      let candidateTimes: number[] = [];

      if (typeof customSeekTime === 'number' && customSeekTime > 0) {
        candidateTimes = [Math.min(customSeekTime, Math.max(1, dur - 2))];
      } else {
        // Tự động tìm khung hình sáng, tuyệt đối không lấy 0s-1s (gần như luôn là màn hình đen)
        if (dur > 300) {
          candidateTimes = [35, 75, 120, 180, Math.floor(dur * 0.15), 20];
        } else if (dur > 60) {
          candidateTimes = [15, 30, 45, Math.floor(dur * 0.2), 10];
        } else {
          candidateTimes = [
            Math.max(2, Math.floor(dur * 0.2)),
            Math.max(3, Math.floor(dur * 0.4)),
            Math.max(4, Math.floor(dur * 0.6)),
          ];
        }
      }

      let currentProbeIdx = 0;
      let bestDataUrl = '';
      let highestBrightness = -1;

      const attemptSeek = (timeSec: number) => {
        video.currentTime = Math.max(0.5, Math.min(timeSec, dur - 0.5));
      };

      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          // TỐI ƯU HÓA: Thumbnail card chuẩn tỷ lệ 16:9 với kích thước 480x270 thay vì 1280x720,
          // giúp giảm 96% dung lượng base64 (chỉ còn ~8KB - 12KB) giúp Supabase load dưới 100ms!
          canvas.width = 480;
          canvas.height = 270;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imgData.data;

            // Đo độ sáng trung bình (tránh màn hình đen)
            let totalLuma = 0;
            const step = Math.max(1, Math.floor(data.length / 400)) * 4; // Lấy mẫu ~400 điểm ảnh
            let sampleCount = 0;
            for (let i = 0; i < data.length; i += step) {
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];
              totalLuma += 0.299 * r + 0.587 * g + 0.114 * b;
              sampleCount++;
            }
            const avgBrightness = sampleCount > 0 ? totalLuma / sampleCount : 0;
            const currentDataUrl = canvas.toDataURL('image/jpeg', 0.65);

            if (avgBrightness > highestBrightness) {
              highestBrightness = avgBrightness;
              bestDataUrl = currentDataUrl;
            }

            // Nếu độ sáng > 25 (khung hình rõ nét, không đen) hoặc đã thử hết các mốc
            if (avgBrightness > 25 || currentProbeIdx >= candidateTimes.length - 1) {
              const finalUrl = avgBrightness > 20 ? currentDataUrl : bestDataUrl;
              setAddThumbnailUrl(finalUrl);
              setThumbnailSeekOffset(candidateTimes[currentProbeIdx]);
              toast.info(`Đã trích xuất ảnh bìa sắc nét từ giây ${candidateTimes[currentProbeIdx]}s!`);
              URL.revokeObjectURL(video.src);
            } else {
              // Khung hình quá tối (màn hình đen mở đầu), thử mốc kế tiếp
              currentProbeIdx++;
              attemptSeek(candidateTimes[currentProbeIdx]);
            }
          }
        } catch (err) {
          console.warn('Lỗi trích xuất thumbnail:', err);
          URL.revokeObjectURL(video.src);
        }
      };

      attemptSeek(candidateTimes[0]);
    };
  };

  const handleCycleThumbnail = () => {
    if (!activeVideoFile) {
      toast.warning('Chưa có file video để trích xuất lại ảnh bìa.');
      return;
    }
    const nextOffset = thumbnailSeekOffset + 25;
    setThumbnailSeekOffset(nextOffset);
    generateThumbnailFromVideo(activeVideoFile, nextOffset);
  };

  // Trích xuất ảnh bìa trực tiếp từ link video trên VPS Oracle (hỗ trợ phục hồi ảnh đen)
  const extractThumbnailFromVideoUrl = (videoUrl: string, seekSec = 35): Promise<string> => {
    return new Promise((resolve, reject) => {
      if (!videoUrl) return reject(new Error('Chưa có link video'));
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.preload = 'auto';
      video.src = videoUrl;
      video.muted = true;
      video.playsInline = true;

      const timer = window.setTimeout(() => {
        reject(new Error('Quá thời gian tải video từ VPS (timeout 15s)'));
      }, 15000);

      video.onloadedmetadata = () => {
        const dur = video.duration || 60;
        const targetTime = Math.min(seekSec, Math.max(2, dur - 5));
        video.currentTime = targetTime;
      };

      video.onseeked = () => {
        window.clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          // Tối ưu hóa kích thước 480x270 JPEG 0.65 để dung lượng siêu nhẹ ~8KB
          canvas.width = 480;
          canvas.height = 270;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
            resolve(dataUrl);
          } else {
            reject(new Error('Không thể khởi tạo canvas'));
          }
        } catch (err: any) {
          reject(err);
        }
      };

      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Lỗi tải video từ VPS (vui lòng kiểm tra link)'));
      };
    });
  };

  const handleAutoFixAllBlackThumbnails = async () => {
    // Nếu có phim chưa tải video_url, đảm bảo nạp đủ
    const candidates = videos.filter(
      (v) => !v.deleted_at && (!v.thumbnail_url || v.thumbnail_url.length < 500)
    );

    if (candidates.length === 0) {
      toast.info('Tất cả các bộ phim hiện tại đều đã có ảnh bìa sắc nét!');
      return;
    }

    if (
      !window.confirm(
        `Tìm thấy ${candidates.length} bộ phim chưa có ảnh bìa hoặc bị đen. Bạn có muốn tự động kết nối VPS để chụp ảnh bìa sắc nét cho các phim này và lưu vào Supabase?`
      )
    ) {
      return;
    }

    setIsAutoFixingThumbnails(true);
    let successCount = 0;

    for (let i = 0; i < candidates.length; i++) {
      let v = candidates[i];
      setFixProgressText(`Đang sửa ${i + 1}/${candidates.length}: ${v.title}...`);
      try {
        if (!v.video_url) {
          const details = await fetchVideoDetails(v.id);
          if (details) v = { ...v, ...details };
        }
        if (!v.video_url) continue;

        const newThumb = await extractThumbnailFromVideoUrl(v.video_url, 35);
        if (newThumb) {
          const updated = await updateVideoRecord({
            id: v.id,
            title: v.title,
            description: v.description || '',
            event_date: v.event_date,
            duration: v.duration || '00:00:00',
            video_url: v.video_url,
            thumbnail_url: newThumb,
            tags: v.tags || [],
            subtitle_url: v.subtitle_url || undefined,
            subtitles: v.subtitles || [],
            sort_order: v.sort_order,
          });
          onVideoUpdated(updated);
          successCount++;
        }
      } catch (err: any) {
        console.warn(`Không thể trích xuất cho ${v.title}:`, err?.message);
      }
    }

    setIsAutoFixingThumbnails(false);
    setFixProgressText('');
    toast.success(`Đã tự động trích xuất và cập nhật ảnh bìa cho ${successCount} bộ phim lên Supabase!`);
  };

  const autoDetectVideoDuration = (file: File) => {
    const tempVideo = document.createElement('video');
    tempVideo.preload = 'metadata';
    tempVideo.src = URL.createObjectURL(file);
    tempVideo.onloadedmetadata = () => {
      URL.revokeObjectURL(tempVideo.src);
      const totalSec = Math.floor(tempVideo.duration);
      if (!isNaN(totalSec) && totalSec > 0) {
        const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
        const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
        const s = (totalSec % 60).toString().padStart(2, '0');
        setAddDuration(`${h}:${m}:${s}`);
      }
    };
  };

  const stopMkvPolling = () => {
    if (mkvPollRef.current !== null) {
      window.clearInterval(mkvPollRef.current);
      mkvPollRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopMkvPolling();
    };
  }, []);

  const resetMkvStates = () => {
    stopMkvPolling();
    setMkvFilename(null);
    setMkvInspecting(false);
    setMkvInspectError(null);
    setMkvInspectResult(null);
    setMkvJob(null);
  };

  const runMkvInspect = async (filename: string) => {
    setMkvFilename(filename);
    setMkvInspecting(true);
    setMkvInspectError(null);
    setMkvInspectResult(null);
    setMkvJob(null);
    try {
      const result = await inspectMediaFile(VOD_BASE_URL, filename);
      setMkvInspectResult(result);
      if (result.durationFormatted && result.durationFormatted !== '00:00:00') {
        setAddDuration(result.durationFormatted);
      }
      toast.info(
        `Đã đọc xong MKV: ${result.audio.length} track âm thanh, ${result.subtitles.length} phụ đề nhúng.`
      );
    } catch (err: any) {
      setMkvInspectError(err?.message || 'Không thể phân tích file MKV trên VPS.');
    } finally {
      setMkvInspecting(false);
    }
  };

  const handleStartMkvConvert = async (payload: StartConvertPayload) => {
    stopMkvPolling();
    setMkvInspectError(null);
    try {
      const started = await startMediaConvert(VOD_BASE_URL, payload);
      setMkvJob(started);

      mkvPollRef.current = window.setInterval(async () => {
        try {
          const status = await fetchMediaJobStatus(VOD_BASE_URL, started.jobId);
          setMkvJob(status);

          if (status.status === 'completed') {
            stopMkvPolling();
            setAddVideoUrl(status.outputUrl);
            if (status.duration) setAddDuration(status.duration);
            if (status.thumbnailUrl) setAddThumbnailUrl(status.thumbnailUrl);
            if (status.subtitles && status.subtitles.length > 0) {
              setAddSubtitles((prev) => {
                const existingUrls = new Set(prev.map((s) => s.url));
                const next = [...prev];
                for (const sub of status.subtitles) {
                  if (!existingUrls.has(sub.url)) {
                    next.push(sub);
                  }
                }
                return next;
              });
            }
            if (status.outputFilename) {
              setUploadedVideoFile({
                name: status.outputFilename,
                sizeMB: status.outputSizeMB ? String(status.outputSizeMB) : uploadedVideoFile?.sizeMB || '',
              });
            }
            toast.success(
              `Đã chuyển đổi "${status.outputFilename}" sang MP4 thành công!`
            );
          } else if (status.status === 'failed' || status.status === 'cancelled') {
            stopMkvPolling();
            if (status.status === 'failed') {
              toast.error(status.error || 'Chuyển đổi MKV sang MP4 thất bại!');
            }
          }
        } catch (pollErr: any) {
          stopMkvPolling();
          toast.error(pollErr?.message || 'Mất kết nối khi theo dõi tiến trình chuyển đổi.');
        }
      }, 1500);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bắt đầu chuyển đổi MKV.');
    }
  };

  const handleCancelMkvJob = async () => {
    if (!mkvJob) return;
    stopMkvPolling();
    await cancelMediaJob(VOD_BASE_URL, mkvJob.jobId);
    setMkvJob((prev) => (prev ? { ...prev, status: 'cancelled', stageLabel: 'Đã hủy chuyển đổi' } : null));
    toast.info('Đã gửi lệnh hủy chuyển đổi.');
  };

  const handleVideoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    resetMkvStates();
    setActiveVideoFile(file);

    const isMkv = file.name.toLowerCase().endsWith('.mkv') || file.type === 'video/x-matroska';

    const cleanName = file.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '');

    if (!addTitle) {
      setAddTitle(file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '));
    }

    // Trình duyệt không đọc ổn định metadata/thumbnail của file MKV -> VPS ffprobe/ffmpeg sẽ xử lý
    if (!isMkv) {
      autoDetectVideoDuration(file);
      generateThumbnailFromVideo(file);
    } else {
      setAddVideoUrl('');
    }

    const sizeInMB = (file.size / (1024 * 1024)).toFixed(1);
    setUploadedVideoFile({ name: cleanName, sizeMB: sizeInMB });

    const targetUrl = `${VOD_BASE_URL}/videos/${cleanName}`;
    setUploadProgress(0);
    setUploadStatusText(`Đang tải lên: ${cleanName}...`);

    // Đính kèm Supabase Admin JWT để Nginx auth_request trên Oracle VPS xác thực trước khi ghi đĩa
    const accessToken = await getAccessToken();

    const xhr = new XMLHttpRequest();
    activeXhrRef.current = xhr;
    const startTime = Date.now();

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        const elapsedTime = (Date.now() - startTime) / 1000;
        const speedBytes = event.loaded / elapsedTime;
        const speedMB = (speedBytes / (1024 * 1024)).toFixed(1);

        setUploadProgress(percent);
        setUploadSpeed(`${speedMB} MB/s (${(event.loaded / 1048576).toFixed(0)} / ${sizeInMB} MB)`);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        setUploadProgress(100);
        if (isMkv) {
          setUploadStatusText('Đã tải file MKV lên VPS — đang quét track...');
          toast.success(`Đã nạp "${cleanName}" lên VPS. Đang phân tích audio & phụ đề...`);
          runMkvInspect(cleanName);
        } else {
          setAddVideoUrl(targetUrl);
          setUploadStatusText('Upload thành công 100%!');
          toast.success(`Đã nạp phim "${cleanName}" lên VPS thành công!`);
        }
      } else if (xhr.status === 401 || xhr.status === 403) {
        toast.error(`VPS từ chối upload (HTTP ${xhr.status}): Phiên quản trị không hợp lệ hoặc đã hết hạn!`);
        setUploadProgress(null);
      } else {
        toast.error(`Lỗi nạp file lên VPS (HTTP ${xhr.status})`);
        setUploadProgress(null);
      }
      activeXhrRef.current = null;
    };

    xhr.onerror = () => {
      toast.error('Lỗi đường truyền mạng đến máy chủ Oracle.');
      setUploadProgress(null);
      activeXhrRef.current = null;
    };

    xhr.open('PUT', targetUrl, true);
    if (accessToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    }
    xhr.send(file);
  };

  // ==========================================
  // QUẢN LÝ ĐA PHỤ ĐỀ (SUBTITLE TRACKS MANAGER)
  // ==========================================
  const handleAddSubtitleTrack = (mode: 'add' | 'edit') => {
    const isFirst = mode === 'add' ? addSubtitles.length === 0 : editSubtitles.length === 0;
    const newTrack: SubtitleTrack = {
      name: isFirst ? 'Tiếng Việt' : 'English',
      url: '',
      default: isFirst,
    };
    if (mode === 'add') {
      setAddSubtitles([...addSubtitles, newTrack]);
    } else {
      setEditSubtitles([...editSubtitles, newTrack]);
    }
  };

  const handleRemoveSubtitleTrack = (index: number, mode: 'add' | 'edit') => {
    if (mode === 'add') {
      const next = addSubtitles.filter((_, i) => i !== index);
      if (addSubtitles[index]?.default && next.length > 0) next[0].default = true;
      setAddSubtitles(next);
    } else {
      const next = editSubtitles.filter((_, i) => i !== index);
      if (editSubtitles[index]?.default && next.length > 0) next[0].default = true;
      setEditSubtitles(next);
    }
  };

  const handleUpdateTrackField = (
    index: number,
    field: keyof SubtitleTrack,
    val: any,
    mode: 'add' | 'edit'
  ) => {
    const list = mode === 'add' ? [...addSubtitles] : [...editSubtitles];
    if (field === 'default') {
      list.forEach((track, i) => {
        track.default = i === index;
      });
    } else {
      (list[index] as any)[field] = val;
    }

    if (mode === 'add') setAddSubtitles(list);
    else setEditSubtitles(list);
  };

  const handleSubtitleFileSelectedForTrack = (
    e: React.ChangeEvent<HTMLInputElement>,
    index: number,
    mode: 'add' | 'edit'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileName = file.name;
    const isSrtOrVtt = fileName.endsWith('.srt') || fileName.endsWith('.vtt') || fileName.endsWith('.txt');
    if (!isSrtOrVtt) {
      toast.error('Chỉ hỗ trợ file phụ đề định dạng .srt hoặc .vtt');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const mime = fileName.endsWith('.vtt') ? 'text/vtt' : 'text/plain';
        const dataUri = `data:${mime};charset=utf-8,${encodeURIComponent(content)}`;
        handleUpdateTrackField(index, 'url', dataUri, mode);
        toast.success(`Đã nạp file "${fileName}" cho phụ đề!`);
      }
    };
    reader.readAsText(file);
  };

  const handleCustomThumbnailUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'add' | 'edit'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Nén ảnh tải từ máy tính về kích thước 480x270 JPEG 0.70 để tránh đẩy ảnh 5MB vào DB
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 270;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 480, 270);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.7);
        if (mode === 'add') setAddThumbnailUrl(compressedUrl);
        else setEditThumbnailUrl(compressedUrl);
        toast.success('Đã tải và tối ưu ảnh bìa!');
      }
    };
    img.src = objectUrl;
  };

  const handleCancelUpload = () => {
    if (activeXhrRef.current) {
      activeXhrRef.current.abort();
      activeXhrRef.current = null;
    }
    if (mkvJob?.status === 'running') {
      cancelMediaJob(VOD_BASE_URL, mkvJob.jobId);
    }
    resetMkvStates();
    setUploadProgress(null);
    setUploadedVideoFile(null);
    setAddVideoUrl('');
    setAddThumbnailUrl('');
    setActiveVideoFile(null);
    toast.info('Đã xóa file vừa nạp.');
  };

  // Mở Form SỬA PHIM: Tự động chuyển đổi phụ đề đơn cũ sang mảng đa phụ đề
  const handleStartEdit = async (video: Video) => {
    let currentVideo = video;
    if (!currentVideo.video_url || !currentVideo.description || !currentVideo.subtitles || currentVideo.subtitles.length === 0) {
      try {
        const details = await fetchVideoDetails(video.id);
        if (details) {
          currentVideo = { ...video, ...details };
        }
      } catch (err) {
        console.warn('Không thể nạp chi tiết phim để sửa:', err);
      }
    }

    setEditingVideoId(currentVideo.id);
    setEditTitle(currentVideo.title);
    setEditVideoUrl(currentVideo.video_url || '');
    setEditThumbnailUrl(currentVideo.thumbnail_url || '');
    setEditEventDate(currentVideo.event_date);
    setEditDuration(currentVideo.duration || '00:00:00');

    // Chuyển đổi phụ đề sang mảng đa phụ đề chuẩn
    if (currentVideo.subtitles && currentVideo.subtitles.length > 0) {
      setEditSubtitles(currentVideo.subtitles);
    } else if (currentVideo.subtitle_url) {
      setEditSubtitles([{ name: 'Tiếng Việt', url: currentVideo.subtitle_url, default: true }]);
    } else {
      setEditSubtitles([]);
    }

    const currentCat = (currentVideo.tags && currentVideo.tags.length > 0) ? currentVideo.tags[0] : '';
    setEditCategory(currentCat);

    setEditDescription(currentVideo.description || '');
    onVideoUpdated(currentVideo);
    setActiveTab('edit');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.length === currentDisplayList.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(currentDisplayList.map((v) => v.id));
    }
  };

  const handleToggleSelectItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSoftDelete = async (targets: string[]) => {
    if (window.confirm(`Chuyển ${targets.length} phim vào thùng rác? (Tự động xóa hẳn sau 30 ngày)`)) {
      for (const id of targets) {
        await softDeleteVideoRecord(id);
        const v = videos.find((item) => item.id === id);
        if (v) {
          const updated = { ...v, deleted_at: new Date().toISOString() };
          onVideoUpdated(updated);
        }
      }
      setSelectedIds([]);
      setCachedVideos(
        videos.map((v) =>
          targets.includes(v.id) ? { ...v, deleted_at: new Date().toISOString() } : v
        )
      );
      toast.success(`Đã chuyển ${targets.length} phim vào thùng rác.`);
    }
  };

  const handleRestore = async (targets: string[]) => {
    for (const id of targets) {
      await restoreVideoRecord(id);
      const v = videos.find((item) => item.id === id);
      if (v) {
        const updated = { ...v, deleted_at: null };
        onVideoUpdated(updated);
      }
    }
    setSelectedIds([]);
    setCachedVideos(
      videos.map((v) => (targets.includes(v.id) ? { ...v, deleted_at: null } : v))
    );
    toast.success(`Đã khôi phục ${targets.length} phim về rạp!`);
  };

  // Xóa vĩnh viễn: Xóa cả trên Supabase LẪN trên ổ cứng VPS Oracle!
  const handleHardDelete = async (targets: string[]) => {
    if (
      window.confirm(
        `CẢNH BÁO: Xóa vĩnh viễn ${targets.length} phim khỏi cơ sở dữ liệu VÀ giải phóng dung lượng ổ cứng VPS? Hành động này không thể hoàn tác!`
      )
    ) {
      for (const id of targets) {
        let v = videos.find((item) => item.id === id);

        // Nếu video chưa có video_url (chưa nạp đầy đủ), fetch nhanh để lấy link xóa file VPS
        if (v && !v.video_url) {
          try {
            const details = await fetchVideoDetails(id);
            if (details) v = { ...v, ...details };
          } catch {}
        }

        // 1. GỬI LỆNH XÓA FILE VẬT LÝ TRÊN Ổ CỨNG VPS ORACLE QUA WEBDAV (CÓ KÈM ADMIN JWT)
        if (v && v.video_url && (v.video_url.includes('sslip.io') || v.video_url.includes(VOD_BASE_URL))) {
          try {
            const accessToken = await getAccessToken();
            await fetch(v.video_url, {
              method: 'DELETE',
              headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
            });
            console.log(`Đã xóa sạch file trên ổ cứng VPS: ${v.video_url}`);
          } catch (err) {
            console.warn('Không thể xóa file vật lý trên VPS (có thể file không tồn tại):', err);
          }
        }

        // 2. Xóa bản ghi trong database Supabase
        await hardDeleteVideoRecord(id);
        if (v) onVideoUpdated({ ...v, deleted_at: 'permanently_deleted' });
      }

      setSelectedIds([]);
      setCachedVideos(videos.filter((v) => !targets.includes(v.id)));
      toast.success(`Đã xóa vĩnh viễn ${targets.length} phim và giải phóng ổ cứng VPS!`);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addTitle.trim() || !addVideoUrl.trim()) {
      toast.error('Vui lòng đợi upload phim hoàn tất hoặc dán link phát (.mp4)!');
      return;
    }

    const finalCategory = addCategory.trim() || inlineNewCategory.trim();
    if (!finalCategory) {
      toast.error('Vui lòng chọn hoặc nhập 1 Phân Loại duy nhất cho bộ phim!');
      return;
    }

    if (inlineNewCategory.trim() && onAddTopic) {
      await onAddTopic(inlineNewCategory.trim());
    }

    const validSubs = addSubtitles.filter((s) => s.name.trim() && s.url.trim());
    const defaultSub = validSubs.find((s) => s.default) || validSubs[0];

    setIsSubmitting(true);
    const payload: NewVideoInput = {
      title: addTitle.trim(),
      description: addDescription.trim() || '',
      event_date: addEventDate,
      duration: addDuration.trim() || '00:00:00',
      video_url: addVideoUrl.trim(),
      thumbnail_url: addThumbnailUrl.trim() || undefined,
      tags: [finalCategory],
      subtitle_url: defaultSub?.url || undefined,
      subtitles: validSubs,
    };

    try {
      const created = await createVideoRecord(payload);
      onVideoAdded(created);
      setCachedVideos([created, ...videos]);
      toast.success(`Đã đăng bộ phim "${created.title}" thuộc phân loại "${finalCategory}"!`);

      setAddTitle('');
      setAddVideoUrl('');
      setAddThumbnailUrl('');
      setAddSubtitles([]);
      setUploadedVideoFile(null);
      setUploadProgress(null);
      setAddDescription('');
      setAddCategory('');
      setInlineNewCategory('');
      setActiveVideoFile(null);
      resetMkvStates();
      // Sau khi upload/thêm phim thành công: Quay trở lại danh sách phim
      setActiveTab('list');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      toast.error(err.message || 'Lỗi khi lưu video.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideoId) return;

    const finalCategory = editCategory.trim();
    if (!finalCategory) {
      toast.error('Vui lòng chọn 1 Phân Loại duy nhất cho bộ phim!');
      return;
    }

    const validSubs = editSubtitles.filter((s) => s.name.trim() && s.url.trim());
    const defaultSub = validSubs.find((s) => s.default) || validSubs[0];

    setIsSubmitting(true);
    const payload: UpdateVideoInput = {
      id: editingVideoId,
      title: editTitle.trim(),
      description: editDescription.trim() || '',
      event_date: editEventDate,
      duration: editDuration.trim() || '00:00:00',
      video_url: editVideoUrl.trim(),
      thumbnail_url: editThumbnailUrl.trim() || undefined,
      tags: [finalCategory],
      subtitle_url: defaultSub?.url || undefined,
      subtitles: validSubs,
    };

    try {
      const updated = await updateVideoRecord(payload);
      onVideoUpdated(updated);
      setCachedVideos(videos.map((v) => (v.id === updated.id ? updated : v)));
      toast.success(`Đã cập nhật phim "${updated.title}" với phân loại "${finalCategory}"!`);
      setActiveTab('list');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      toast.error(err.message || 'Lỗi khi cập nhật phim.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ==============================================================
  // QUẢN LÝ PHÂN LOẠI & THỨ TỰ PHIM (KÉO THẢ)
  // ==============================================================
  const handleAddNewCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (!clean) return;
    if (customTopics.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      toast.warning(`Phân loại "${clean}" đã tồn tại.`);
      return;
    }
    if (onAddTopic) {
      await onAddTopic(clean);
      setNewCategoryName('');
      toast.success(`Đã thêm phân loại "${clean}" thành công!`);
      if (!selectedCatForOrder) {
        setSelectedCatForOrder(clean);
      }
    }
  };

  const handleRemoveCategory = async (cat: string) => {
    if (window.confirm(`Bạn có chắc muốn xóa phân loại "${cat}"? (Các video thuộc phân loại này vẫn được giữ nguyên đầy đủ)`)) {
      if (onRemoveTopic) {
        await onRemoveTopic(cat);
        toast.success(`Đã xóa phân loại "${cat}".`);
        if (selectedCatForOrder.toLowerCase() === cat.toLowerCase()) {
          setSelectedCatForOrder('');
        }
      }
    }
  };

  const handleStartRenameCategory = (e: React.MouseEvent, cat: string) => {
    e.stopPropagation();
    setEditingCatName(cat);
    setEditingCatInput(cat);
  };

  const handleCancelRenameCategory = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingCatName(null);
    setEditingCatInput('');
  };

  const handleSaveRenameCategory = async (e: React.MouseEvent | React.FormEvent, oldName: string) => {
    e.stopPropagation();
    e.preventDefault();
    const cleanNew = editingCatInput.trim();
    if (!cleanNew) {
      toast.warning('Tên phân loại không được để trống.');
      return;
    }
    if (cleanNew.toLowerCase() === oldName.toLowerCase()) {
      setEditingCatName(null);
      return;
    }
    if (customTopics.some((t) => t.toLowerCase() === cleanNew.toLowerCase())) {
      toast.warning(`Phân loại "${cleanNew}" đã tồn tại.`);
      return;
    }

    if (onRenameTopic) {
      await onRenameTopic(oldName, cleanNew);
      toast.success(`Đã đổi tên phân loại thành "${cleanNew}"!`);
      if (selectedCatForOrder.toLowerCase() === oldName.toLowerCase()) {
        setSelectedCatForOrder(cleanNew);
      }
      setEditingCatName(null);
      setEditingCatInput('');
    }
  };

  // Đồng bộ danh sách phim của phân loại đang được chọn để sắp xếp
  useEffect(() => {
    if (!selectedCatForOrder) {
      if (customTopics.length > 0) {
        setSelectedCatForOrder(customTopics[0]);
      } else {
        setCategoryVideosOrder([]);
        return;
      }
    }

    const targetCat = selectedCatForOrder || customTopics[0];
    const matched = videos
      .filter((v) => !v.deleted_at && (v.tags || []).some((t) => t.toLowerCase() === targetCat.toLowerCase()))
      .sort((a, b) => {
        if (typeof a.sort_order === 'number' && typeof b.sort_order === 'number' && a.sort_order !== b.sort_order) {
          return a.sort_order - b.sort_order;
        }
        const dateA = a.event_date ? new Date(a.event_date).getTime() : 0;
        const dateB = b.event_date ? new Date(b.event_date).getTime() : 0;
        if (dateA !== dateB) return dateA - dateB;
        const createA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const createB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return createA - createB;
      });

    setCategoryVideosOrder(matched);
  }, [selectedCatForOrder, customTopics, videos]);

  const handleAutoSortOldestFirst = () => {
    const sorted = [...categoryVideosOrder].sort((a, b) => {
      const dateA = a.event_date ? new Date(a.event_date).getTime() : 0;
      const dateB = b.event_date ? new Date(b.event_date).getTime() : 0;
      if (dateA !== dateB) return dateA - dateB;
      const createA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const createB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return createA - createB;
    });
    setCategoryVideosOrder(sorted);
    toast.info('Đã xếp danh sách theo ngày phát hành: Cũ nhất ở trên cùng → Mới nhất ở dưới.');
  };

  const handleMoveMovie = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= categoryVideosOrder.length) return;
    const updated = [...categoryVideosOrder];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setCategoryVideosOrder(updated);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    const updated = [...categoryVideosOrder];
    const [draggedItem] = updated.splice(draggedIndex, 1);
    updated.splice(index, 0, draggedItem);
    setDraggedIndex(index);
    setCategoryVideosOrder(updated);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggedIndex(null);
  };

  const handleSaveCategoryOrder = async () => {
    if (categoryVideosOrder.length === 0) return;
    setIsSavingOrder(true);
    try {
      const itemsToUpdate = categoryVideosOrder.map((v, idx) => ({
        id: v.id,
        sort_order: idx + 1,
      }));

      const res = await updateVideoSortOrders(itemsToUpdate);

      // Cập nhật lại state videos trên client
      const updatedAll = videos.map((v) => {
        const found = itemsToUpdate.find((item) => item.id === v.id);
        if (found) return { ...v, sort_order: found.sort_order };
        return v;
      });

      if (onVideosReordered) {
        onVideosReordered(updatedAll);
      }
      setCachedVideos(updatedAll);

      if (res && res.needsSqlMigration) {
        alert(
          `LƯU Ý QUAN TRỌNG VỀ DATABASE SUPABASE:\n${res.message}\n\nHãy mở Supabase -> SQL Editor -> dán lệnh trên và bấm RUN để thứ tự phim được lưu vĩnh viễn trên Supabase!`
        );
        toast.error('Chưa thể lưu lên Supabase vì database chưa có cột sort_order! Hãy chạy lệnh SQL.');
      } else {
        toast.success(
          `Đã lưu vĩnh viễn thứ tự ${categoryVideosOrder.length} tập phim của "${selectedCatForOrder}" lên Supabase!`
        );
      }
    } catch (err: any) {
      toast.error('Lỗi khi lưu thứ tự phim: ' + err.message);
    } finally {
      setIsSavingOrder(false);
    }
  };

  // RENDER KHUNG ĐA PHỤ ĐỀ (DÙNG CHUNG CHO CẢ THÊM VÀ SỬA) - Thiết kế tinh gọn kiểu YouTube Studio
  const renderSubtitleManager = (mode: 'add' | 'edit') => {
    const list = mode === 'add' ? addSubtitles : editSubtitles;

    return (
      <div
        className={`rounded-lg border transition-colors ${
          isLight ? 'bg-white border-neutral-200' : 'bg-[#282828]/50 border-white/10'
        }`}
      >
        <div
          className={`px-4 py-3 flex items-center justify-between gap-2 border-b ${
            isLight ? 'border-neutral-200' : 'border-white/10'
          }`}
        >
          <div>
            <div className="text-xs font-semibold">Phụ đề (.SRT / .VTT)</div>
            <p className={`text-[11px] mt-0.5 ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
              Hỗ trợ nhiều ngôn ngữ, chọn 1 bản làm mặc định khi phát.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleAddSubtitleTrack(mode)}
            className={`px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer transition-colors shrink-0 ${
              isLight
                ? 'border-neutral-300 hover:bg-neutral-100 text-neutral-800'
                : 'border-white/20 hover:bg-white/10 text-neutral-100'
            }`}
          >
            + Thêm ngôn ngữ
          </button>
        </div>

        {list.length === 0 ? (
          <div className={`px-4 py-5 text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
            Chưa có phụ đề nào. Bấm &quot;+ Thêm ngôn ngữ&quot; để thêm Tiếng Việt, English...
          </div>
        ) : (
          <div className={`divide-y ${isLight ? 'divide-neutral-200' : 'divide-white/10'}`}>
            {list.map((track, idx) => (
              <div
                key={idx}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
              >
                <div className="w-full sm:w-36 shrink-0">
                  <input
                    type="text"
                    value={track.name}
                    onChange={(e) => handleUpdateTrackField(idx, 'name', e.target.value, mode)}
                    placeholder="VD: Tiếng Việt"
                    className={`w-full px-3 py-1.5 rounded-md border text-xs focus:outline-none ${
                      isLight
                        ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                        : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                    }`}
                  />
                </div>

                <label
                  className={`px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer shrink-0 transition-colors text-center ${
                    isLight
                      ? 'border-neutral-300 hover:bg-neutral-100 text-neutral-700'
                      : 'border-white/20 hover:bg-white/10 text-neutral-200'
                  }`}
                >
                  Chọn file
                  <input
                    type="file"
                    accept=".srt,.vtt,.txt"
                    onChange={(e) => handleSubtitleFileSelectedForTrack(e, idx, mode)}
                    className="hidden"
                  />
                </label>

                <input
                  type="text"
                  value={track.url}
                  onChange={(e) => handleUpdateTrackField(idx, 'url', e.target.value, mode)}
                  placeholder="URL phụ đề hoặc nạp từ file..."
                  className={`flex-1 min-w-0 px-3 py-1.5 rounded-md border text-xs font-mono truncate focus:outline-none ${
                    isLight
                      ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                      : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                  }`}
                />

                <button
                  type="button"
                  onClick={() => handleUpdateTrackField(idx, 'default', true, mode)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer shrink-0 transition-colors ${
                    track.default
                      ? isLight
                        ? 'bg-neutral-900 text-white'
                        : 'bg-white text-neutral-900'
                      : isLight
                      ? 'text-neutral-600 hover:bg-neutral-100'
                      : 'text-neutral-400 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {track.default ? 'Mặc định' : 'Đặt mặc định'}
                </button>

                <button
                  type="button"
                  onClick={() => handleRemoveSubtitleTrack(idx, mode)}
                  aria-label="Xóa phụ đề"
                  title="Xóa track phụ đề này"
                  className={`p-1.5 rounded-md cursor-pointer shrink-0 transition-colors ${
                    isLight
                      ? 'text-neutral-400 hover:text-red-600 hover:bg-red-50'
                      : 'text-neutral-500 hover:text-red-400 hover:bg-white/10'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`min-h-screen w-full flex flex-col font-sans transition-colors duration-150 ${
        isLight ? 'bg-white text-neutral-900' : 'bg-[#1f1f1f] text-neutral-100'
      }`}
    >
      {/* Top Header (Chỉ hiện khi không bị ẩn bởi hideHeader) */}
      {!hideHeader && (
        <div
          className={`w-full h-14 px-4 sm:px-6 border-b flex items-center justify-between transition-colors ${
            isLight ? 'bg-white border-neutral-200' : 'bg-[#1f1f1f] border-white/10'
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoHome}
              aria-label="Về rạp phim"
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold">Quản trị nội dung</h1>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="w-full flex-1">
        {authLoading ? (
          /* ĐANG XÁC THỰC PHIÊN SUPABASE AUTH */
          <div className="max-w-sm mx-auto my-20 px-6 text-center space-y-3">
            <Loader2 className="w-6 h-6 animate-spin opacity-60 mx-auto" />
            <p className="text-sm font-medium">Đang xác thực phiên quản trị...</p>
          </div>
        ) : isPasswordRecovery ? (
          /* MÀN HÌNH ĐẶT LẠI MẬT KHẨU MỚI */
          <div
            className={`max-w-sm mx-auto my-16 p-6 rounded-xl border space-y-5 ${
              isLight ? 'bg-white border-neutral-200' : 'bg-[#282828] border-white/10'
            }`}
          >
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">Đặt lại mật khẩu mới</h2>
              <p className={`text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                Nhập mật khẩu mới cho tài khoản quản trị của bạn.
              </p>
            </div>

            <form onSubmit={handleRecoveryResetSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Mật khẩu mới (tối thiểu 6 ký tự)</label>
                <div className="relative">
                  <input
                    type={showRecoveryPassword ? 'text' : 'password'}
                    value={recoveryNewPassword}
                    onChange={(e) => {
                      setRecoveryNewPassword(e.target.value);
                      setAuthError('');
                    }}
                    placeholder="Nhập mật khẩu mới"
                    required
                    minLength={6}
                    autoFocus
                    className={`w-full pl-3.5 pr-10 py-2 rounded-lg border text-sm focus:outline-none ${
                      isLight
                        ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                        : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRecoveryPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-100 cursor-pointer"
                    aria-label={showRecoveryPassword ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
                  >
                    {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Xác nhận mật khẩu mới</label>
                <input
                  type={showRecoveryPassword ? 'text' : 'password'}
                  value={recoveryConfirmPassword}
                  onChange={(e) => {
                    setRecoveryConfirmPassword(e.target.value);
                    setAuthError('');
                  }}
                  placeholder="Nhập lại mật khẩu mới"
                  required
                  minLength={6}
                  className={`w-full px-3.5 py-2 rounded-lg border text-sm focus:outline-none ${
                    isLight
                      ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                      : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                  }`}
                />
              </div>

              {authError && <p className="text-xs text-red-500">{authError}</p>}

              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onClearPasswordRecovery?.()}
                  className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                    isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                  }`}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isAuthSubmitting}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 ${
                    isLight ? 'bg-neutral-900 hover:bg-neutral-800 text-white' : 'bg-white hover:bg-neutral-200 text-neutral-900'
                  }`}
                >
                  {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Lưu mật khẩu</span>
                </button>
              </div>
            </form>
          </div>
        ) : !authUser ? (
          /* MÀN HÌNH ĐĂNG NHẬP TỐI GIẢN */
          <div
            className={`max-w-sm mx-auto my-16 p-6 rounded-xl border space-y-5 ${
              isLight ? 'bg-white border-neutral-200' : 'bg-[#282828] border-white/10'
            }`}
          >
            {authView === 'login' ? (
              <>
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">Đăng nhập quản trị</h2>
                  <p className={`text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                    Xác thực bằng Supabase Auth.
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Username hoặc Email</label>
                    <input
                      type="text"
                      value={loginIdentifier}
                      onChange={(e) => {
                        setLoginIdentifier(e.target.value);
                        setAuthError('');
                      }}
                      placeholder="Nhập username hoặc email"
                      autoComplete="username"
                      autoFocus
                      required
                      className={`w-full px-3.5 py-2 rounded-lg border text-sm focus:outline-none ${
                        isLight
                          ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                          : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                      }`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium">Mật khẩu</label>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('forgot');
                          setForgotIdentifier(loginIdentifier);
                          setAuthError('');
                          setForgotSuccessMsg('');
                        }}
                        className={`text-[11px] font-medium hover:underline cursor-pointer ${
                          isLight ? 'text-neutral-600' : 'text-neutral-400'
                        }`}
                      >
                        Quên mật khẩu?
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          setAuthError('');
                        }}
                        placeholder="Nhập mật khẩu"
                        autoComplete="current-password"
                        required
                        className={`w-full pl-3.5 pr-10 py-2 rounded-lg border text-sm focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-100 cursor-pointer"
                        aria-label={showLoginPassword ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {authError && <p className="text-xs text-red-500">{authError}</p>}

                  <div className="pt-1 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={onGoHome}
                      className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                    >
                      Quay lại
                    </button>
                    <button
                      type="submit"
                      disabled={isAuthSubmitting}
                      className={`px-5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 ${
                        isLight ? 'bg-neutral-900 hover:bg-neutral-800 text-white' : 'bg-white hover:bg-neutral-200 text-neutral-900'
                      }`}
                    >
                      {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Đăng nhập</span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">Khôi phục mật khẩu</h2>
                  <p className={`text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                    Nhập username hoặc email để nhận liên kết đặt lại mật khẩu.
                  </p>
                </div>

                <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">Username hoặc Email</label>
                    <input
                      type="text"
                      value={forgotIdentifier}
                      onChange={(e) => {
                        setForgotIdentifier(e.target.value);
                        setAuthError('');
                      }}
                      placeholder="Nhập username hoặc email"
                      autoFocus
                      required
                      className={`w-full px-3.5 py-2 rounded-lg border text-sm focus:outline-none ${
                        isLight
                          ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                          : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                      }`}
                    />
                  </div>

                  {authError && <p className="text-xs text-red-500">{authError}</p>}

                  {forgotSuccessMsg && (
                    <div
                      className={`p-3 rounded-lg border text-xs leading-relaxed ${
                        isLight
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      {forgotSuccessMsg}
                    </div>
                  )}

                  <div className="pt-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView('login');
                        setAuthError('');
                        setForgotSuccessMsg('');
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                    >
                      ← Quay lại
                    </button>
                    <button
                      type="submit"
                      disabled={isAuthSubmitting}
                      className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 ${
                        isLight ? 'bg-neutral-900 hover:bg-neutral-800 text-white' : 'bg-white hover:bg-neutral-200 text-neutral-900'
                      }`}
                    >
                      {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Gửi liên kết</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        ) : !isAdmin ? (
          /* ĐÃ ĐĂNG NHẬP NHƯNG CHƯA CÓ QUYỀN ADMIN */
          <div
            className={`max-w-md mx-auto my-16 p-6 rounded-xl border space-y-4 ${
              isLight ? 'bg-white border-neutral-200' : 'bg-[#282828] border-white/10'
            }`}
          >
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">Chưa có quyền quản trị</h2>
              <p className={`text-xs leading-relaxed ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                Tài khoản <code className="font-mono">{authUser.email}</code> chưa có trong bảng <code className="font-mono">public.admin_users</code> trên Supabase.
              </p>
            </div>

            {needsAdminSetup && (
              <div
                className={`p-3 rounded-lg border text-xs leading-relaxed ${
                  isLight
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                }`}
              >
                Chạy file <code className="font-mono font-semibold">supabase/auth_migration.sql</code> trong Supabase SQL Editor rồi thêm <code className="font-mono font-semibold">{authUser.email}</code> vào <code className="font-mono font-semibold">public.admin_users</code>.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onGoHome}
                className={`px-4 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                  isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                }`}
              >
                Về trang chủ
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSignOut();
                }}
                className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  isLight ? 'bg-neutral-900 text-white hover:bg-neutral-800' : 'bg-white text-neutral-900 hover:bg-neutral-200'
                }`}
              >
                Đăng xuất
              </button>
            </div>
          </div>
        ) : (
          /* STUDIO WORKSPACE (YOUTUBE STUDIO STYLE) */
          <div className="w-full flex flex-col">
            {/* Sub-header: Underline Navigation Tabs + Inline Account Controls */}
            <div
              className={`border-b px-4 sm:px-6 ${
                isLight ? 'bg-white border-neutral-200' : 'bg-[#1f1f1f] border-white/10'
              }`}
            >
              <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
                {/* Underline Tabs */}
                <div className="flex items-center gap-6 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setActiveTab('list')}
                    className={`h-12 text-xs sm:text-[13px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'list'
                        ? isLight
                          ? 'border-neutral-900 text-neutral-900 font-semibold'
                          : 'border-white text-white font-semibold'
                        : isLight
                        ? 'border-transparent text-neutral-500 hover:text-neutral-900'
                        : 'border-transparent text-neutral-400 hover:text-white'
                    }`}
                  >
                    Nội dung ({activeVideos.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('add')}
                    className={`h-12 text-xs sm:text-[13px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'add'
                        ? isLight
                          ? 'border-neutral-900 text-neutral-900 font-semibold'
                          : 'border-white text-white font-semibold'
                        : isLight
                        ? 'border-transparent text-neutral-500 hover:text-neutral-900'
                        : 'border-transparent text-neutral-400 hover:text-white'
                    }`}
                  >
                    Tải lên phim
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('categories')}
                    className={`h-12 text-xs sm:text-[13px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'categories'
                        ? isLight
                          ? 'border-neutral-900 text-neutral-900 font-semibold'
                          : 'border-white text-white font-semibold'
                        : isLight
                        ? 'border-transparent text-neutral-500 hover:text-neutral-900'
                        : 'border-transparent text-neutral-400 hover:text-white'
                    }`}
                  >
                    Phân loại &amp; thứ tự ({customTopics.length})
                  </button>

                  {activeTab === 'edit' && (
                    <button
                      type="button"
                      className={`h-12 text-xs sm:text-[13px] font-semibold border-b-2 whitespace-nowrap ${
                        isLight ? 'border-neutral-900 text-neutral-900' : 'border-white text-white'
                      }`}
                    >
                      Chỉnh sửa chi tiết
                    </button>
                  )}
                </div>

                {/* Minimal Inline Account Bar */}
                <div className="flex items-center gap-3 py-2 text-xs">
                  <div className="hidden md:flex items-center gap-2 opacity-75">
                    <span className="w-6 h-6 rounded-full bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold flex items-center justify-center">
                      {(adminUsername || authUser.name).charAt(0).toUpperCase()}
                    </span>
                    <span className="font-medium">{adminUsername || authUser.name}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowChangePasswordPanel((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      showChangePasswordPanel
                        ? isLight
                          ? 'bg-neutral-200 text-neutral-900'
                          : 'bg-white/15 text-white'
                        : isLight
                        ? 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                        : 'text-neutral-400 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    Đổi mật khẩu
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onSignOut();
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      isLight
                        ? 'text-neutral-600 hover:bg-red-50 hover:text-red-600'
                        : 'text-neutral-400 hover:bg-white/10 hover:text-red-400'
                    }`}
                  >
                    Đăng xuất
                  </button>
                </div>
              </div>

              {/* Panel Đổi Mật Khẩu Inline */}
              {showChangePasswordPanel && (
                <div className="max-w-[1440px] mx-auto pb-4 pt-2 border-t border-black/5 dark:border-white/10">
                  <form
                    onSubmit={handleChangePasswordSubmit}
                    className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                  >
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium opacity-75">Mật khẩu hiện tại</label>
                      <input
                        type={showChangePasswordFields ? 'text' : 'password'}
                        value={currentPasswordInput}
                        onChange={(e) => setCurrentPasswordInput(e.target.value)}
                        placeholder="Nhập mật khẩu cũ"
                        required
                        className={`w-full px-3 py-1.5 rounded-md border text-xs focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium opacity-75">Mật khẩu mới (≥ 6 ký tự)</label>
                      <input
                        type={showChangePasswordFields ? 'text' : 'password'}
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        placeholder="Nhập mật khẩu mới"
                        required
                        minLength={6}
                        className={`w-full px-3 py-1.5 rounded-md border text-xs focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium opacity-75">Xác nhận mật khẩu mới</label>
                      <input
                        type={showChangePasswordFields ? 'text' : 'password'}
                        value={confirmNewPasswordInput}
                        onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                        placeholder="Nhập lại mật khẩu mới"
                        required
                        minLength={6}
                        className={`w-full px-3 py-1.5 rounded-md border text-xs focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowChangePasswordFields((prev) => !prev)}
                        title={showChangePasswordFields ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        className={`p-1.5 rounded-md border cursor-pointer transition-colors ${
                          isLight
                            ? 'border-neutral-300 text-neutral-600 hover:bg-neutral-100'
                            : 'border-white/15 text-neutral-400 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {showChangePasswordFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="submit"
                        disabled={isChangingPassword}
                        className={`flex-1 py-1.5 px-3 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 ${
                          isLight ? 'bg-neutral-900 hover:bg-neutral-800 text-white' : 'bg-white hover:bg-neutral-200 text-neutral-900'
                        }`}
                      >
                        {isChangingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Cập nhật</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            {/* Active Tab Body */}
            <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">

            {/* TAB 1: NỘI DUNG (BẢNG KIỂU YOUTUBE STUDIO) */}
            {activeTab === 'list' && (() => {
              const searchedList = currentDisplayList.filter((v) => {
                if (
                  adminCategoryFilter !== 'ALL' &&
                  !(v.tags || []).some(
                    (t) => t.toLowerCase() === adminCategoryFilter.toLowerCase()
                  )
                ) {
                  return false;
                }
                const q = adminSearchQuery.trim().toLowerCase();
                if (!q) return true;
                const inTitle = v.title.toLowerCase().includes(q);
                const inTags = (v.tags || []).some((t) => t.toLowerCase().includes(q));
                return inTitle || inTags;
              });

              const totalListItems = searchedList.length;
              const totalListPages = Math.max(1, Math.ceil(totalListItems / listPageSize));
              const safeListPage = Math.min(Math.max(1, listCurrentPage), totalListPages);
              const paginatedDisplayList = searchedList.slice(
                (safeListPage - 1) * listPageSize,
                safeListPage * listPageSize
              );

              return (
                <div className="space-y-4">
                  {/* Toolbar: Filter / Search / Category / Bulk / Auto-fix */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div
                        className={`inline-flex rounded-lg border p-0.5 ${
                          isLight ? 'bg-neutral-100 border-neutral-200' : 'bg-[#282828] border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setListFilter('active');
                            setSelectedIds([]);
                            setListCurrentPage(1);
                          }}
                          className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                            listFilter === 'active'
                              ? isLight
                                ? 'bg-white text-neutral-900 shadow-2xs font-semibold'
                                : 'bg-[#121212] text-white font-semibold'
                              : isLight
                              ? 'text-neutral-600 hover:text-neutral-900'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          Đang hiển thị ({activeVideos.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setListFilter('trash');
                            setSelectedIds([]);
                            setListCurrentPage(1);
                          }}
                          className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                            listFilter === 'trash'
                              ? isLight
                                ? 'bg-white text-neutral-900 shadow-2xs font-semibold'
                                : 'bg-[#121212] text-white font-semibold'
                              : isLight
                              ? 'text-neutral-600 hover:text-neutral-900'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          Thùng rác ({trashedVideos.length})
                        </button>
                      </div>

                      <div className="relative flex-1 min-w-[180px] sm:w-64">
                        <input
                          type="text"
                          value={adminSearchQuery}
                          onChange={(e) => {
                            setAdminSearchQuery(e.target.value);
                            setListCurrentPage(1);
                          }}
                          placeholder="Lọc theo tên hoặc phân loại..."
                          className={`w-full pl-8 pr-7 py-1.5 rounded-lg border text-xs focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-45 pointer-events-none" />
                        {adminSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdminSearchQuery('');
                              setListCurrentPage(1);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 text-xs cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      <select
                        value={adminCategoryFilter}
                        onChange={(e) => {
                          setAdminCategoryFilter(e.target.value);
                          setListCurrentPage(1);
                        }}
                        aria-label="Lọc theo phân loại"
                        className={`max-w-[200px] px-3 py-1.5 rounded-lg border text-xs focus:outline-none cursor-pointer ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-800 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-neutral-200 focus:border-white/50'
                        }`}
                      >
                        <option value="ALL">Tất cả phân loại ({customTopics.length})</option>
                        {customTopics.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat} ({categoryCountsMap[cat] || 0})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={isAutoFixingThumbnails}
                        onClick={handleAutoFixAllBlackThumbnails}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                          isLight
                            ? 'border-neutral-300 hover:bg-neutral-100 text-neutral-700'
                            : 'border-white/15 hover:bg-white/10 text-neutral-300'
                        }`}
                        title="Tự động kết nối VPS chụp ảnh bìa cho các phim chưa có ảnh hoặc bị đen"
                      >
                        {isAutoFixingThumbnails ? fixProgressText || 'Đang quét ảnh...' : 'Sửa ảnh bìa lỗi'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('add')}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                          isLight
                            ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                            : 'bg-white hover:bg-neutral-200 text-neutral-900'
                        }`}
                      >
                        + Tải lên phim
                      </button>
                    </div>
                  </div>

                  {/* Bulk Selection Bar */}
                  {selectedIds.length > 0 && (
                    <div
                      className={`px-4 py-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isLight
                          ? 'bg-neutral-100 border-neutral-300 text-neutral-900'
                          : 'bg-[#282828] border-white/15 text-neutral-100'
                      }`}
                    >
                      <span className="font-semibold">Đã chọn {selectedIds.length} video</span>
                      <div className="flex items-center gap-2">
                        {listFilter === 'active' ? (
                          <button
                            type="button"
                            onClick={() => handleSoftDelete(selectedIds)}
                            className="px-3 py-1 rounded-md bg-amber-600/15 hover:bg-amber-600/25 text-amber-600 dark:text-amber-400 font-semibold cursor-pointer"
                          >
                            Chuyển vào thùng rác
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRestore(selectedIds)}
                              className="px-3 py-1 rounded-md bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-600 dark:text-emerald-400 font-semibold cursor-pointer"
                            >
                              Khôi phục
                            </button>
                            <button
                              type="button"
                              onClick={() => handleHardDelete(selectedIds)}
                              className="px-3 py-1 rounded-md bg-red-600/15 hover:bg-red-600/25 text-red-600 dark:text-red-400 font-semibold cursor-pointer"
                            >
                              Xóa vĩnh viễn
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* YouTube Studio Data Table */}
                  <div
                    className={`rounded-xl border overflow-hidden ${
                      isLight ? 'bg-white border-neutral-200' : 'bg-[#1f1f1f] border-white/10'
                    }`}
                  >
                    {/* Table Header */}
                    <div
                      className={`hidden md:grid grid-cols-[36px_minmax(0,1fr)_180px_110px_80px_150px] items-center gap-4 px-4 h-10 border-b text-[11px] font-semibold uppercase tracking-wide ${
                        isLight
                          ? 'bg-neutral-50 border-neutral-200 text-neutral-500'
                          : 'bg-[#282828]/60 border-white/10 text-neutral-400'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={handleToggleSelectAll}
                        aria-label="Chọn tất cả"
                        className="cursor-pointer flex items-center justify-center opacity-75 hover:opacity-100"
                      >
                        {currentDisplayList.length > 0 && selectedIds.length === currentDisplayList.length ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                      <div>Video</div>
                      <div>Phân loại</div>
                      <div>Ngày đăng</div>
                      <div className="text-right">Phụ đề</div>
                      <div className="text-right">Thao tác</div>
                    </div>

                    {/* Table Body */}
                    {isLoading ? (
                      <div className={`divide-y ${isLight ? 'divide-neutral-200' : 'divide-white/10'}`}>
                        {Array.from({ length: Math.min(listPageSize, 6) }).map((_, idx) => (
                          <div key={idx} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                            <div className={`w-4 h-4 rounded ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                            <div className={`w-28 h-16 rounded shrink-0 ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                            <div className="flex-1 space-y-2">
                              <div className={`h-3.5 rounded w-1/2 ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                              <div className={`h-3 rounded w-1/4 ${isLight ? 'bg-neutral-200/70' : 'bg-white/5'}`} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : paginatedDisplayList.length === 0 ? (
                      <div className={`text-center py-14 text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                        Không có video nào trong danh sách này.
                      </div>
                    ) : (
                      <div className={`divide-y ${isLight ? 'divide-neutral-200' : 'divide-white/10'}`}>
                        {paginatedDisplayList.map((video) => {
                          const isSelected = selectedIds.includes(video.id);
                          const subCount =
                            subtitleCountsMap[video.id] ??
                            video.subtitles?.length ??
                            (video.subtitle_url ? 1 : 0);
                          const primaryTag = video.tags?.[0] || '—';

                          return (
                            <div
                              key={video.id}
                              className={`grid grid-cols-1 md:grid-cols-[36px_minmax(0,1fr)_180px_110px_80px_150px] items-center gap-3 md:gap-4 px-4 py-3 transition-colors ${
                                isSelected
                                  ? isLight
                                    ? 'bg-neutral-100'
                                    : 'bg-white/[0.06]'
                                  : isLight
                                  ? 'hover:bg-neutral-50'
                                  : 'hover:bg-white/[0.03]'
                              }`}
                            >
                              {/* Checkbox + Thumbnail + Title */}
                              <div className="flex items-center gap-3 md:contents">
                                <button
                                  type="button"
                                  onClick={() => handleToggleSelectItem(video.id)}
                                  aria-label={`Chọn ${video.title}`}
                                  className="cursor-pointer shrink-0 flex items-center justify-center opacity-70 hover:opacity-100"
                                >
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4" />
                                  ) : (
                                    <Square className="w-4 h-4" />
                                  )}
                                </button>

                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="w-28 h-16 rounded-md overflow-hidden bg-black shrink-0 relative border border-black/10 dark:border-white/10">
                                    <AdminThumbnailPreview src={video.thumbnail_url} title={video.title} isLight={isLight} />
                                    <span className="absolute bottom-1 right-1 px-1 py-0.2 rounded text-[10px] font-mono bg-black/80 text-white">
                                      {video.duration || '00:00'}
                                    </span>
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[13px] font-medium line-clamp-2 leading-snug">
                                      {video.title}
                                    </div>
                                    <div className="md:hidden mt-1 flex flex-wrap items-center gap-2 text-[11px] opacity-65 font-mono">
                                      <span className="truncate max-w-[140px]">{primaryTag}</span>
                                      <span>·</span>
                                      <span>{video.event_date}</span>
                                      {subCount > 0 && (
                                        <>
                                          <span>·</span>
                                          <span>{subCount} sub</span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Category */}
                              <div className="hidden md:block text-xs opacity-80 truncate" title={primaryTag}>
                                {primaryTag}
                              </div>

                              {/* Date */}
                              <div className="hidden md:block text-xs font-mono opacity-65">
                                {video.event_date}
                              </div>

                              {/* Subtitle Count */}
                              <div className="hidden md:block text-right text-xs font-mono opacity-75">
                                {subCount > 0 ? `${subCount}` : '—'}
                              </div>

                              {/* Actions */}
                              <div className="flex items-center justify-end gap-2 shrink-0">
                                {listFilter === 'active' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleStartEdit(video)}
                                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                                        isLight
                                          ? 'text-neutral-700 hover:bg-neutral-200/70'
                                          : 'text-neutral-300 hover:bg-white/10 hover:text-white'
                                      }`}
                                    >
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSoftDelete([video.id])}
                                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                                        isLight
                                          ? 'text-neutral-500 hover:bg-amber-50 hover:text-amber-700'
                                          : 'text-neutral-400 hover:bg-amber-500/15 hover:text-amber-400'
                                      }`}
                                    >
                                      Xóa tạm
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleRestore([video.id])}
                                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                                        isLight
                                          ? 'text-emerald-700 hover:bg-emerald-50'
                                          : 'text-emerald-400 hover:bg-emerald-500/15'
                                      }`}
                                    >
                                      Khôi phục
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleHardDelete([video.id])}
                                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                                        isLight
                                          ? 'text-red-600 hover:bg-red-50'
                                          : 'text-red-400 hover:bg-red-500/15'
                                      }`}
                                    >
                                      Xóa hẳn
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Minimal Studio Pagination Footer */}
                    {totalListItems > 0 && (
                      <div
                        className={`px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
                          isLight
                            ? 'bg-neutral-50 border-neutral-200 text-neutral-600'
                            : 'bg-[#282828]/40 border-white/10 text-neutral-400'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span>Số dòng:</span>
                          <select
                            value={listPageSize}
                            onChange={(e) => {
                              setListPageSize(Number(e.target.value));
                              setListCurrentPage(1);
                            }}
                            className={`px-2 py-1 rounded border text-xs cursor-pointer focus:outline-none ${
                              isLight
                                ? 'bg-white border-neutral-300 text-neutral-900'
                                : 'bg-[#1f1f1f] border-white/15 text-neutral-200'
                            }`}
                          >
                            {[5, 10, 25, 50].map((size) => (
                              <option key={size} value={size}>
                                {size}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono">
                            {(safeListPage - 1) * listPageSize + 1}–{Math.min(safeListPage * listPageSize, totalListItems)} / {totalListItems}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={safeListPage <= 1}
                              onClick={() => setListCurrentPage(1)}
                              className="px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              title="Trang đầu"
                            >
                              «
                            </button>
                            <button
                              type="button"
                              disabled={safeListPage <= 1}
                              onClick={() => setListCurrentPage((p) => Math.max(1, p - 1))}
                              className="px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              title="Trang trước"
                            >
                              ‹
                            </button>
                            <button
                              type="button"
                              disabled={safeListPage >= totalListPages}
                              onClick={() => setListCurrentPage((p) => Math.min(totalListPages, p + 1))}
                              className="px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              title="Trang sau"
                            >
                              ›
                            </button>
                            <button
                              type="button"
                              disabled={safeListPage >= totalListPages}
                              onClick={() => setListCurrentPage(totalListPages)}
                              className="px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              title="Trang cuối"
                            >
                              »
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* TAB 2: TẢI LÊN PHIM MỚI (LAYOUT 2 CỘT KIỂU YOUTUBE STUDIO UPLOAD DETAILS) */}
            {activeTab === 'add' && (
              <form onSubmit={handleAddSubmit} className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-black/10 dark:border-white/10">
                  <div>
                    <h2 className="text-lg font-semibold">Tải lên phim mới</h2>
                    <p className={`text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                      Hỗ trợ .mp4 và .mkv (tự động đọc track audio/phụ đề trên VPS).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('list')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={
                        isSubmitting ||
                        !addVideoUrl.trim() ||
                        (uploadProgress !== null && uploadProgress < 100) ||
                        mkvJob?.status === 'running'
                      }
                      className={`px-5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isLight
                          ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                          : 'bg-white hover:bg-neutral-200 text-neutral-900'
                      }`}
                    >
                      {isSubmitting
                        ? 'Đang lưu...'
                        : mkvJob?.status === 'running'
                        ? 'Đang chuyển đổi MKV...'
                        : !addVideoUrl.trim()
                        ? 'Chờ tải file xong'
                        : 'Lưu phim'}
                    </button>
                  </div>
                </div>

                {/* Upload dropzone */}
                <div
                  className={`p-5 rounded-xl border border-dashed transition-colors ${
                    isLight
                      ? 'border-neutral-300 bg-neutral-50'
                      : 'border-white/20 bg-[#282828]/40'
                  }`}
                >
                  {uploadProgress === null && !uploadedVideoFile ? (
                    <div className="text-center py-4 space-y-2.5">
                      <Upload className="w-7 h-7 mx-auto opacity-50" />
                      <div className="text-sm font-medium">Chọn file video (.mp4 / .mkv)</div>
                      <label
                        className={`inline-block px-5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                          isLight
                            ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                            : 'bg-white hover:bg-neutral-200 text-neutral-900'
                        }`}
                      >
                        Chọn tệp
                        <input type="file" accept="video/mp4,.mkv,video/x-matroska" onChange={handleVideoFileSelected} className="hidden" />
                      </label>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium truncate">
                          {uploadedVideoFile?.name} ({uploadedVideoFile?.sizeMB} MB)
                        </span>
                        <div className="flex items-center gap-3 font-mono text-[11px]">
                          <span className="opacity-65">{uploadSpeed}</span>
                          <span className="font-semibold">{uploadProgress}%</span>
                          <button
                            type="button"
                            onClick={handleCancelUpload}
                            className="opacity-60 hover:opacity-100 hover:text-red-500 cursor-pointer"
                            title="Hủy & chọn file khác"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <div className={`w-full h-1.5 rounded-full overflow-hidden ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`}>
                        <div
                          className={`h-full transition-all duration-200 ${isLight ? 'bg-neutral-900' : 'bg-white'}`}
                          style={{ width: `${uploadProgress || 100}%` }}
                        />
                      </div>

                      {(mkvInspecting || mkvInspectError || mkvInspectResult || mkvJob) && (
                        <MkvConvertPanel
                          isLight={isLight}
                          inspecting={mkvInspecting}
                          inspectError={mkvInspectError}
                          inspectResult={mkvInspectResult}
                          job={mkvJob}
                          onRetryInspect={() => mkvFilename && runMkvInspect(mkvFilename)}
                          onStartConvert={handleStartMkvConvert}
                          onCancelJob={handleCancelMkvJob}
                          onReset={handleCancelUpload}
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* 2-Column Studio Details */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left: Chi tiết */}
                  <div className="lg:col-span-2 space-y-5">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Tiêu đề phim *</label>
                      <input
                        type="text"
                        value={addTitle}
                        onChange={(e) => setAddTitle(e.target.value)}
                        placeholder="Nhập tiêu đề phim..."
                        className={`w-full px-3.5 py-2.5 rounded-lg border text-sm focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Mô tả</label>
                      <textarea
                        rows={4}
                        value={addDescription}
                        onChange={(e) => setAddDescription(e.target.value)}
                        placeholder="Mô tả nội dung phim, mốc thời gian nổi bật (VD: 01:25 - Mở đầu)..."
                        className={`w-full px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium">Hình thu nhỏ (Thumbnail)</label>
                        <div className="flex items-center gap-3 text-[11px] font-medium">
                          {activeVideoFile && (
                            <button
                              type="button"
                              onClick={handleCycleThumbnail}
                              className="opacity-70 hover:opacity-100 hover:underline cursor-pointer"
                            >
                              Đổi khung hình (+25s)
                            </button>
                          )}
                          <label className="opacity-70 hover:opacity-100 hover:underline cursor-pointer">
                            Tải ảnh từ máy
                            <input type="file" accept="image/*" onChange={(e) => handleCustomThumbnailUpload(e, 'add')} className="hidden" />
                          </label>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-32 h-18 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center text-[11px] ${
                            isLight ? 'bg-neutral-100 border-neutral-200 text-neutral-400' : 'bg-black/40 border-white/10 text-neutral-500'
                          }`}
                        >
                          {addThumbnailUrl ? (
                            <img src={addThumbnailUrl} alt="Thumbnail preview" className="w-full h-full object-cover" />
                          ) : (
                            'Chưa có ảnh'
                          )}
                        </div>
                        <input
                          type="text"
                          value={addThumbnailUrl}
                          onChange={(e) => setAddThumbnailUrl(e.target.value)}
                          placeholder="URL ảnh bìa hoặc tự trích xuất từ video..."
                          className={`flex-1 min-w-0 px-3.5 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Phân loại phim (chọn 1 phân loại) *</label>
                      <CategoryPicker
                        isLight={isLight}
                        categories={customTopics}
                        value={addCategory}
                        onChange={(cat) => {
                          setAddCategory(cat);
                          setInlineNewCategory('');
                        }}
                        placeholder="Chọn hoặc tìm nhanh phân loại phim..."
                        allowCreate={true}
                        onCreateNew={(clean) => {
                          setInlineNewCategory(clean);
                          toast.info(`Đã chọn phân loại mới: "${clean}"`);
                        }}
                        countsMap={categoryCountsMap}
                      />
                    </div>

                    {renderSubtitleManager('add')}
                  </div>

                  {/* Right: File & Metadata */}
                  <div className="space-y-4">
                    <div
                      className={`p-4 rounded-xl border space-y-4 lg:sticky lg:top-20 ${
                        isLight ? 'bg-neutral-50 border-neutral-200' : 'bg-[#282828]/50 border-white/10'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="font-medium">Đường dẫn video (.mp4) *</label>
                          <span className={`text-[10px] font-mono ${addVideoUrl ? 'text-emerald-600 dark:text-emerald-400' : 'opacity-50'}`}>
                            {addVideoUrl ? 'Sẵn sàng' : 'Đang chờ'}
                          </span>
                        </div>
                        <input
                          type="url"
                          value={addVideoUrl}
                          onChange={(e) => setAddVideoUrl(e.target.value)}
                          placeholder={`${VOD_BASE_URL}/videos/phim.mp4`}
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Ngày phát hành</label>
                        <input
                          type="date"
                          value={addEventDate}
                          onChange={(e) => setAddEventDate(e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg border text-xs focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Thời lượng</label>
                        <input
                          type="text"
                          value={addDuration}
                          onChange={(e) => setAddDuration(e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 3: CHỈNH SỬA PHIM (LAYOUT 2 CỘT KIỂU YOUTUBE STUDIO) */}
            {activeTab === 'edit' && (
              <form onSubmit={handleEditSubmit} className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-black/10 dark:border-white/10">
                  <div>
                    <h2 className="text-lg font-semibold">Chi tiết video</h2>
                    <p className={`text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                      Cập nhật thông tin, ảnh thu nhỏ, phân loại và phụ đề.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('list')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                        isLight ? 'hover:bg-neutral-100 text-neutral-700' : 'hover:bg-white/10 text-neutral-300'
                      }`}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={`px-5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                        isLight
                          ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                          : 'bg-white hover:bg-neutral-200 text-neutral-900'
                      }`}
                    >
                      {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left: Chi tiết */}
                  <div className="lg:col-span-2 space-y-5">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Tiêu đề phim *</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-lg border text-sm focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Mô tả</label>
                      <textarea
                        rows={4}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium">Hình thu nhỏ (Thumbnail)</label>
                        <div className="flex items-center gap-3 text-[11px] font-medium">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!editVideoUrl) {
                                toast.warning('Chưa có link video để trích xuất.');
                                return;
                              }
                              try {
                                toast.info('Đang nạp video từ VPS để chụp khung hình (35s)...');
                                const thumb = await extractThumbnailFromVideoUrl(editVideoUrl, 35);
                                setEditThumbnailUrl(thumb);
                                toast.success('Đã chụp khung hình sắc nét từ video thành công!');
                              } catch (err: any) {
                                toast.error(err.message || 'Lỗi trích xuất từ video VPS');
                              }
                            }}
                            className="opacity-70 hover:opacity-100 hover:underline cursor-pointer"
                          >
                            Chụp từ video VPS
                          </button>
                          <label className="opacity-70 hover:opacity-100 hover:underline cursor-pointer">
                            Tải ảnh từ máy
                            <input type="file" accept="image/*" onChange={(e) => handleCustomThumbnailUpload(e, 'edit')} className="hidden" />
                          </label>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-32 h-18 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center text-[11px] ${
                            isLight ? 'bg-neutral-100 border-neutral-200 text-neutral-400' : 'bg-black/40 border-white/10 text-neutral-500'
                          }`}
                        >
                          {editThumbnailUrl ? (
                            <img src={editThumbnailUrl} alt="Thumbnail preview" className="w-full h-full object-cover" />
                          ) : (
                            'Chưa có ảnh'
                          )}
                        </div>
                        <input
                          type="text"
                          value={editThumbnailUrl}
                          onChange={(e) => setEditThumbnailUrl(e.target.value)}
                          className={`flex-1 min-w-0 px-3.5 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium">Phân loại phim (chọn 1 phân loại) *</label>
                      <CategoryPicker
                        isLight={isLight}
                        categories={customTopics}
                        value={editCategory}
                        onChange={(cat) => setEditCategory(cat)}
                        placeholder="Chọn hoặc tìm nhanh phân loại phim..."
                        allowCreate={true}
                        countsMap={categoryCountsMap}
                      />
                    </div>

                    {renderSubtitleManager('edit')}
                  </div>

                  {/* Right: File & Metadata */}
                  <div className="space-y-4">
                    <div
                      className={`p-4 rounded-xl border space-y-4 lg:sticky lg:top-20 ${
                        isLight ? 'bg-neutral-50 border-neutral-200' : 'bg-[#282828]/50 border-white/10'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Đường dẫn video (.mp4) *</label>
                        <input
                          type="url"
                          value={editVideoUrl}
                          onChange={(e) => setEditVideoUrl(e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Ngày phát hành</label>
                        <input
                          type="date"
                          value={editEventDate}
                          onChange={(e) => setEditEventDate(e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg border text-xs focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium">Thời lượng</label>
                        <input
                          type="text"
                          value={editDuration}
                          onChange={(e) => setEditDuration(e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg border text-xs font-mono focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#1f1f1f] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 4: PHÂN LOẠI & THỨ TỰ PHIM (2-PANE SPLIT KIỂU YOUTUBE STUDIO PLAYLISTS) */}
            {activeTab === 'categories' && (
              <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
                {/* Left Pane: Danh sách phân loại */}
                <div
                  className={`rounded-xl border overflow-hidden ${
                    isLight ? 'bg-white border-neutral-200' : 'bg-[#1f1f1f] border-white/10'
                  }`}
                >
                  <div className={`p-3 border-b space-y-2.5 ${isLight ? 'border-neutral-200 bg-neutral-50' : 'border-white/10 bg-[#282828]/50'}`}>
                    <form onSubmit={handleAddNewCategory} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="Thêm phân loại mới..."
                        className={`flex-1 min-w-0 px-3 py-1.5 rounded-lg border text-xs focus:outline-none ${
                          isLight
                            ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                            : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={!newCategoryName.trim()}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 shrink-0 ${
                          isLight
                            ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                            : 'bg-white hover:bg-neutral-200 text-neutral-900'
                        }`}
                      >
                        Thêm
                      </button>
                    </form>

                    {customTopics.length > 6 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-45 pointer-events-none" />
                        <input
                          type="text"
                          value={categorySearchQuery}
                          onChange={(e) => setCategorySearchQuery(e.target.value)}
                          placeholder="Tìm phân loại..."
                          className={`w-full pl-8 pr-6 py-1.5 rounded-lg border text-xs focus:outline-none ${
                            isLight
                              ? 'bg-white border-neutral-300 text-neutral-900 focus:border-neutral-900'
                              : 'bg-[#121212] border-white/15 text-white focus:border-white/50'
                          }`}
                        />
                        {categorySearchQuery && (
                          <button
                            type="button"
                            onClick={() => setCategorySearchQuery('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 text-xs cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className={`max-h-[580px] overflow-y-auto divide-y ${isLight ? 'divide-neutral-100' : 'divide-white/[0.06]'}`}>
                    {isLoading ? (
                      Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="px-3.5 py-3 animate-pulse">
                          <div className={`h-3.5 rounded w-2/3 ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                        </div>
                      ))
                    ) : filteredAdminCategories.length === 0 ? (
                      <div className={`text-center py-8 px-4 text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                        {customTopics.length === 0
                          ? 'Chưa có phân loại nào.'
                          : `Không tìm thấy "${categorySearchQuery}".`}
                      </div>
                    ) : (
                      filteredAdminCategories.map((cat) => {
                        const count = categoryCountsMap[cat] || 0;
                        const isSelected = selectedCatForOrder.toLowerCase() === cat.toLowerCase();
                        const isEditingThis = editingCatName?.toLowerCase() === cat.toLowerCase();

                        return (
                          <div
                            key={cat}
                            className={`px-3.5 py-2.5 transition-colors ${
                              isSelected
                                ? isLight
                                  ? 'bg-neutral-100 font-semibold'
                                  : 'bg-white/10 font-semibold'
                                : isLight
                                ? 'hover:bg-neutral-50'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            {isEditingThis ? (
                              <form
                                onSubmit={(e) => handleSaveRenameCategory(e, cat)}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={editingCatInput}
                                  onChange={(e) => setEditingCatInput(e.target.value)}
                                  className={`flex-1 min-w-0 px-2.5 py-1 rounded border text-xs focus:outline-none ${
                                    isLight
                                      ? 'bg-white border-neutral-400 text-neutral-900'
                                      : 'bg-[#121212] border-white/30 text-white'
                                  }`}
                                  autoFocus
                                />
                                <button
                                  type="submit"
                                  className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
                                >
                                  Lưu
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelRenameCategory}
                                  className="px-2 py-1 rounded bg-black/10 dark:bg-white/10 text-[11px] cursor-pointer"
                                >
                                  Hủy
                                </button>
                              </form>
                            ) : (
                              <div className="flex items-center justify-between gap-2 group">
                                <button
                                  type="button"
                                  onClick={() => setSelectedCatForOrder(cat)}
                                  className="flex-1 min-w-0 text-left cursor-pointer flex items-center justify-between gap-2"
                                >
                                  <span className="text-xs truncate">{cat}</span>
                                  <span className="text-[11px] font-mono opacity-55 shrink-0">{count}</span>
                                </button>

                                <div className="flex items-center gap-0.5 shrink-0 opacity-60 group-hover:opacity-100">
                                  <button
                                    type="button"
                                    onClick={(e) => handleStartRenameCategory(e, cat)}
                                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                                    title={`Đổi tên "${cat}"`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCategory(cat)}
                                    className="p-1 rounded hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                                    title={`Xóa "${cat}"`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right Pane: Thứ tự tập phim trong phân loại đang chọn */}
                <div
                  className={`rounded-xl border overflow-hidden ${
                    isLight ? 'bg-white border-neutral-200' : 'bg-[#1f1f1f] border-white/10'
                  }`}
                >
                  <div
                    className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
                      isLight ? 'bg-neutral-50 border-neutral-200' : 'bg-[#282828]/50 border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold truncate">
                        {selectedCatForOrder || 'Chọn một phân loại'}
                        <span className="ml-2 text-xs font-normal opacity-60">
                          ({categoryVideosOrder.length} tập)
                        </span>
                      </h3>
                      <p className={`text-[11px] ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                        Kéo thả hoặc dùng nút mũi tên để sắp xếp từ Tập 1 xuống cuối.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleAutoSortOldestFirst}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                          isLight
                            ? 'bg-white border-neutral-300 hover:bg-neutral-100 text-neutral-700'
                            : 'bg-[#1f1f1f] border-white/15 hover:bg-white/10 text-neutral-200'
                        }`}
                      >
                        Xếp cũ → mới
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveCategoryOrder}
                        disabled={isSavingOrder || categoryVideosOrder.length === 0}
                        className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                          isLight
                            ? 'bg-neutral-900 hover:bg-neutral-800 text-white'
                            : 'bg-white hover:bg-neutral-200 text-neutral-900'
                        }`}
                      >
                        {isSavingOrder ? 'Đang lưu...' : 'Lưu thứ tự'}
                      </button>
                    </div>
                  </div>

                  {isLoading ? (
                    <div className={`divide-y ${isLight ? 'divide-neutral-200' : 'divide-white/10'}`}>
                      {Array.from({ length: 4 }).map((_, idx) => (
                        <div key={idx} className="px-4 py-3 flex items-center gap-3 animate-pulse">
                          <div className={`w-8 h-4 rounded ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                          <div className={`w-20 h-11 rounded ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                          <div className={`h-4 rounded w-1/2 ${isLight ? 'bg-neutral-200' : 'bg-white/10'}`} />
                        </div>
                      ))}
                    </div>
                  ) : categoryVideosOrder.length === 0 ? (
                    <div className={`text-center py-14 text-xs ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                      Chưa có video nào thuộc phân loại &quot;{selectedCatForOrder || 'này'}&quot;.
                    </div>
                  ) : (
                    <div className={`max-h-[580px] overflow-y-auto divide-y ${isLight ? 'divide-neutral-200' : 'divide-white/10'}`}>
                      {categoryVideosOrder.map((film, index) => (
                        <div
                          key={film.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, index)}
                          onDragOver={(e) => handleDragOver(e, index)}
                          onDrop={handleDrop}
                          className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-grab active:cursor-grabbing select-none ${
                            draggedIndex === index
                              ? 'opacity-40'
                              : isLight
                              ? 'hover:bg-neutral-50'
                              : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <GripVertical className="w-4 h-4 opacity-40 shrink-0" />
                            <span className="w-8 text-xs font-mono opacity-60 shrink-0 text-center">
                              {index + 1}
                            </span>
                            <div className="w-20 h-11 rounded overflow-hidden bg-black shrink-0 border border-black/10 dark:border-white/10">
                              <AdminThumbnailPreview src={film.thumbnail_url} title={film.title} isLight={isLight} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium truncate">{film.title}</div>
                              <div className="text-[11px] font-mono opacity-55">
                                {film.event_date}{film.duration ? ` · ${film.duration}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveMovie(index, index - 1)}
                              disabled={index === 0}
                              className="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed"
                              title="Lên trên"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveMovie(index, index + 1)}
                              disabled={index === categoryVideosOrder.length - 1}
                              className="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed"
                              title="Xuống dưới"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminDevPortal;
