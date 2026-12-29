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

  // RENDER KHUNG ĐA PHỤ ĐỀ (DÙNG CHUNG CHO CẢ THÊM VÀ SỬA)
  const renderSubtitleManager = (mode: 'add' | 'edit') => {
    const list = mode === 'add' ? addSubtitles : editSubtitles;

    return (
      <div
        className={`p-4 rounded-xl border space-y-3 transition-colors ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-black/20 border-white/10'
        }`}
      >
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-rose-500" />
            <span>Danh Sách Phụ Đề Đa Ngôn Ngữ (.SRT / .VTT)</span>
          </label>

          <button
            type="button"
            onClick={() => handleAddSubtitleTrack(mode)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-600/15 hover:bg-rose-600/25 text-rose-500 text-xs font-bold cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm ngôn ngữ</span>
          </button>
        </div>

        {list.length === 0 ? (
          <p className={`text-xs italic py-2 ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
            Chưa có phụ đề nào. Bấm "+ Thêm ngôn ngữ" để nạp phụ đề Tiếng Việt, English...
          </p>
        ) : (
          <div className="space-y-2.5">
            {list.map((track, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center gap-3 transition-colors ${
                  track.default
                    ? isLight
                      ? 'border-rose-300 bg-rose-50/50'
                      : 'border-rose-500/40 bg-rose-500/5'
                    : isLight
                    ? 'border-slate-200 bg-white'
                    : 'border-white/10 bg-white/[0.02]'
                }`}
              >
                {/* Tên ngôn ngữ */}
                <div className="w-full sm:w-36 shrink-0">
                  <input
                    type="text"
                    value={track.name}
                    onChange={(e) => handleUpdateTrackField(idx, 'name', e.target.value, mode)}
                    placeholder="VD: Tiếng Việt"
                    className={`w-full px-3 py-1.5 rounded-lg border text-xs font-semibold focus:outline-none ${
                      isLight
                        ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                        : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                    }`}
                  />
                </div>

                {/* Chọn file từ máy */}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-rose-500/40 bg-rose-500/10 text-rose-500 text-xs font-semibold cursor-pointer shrink-0 hover:bg-rose-500/15">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Nạp file</span>
                  <input
                    type="file"
                    accept=".srt,.vtt,.txt"
                    onChange={(e) => handleSubtitleFileSelectedForTrack(e, idx, mode)}
                    className="hidden"
                  />
                </label>

                {/* Đường link / Data URI */}
                <input
                  type="text"
                  value={track.url}
                  onChange={(e) => handleUpdateTrackField(idx, 'url', e.target.value, mode)}
                  placeholder="Link phụ đề hoặc tự nạp từ file..."
                  className={`flex-1 px-3 py-1.5 rounded-lg border text-xs font-mono truncate focus:outline-none ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                      : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                  }`}
                />

                {/* Nút đặt làm mặc định */}
                <button
                  type="button"
                  onClick={() => handleUpdateTrackField(idx, 'default', true, mode)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer shrink-0 transition-colors ${
                    track.default
                      ? 'bg-rose-600 text-white shadow-xs'
                      : isLight
                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                      : 'bg-white/10 hover:bg-white/15 text-zinc-300'
                  }`}
                >
                  {track.default ? '★ Mặc định' : 'Đặt mặc định'}
                </button>

                {/* Nút xóa track */}
                <button
                  type="button"
                  onClick={() => handleRemoveSubtitleTrack(idx, mode)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-500 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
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
        isLight ? 'bg-[#FAF7F9] text-slate-900' : 'bg-[#0f0f0f] text-zinc-100'
      }`}
    >
      {/* Top Header (Chỉ hiện khi không bị ẩn bởi hideHeader) */}
      {!hideHeader && (
        <div
          className={`w-full px-4 sm:px-8 py-3.5 border-b flex items-center justify-between transition-colors ${
            isLight ? 'bg-white border-slate-200' : 'bg-[#141418] border-white/10'
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoHome}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-zinc-200'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Về rạp phim</span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-500/15 text-rose-500 flex items-center justify-center">
                <Film className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-base sm:text-lg font-bold">Quản Trị Rạp Phim (Dev Portal)</h1>
                <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  Tải phim, cấu hình đa phụ đề Tiếng Việt / Tiếng Anh, ảnh bìa & thùng rác
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="w-full flex-1 px-4 sm:px-8 py-6">
        {authLoading ? (
          /* ĐANG XÁC THỰC PHIÊN SUPABASE AUTH */
          <div
            className={`max-w-md mx-auto my-12 p-8 rounded-2xl border shadow-xl text-center space-y-3 ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900'
                : 'bg-[#141418] border-white/10 text-white'
            }`}
          >
            <Loader2 className="w-8 h-8 animate-spin text-rose-500 mx-auto" />
            <p className="text-sm font-semibold">Đang xác thực phiên quản trị...</p>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              Đang kiểm tra trạng thái đăng nhập trên Supabase.
            </p>
          </div>
        ) : isPasswordRecovery ? (
          /* MÀN HÌNH ĐẶT LẠI MẬT KHẨU MỚI (TỪ LINK EMAIL KHÔI PHỤC) */
          <div
            className={`max-w-md mx-auto my-12 p-6 sm:p-8 rounded-2xl border shadow-xl transition-colors ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900 shadow-slate-200/50'
                : 'bg-[#141418] border-white/10 text-white shadow-black/40'
            }`}
          >
            <div className="text-center space-y-2 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
                <KeyRound className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold">Đặt Lại Mật Khẩu Mới</h2>
              <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                Liên kết khôi phục hợp lệ. Hãy nhập mật khẩu mới cho tài khoản quản trị của bạn.
              </p>
            </div>

            <form onSubmit={handleRecoveryResetSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">Mật khẩu mới (tối thiểu 6 ký tự):</label>
                <div className="relative">
                  <input
                    type={showRecoveryPassword ? 'text' : 'password'}
                    value={recoveryNewPassword}
                    onChange={(e) => {
                      setRecoveryNewPassword(e.target.value);
                      setAuthError('');
                    }}
                    placeholder="Nhập mật khẩu mới..."
                    required
                    minLength={6}
                    autoFocus
                    className={`w-full pl-4 pr-11 py-2.5 rounded-xl border text-sm focus:outline-none transition-colors ${
                      isLight
                        ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                        : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRecoveryPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-100 cursor-pointer"
                    aria-label={showRecoveryPassword ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
                  >
                    {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">Xác nhận mật khẩu mới:</label>
                <input
                  type={showRecoveryPassword ? 'text' : 'password'}
                  value={recoveryConfirmPassword}
                  onChange={(e) => {
                    setRecoveryConfirmPassword(e.target.value);
                    setAuthError('');
                  }}
                  placeholder="Nhập lại mật khẩu mới..."
                  required
                  minLength={6}
                  className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none transition-colors ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                      : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                  }`}
                />
              </div>

              {authError && <p className="text-xs text-rose-500">{authError}</p>}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => onClearPasswordRecovery?.()}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                  }`}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isAuthSubmitting}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shadow-md disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Lưu mật khẩu mới</span>
                </button>
              </div>
            </form>
          </div>
        ) : !authUser ? (
          /* MÀN HÌNH ĐĂNG NHẬP USERNAME + PASSWORD / QUÊN MẬT KHẨU (SUPABASE AUTH) */
          <div
            className={`max-w-md mx-auto my-12 p-6 sm:p-8 rounded-2xl border shadow-xl transition-colors ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900 shadow-slate-200/50'
                : 'bg-[#141418] border-white/10 text-white shadow-black/40'
            }`}
          >
            {authView === 'login' ? (
              <>
                <div className="text-center space-y-2 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center mx-auto">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-bold">Đăng Nhập Quản Trị Viên</h2>
                  <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    Xác thực trực tiếp qua <strong>Supabase Auth</strong> & PostgreSQL RLS.
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5 text-rose-500" />
                      <span>Tên đăng nhập (Username hoặc Email):</span>
                    </label>
                    <input
                      type="text"
                      value={loginIdentifier}
                      onChange={(e) => {
                        setLoginIdentifier(e.target.value);
                        setAuthError('');
                      }}
                      placeholder="Nhập username hoặc email..."
                      autoComplete="username"
                      autoFocus
                      required
                      className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none transition-colors ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-rose-500" />
                        <span>Mật khẩu:</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthView('forgot');
                          setForgotIdentifier(loginIdentifier);
                          setAuthError('');
                          setForgotSuccessMsg('');
                        }}
                        className="text-[11px] font-semibold text-rose-500 hover:text-rose-400 cursor-pointer"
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
                        placeholder="Nhập mật khẩu..."
                        autoComplete="current-password"
                        required
                        className={`w-full pl-4 pr-11 py-2.5 rounded-xl border text-sm focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md transition-colors cursor-pointer ${
                          isLight
                            ? 'text-slate-400 hover:text-slate-700'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                        aria-label={showLoginPassword ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
                        title={showLoginPassword ? 'Ẩn mật khẩu' : 'Xem mật khẩu'}
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {authError && <p className="text-xs text-rose-500">{authError}</p>}

                  <div className="pt-2 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={onGoHome}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-white'
                      }`}
                    >
                      Quay lại
                    </button>
                    <button
                      type="submit"
                      disabled={isAuthSubmitting}
                      className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer shadow-md disabled:opacity-60 inline-flex items-center gap-1.5"
                    >
                      {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Đăng nhập</span>
                    </button>
                  </div>
                </form>
              </>
            ) : (
              /* FORM QUÊN MẬT KHẨU -> GỬI LINK VỀ EMAIL ĐÃ CẤU HÌNH TRÊN SUPABASE */
              <>
                <div className="text-center space-y-2 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/15 text-blue-500 flex items-center justify-center mx-auto">
                    <Mail className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-bold">Khôi Phục Mật Khẩu</h2>
                  <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    Nhập <strong>Username</strong> (hoặc Email). Supabase sẽ gửi liên kết đặt lại mật khẩu 1 lần về hộp thư email bạn đã cấu hình.
                  </p>
                </div>

                <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5 text-blue-500" />
                      <span>Tên đăng nhập hoặc Email:</span>
                    </label>
                    <input
                      type="text"
                      value={forgotIdentifier}
                      onChange={(e) => {
                        setForgotIdentifier(e.target.value);
                        setAuthError('');
                      }}
                      placeholder="Nhập username hoặc email..."
                      autoFocus
                      required
                      className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none transition-colors ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-blue-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-blue-500'
                      }`}
                    />
                  </div>

                  {authError && <p className="text-xs text-rose-500">{authError}</p>}

                  {forgotSuccessMsg && (
                    <div
                      className={`p-3 rounded-xl border text-xs leading-relaxed ${
                        isLight
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      {forgotSuccessMsg}
                    </div>
                  )}

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView('login');
                        setAuthError('');
                        setForgotSuccessMsg('');
                      }}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-white'
                      }`}
                    >
                      ← Quay lại đăng nhập
                    </button>
                    <button
                      type="submit"
                      disabled={isAuthSubmitting}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shadow-md disabled:opacity-60 inline-flex items-center gap-1.5"
                    >
                      {isAuthSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Gửi email khôi phục</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        ) : !isAdmin ? (
          /* ĐÃ ĐĂNG NHẬP NHƯNG CHƯA CÓ TRONG BẢNG public.admin_users */
          <div
            className={`max-w-lg mx-auto my-12 p-6 sm:p-8 rounded-2xl border shadow-xl space-y-5 transition-colors ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900 shadow-slate-200/50'
                : 'bg-[#141418] border-white/10 text-white shadow-black/40'
            }`}
          >
            <div className="text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold">Tài Khoản Chưa Được Cấp Quyền Quản Trị</h2>
              <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                Tài khoản <code className="font-mono text-rose-500">{authUser.email}</code> chưa có trong bảng <code className="font-mono text-rose-500">public.admin_users</code> trên Supabase.
              </p>
            </div>

            {needsAdminSetup && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                  isLight
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>Cần chạy SQL Migration trên Supabase:</span>
                </div>
                <p className="opacity-90 leading-relaxed">
                  Mở <strong>Supabase Dashboard → SQL Editor</strong>, chạy file <code className="font-mono font-bold">supabase/auth_migration.sql</code> rồi thêm bản ghi cho email <code className="font-mono font-bold">{authUser.email}</code> vào bảng <code className="font-mono font-bold">public.admin_users</code>.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onGoHome}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                }`}
              >
                Về trang chủ
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSignOut();
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full space-y-6">
            {/* Thanh thông tin Quản trị viên + Đổi mật khẩu + Đăng xuất */}
            <div
              className={`p-3.5 sm:px-4 rounded-2xl border space-y-3 ${
                isLight ? 'bg-white border-slate-200 shadow-2xs' : 'bg-[#141418] border-white/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-500 text-xs font-bold flex items-center justify-center shrink-0">
                    {(adminUsername || authUser.name).charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold truncate">
                      {adminUsername || authUser.name}
                    </span>
                    <span className="text-[11px] opacity-65 font-mono truncate hidden sm:inline">
                      ({authUser.email})
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                      <ShieldCheck className="w-3 h-3" />
                      <span>Admin Supabase</span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowChangePasswordPanel((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      showChangePasswordPanel
                        ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                        : isLight
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'bg-white/5 hover:bg-white/10 text-zinc-300'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Đổi mật khẩu</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onSignOut();
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isLight
                        ? 'bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700'
                        : 'bg-white/5 hover:bg-rose-500/20 hover:text-rose-400 text-zinc-300'
                    }`}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              </div>

              {/* Panel Đổi Mật Khẩu Inline */}
              {showChangePasswordPanel && (
                <form
                  onSubmit={handleChangePasswordSubmit}
                  className={`pt-3 mt-1 border-t grid grid-cols-1 md:grid-cols-4 gap-3 items-end ${
                    isLight ? 'border-slate-200' : 'border-white/10'
                  }`}
                >
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold opacity-80">Mật khẩu hiện tại:</label>
                    <input
                      type={showChangePasswordFields ? 'text' : 'password'}
                      value={currentPasswordInput}
                      onChange={(e) => setCurrentPasswordInput(e.target.value)}
                      placeholder="Nhập mật khẩu cũ..."
                      required
                      className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold opacity-80">Mật khẩu mới (≥ 6 ký tự):</label>
                    <input
                      type={showChangePasswordFields ? 'text' : 'password'}
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="Nhập mật khẩu mới..."
                      required
                      minLength={6}
                      className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold opacity-80">Xác nhận mật khẩu mới:</label>
                    <input
                      type={showChangePasswordFields ? 'text' : 'password'}
                      value={confirmNewPasswordInput}
                      onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                      placeholder="Nhập lại mật khẩu mới..."
                      required
                      minLength={6}
                      className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowChangePasswordFields((prev) => !prev)}
                      title={showChangePasswordFields ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className={`p-2 rounded-xl border cursor-pointer transition-colors ${
                        isLight
                          ? 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                          : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {showChangePasswordFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    <button
                      type="submit"
                      disabled={isChangingPassword}
                      className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                    >
                      {isChangingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Cập nhật</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Tab điều hướng */}
            <div
              className={`p-1.5 rounded-2xl border flex items-center gap-1.5 transition-colors ${
                isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#141418] border-white/10'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTab('list')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'list'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Danh Sách Phim ({activeVideos.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('add')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'add'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Thêm Phim Mới</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('categories')}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'categories'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : isLight
                    ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
                }`}
              >
                <FolderTree className="w-4 h-4" />
                <span>Phân Loại & Thứ Tự Phim</span>
              </button>

              {activeTab === 'edit' && (
                <button
                  type="button"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-rose-600 text-white shadow-sm"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Đang Chỉnh Sửa Phim</span>
                </button>
              )}
            </div>

            {/* TAB 1: DANH SÁCH PHIM (CÓ TÌM KIẾM & PHÂN TRANG LOCAL) */}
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
                <div
                  className={`p-6 rounded-2xl border space-y-4 transition-colors ${
                    isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#141418] border-white/10'
                  }`}
                >
                  <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b ${
                    isLight ? 'border-slate-200' : 'border-white/10'
                  }`}>
                    <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setListFilter('active');
                          setSelectedIds([]);
                          setListCurrentPage(1);
                        }}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          listFilter === 'active'
                            ? 'bg-rose-600 text-white'
                            : isLight
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            : 'bg-white/5 hover:bg-white/10 text-zinc-400'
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
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          listFilter === 'trash'
                            ? 'bg-amber-600 text-white'
                            : isLight
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            : 'bg-white/5 hover:bg-white/10 text-zinc-400'
                        }`}
                      >
                        Thùng rác ({trashedVideos.length})
                      </button>

                      {/* Ô Tìm Kiếm Phim Trong Danh Sách */}
                      <div className="relative flex-1 min-w-[160px] max-w-xs">
                        <input
                          type="text"
                          value={adminSearchQuery}
                          onChange={(e) => {
                            setAdminSearchQuery(e.target.value);
                            setListCurrentPage(1);
                          }}
                          placeholder="Tìm phim theo tên hoặc phân loại..."
                          className={`w-full pl-8 pr-7 py-1.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#18181c] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                        {adminSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setAdminSearchQuery('');
                              setListCurrentPage(1);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white text-xs cursor-pointer"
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
                        className={`max-w-[200px] px-3 py-1.5 rounded-xl border text-xs font-semibold focus:outline-none transition-colors cursor-pointer ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-800 focus:border-rose-500'
                            : 'bg-[#18181c] border-white/15 text-zinc-200 focus:border-rose-500'
                        }`}
                      >
                        <option value="ALL">Tất cả phân loại ({customTopics.length})</option>
                        {customTopics.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat} ({categoryCountsMap[cat] || 0})
                          </option>
                        ))}
                      </select>

                      {/* Nút sửa ảnh bìa tối giản */}
                      <button
                        type="button"
                        disabled={isAutoFixingThumbnails}
                        onClick={handleAutoFixAllBlackThumbnails}
                        className="px-3 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 disabled:opacity-50"
                        title="Tự động kết nối VPS chụp ảnh bìa cho các phim chưa có ảnh hoặc bị đen"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isAutoFixingThumbnails ? 'animate-spin' : ''}`} />
                        <span>{isAutoFixingThumbnails ? fixProgressText || 'Đang quét...' : 'Sửa ảnh bìa'}</span>
                      </button>
                    </div>

                    {selectedIds.length > 0 && (
                      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl ${
                        isLight ? 'bg-rose-50 border border-rose-200' : 'bg-white/10'
                      }`}>
                        <span className="text-xs font-bold text-rose-500">
                          Đã chọn {selectedIds.length} phim:
                        </span>
                        {listFilter === 'active' ? (
                          <button
                            type="button"
                            onClick={() => handleSoftDelete(selectedIds)}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-600 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                          >
                            Xóa tạm đã chọn
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRestore(selectedIds)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-xs font-semibold cursor-pointer"
                            >
                              Khôi phục đã chọn
                            </button>
                            <button
                              type="button"
                              onClick={() => handleHardDelete(selectedIds)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-600 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                            >
                              Xóa hẳn đã chọn
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Thanh điều khiển chọn tất cả & số lượng phim trên trang */}
                  <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 py-1 text-xs ${
                    isLight ? 'text-slate-500' : 'text-zinc-400'
                  }`}>
                    {currentDisplayList.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleToggleSelectAll}
                        className={`flex items-center gap-1.5 cursor-pointer ${isLight ? 'hover:text-slate-900' : 'hover:text-white'}`}
                      >
                        {selectedIds.length === currentDisplayList.length ? (
                          <CheckSquare className="w-4 h-4 text-rose-500" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                        <span>Chọn tất cả ({currentDisplayList.length})</span>
                      </button>
                    ) : <div />}

                    {/* Phân trang: Chọn 5-10-25-50 (Mặc định 10) */}
                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <span>Hiển thị mỗi trang:</span>
                      <div className="flex items-center gap-1">
                        {[5, 10, 25, 50].map((size) => (
                          <button
                            key={size}
                            type="button"
                            onClick={() => {
                              setListPageSize(size);
                              setListCurrentPage(1);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              listPageSize === size
                                ? 'bg-rose-600 text-white shadow-xs'
                                : isLight
                                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                                : 'bg-white/5 hover:bg-white/10 text-zinc-300'
                            }`}
                          >
                            {size}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {isLoading ? (
                      /* SKELETON LOADING KHI CHỜ DỮ LIỆU TỪ SUPABASE */
                      Array.from({ length: Math.min(listPageSize, 6) }).map((_, idx) => (
                        <div
                          key={idx}
                          className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-pulse transition-colors ${
                            isLight
                              ? 'bg-slate-100/70 border-slate-200'
                              : 'bg-white/[0.03] border-white/10'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`w-32 h-18 rounded-lg shrink-0 ${
                                isLight ? 'bg-slate-200' : 'bg-white/10'
                              }`}
                            />
                            <div className="space-y-2 flex-1 min-w-0">
                              <div
                                className={`h-4 rounded w-3/5 ${
                                  isLight ? 'bg-slate-200' : 'bg-white/10'
                                }`}
                              />
                              <div className="flex items-center gap-2">
                                <div
                                  className={`h-3 rounded w-20 ${
                                    isLight ? 'bg-slate-200/80' : 'bg-white/5'
                                  }`}
                                />
                                <div
                                  className={`h-3 rounded w-16 ${
                                    isLight ? 'bg-slate-200/60' : 'bg-white/5'
                                  }`}
                                />
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div
                              className={`w-14 h-8 rounded-lg ${
                                isLight ? 'bg-slate-200' : 'bg-white/10'
                              }`}
                            />
                            <div
                              className={`w-16 h-8 rounded-lg ${
                                isLight ? 'bg-slate-200' : 'bg-white/10'
                              }`}
                            />
                          </div>
                        </div>
                      ))
                    ) : paginatedDisplayList.length === 0 ? (
                      <div className={`text-center py-12 text-xs ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
                        Không có bộ phim nào trong danh sách này.
                      </div>
                    ) : (
                      paginatedDisplayList.map((video) => {
                        const isSelected = selectedIds.includes(video.id);
                        const subCount =
                          subtitleCountsMap[video.id] ??
                          video.subtitles?.length ??
                          (video.subtitle_url ? 1 : 0);

                        return (
                          <div
                            key={video.id}
                            className={`p-3 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                              isSelected
                                ? isLight
                                  ? 'border-rose-300 bg-rose-50/50'
                                  : 'border-rose-500/50 bg-rose-500/5'
                                : isLight
                                ? 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70'
                                : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleToggleSelectItem(video.id)}
                                className={`cursor-pointer shrink-0 ${isLight ? 'text-slate-400 hover:text-slate-900' : 'text-zinc-400 hover:text-white'}`}
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-rose-500" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>

                              <div className="w-32 h-18 rounded-lg overflow-hidden bg-black/40 shrink-0 relative border border-slate-200 dark:border-white/10">
                                <AdminThumbnailPreview src={video.thumbnail_url} title={video.title} isLight={isLight} />
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-black/80 text-white">
                                  {video.duration || '00:00:00'}
                                </span>
                              </div>

                              <div className="min-w-0 space-y-1">
                                <h3 className={`text-sm font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                                  {video.title}
                                </h3>
                                <div className={`flex flex-wrap items-center gap-3 text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                                  <span className="flex items-center gap-1 font-mono">
                                    <Calendar className="w-3.5 h-3.5" />
                                    {video.event_date}
                                  </span>
                                  {subCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold flex items-center gap-1">
                                      <Globe2 className="w-3 h-3" />
                                      <span>{subCount} phụ đề</span>
                                    </span>
                                  )}
                                  <div className="flex flex-wrap gap-1">
                                    {(video.tags || []).map((t) => (
                                      <span
                                        key={t}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          isLight ? 'bg-rose-500/15 text-rose-600' : 'bg-rose-500/20 text-rose-400'
                                        }`}
                                      >
                                        {t}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {listFilter === 'active' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit(video)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                                      isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-white/10 hover:bg-white/20 text-white'
                                    }`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-rose-500" />
                                    <span>Sửa</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSoftDelete([video.id])}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-500 text-xs font-semibold cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Xóa tạm</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleRestore([video.id])}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-500 text-xs font-semibold cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Khôi phục</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleHardDelete([video.id])}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-500 text-xs font-semibold cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Xóa hẳn</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Thanh điều hướng chuyển trang (Pagination Controls) */}
                  {totalListItems > 0 && (
                    <div className={`pt-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                      isLight ? 'border-slate-200 text-slate-600' : 'border-white/10 text-zinc-400'
                    }`}>
                      <div>
                        <span>
                          Hiển thị {(safeListPage - 1) * listPageSize + 1} - {Math.min(safeListPage * listPageSize, totalListItems)} trên tổng số {totalListItems} phim
                        </span>
                      </div>

                      <div className="flex items-center gap-1 self-end sm:self-auto">
                        <button
                          type="button"
                          disabled={safeListPage <= 1}
                          onClick={() => setListCurrentPage(1)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            safeListPage <= 1
                              ? 'opacity-30 cursor-not-allowed border-transparent'
                              : isLight
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                              : 'bg-white/5 hover:bg-white/10 text-white border-white/10'
                          }`}
                          title="Trang đầu"
                        >
                          « Đầu
                        </button>
                        <button
                          type="button"
                          disabled={safeListPage <= 1}
                          onClick={() => setListCurrentPage((p) => Math.max(1, p - 1))}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            safeListPage <= 1
                              ? 'opacity-30 cursor-not-allowed border-transparent'
                              : isLight
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                              : 'bg-white/5 hover:bg-white/10 text-white border-white/10'
                          }`}
                        >
                          ‹ Trước
                        </button>

                        <span className="px-3 py-1.5 rounded-lg font-bold font-mono bg-rose-600 text-white shadow-xs">
                          Trang {safeListPage} / {totalListPages}
                        </span>

                        <button
                          type="button"
                          disabled={safeListPage >= totalListPages}
                          onClick={() => setListCurrentPage((p) => Math.min(totalListPages, p + 1))}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            safeListPage >= totalListPages
                              ? 'opacity-30 cursor-not-allowed border-transparent'
                              : isLight
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                              : 'bg-white/5 hover:bg-white/10 text-white border-white/10'
                          }`}
                        >
                          Sau ›
                        </button>
                        <button
                          type="button"
                          disabled={safeListPage >= totalListPages}
                          onClick={() => setListCurrentPage(totalListPages)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            safeListPage >= totalListPages
                              ? 'opacity-30 cursor-not-allowed border-transparent'
                              : isLight
                              ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                              : 'bg-white/5 hover:bg-white/10 text-white border-white/10'
                          }`}
                          title="Trang cuối"
                        >
                          Cuối »
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB 2: THÊM PHIM MỚI */}
            {activeTab === 'add' && (
              <div
                className={`p-6 sm:p-8 rounded-2xl border space-y-6 transition-colors ${
                  isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#141418] border-white/10'
                }`}
              >
                <div className={`pb-4 border-b ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                  <h2 className="text-base sm:text-lg font-bold">Tải Lên Phim Mới</h2>
                  <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                    Tải video, chụp ảnh bìa tự động và thiết lập phụ đề đa ngôn ngữ.
                  </p>
                </div>

                <form onSubmit={handleAddSubmit} className="space-y-6">
                  {/* Upload video container */}
                  <div
                    className={`p-5 rounded-2xl border-2 border-dashed transition-all ${
                      isLight
                        ? 'border-rose-300 bg-rose-50/40 hover:border-rose-400'
                        : 'border-rose-500/40 bg-rose-500/5 hover:border-rose-500/60'
                    }`}
                  >
                    {uploadProgress === null && !uploadedVideoFile ? (
                      <div className="text-center py-4">
                        <Upload className="w-8 h-8 text-rose-500 mx-auto mb-2" />
                        <h3 className="text-sm font-bold mb-1">Kéo thả hoặc Chọn file Phim (.mp4 / .mkv)</h3>
                        <p className={`text-xs mb-4 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                          Hỗ trợ tự động tải lên VPS, đọc audio đa ngôn ngữ / phụ đề nhúng từ MKV và chuyển đổi sang MP4 chuẩn trình duyệt.
                        </p>
                        <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shadow-md">
                          <Film className="w-4 h-4" />
                          <span>Chọn file video (.mp4 / .mkv)</span>
                          <input type="file" accept="video/mp4,.mkv,video/x-matroska" onChange={handleVideoFileSelected} className="hidden" />
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                            <Check className="w-4 h-4" />
                            <span>Đã nạp file: {uploadedVideoFile?.name} ({uploadedVideoFile?.sizeMB} MB)</span>
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-slate-500 dark:text-zinc-400">{uploadSpeed}</span>
                            <span className="text-rose-500 font-mono text-sm">{uploadProgress}%</span>
                            <button
                              type="button"
                              onClick={handleCancelUpload}
                              className="text-zinc-400 hover:text-rose-500 p-0.5 cursor-pointer transition-colors"
                              title="Xóa file vừa nạp để chọn file khác"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className={`w-full h-2.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
                          <div
                            className="h-full bg-gradient-to-r from-rose-600 to-pink-500 transition-all duration-200"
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

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold">Tiêu đề Phim *</label>
                      <input
                        type="text"
                        value={addTitle}
                        onChange={(e) => setAddTitle(e.target.value)}
                        placeholder="Tiêu đề phim..."
                        className={`w-full px-4 py-2.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold flex items-center justify-between">
                        <span>Link phát Video (.mp4) *</span>
                        <span className={`text-[10px] font-mono ${addVideoUrl ? 'text-emerald-500' : 'text-amber-500'}`}>
                          {addVideoUrl ? '✓ Link đã sẵn sàng' : 'Đang chờ upload...'}
                        </span>
                      </label>
                      <input
                        type="url"
                        value={addVideoUrl}
                        onChange={(e) => setAddVideoUrl(e.target.value)}
                        placeholder={`${VOD_BASE_URL}/videos/phim.mp4`}
                        className={`w-full px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                        required
                      />
                    </div>

                    {/* Vùng Ảnh bìa thông minh */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold">Ảnh Bìa (Thumbnail)</label>
                        <div className="flex items-center gap-2">
                          {activeVideoFile && (
                            <button
                              type="button"
                              onClick={handleCycleThumbnail}
                              className="text-xs text-rose-500 hover:underline cursor-pointer flex items-center gap-1 font-medium"
                              title="Trích xuất khung hình ở giây khác nếu ảnh hiện tại chưa ưng ý"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Đổi khung hình (+25s)</span>
                            </button>
                          )}
                          <label className="text-xs text-rose-500 hover:underline cursor-pointer flex items-center gap-1 font-medium">
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Tải ảnh từ máy</span>
                            <input type="file" accept="image/*" onChange={(e) => handleCustomThumbnailUpload(e, 'add')} className="hidden" />
                          </label>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {addThumbnailUrl ? (
                          <div className="w-28 h-16 rounded-lg overflow-hidden border border-slate-300 dark:border-white/20 shrink-0 relative group">
                            <img src={addThumbnailUrl} alt="Thumbnail preview" className="w-full h-full object-cover" />
                          </div>
                        ) : (
                          <div className={`w-28 h-16 rounded-lg flex items-center justify-center text-xs shrink-0 border ${
                            isLight ? 'bg-slate-100 border-slate-200 text-slate-400' : 'bg-black/40 border-white/10 text-zinc-500'
                          }`}>
                            Chưa có
                          </div>
                        )}
                        <input
                          type="text"
                          value={addThumbnailUrl}
                          onChange={(e) => setAddThumbnailUrl(e.target.value)}
                          placeholder="Link ảnh bìa hoặc tự động trích xuất từ video..."
                          className={`flex-1 px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold">Ngày phát hành</label>
                        <input
                          type="date"
                          value={addEventDate}
                          onChange={(e) => setAddEventDate(e.target.value)}
                          className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold">Thời lượng (Tự đo)</label>
                        <input
                          type="text"
                          value={addDuration}
                          onChange={(e) => setAddDuration(e.target.value)}
                          className={`w-full px-3 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* KHUNG ĐA PHỤ ĐỀ (MULTI-SUBTITLES) */}
                  {renderSubtitleManager('add')}

                  {/* VÙNG PHÂN LOẠI (CHỌN DUY NHẤT 1 PHÂN LOẠI) */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="block text-xs font-bold text-rose-500">
                          Phân Loại Phim (Mỗi bộ phim chỉ thuộc 1 phân loại duy nhất) *
                        </label>
                        <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                          Gom các tập phim vào cùng một chuỗi để phát liền mạch (VD: Harry Potter, Stranger Things Mùa 1...)
                        </p>
                      </div>
                      <span className={`text-[11px] font-semibold ${addCategory ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {addCategory ? `✓ Đang chọn: ${addCategory}` : 'Chưa chọn phân loại'}
                      </span>
                    </div>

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

                  {/* Mô tả */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold">Mô tả bộ phim</label>
                    <textarea
                      rows={3}
                      value={addDescription}
                      onChange={(e) => setAddDescription(e.target.value)}
                      placeholder="Mô tả nội dung phim, các mốc thời gian nổi bật (VD: 01:25 - Mở đầu)..."
                      className={`w-full px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>

                  {/* Nút Submit */}
                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="submit"
                      disabled={
                        isSubmitting ||
                        !addVideoUrl.trim() ||
                        (uploadProgress !== null && uploadProgress < 100) ||
                        mkvJob?.status === 'running'
                      }
                      className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shadow-md disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isSubmitting
                        ? 'Đang lưu vào Supabase...'
                        : mkvJob?.status === 'running'
                        ? 'Đang chuyển đổi MKV sang MP4...'
                        : !addVideoUrl.trim()
                        ? 'Chờ tải / chuyển đổi phim xong...'
                        : 'Lưu phim'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* TAB 3: CHỈNH SỬA PHIM HIỆN CÓ (EDIT FORM) */}
            {activeTab === 'edit' && (
              <div
                className={`p-6 sm:p-8 rounded-2xl border space-y-6 transition-colors ${
                  isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#141418] border-white/10'
                }`}
              >
                <div className={`flex items-center justify-between pb-4 border-b ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                  <div>
                    <h2 className="text-base sm:text-lg font-bold">Cập Nhật Thông Tin Phim</h2>
                    <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                      Chỉnh sửa tiêu đề, phân loại, nạp thêm phụ đề đa ngôn ngữ hoặc thay đổi ảnh bìa.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('list')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                      isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-white'
                    }`}
                  >
                    Hủy bỏ
                  </button>
                </div>

                <form onSubmit={handleEditSubmit} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold">Tiêu đề Phim *</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className={`w-full px-4 py-2.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold">Link phát Video (.mp4) *</label>
                      <input
                        type="url"
                        value={editVideoUrl}
                        onChange={(e) => setEditVideoUrl(e.target.value)}
                        className={`w-full px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold">Ảnh Bìa (Thumbnail)</label>
                        <div className="flex items-center gap-2">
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
                            className="text-xs text-rose-500 hover:underline cursor-pointer flex items-center gap-1 font-medium"
                            title="Tự động mở video trên VPS và chụp khung hình ở giây 35"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>⚡ Chụp từ video VPS</span>
                          </button>
                          <label className="text-xs text-rose-500 hover:underline cursor-pointer flex items-center gap-1 font-medium">
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Tải ảnh từ máy</span>
                            <input type="file" accept="image/*" onChange={(e) => handleCustomThumbnailUpload(e, 'edit')} className="hidden" />
                          </label>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {editThumbnailUrl ? (
                          <div className="w-24 h-14 rounded-lg overflow-hidden border border-slate-300 dark:border-white/20 shrink-0">
                            <img src={editThumbnailUrl} alt="Thumbnail preview" className="w-full h-full object-cover" />
                          </div>
                        ) : (
                          <div className={`w-24 h-14 rounded-lg flex items-center justify-center text-xs shrink-0 border ${
                            isLight ? 'bg-slate-100 border-slate-200 text-slate-400' : 'bg-black/40 border-white/10 text-zinc-500'
                          }`}>
                            Chưa có
                          </div>
                        )}
                        <input
                          type="text"
                          value={editThumbnailUrl}
                          onChange={(e) => setEditThumbnailUrl(e.target.value)}
                          className={`flex-1 px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold">Ngày phát hành</label>
                        <input
                          type="date"
                          value={editEventDate}
                          onChange={(e) => setEditEventDate(e.target.value)}
                          className={`w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold">Thời lượng</label>
                        <input
                          type="text"
                          value={editDuration}
                          onChange={(e) => setEditDuration(e.target.value)}
                          className={`w-full px-3 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                            isLight
                              ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                              : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* KHUNG ĐA PHỤ ĐỀ TRONG FORM SỬA */}
                  {renderSubtitleManager('edit')}

                  {/* PHÂN LOẠI DUY NHẤT TRONG FORM SỬA */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold text-rose-500">
                        Phân Loại Của Phim (Chọn 1 phân loại duy nhất) *
                      </label>
                      <span className={`text-[11px] font-semibold ${editCategory ? 'text-emerald-500' : 'text-amber-500'}`}>
                        {editCategory ? `✓ Đang chọn: ${editCategory}` : 'Chưa chọn phân loại'}
                      </span>
                    </div>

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

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold">Mô tả phim</label>
                    <textarea
                      rows={3}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className={`w-full px-4 py-2.5 rounded-xl border text-xs font-mono focus:outline-none transition-colors ${
                        isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                          : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                      }`}
                    />
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('list')}
                      className={`px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-white'
                      }`}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* TAB 4: QUẢN LÝ PHÂN LOẠI & THỨ TỰ PHIM (TINH GỌN & THỐNG NHẤT) */}
            {activeTab === 'categories' && (
              <div className="space-y-6">
                {/* KHUNG QUẢN LÝ PHÂN LOẠI THỐNG NHẤT */}
                <div
                  className={`p-6 sm:p-8 rounded-2xl border space-y-6 transition-colors ${
                    isLight ? 'bg-white border-slate-200 shadow-xs' : 'bg-[#141418] border-white/10'
                  }`}
                >
                  {/* Top Bar: Tiêu đề + Form thêm phân loại mới */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-black/5 dark:border-white/5">
                    <div>
                      <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
                        <FolderTree className="w-5 h-5 text-rose-500" />
                        <span>Quản Lý Phân Loại & Thứ Tự Phim</span>
                      </h2>
                      <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                        Chọn phân loại để xem và sắp xếp các tập phim bên dưới. Hỗ trợ đổi tên và xóa phân loại.
                      </p>
                    </div>

                    {/* Form thêm phân loại mới */}
                    <form onSubmit={handleAddNewCategory} className="flex items-center gap-2 max-w-md w-full md:w-auto">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="Tên phân loại mới (VD: Stranger Things Mùa 1)..."
                        className={`flex-1 px-3.5 py-2 rounded-xl border text-xs focus:outline-none transition-colors ${
                          isLight
                            ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                            : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={!newCategoryName.trim()}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer shadow-md shrink-0 flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Thêm</span>
                      </button>
                    </form>
                  </div>

                  {/* Danh sách thẻ phân loại tinh gọn (có ô tìm kiếm & cuộn cố định chiều cao) */}
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <label className="block text-xs font-bold text-slate-600 dark:text-zinc-400">
                        Danh sách phân loại ({filteredAdminCategories.length}/{customTopics.length}) — Bấm vào để chọn &amp; sắp xếp các tập:
                      </label>

                      {customTopics.length > 6 && (
                        <div className="relative w-full sm:w-64">
                          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                          <input
                            type="text"
                            value={categorySearchQuery}
                            onChange={(e) => setCategorySearchQuery(e.target.value)}
                            placeholder="Tìm nhanh phân loại..."
                            className={`w-full pl-8 pr-7 py-1.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                              isLight
                                ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-rose-500'
                                : 'bg-[#1a1a20] border-white/15 text-white focus:border-rose-500'
                            }`}
                          />
                          {categorySearchQuery && (
                            <button
                              type="button"
                              onClick={() => setCategorySearchQuery('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-rose-500 text-xs cursor-pointer"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="max-h-[340px] overflow-y-auto pr-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {isLoading ? (
                        Array.from({ length: 6 }).map((_, i) => (
                          <div
                            key={i}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-2 animate-pulse ${
                              isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/[0.03] border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-2 flex-1">
                              <div className={`w-2.5 h-2.5 rounded-full ${isLight ? 'bg-slate-300' : 'bg-white/20'}`} />
                              <div className={`h-4 rounded w-3/5 ${isLight ? 'bg-slate-300' : 'bg-white/20'}`} />
                            </div>
                            <div className={`w-12 h-5 rounded-full ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
                          </div>
                        ))
                      ) : filteredAdminCategories.length === 0 ? (
                        <div className={`col-span-full text-center py-6 text-xs ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
                          {customTopics.length === 0
                            ? 'Chưa có phân loại nào. Hãy nhập tên phân loại mới ở trên và bấm "Thêm".'
                            : `Không tìm thấy phân loại khớp với "${categorySearchQuery}".`}
                        </div>
                      ) : (
                        filteredAdminCategories.map((cat) => {
                        const count = categoryCountsMap[cat] || 0;
                        const isSelected = selectedCatForOrder.toLowerCase() === cat.toLowerCase();
                        const isEditingThis = editingCatName?.toLowerCase() === cat.toLowerCase();

                        return (
                          <div
                            key={cat}
                            className={`p-3 rounded-xl border transition-all ${
                              isSelected
                                ? 'border-rose-500 bg-rose-500/10 shadow-sm ring-1 ring-rose-500/40'
                                : isLight
                                ? 'border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100/60'
                                : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                            }`}
                          >
                            {isEditingThis ? (
                              /* Inline Rename Mode */
                              <form
                                onSubmit={(e) => handleSaveRenameCategory(e, cat)}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={editingCatInput}
                                  onChange={(e) => setEditingCatInput(e.target.value)}
                                  className={`flex-1 px-2.5 py-1 rounded-lg border text-xs font-bold focus:outline-none ${
                                    isLight
                                      ? 'bg-white border-rose-400 text-slate-900'
                                      : 'bg-[#18181c] border-rose-500 text-white'
                                  }`}
                                  autoFocus
                                />
                                <button
                                  type="submit"
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                                  title="Lưu tên mới"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelRenameCategory}
                                  className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-white/10 text-xs cursor-pointer hover:opacity-80"
                                  title="Hủy"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              /* Normal Card Display */
                              <div className="flex items-center justify-between gap-2">
                                <div
                                  onClick={() => setSelectedCatForOrder(cat)}
                                  className="flex items-center gap-2 min-w-0 cursor-pointer flex-1 select-none"
                                  title="Bấm để chọn phân loại này"
                                >
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      isSelected ? 'bg-rose-600' : 'bg-rose-400/60'
                                    }`}
                                  />
                                  <span className={`text-xs font-bold truncate ${isSelected ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                                    {cat}
                                  </span>
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 font-mono font-semibold shrink-0">
                                    {count} phim
                                  </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {/* Nút sửa tên phân loại */}
                                  <button
                                    type="button"
                                    onClick={(e) => handleStartRenameCategory(e, cat)}
                                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                                    title={`Sửa tên phân loại "${cat}"`}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Nút xóa phân loại */}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCategory(cat)}
                                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                                    title={`Xóa phân loại "${cat}" (Phim vẫn được giữ nguyên)`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }))}
                    </div>
                  </div>

                  {/* SẮP XẾP THỨ TỰ PHIM TRONG PHÂN LOẠI ĐANG CHỌN */}
                  <div className="pt-4 border-t border-black/5 dark:border-white/5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold flex items-center gap-2">
                          <span className="text-rose-500">Thứ Tự Phim Trong Bộ:</span>
                          <span className="font-extrabold text-base underline decoration-rose-500">
                            {selectedCatForOrder || 'Chưa chọn'}
                          </span>
                          <span className="text-xs opacity-65 font-normal">
                            ({categoryVideosOrder.length} tập phim)
                          </span>
                        </h3>
                        <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                          Kéo thả trực tiếp hoặc bấm nút mũi tên để xếp phim từ Tập 1 (trên cùng) xuống Tập cuối (dưới cùng).
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleAutoSortOldestFirst}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                            isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                          }`}
                          title="Tự động xếp theo ngày phát hành từ cũ nhất ở trên xuống mới nhất ở dưới"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
                          <span>Xếp Cũ → Mới</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleSaveCategoryOrder}
                          disabled={isSavingOrder || categoryVideosOrder.length === 0}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shadow-md disabled:opacity-40"
                        >
                          <Check className="w-4 h-4" />
                          <span>{isSavingOrder ? 'Đang lưu...' : 'Lưu thứ tự'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Danh sách phim kéo thả */}
                    {isLoading ? (
                      <div className="space-y-2">
                        {Array.from({ length: 4 }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 animate-pulse ${
                              isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#18181c] border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div className={`w-14 h-7 rounded-md ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
                              <div className={`w-20 h-12 rounded-md ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
                              <div className="space-y-2 flex-1">
                                <div className={`h-4 rounded w-1/2 ${isLight ? 'bg-slate-200' : 'bg-white/10'}`} />
                                <div className={`h-3 rounded w-1/4 ${isLight ? 'bg-slate-200/70' : 'bg-white/5'}`} />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : categoryVideosOrder.length === 0 ? (
                      <div className={`text-center py-10 rounded-xl border border-dashed text-xs ${
                        isLight ? 'border-slate-300 text-slate-400' : 'border-white/10 text-zinc-500'
                      }`}>
                        Chưa có bộ phim nào thuộc phân loại &quot;{selectedCatForOrder || 'này'}&quot;.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                        {categoryVideosOrder.map((film, index) => (
                          <div
                            key={film.id}
                            draggable
                            onDragStart={(e) => handleDragStart(e, index)}
                            onDragOver={(e) => handleDragOver(e, index)}
                            onDrop={handleDrop}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-all cursor-grab active:cursor-grabbing select-none ${
                              draggedIndex === index
                                ? 'opacity-40 border-rose-500'
                                : isLight
                                ? 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                                : 'bg-[#18181c] hover:bg-white/[0.05] border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {/* Grip drag handle icon */}
                              <GripVertical className="w-4 h-4 text-zinc-400 shrink-0 cursor-grab" />

                              {/* Badge thứ tự Tập */}
                              <span className="w-14 h-7 rounded-md bg-rose-600/15 text-rose-500 text-xs font-mono font-bold flex items-center justify-center shrink-0">
                                Tập {index + 1}
                              </span>

                              {/* Thumbnail */}
                              <div className="w-20 h-12 rounded-md overflow-hidden bg-black/40 shrink-0 border border-slate-200 dark:border-white/10">
                                <AdminThumbnailPreview src={film.thumbnail_url} title={film.title} isLight={isLight} />
                              </div>

                              {/* Title & Metadata */}
                              <div className="min-w-0">
                                <h4 className={`text-xs sm:text-sm font-bold truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                                  {film.title}
                                </h4>
                                <p className={`text-[11px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                                  Ngày: {film.event_date} {film.duration && `• Thời lượng: ${film.duration}`}
                                </p>
                              </div>
                            </div>

                            {/* Quick Up/Down buttons */}
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleMoveMovie(index, index - 1)}
                                disabled={index === 0}
                                className={`p-1.5 rounded-lg border text-xs cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed ${
                                  isLight
                                    ? 'border-slate-300 hover:bg-slate-200 text-slate-700'
                                    : 'border-white/15 hover:bg-white/10 text-white'
                                }`}
                                title="Di chuyển lên trên"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveMovie(index, index + 1)}
                                disabled={index === categoryVideosOrder.length - 1}
                                className={`p-1.5 rounded-lg border text-xs cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed ${
                                  isLight
                                    ? 'border-slate-300 hover:bg-slate-200 text-slate-700'
                                    : 'border-white/15 hover:bg-white/10 text-white'
                                }`}
                                title="Di chuyển xuống dưới"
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
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminDevPortal;
