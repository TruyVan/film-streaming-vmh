#!/usr/bin/env node
/**
 * Film Streaming — VPS MKV -> MP4 Media Processor (Zero External Dependencies)
 *
 * Runs locally on 127.0.0.1:4100 behind Nginx `/media-api/` protected by
 * `auth_request /_auth_admin` (Supabase Admin JWT).
 *
 * Requires: Node.js 18+ and ffmpeg / ffprobe installed on Ubuntu VPS.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const PORT = Number(process.env.MEDIA_PORT || 4100);
const HOST = process.env.MEDIA_HOST || '127.0.0.1';
const MEDIA_ROOT = process.env.MEDIA_ROOT || '/var/www/cinema';
const VIDEOS_DIR = path.join(MEDIA_ROOT, 'videos');
const SUBTITLES_DIR = path.join(MEDIA_ROOT, 'subtitles');
const THUMBNAILS_DIR = path.join(MEDIA_ROOT, 'thumbnails');
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';
const FFPROBE_BIN = process.env.FFPROBE_BIN || 'ffprobe';

// Ensure required media directories exist
for (const dir of [VIDEOS_DIR, SUBTITLES_DIR, THUMBNAILS_DIR]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    console.warn(`[init] Cannot ensure directory ${dir}:`, err.message);
  }
}

const LANGUAGE_LABELS = {
  vie: 'Tiếng Việt',
  vi: 'Tiếng Việt',
  eng: 'English',
  en: 'English',
  jpn: '日本語 (Japanese)',
  ja: '日本語 (Japanese)',
  kor: '한국어 (Korean)',
  ko: '한국어 (Korean)',
  zho: '中文 (Chinese)',
  chi: '中文 (Chinese)',
  zh: '中文 (Chinese)',
  fra: 'Français (French)',
  fre: 'Français (French)',
  fr: 'Français (French)',
  spa: 'Español (Spanish)',
  es: 'Español (Spanish)',
  deu: 'Deutsch (German)',
  ger: 'Deutsch (German)',
  de: 'Deutsch (German)',
  tha: 'ไทย (Thai)',
  th: 'ไทย (Thai)',
  rus: 'Русский (Russian)',
  ru: 'Русский (Russian)',
  und: 'Không rõ ngôn ngữ',
};

const TEXT_SUB_CODECS = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);
const IMAGE_SUB_CODECS = new Set(['hdmv_pgs_subtitle', 'pgssub', 'dvd_subtitle', 'vobsub', 'dvb_subtitle', 'xsub']);

/** @type {Map<string, any>} */
const jobs = new Map();

function sanitizeFilename(input) {
  if (typeof input !== 'string') return null;
  const base = path.basename(input.trim());
  if (!base || base === '.' || base === '..') return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
  return base;
}

function resolveInside(dir, filename) {
  const safe = sanitizeFilename(filename);
  if (!safe) return null;
  const resolved = path.resolve(dir, safe);
  if (!resolved.startsWith(path.resolve(dir) + path.sep)) return null;
  return resolved;
}

function getLanguageLabel(code) {
  if (!code) return 'Không rõ ngôn ngữ';
  const normalized = String(code).trim().toLowerCase();
  return LANGUAGE_LABELS[normalized] || normalized.toUpperCase();
}

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function parseFps(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return null;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const val = Number(rateStr);
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : null;
}

function getPublicBase(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || '158.101.153.49.sslip.io';
  return `${proto}://${host}`;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload quá lớn'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

function runCommand(bin, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    proc.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || `${bin} exited with code ${code}`));
    });
  });
}

async function inspectVideoFile(filePath, filename) {
  const stat = fs.statSync(filePath);
  const { stdout } = await runCommand(FFPROBE_BIN, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout);
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const format = parsed.format || {};

  const durationSeconds = Number(format.duration || 0);
  const videoStream = streams.find((s) => s.codec_type === 'video' && !(s.disposition?.attached_pic));

  const videoCodec = String(videoStream?.codec_name || '').toLowerCase();
  const pixFmt = String(videoStream?.pix_fmt || '').toLowerCase();
  const canVideoDirectCopy = videoCodec === 'h264' && (pixFmt === 'yuv420p' || !pixFmt);

  let videoReason = 'Tương thích trực tiếp trình duyệt (Remux cực nhanh, giữ 100% chất lượng)';
  if (!videoStream) {
    videoReason = 'Không tìm thấy luồng hình ảnh';
  } else if (videoCodec !== 'h264') {
    videoReason = `Codec ${videoCodec.toUpperCase()} không tương thích tốt trên mọi trình duyệt — nên chuyển mã sang H.264`;
  } else if (pixFmt && pixFmt !== 'yuv420p') {
    videoReason = `Pixel format ${pixFmt} (thường là 10-bit) có thể bị màn hình đen trên trình duyệt — nên chuyển mã sang yuv420p`;
  }

  let audioCounter = 0;
  const audio = streams
    .filter((s) => s.codec_type === 'audio')
    .map((s) => {
      const codec = String(s.codec_name || '').toLowerCase();
      const lang = String(s.tags?.language || 'und').toLowerCase();
      const channels = Number(s.channels || 0);
      const canDirectCopy = codec === 'aac' && channels <= 2;
      return {
        index: s.index,
        audioIndex: audioCounter++,
        codec,
        language: lang,
        languageLabel: getLanguageLabel(lang),
        title: s.tags?.title || '',
        channels,
        channelLayout: s.channel_layout || (channels === 6 ? '5.1' : channels === 2 ? 'stereo' : `${channels}ch`),
        sampleRate: Number(s.sample_rate || 0),
        isDefault: Boolean(s.disposition?.default),
        canDirectCopy,
      };
    });

  let subCounter = 0;
  const subtitles = streams
    .filter((s) => s.codec_type === 'subtitle')
    .map((s) => {
      const codec = String(s.codec_name || '').toLowerCase();
      const lang = String(s.tags?.language || 'und').toLowerCase();
      const isImageBased = IMAGE_SUB_CODECS.has(codec);
      const canExtractText = TEXT_SUB_CODECS.has(codec);
      return {
        index: s.index,
        subIndex: subCounter++,
        codec,
        language: lang,
        languageLabel: getLanguageLabel(lang),
        title: s.tags?.title || '',
        isDefault: Boolean(s.disposition?.default),
        isForced: Boolean(s.disposition?.forced),
        isImageBased,
        canExtractText,
      };
    });

  return {
    filename,
    sizeBytes: stat.size,
    sizeMB: Math.round((stat.size / (1024 * 1024)) * 10) / 10,
    durationSeconds,
    durationFormatted: formatDuration(durationSeconds),
    formatName: format.format_name || '',
    video: videoStream
      ? {
          streamIndex: videoStream.index,
          codec: videoCodec,
          profile: videoStream.profile || '',
          pixFmt,
          width: Number(videoStream.width || 0),
          height: Number(videoStream.height || 0),
          fps: parseFps(videoStream.r_frame_rate || videoStream.avg_frame_rate),
          canDirectCopy: canVideoDirectCopy,
          reason: videoReason,
        }
      : null,
    audio,
    subtitles,
  };
}

function appendJobLog(job, line) {
  if (!line) return;
  job.logTail.push(line);
  if (job.logTail.length > 30) job.logTail.shift();
}

function spawnFfmpegWithProgress(job, args, durationSeconds) {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.process = proc;

    let stdoutBuf = '';
    proc.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() || '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        const key = line.slice(0, eq);
        const val = line.slice(eq + 1);

        if (key === 'out_time_us' || key === 'out_time_ms') {
          const outSec = Number(val) / 1_000_000;
          if (durationSeconds > 0 && Number.isFinite(outSec)) {
            const pct = Math.min(99, Math.max(0, Math.round((outSec / durationSeconds) * 100)));
            job.percent = pct;
            job.currentSec = outSec;
          }
        } else if (key === 'fps') {
          job.fps = Number(val) || 0;
        } else if (key === 'speed') {
          job.speed = val;
          const mult = parseFloat(String(val).replace('x', ''));
          if (mult > 0 && durationSeconds > 0 && job.currentSec >= 0) {
            const remaining = Math.max(0, durationSeconds - job.currentSec);
            job.etaSeconds = Math.round(remaining / mult);
          }
        } else if (key === 'progress' && val === 'end') {
          job.percent = 99;
        }
      }
    });

    proc.stderr.on('data', (chunk) => {
      const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
      for (const l of lines) appendJobLog(job, l);
    });

    proc.on('error', (err) => {
      job.process = null;
      reject(err);
    });

    proc.on('close', (code, signal) => {
      job.process = null;
      if (job.cancelled || signal === 'SIGTERM' || signal === 'SIGKILL') {
        reject(new Error('Người dùng đã hủy tiến trình chuyển đổi.'));
        return;
      }
      if (code === 0) resolve();
      else reject(new Error(job.logTail.slice(-5).join(' | ') || `ffmpeg exited with code ${code}`));
    });
  });
}

async function runConversionJob(job, options, info, inputPath, publicBase) {
  const baseName = path.basename(options.outputFilename, path.extname(options.outputFilename));
  const finalMp4Path = path.join(VIDEOS_DIR, options.outputFilename);
  const tempMp4Path = path.join(VIDEOS_DIR, `${baseName}.tmp.${job.id.slice(0, 6)}.mp4`);

  try {
    // 1. Extract selected embedded text subtitles FIRST (takes only a few seconds)
    const extractedSubtitles = [];
    if (options.subtitleStreamIndexes.length > 0) {
      job.stage = 'subtitles';
      job.stageLabel = 'Đang trích xuất phụ đề nhúng sang .vtt...';

      for (const streamIdx of options.subtitleStreamIndexes) {
        if (job.cancelled) throw new Error('Đã hủy');
        const subMeta = info.subtitles.find((s) => s.index === streamIdx);
        if (!subMeta || !subMeta.canExtractText) continue;

        const langSlug = (subMeta.language || 'und').replace(/[^a-zA-Z0-9_-]/g, '');
        const subFilename = `${baseName}_${langSlug}_${subMeta.subIndex}.vtt`;
        const subOutPath = path.join(SUBTITLES_DIR, subFilename);

        try {
          await runCommand(FFMPEG_BIN, [
            '-y',
            '-i',
            inputPath,
            '-map',
            `0:${subMeta.index}`,
            '-c:s',
            'webvtt',
            subOutPath,
          ]);

          const label = subMeta.title
            ? `${subMeta.languageLabel} — ${subMeta.title}`
            : subMeta.languageLabel;

          extractedSubtitles.push({
            name: label,
            url: `${publicBase}/subtitles/${subFilename}`,
            default: extractedSubtitles.length === 0 || subMeta.language === 'vie' || subMeta.language === 'vi',
          });
        } catch (err) {
          console.warn(`[job ${job.id}] Lỗi trích phụ đề stream ${subMeta.index}:`, err.message);
          appendJobLog(job, `Warning: không thể trích phụ đề #${subMeta.index} (${err.message})`);
        }
      }
      // Ensure at most one default subtitle (prefer Vietnamese)
      const viIdx = extractedSubtitles.findIndex((s) =>
        s.name.toLowerCase().includes('tiếng việt') || s.name.toLowerCase().includes('vietnam')
      );
      extractedSubtitles.forEach((s, idx) => {
        s.default = viIdx >= 0 ? idx === viIdx : idx === 0;
      });
    }

    job.subtitles = extractedSubtitles;

    // 2. Build video/audio conversion command
    job.stage = 'converting';
    const videoInfo = info.video;
    const selectedAudio = info.audio.find((a) => a.index === options.audioStreamIndex) || info.audio[0] || null;

    const shouldCopyVideo =
      options.videoMode === 'copy' ||
      (options.videoMode === 'auto' && Boolean(videoInfo?.canDirectCopy));

    const shouldCopyAudio =
      selectedAudio &&
      (options.audioMode === 'copy' ||
        (options.audioMode === 'auto' && selectedAudio.canDirectCopy));

    job.videoAction = shouldCopyVideo ? 'copy' : 'transcode_h264';
    job.audioAction = selectedAudio ? (shouldCopyAudio ? 'copy' : 'transcode_aac') : 'none';
    job.stageLabel = shouldCopyVideo
      ? 'Đang remux sang MP4 (giữ nguyên video gốc)...'
      : 'Đang chuyển mã video sang H.264 (MP4 chuẩn trình duyệt)...';

    const ffArgs = ['-y', '-progress', 'pipe:1', '-nostats', '-i', inputPath];

    if (videoInfo) {
      ffArgs.push('-map', `0:${videoInfo.streamIndex}`);
    } else {
      ffArgs.push('-map', '0:v:0');
    }

    if (selectedAudio) {
      ffArgs.push('-map', `0:${selectedAudio.index}`);
    }

    // Do not embed subtitles inside MP4 container; we serve clean external WebVTT files
    ffArgs.push('-sn', '-dn');

    if (shouldCopyVideo) {
      ffArgs.push('-c:v', 'copy');
      // Gắn tag hvc1 nếu remux nguyên gốc HEVC/x265 vào MP4 để Safari/iOS/macOS nhận diện chuẩn
      if (videoInfo?.codec === 'hevc' || videoInfo?.codec === 'h265') {
        ffArgs.push('-tag:v', 'hvc1');
      }
    } else {
      ffArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '22',
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'high',
        '-level',
        '4.1'
      );
    }

    if (selectedAudio) {
      if (shouldCopyAudio) {
        ffArgs.push('-c:a', 'copy');
      } else {
        ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000');
      }
    } else {
      ffArgs.push('-an');
    }

    ffArgs.push('-movflags', '+faststart', tempMp4Path);

    await spawnFfmpegWithProgress(job, ffArgs, info.durationSeconds);

    if (!fs.existsSync(tempMp4Path) || fs.statSync(tempMp4Path).size === 0) {
      throw new Error('File MP4 đầu ra rỗng hoặc không tồn tại.');
    }

    // Atomic replace
    fs.renameSync(tempMp4Path, finalMp4Path);

    // 3. Extract bright thumbnail frame directly from converted MP4 on VPS
    let thumbnailUrl = null;
    if (options.extractThumbnail) {
      job.stage = 'thumbnail';
      job.stageLabel = 'Đang chụp ảnh bìa sắc nét...';
      const thumbFilename = `${baseName}.jpg`;
      const thumbPath = path.join(THUMBNAILS_DIR, thumbFilename);
      const dur = info.durationSeconds || 60;
      const seekSec = Math.min(Math.max(15, Math.floor(dur * 0.08)), Math.max(5, Math.floor(dur - 5)));

      try {
        await runCommand(FFMPEG_BIN, [
          '-y',
          '-ss',
          String(seekSec),
          '-i',
          finalMp4Path,
          '-vframes',
          '1',
          '-vf',
          'scale=480:270:force_original_aspect_ratio=increase,crop=480:270',
          '-q:v',
          '5',
          thumbPath,
        ]);
        if (fs.existsSync(thumbPath) && fs.statSync(thumbPath).size > 0) {
          thumbnailUrl = `${publicBase}/thumbnails/${thumbFilename}`;
        }
      } catch (err) {
        console.warn(`[job ${job.id}] Không thể tạo thumbnail:`, err.message);
      }
    }

    // 4. Clean up source MKV file if requested & different from output
    let deletedSource = false;
    if (options.deleteSource && path.resolve(inputPath) !== path.resolve(finalMp4Path)) {
      try {
        fs.unlinkSync(inputPath);
        deletedSource = true;
      } catch (err) {
        console.warn(`[job ${job.id}] Không thể xóa file nguồn:`, err.message);
      }
    }

    const outStat = fs.statSync(finalMp4Path);
    job.status = 'completed';
    job.stage = 'completed';
    job.stageLabel = 'Hoàn tất chuyển đổi sang MP4!';
    job.percent = 100;
    job.etaSeconds = 0;
    job.outputFilename = options.outputFilename;
    job.outputUrl = `${publicBase}/videos/${options.outputFilename}`;
    job.outputSizeMB = Math.round((outStat.size / (1024 * 1024)) * 10) / 10;
    job.duration = info.durationFormatted;
    job.thumbnailUrl = thumbnailUrl;
    job.deletedSource = deletedSource;
    job.finishedAt = new Date().toISOString();
  } catch (err) {
    try {
      if (fs.existsSync(tempMp4Path)) fs.unlinkSync(tempMp4Path);
    } catch {}
    job.status = job.cancelled ? 'cancelled' : 'failed';
    job.stage = job.status;
    job.stageLabel = job.cancelled ? 'Đã hủy chuyển đổi' : 'Chuyển đổi thất bại';
    job.error = err?.message || 'Lỗi không xác định';
    job.finishedAt = new Date().toISOString();
  }
}

function serializeJob(job) {
  return {
    jobId: job.id,
    status: job.status,
    stage: job.stage,
    stageLabel: job.stageLabel,
    percent: job.percent,
    fps: job.fps,
    speed: job.speed,
    etaSeconds: job.etaSeconds,
    videoAction: job.videoAction,
    audioAction: job.audioAction,
    inputFilename: job.inputFilename,
    outputFilename: job.outputFilename,
    outputUrl: job.outputUrl,
    outputSizeMB: job.outputSizeMB,
    duration: job.duration,
    subtitles: job.subtitles,
    thumbnailUrl: job.thumbnailUrl,
    deletedSource: job.deletedSource,
    error: job.error,
    logTail: job.logTail.slice(-8),
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
  };
}

// Cleanup old finished jobs from memory after 6 hours
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (job.finishedAt && new Date(job.finishedAt).getTime() < cutoff) {
      jobs.delete(id);
    }
  }
}, 30 * 60 * 1000).unref();

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname.replace(/\/+$/, '') || '/';

  try {
    // Health check
    if (req.method === 'GET' && pathname === '/media-api/health') {
      let ffmpegVersion = null;
      let ffprobeVersion = null;
      try {
        const ff = await runCommand(FFMPEG_BIN, ['-version']);
        ffmpegVersion = ff.stdout.split('\n')[0] || null;
      } catch {}
      try {
        const fp = await runCommand(FFPROBE_BIN, ['-version']);
        ffprobeVersion = fp.stdout.split('\n')[0] || null;
      } catch {}
      return sendJson(res, 200, {
        ok: Boolean(ffmpegVersion && ffprobeVersion),
        ffmpeg: ffmpegVersion,
        ffprobe: ffprobeVersion,
        mediaRoot: MEDIA_ROOT,
        activeJobs: Array.from(jobs.values()).filter((j) => j.status === 'running').length,
      });
    }

    // Inspect video tracks (audio / video / embedded subtitles)
    if (req.method === 'POST' && pathname === '/media-api/inspect') {
      const body = await readJsonBody(req);
      const filePath = resolveInside(VIDEOS_DIR, body.filename);
      if (!filePath || !fs.existsSync(filePath)) {
        return sendJson(res, 404, { ok: false, error: `Không tìm thấy file video: ${body.filename || ''}` });
      }
      const info = await inspectVideoFile(filePath, path.basename(filePath));
      return sendJson(res, 200, { ok: true, ...info });
    }

    // Start async MKV -> MP4 conversion job
    if (req.method === 'POST' && pathname === '/media-api/convert') {
      const body = await readJsonBody(req);
      const inputPath = resolveInside(VIDEOS_DIR, body.filename);
      if (!inputPath || !fs.existsSync(inputPath)) {
        return sendJson(res, 404, { ok: false, error: `Không tìm thấy file nguồn: ${body.filename || ''}` });
      }

      const inputFilename = path.basename(inputPath);
      const rawBase = path.basename(inputFilename, path.extname(inputFilename));
      let outputFilename = sanitizeFilename(body.outputName || `${rawBase}.mp4`) || `${rawBase}.mp4`;
      if (!outputFilename.toLowerCase().endsWith('.mp4')) {
        outputFilename = `${path.basename(outputFilename, path.extname(outputFilename))}.mp4`;
      }
      // Prevent overwriting source file directly during conversion
      if (outputFilename.toLowerCase() === inputFilename.toLowerCase()) {
        outputFilename = `${rawBase}_web.mp4`;
      }

      const info = await inspectVideoFile(inputPath, inputFilename);
      const jobId = crypto.randomUUID();
      const publicBase = getPublicBase(req);

      const job = {
        id: jobId,
        status: 'running',
        stage: 'preparing',
        stageLabel: 'Đang chuẩn bị chuyển đổi...',
        percent: 0,
        currentSec: 0,
        fps: 0,
        speed: '',
        etaSeconds: null,
        videoAction: '',
        audioAction: '',
        inputFilename,
        outputFilename,
        outputUrl: `${publicBase}/videos/${outputFilename}`,
        outputSizeMB: null,
        duration: info.durationFormatted,
        subtitles: [],
        thumbnailUrl: null,
        deletedSource: false,
        error: null,
        logTail: [],
        cancelled: false,
        process: null,
        createdAt: new Date().toISOString(),
        finishedAt: null,
      };
      jobs.set(jobId, job);

      const options = {
        outputFilename,
        videoMode: ['auto', 'copy', 'transcode'].includes(body.videoMode) ? body.videoMode : 'auto',
        audioStreamIndex:
          typeof body.audioStreamIndex === 'number' ? body.audioStreamIndex : info.audio[0]?.index ?? null,
        audioMode: ['auto', 'copy', 'aac'].includes(body.audioMode) ? body.audioMode : 'auto',
        subtitleStreamIndexes: Array.isArray(body.subtitleStreamIndexes)
          ? body.subtitleStreamIndexes.filter((n) => typeof n === 'number')
          : [],
        deleteSource: Boolean(body.deleteSource),
        extractThumbnail: body.extractThumbnail !== false,
      };

      // Fire asynchronously
      runConversionJob(job, options, info, inputPath, publicBase);

      return sendJson(res, 202, { ok: true, ...serializeJob(job) });
    }

    // Get job status
    const jobMatch = pathname.match(/^\/media-api\/jobs\/([a-zA-Z0-9-]+)$/);
    if (req.method === 'GET' && jobMatch) {
      const job = jobs.get(jobMatch[1]);
      if (!job) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy tiến trình chuyển đổi.' });
      return sendJson(res, 200, { ok: true, ...serializeJob(job) });
    }

    // Cancel job
    const cancelMatch = pathname.match(/^\/media-api\/jobs\/([a-zA-Z0-9-]+)\/cancel$/);
    if (req.method === 'POST' && cancelMatch) {
      const job = jobs.get(cancelMatch[1]);
      if (!job) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy tiến trình chuyển đổi.' });
      job.cancelled = true;
      if (job.process) {
        try {
          job.process.kill('SIGTERM');
        } catch {}
      }
      return sendJson(res, 200, { ok: true, ...serializeJob(job) });
    }

    return sendJson(res, 404, { ok: false, error: `Endpoint không tồn tại: ${req.method} ${pathname}` });
  } catch (err) {
    console.error('[media-api error]', err);
    return sendJson(res, 500, { ok: false, error: err?.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[film-media-processor] Listening on http://${HOST}:${PORT} (mediaRoot=${MEDIA_ROOT})`);
});
