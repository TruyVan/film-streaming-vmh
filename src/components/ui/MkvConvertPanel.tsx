import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Film,
  Loader2,
  RefreshCw,
  Subtitles,
  Volume2,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AudioConvertMode,
  formatEta,
  MediaInspectResult,
  MediaJobStatus,
  StartConvertPayload,
  VideoConvertMode,
} from '../../lib/mediaProcessor';

interface MkvConvertPanelProps {
  isLight: boolean;
  inspecting: boolean;
  inspectError: string | null;
  inspectResult: MediaInspectResult | null;
  job: MediaJobStatus | null;
  onRetryInspect: () => void;
  onStartConvert: (payload: StartConvertPayload) => void;
  onCancelJob: () => void;
  onReset: () => void;
}

export const MkvConvertPanel: React.FC<MkvConvertPanelProps> = ({
  isLight,
  inspecting,
  inspectError,
  inspectResult,
  job,
  onRetryInspect,
  onStartConvert,
  onCancelJob,
  onReset,
}) => {
  const [selectedAudioIdx, setSelectedAudioIdx] = useState<number | null>(null);
  const [selectedSubIdxs, setSelectedSubIdxs] = useState<number[]>([]);
  const [videoMode, setVideoMode] = useState<VideoConvertMode>('auto');
  const [audioMode, setAudioMode] = useState<AudioConvertMode>('auto');
  const [deleteSource, setDeleteSource] = useState<boolean>(true);
  const [extractThumbnail, setExtractThumbnail] = useState<boolean>(true);

  useEffect(() => {
    if (!inspectResult) return;

    // Ưu tiên chọn sẵn audio Tiếng Việt nếu có, sau đó tới default, cuối cùng là track đầu tiên
    const viAudio = inspectResult.audio.find((a) =>
      a.language === 'vie' || a.language === 'vi' || a.title.toLowerCase().includes('viet')
    );
    const defaultAudio = inspectResult.audio.find((a) => a.isDefault);
    const initialAudio = viAudio || defaultAudio || inspectResult.audio[0] || null;
    setSelectedAudioIdx(initialAudio ? initialAudio.index : null);

    // Chọn sẵn các phụ đề text (Tiếng Việt / English / default) nếu trích được sang .vtt
    const extractableSubs = inspectResult.subtitles.filter((s) => s.canExtractText);
    const preferred = extractableSubs.filter(
      (s) =>
        s.language === 'vie' ||
        s.language === 'vi' ||
        s.language === 'eng' ||
        s.language === 'en' ||
        s.isDefault
    );
    setSelectedSubIdxs(
      (preferred.length > 0 ? preferred : extractableSubs.slice(0, 2)).map((s) => s.index)
    );
    setVideoMode('auto');
    setAudioMode('auto');
  }, [inspectResult]);

  const toggleSubtitle = (idx: number) => {
    setSelectedSubIdxs((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const handleSubmitConvert = () => {
    if (!inspectResult) return;
    const baseName = inspectResult.filename.replace(/\.[^/.]+$/, '');
    onStartConvert({
      filename: inspectResult.filename,
      outputName: `${baseName}.mp4`,
      videoMode,
      audioStreamIndex: selectedAudioIdx,
      audioMode,
      subtitleStreamIndexes: selectedSubIdxs,
      deleteSource,
      extractThumbnail,
    });
  };

  // 1. Trạng thái đang quét track bằng ffprobe trên VPS
  if (inspecting) {
    return (
      <div
        className={`mt-4 p-4 rounded-xl border flex items-center gap-3 ${
          isLight ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-blue-500/10 border-blue-500/25 text-blue-200'
        }`}
      >
        <Loader2 className="w-5 h-5 animate-spin shrink-0 text-blue-500" />
        <div className="text-xs">
          <div className="font-bold">Đang phân tích cấu trúc file MKV bằng ffprobe trên VPS...</div>
          <div className="opacity-75">Đọc codec hình ảnh, danh sách audio đa ngôn ngữ và phụ đề nhúng.</div>
        </div>
      </div>
    );
  }

  // 2. Trạng thái lỗi phân tích (ví dụ VPS chưa cài media processor)
  if (inspectError) {
    return (
      <div
        className={`mt-4 p-4 rounded-xl border space-y-2.5 ${
          isLight ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
        }`}
      >
        <div className="flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1 flex-1">
            <div className="font-bold">Không thể tự động phân tích / chuyển đổi MKV</div>
            <p className="opacity-90 leading-relaxed">{inspectError}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onReset}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
              isLight ? 'bg-white border border-amber-300 text-amber-900' : 'bg-white/10 text-zinc-200'
            }`}
          >
            Chọn file khác
          </button>
          <button
            type="button"
            onClick={onRetryInspect}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Thử phân tích lại</span>
          </button>
        </div>
      </div>
    );
  }

  // 3. Trạng thái đang chạy chuyển đổi / hoàn tất / lỗi job
  if (job) {
    const isRunning = job.status === 'running';
    const isDone = job.status === 'completed';
    const isFailed = job.status === 'failed' || job.status === 'cancelled';

    return (
      <div
        className={`mt-4 p-4 rounded-xl border space-y-3 ${
          isDone
            ? isLight
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            : isFailed
            ? isLight
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            : isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#141418] border-white/15 text-zinc-100'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold">
            {isRunning && <Loader2 className="w-4 h-4 animate-spin text-rose-500" />}
            {isDone && <Check className="w-4 h-4 text-emerald-500" />}
            {isFailed && <XCircle className="w-4 h-4 text-rose-500" />}
            <span>{job.stageLabel}</span>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px]">
            {isRunning && job.speed && <span className="opacity-75">Tốc độ: {job.speed}</span>}
            {isRunning && job.etaSeconds !== null && (
              <span className="opacity-75">Còn: {formatEta(job.etaSeconds)}</span>
            )}
            <span className="font-bold text-rose-500 text-xs">{job.percent}%</span>
            {isRunning && (
              <button
                type="button"
                onClick={onCancelJob}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 font-sans font-semibold cursor-pointer"
              >
                Hủy
              </button>
            )}
          </div>
        </div>

        <div className={`w-full h-2.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
          <div
            className={`h-full transition-all duration-300 ${
              isDone
                ? 'bg-emerald-500'
                : isFailed
                ? 'bg-rose-500'
                : 'bg-gradient-to-r from-indigo-500 via-purple-500 to-rose-500'
            }`}
            style={{ width: `${Math.max(isRunning ? 4 : 0, job.percent)}%` }}
          />
        </div>

        {isDone && (
          <div className="text-[11px] space-y-1 opacity-90">
            <div>
              ✓ File MP4 đã sẵn sàng: <span className="font-mono font-bold">{job.outputFilename}</span>
              {job.outputSizeMB ? ` (${job.outputSizeMB} MB)` : ''}
            </div>
            <div>
              ✓ Xử lý video: <strong>{job.videoAction === 'copy' ? 'Remux nhanh (giữ nguyên gốc)' : 'Chuyển mã H.264'}</strong>
              {' · '}
              Audio: <strong>{job.audioAction === 'copy' ? 'Giữ nguyên AAC' : job.audioAction === 'none' ? 'Không có' : 'Chuyển sang AAC 192k'}</strong>
              {job.subtitles.length > 0 ? ` · Trích xuất ${job.subtitles.length} phụ đề (.vtt)` : ''}
              {job.deletedSource ? ' · Đã xóa file .mkv gốc' : ''}
            </div>
          </div>
        )}

        {isFailed && job.error && (
          <p className="text-[11px] opacity-90 font-mono break-words">{job.error}</p>
        )}

        {isFailed && inspectResult && (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleSubmitConvert}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
            >
              Chuyển đổi lại
            </button>
          </div>
        )}
      </div>
    );
  }

  // 4. Giao diện chọn Audio / Phụ đề / Chế độ chuyển đổi sau khi ffprobe quét xong
  if (!inspectResult) return null;

  const videoInfo = inspectResult.video;

  return (
    <div
      className={`mt-4 p-4 sm:p-5 rounded-xl border space-y-4 ${
        isLight ? 'bg-white border-indigo-200 text-slate-900 shadow-xs' : 'bg-[#141418] border-indigo-500/30 text-zinc-100'
      }`}
    >
      {/* Header thông tin file MKV */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-black/5 dark:border-white/10">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-500">
            <Film className="w-4 h-4" />
            <span>Đã phát hiện file MKV — Chọn track để chuyển sang MP4 chuẩn trình duyệt</span>
          </div>
          {videoInfo && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className={`px-2 py-0.5 rounded font-mono font-semibold ${isLight ? 'bg-slate-100' : 'bg-white/10'}`}>
                {videoInfo.codec.toUpperCase()} {videoInfo.width}×{videoInfo.height}
                {videoInfo.fps ? ` @ ${videoInfo.fps}fps` : ''}
              </span>
              {videoInfo.pixFmt && (
                <span className={`px-2 py-0.5 rounded font-mono ${isLight ? 'bg-slate-100' : 'bg-white/10'}`}>
                  {videoInfo.pixFmt}
                </span>
              )}
              <span className={`px-2 py-0.5 rounded font-mono ${isLight ? 'bg-slate-100' : 'bg-white/10'}`}>
                {inspectResult.durationFormatted}
              </span>
              <span
                className={`px-2 py-0.5 rounded font-semibold inline-flex items-center gap-1 ${
                  videoInfo.canDirectCopy
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}
              >
                <Zap className="w-3 h-3" />
                {videoInfo.canDirectCopy ? 'Remux siêu nhanh (~10-30s)' : 'Cần chuyển mã H.264'}
              </span>
            </div>
          )}
          {videoInfo?.reason && (
            <p className="text-[11px] opacity-70">{videoInfo.reason}</p>
          )}
        </div>
      </div>

      {/* Chọn Audio Track (đa ngôn ngữ) */}
      <div className="space-y-2">
        <div className="text-xs font-bold flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5 text-rose-500" />
          <span>Chọn ngôn ngữ âm thanh chính ({inspectResult.audio.length} track):</span>
        </div>
        {inspectResult.audio.length === 0 ? (
          <p className="text-[11px] opacity-65">File không có track âm thanh.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {inspectResult.audio.map((track) => {
              const checked = selectedAudioIdx === track.index;
              return (
                <label
                  key={track.index}
                  className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'border-rose-500 bg-rose-500/10'
                      : isLight
                      ? 'border-slate-200 hover:bg-slate-50'
                      : 'border-white/10 hover:bg-white/5'
                  }`}
                >
                  <input
                    type="radio"
                    name="mkv-audio-track"
                    checked={checked}
                    onChange={() => setSelectedAudioIdx(track.index)}
                    className="mt-0.5 accent-rose-600"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold truncate">
                      {track.languageLabel}
                      {track.title ? ` — ${track.title}` : ''}
                    </div>
                    <div className="text-[10px] font-mono opacity-75 flex flex-wrap gap-1.5">
                      <span>{track.codec.toUpperCase()}</span>
                      <span>{track.channelLayout}</span>
                      {track.isDefault && <span className="text-emerald-500 font-bold">Mặc định</span>}
                      {!track.canDirectCopy && (
                        <span className="text-amber-500">→ AAC 192k</span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Chọn Subtitle Tracks nhúng để trích xuất ra .vtt */}
      <div className="space-y-2">
        <div className="text-xs font-bold flex items-center gap-1.5">
          <Subtitles className="w-3.5 h-3.5 text-emerald-500" />
          <span>Trích xuất phụ đề nhúng sang .vtt ({inspectResult.subtitles.length} track):</span>
        </div>
        {inspectResult.subtitles.length === 0 ? (
          <p className="text-[11px] opacity-65">Không có phụ đề nhúng trong file MKV (bạn vẫn có thể tải file .srt/.vtt rời ở dưới).</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {inspectResult.subtitles.map((sub) => {
              const checked = selectedSubIdxs.includes(sub.index);
              return (
                <label
                  key={sub.index}
                  className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 transition-colors ${
                    !sub.canExtractText
                      ? 'opacity-50 cursor-not-allowed border-dashed'
                      : checked
                      ? 'border-emerald-500 bg-emerald-500/10 cursor-pointer'
                      : isLight
                      ? 'border-slate-200 hover:bg-slate-50 cursor-pointer'
                      : 'border-white/10 hover:bg-white/5 cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!sub.canExtractText}
                    onChange={() => toggleSubtitle(sub.index)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold truncate">
                      {sub.languageLabel}
                      {sub.title ? ` — ${sub.title}` : ''}
                    </div>
                    <div className="text-[10px] font-mono opacity-75 flex flex-wrap gap-1.5">
                      <span>{sub.codec.toUpperCase()}</span>
                      {sub.isDefault && <span className="text-emerald-500 font-bold">Mặc định</span>}
                      {sub.isForced && <span className="text-amber-500">Forced</span>}
                      {sub.isImageBased && (
                        <span className="text-rose-500 font-sans">Phụ đề ảnh (không xuất text)</span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Tùy chọn nâng cao */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-black/5 dark:border-white/10 text-xs">
        <div className="space-y-1">
          <label className="font-semibold block text-[11px] opacity-80">Chế độ xử lý hình ảnh:</label>
          <select
            value={videoMode}
            onChange={(e) => setVideoMode(e.target.value as VideoConvertMode)}
            className={`w-full px-3 py-2 rounded-xl border text-xs ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-[#1a1a20] border-white/15'
            }`}
          >
            <option value="auto">Tự động (Copy nếu H.264, Transcode nếu HEVC/10-bit)</option>
            <option value="copy">Remux siêu nhanh (Copy nguyên gốc, không đổi codec)</option>
            <option value="transcode">Bắt buộc chuyển mã H.264 (tương thích tối đa)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="font-semibold block text-[11px] opacity-80">Chế độ xử lý âm thanh:</label>
          <select
            value={audioMode}
            onChange={(e) => setAudioMode(e.target.value as AudioConvertMode)}
            className={`w-full px-3 py-2 rounded-xl border text-xs ${
              isLight ? 'bg-slate-50 border-slate-300' : 'bg-[#1a1a20] border-white/15'
            }`}
          >
            <option value="auto">Tự động (Copy AAC stereo, chuyển mã nếu EAC3/DTS/5.1)</option>
            <option value="aac">Luôn chuyển mã AAC Stereo 192k (chống mất tiếng)</option>
            <option value="copy">Giữ nguyên codec âm thanh gốc</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-4 text-[11px]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={deleteSource}
              onChange={(e) => setDeleteSource(e.target.checked)}
              className="accent-rose-600"
            />
            <span>Xóa file .mkv gốc sau khi chuyển đổi xong</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={extractThumbnail}
              onChange={(e) => setExtractThumbnail(e.target.checked)}
              className="accent-rose-600"
            />
            <span>Tự chụp ảnh bìa từ VPS</span>
          </label>
        </div>

        <button
          type="button"
          onClick={handleSubmitConvert}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer shadow-md inline-flex items-center gap-2"
        >
          <Zap className="w-4 h-4" />
          <span>Bắt đầu chuyển đổi sang MP4</span>
        </button>
      </div>
    </div>
  );
};
