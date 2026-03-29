/**
 * Supabase Storage para mídia de mensagens (áudios).
 * Upload e URL assinada para reprodução no chat sem depender de stream direto do backend.
 */

import { supabaseAdmin } from "./supabase-admin.js";

const BUCKET = "message-media";
const SIGNED_URL_EXPIRES_SEC = 3600; // 1 hora

function safePathSegment(str: string): string {
  return str.replace(/[@:]/g, "-").replace(/\//g, "-").replace(/\\/g, "-");
}

function extFromMimetype(mimetype: string): string {
  const mt = (mimetype || "").toLowerCase();
  if (mt.includes("ogg") || mt === "audio/ogg") return "ogg";
  if (mt.includes("mp3") || mt === "audio/mpeg") return "mp3";
  if (mt.includes("mpeg")) return "mpeg";
  if (mt.includes("webm")) return "webm";
  if (mt.includes("aac")) return "aac";
  if (mt.includes("jpeg") || mt.includes("jpg")) return "jpg";
  if (mt.includes("png")) return "png";
  if (mt.includes("gif")) return "gif";
  if (mt.includes("webp")) return "webp";
  if (mt.includes("mp4") || mt.includes("video/mp4")) return "mp4";
  if (mt.includes("3gpp")) return "3gp";
  if (mt.includes("pdf")) return "pdf";
  if (mt.includes("octet-stream") || mt.includes("document")) return "bin";
  return "bin";
}

/**
 * Garante que o bucket existe (chamado na primeira utilização).
 */
export async function ensureMessageMediaBucket(): Promise<boolean> {
  if (!supabaseAdmin) return false;
  try {
    const { error } = await supabaseAdmin.storage.createBucket(BUCKET, {
      public: false,
      fileSizeLimit: 16 * 1024 * 1024, // 16MB
    });
    if (error && error.message?.toLowerCase().includes("already exists")) return true;
    if (error) {
      if (process.env.LOG_LEVEL === "debug") console.debug("ensureMessageMediaBucket:", error.message);
      return false;
    }
    return true;
  } catch (e) {
    if (process.env.LOG_LEVEL === "debug") console.debug("ensureMessageMediaBucket:", (e as Error).message);
    return false;
  }
}

/**
 * Monta o path no bucket: instanceId/safeJid/messageId.ext
 */
export function getMediaStoragePath(
  instanceId: string,
  contactJid: string,
  messageId: string,
  mimetype: string
): string {
  const safeInstance = safePathSegment(instanceId);
  const safeJid = safePathSegment(contactJid);
  const ext = extFromMimetype(mimetype);
  return `${safeInstance}/${safeJid}/${messageId}.${ext}`;
}

/**
 * Faz upload do buffer para o bucket e retorna o path.
 */
export async function uploadMessageMedia(
  instanceId: string,
  contactJid: string,
  messageId: string,
  buffer: Buffer,
  mimetype: string
): Promise<string | null> {
  if (!supabaseAdmin) return null;
  await ensureMessageMediaBucket();
  const path = getMediaStoragePath(instanceId, contactJid, messageId, mimetype);
  const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, buffer, {
    contentType: mimetype,
    upsert: true,
  });
  if (error) {
    if (process.env.LOG_LEVEL === "debug") console.debug("uploadMessageMedia:", error.message);
    return null;
  }
  return path;
}

/**
 * Gera URL assinada para o path (expira em 1h).
 */
export async function getSignedUrlForPath(path: string): Promise<string | null> {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_EXPIRES_SEC);
  if (error || !data?.signedUrl) {
    if (process.env.LOG_LEVEL === "debug") console.debug("getSignedUrlForPath:", error?.message);
    return null;
  }
  return data.signedUrl;
}

/**
 * Se o arquivo já existir no bucket, retorna URL assinada; senão faz upload e retorna URL.
 */
export async function uploadAndGetSignedUrl(
  instanceId: string,
  contactJid: string,
  messageId: string,
  buffer: Buffer,
  mimetype: string
): Promise<string | null> {
  const path = getMediaStoragePath(instanceId, contactJid, messageId, mimetype);
  const existingUrl = await getSignedUrlForPath(path);
  if (existingUrl) return existingUrl;

  const uploaded = await uploadMessageMedia(instanceId, contactJid, messageId, buffer, mimetype);
  if (!uploaded) return null;
  return getSignedUrlForPath(uploaded);
}
