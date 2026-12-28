import { getAccessToken } from './auth';

export interface MediaVideoStream {
  streamIndex: number;
  codec: string;
  profile: string;
  pixFmt: string;
  width: number;
  height: number;
  fps: number | null;
  canDirectCopy: boolean;
  reason: string;
}

export interface MediaAudioStream {
  index: number;
  audioIndex: number;
  codec: string;
  language: string;
  languageLabel: string;
  title: string;
  channels: number;
  channelLayout: string;
  sampleRate: number;
  isDefault: boolean;
  canDirectCopy: boolean;
}

export interface MediaSubtitleStream {
  index: number;
  subIndex: number;
  codec: string;
  language: string;
  languageLabel: string;
  title: string;
  isDefault: boolean;
  isForced: boolean;
  isImageBased: boolean;
  canExtractText: boolean;
}

export interface MediaInspectResult {
  ok: boolean;
  filename: string;
  sizeBytes: number;
  sizeMB: number;
  durationSeconds: number;
  durationFormatted: string;
  formatName: string;
  video: MediaVideoStream | null;
  audio: MediaAudioStream[];
  subtitles: MediaSubtitleStream[];
  error?: string;
}

export type VideoConvertMode = 'auto' | 'copy' | 'transcode';
export type AudioConvertMode = 'auto' | 'copy' | 'aac';

export interface StartConvertPayload {
  filename: string;
  outputName?: string;
  videoMode: VideoConvertMode;
  audioStreamIndex: number | null;
  audioMode: AudioConvertMode;
  subtitleStreamIndexes: number[];
  deleteSource: boolean;
  extractThumbnail?: boolean;
}

export interface ExtractedSubtitleResult {
  name: string;
  url: string;
  default?: boolean;
}

export interface MediaJobStatus {
  ok: boolean;
  jobId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  stage: 'preparing' | 'subtitles' | 'converting' | 'thumbnail' | 'completed' | 'failed' | 'cancelled';
  stageLabel: string;
  percent: number;
  fps: number;
  speed: string;
  etaSeconds: number | null;
  videoAction: string;
  audioAction: string;
  inputFilename: string;
  outputFilename: string;
  outputUrl: string;
  outputSizeMB: number | null;
  duration: string;
  subtitles: ExtractedSubtitleResult[];
  thumbnailUrl: string | null;
  deletedSource: boolean;
  error: string | null;
  logTail: string[];
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

function buildApiErrorMessage(status: number, rawMessage?: string): string {
  if (status === 404) {
    return 'Dịch vụ chuyển đổi MKV trên VPS (/media-api/) chưa được cài đặt hoặc chưa reload Nginx.';
  }
  if (status === 502 || status === 503) {
    return 'Không kết nối được dịch vụ chuyển đổi MKV trên VPS (kiểm tra systemctl status film-media-processor).';
  }
  if (status === 401 || status === 403) {
    return 'Phiên quản trị không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.';
  }
  return rawMessage || `Lỗi VPS Media Processor (HTTP ${status}).`;
}

export async function inspectMediaFile(
  vodBaseUrl: string,
  filename: string
): Promise<MediaInspectResult> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`${vodBaseUrl.replace(/\/+$/, '')}/media-api/inspect`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ filename }),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {}

  if (!res.ok || !data?.ok) {
    throw new Error(buildApiErrorMessage(res.status, data?.error));
  }
  return data as MediaInspectResult;
}

export async function startMediaConvert(
  vodBaseUrl: string,
  payload: StartConvertPayload
): Promise<MediaJobStatus> {
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(`${vodBaseUrl.replace(/\/+$/, '')}/media-api/convert`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {}

  if (!res.ok || !data?.ok) {
    throw new Error(buildApiErrorMessage(res.status, data?.error));
  }
  return data as MediaJobStatus;
}

export async function fetchMediaJobStatus(
  vodBaseUrl: string,
  jobId: string
): Promise<MediaJobStatus> {
  const headers = await authHeaders();
  const res = await fetch(`${vodBaseUrl.replace(/\/+$/, '')}/media-api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    headers,
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {}

  if (!res.ok || !data?.ok) {
    throw new Error(buildApiErrorMessage(res.status, data?.error));
  }
  return data as MediaJobStatus;
}

export async function cancelMediaJob(
  vodBaseUrl: string,
  jobId: string
): Promise<void> {
  const headers = await authHeaders();
  await fetch(`${vodBaseUrl.replace(/\/+$/, '')}/media-api/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers,
  }).catch(() => {});
}

export function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds) || etaSeconds < 0) return '';
  if (etaSeconds < 60) return `~${Math.ceil(etaSeconds)} giây`;
  const m = Math.floor(etaSeconds / 60);
  const s = Math.floor(etaSeconds % 60);
  if (m < 60) return `~${m}p ${s}s`;
  const h = Math.floor(m / 60);
  return `~${h}h ${m % 60}p`;
}
