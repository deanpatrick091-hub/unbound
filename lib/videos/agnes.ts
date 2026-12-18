import 'server-only';
import {setTimeout as delay} from 'node:timers/promises';
import {boundedText} from '@/lib/integrations/server';

export const AGNES_VIDEO_MODEL = 'agnes-video-2.5-flash';
const API_ORIGIN = 'https://apihub.agnes-ai.com';
const MAX_VIDEO_BYTES = 24 * 1024 * 1024;

export function agnesVideoConfig() {
  const key = process.env.AGNES_API_KEY?.trim();
  if (!key || /\s/.test(key)) return null;
  const base = process.env.AGNES_API_BASE_URL?.trim() || API_ORIGIN + '/v1';
  try {
    const url = new URL(base);
    if (url.origin !== API_ORIGIN || !['/v1', '/v1/'].includes(url.pathname) || url.username || url.password || url.search || url.hash) return null;
    return {key};
  } catch {
    return null;
  }
}

function providerError(status: number) {
  return Object.assign(new Error('Agnes video request failed.'), {httpResponse: {status}});
}

async function apiRequest(path: string, signal: AbortSignal, body?: unknown) {
  const config = agnesVideoConfig();
  if (!config) throw providerError(503);
  const response = await fetch(API_ORIGIN + path, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + config.key, ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw providerError(response.status);
  }
  return JSON.parse(await boundedText(response, 100000));
}

async function downloadVideo(value: unknown, signal: AbortSignal) {
  if (typeof value !== 'string') throw providerError(502);
  const url = new URL(value);
  // Credentials go only to the API. Completed files must use the provider's output service.
  if (url.protocol !== 'https:' || !['platform-outputs.agnes-ai.space', 'apihub.agnes-ai.com'].includes(url.hostname) || url.port || url.username || url.password || url.hash) throw providerError(502);
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    redirect: 'error', cache: 'no-store',
  });
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_VIDEO_BYTES) {
    await response.body?.cancel();
    throw providerError(502);
  }
  const reader = response.body?.getReader();
  if (!reader) throw providerError(502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value: chunk} = await reader.read();
      if (done) break;
      size += chunk.length;
      if (size > MAX_VIDEO_BYTES) {
        await reader.cancel();
        throw providerError(502);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length < 16 || bytes.subarray(4, 8).toString() !== 'ftyp') throw providerError(502);
  return {bytes, model: AGNES_VIDEO_MODEL};
}

export async function generateAgnesVideo(prompt: string, aspectRatio: '16:9' | '9:16', signal: AbortSignal) {
  signal.throwIfAborted();
  const task = await apiRequest('/v1/videos', signal, {
    model: AGNES_VIDEO_MODEL, prompt, seconds: '5', mode: 'text', size: '720P', aspect_ratio: aspectRatio, n: 1,
  });
  const id = task.video_id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(id)) throw providerError(502);
  const path = '/agnesapi?' + new URLSearchParams({video_id: id, model_name: AGNES_VIDEO_MODEL});
  for (;;) {
    signal.throwIfAborted();
    const result = await apiRequest(path, signal);
    if (result.status === 'completed') return downloadVideo(result.url, signal);
    if (result.status === 'failed') throw providerError(502);
    if (!['queued', 'pending', 'in_progress', 'running'].includes(result.status)) throw providerError(502);
    await delay(2000, undefined, {signal});
  }
}
