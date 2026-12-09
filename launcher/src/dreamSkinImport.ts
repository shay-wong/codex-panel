import { Inflate } from "fflate";
import { analyzeArtImage } from "../../inject/dream-skin/art-analysis.mjs";
import { readImageMetadata } from "../../inject/dream-skin/image-metadata.mjs";
import { decodeAndValidateSafeCss } from "../../inject/dream-skin/safe-css-validator.mjs";

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_POSTER_EDGE = 960;
const VIDEO_FRAME_TIMEOUT_MS = 10_000;
const MAX_CSS_BYTES = 256 * 1024;
const MAX_THEME_BYTES = 1024 * 1024;
const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 32;
const INVALID_ZIP = "皮肤 ZIP 无法读取或已损坏。";
const UTF8 = new TextDecoder("utf-8", { fatal: true });
const BACKGROUND_MEDIA = {
  "background.jpg": "image/jpeg",
  "background.png": "image/png",
  "background.webp": "image/webp",
} as const;
const IMAGE_SIGNATURES = {
  "background.jpg": [0xff, 0xd8, 0xff],
  "background.png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "background.webp": [0x52, 0x49, 0x46, 0x46],
} as const;
const THEME_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;
const COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}(?:[0-9a-f]{2})?|rgb\(\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*\)|rgba\(\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*,\s*[0-9]{1,3}\s*,\s*(?:0|1|1\.0|0?\.[0-9]{1,6})\s*\))$/i;
const TEXT_FIELDS = [
  "brandSubtitle", "tagline", "projectPrefix", "projectLabel",
  "statusText", "quote", "promoTitle", "promoSub",
] as const;
const COLOR_FIELDS = [
  "background", "panel", "panelAlt", "accent", "accentAlt",
  "secondary", "highlight", "text", "muted", "line",
] as const;

type Background = keyof typeof BACKGROUND_MEDIA;
type Files = Map<string, Uint8Array<ArrayBuffer>>;
export type PreparedDreamSkinImport = {
  id: string;
  name: string;
  kind: "image" | "video" | "package";
  url: string;
};
type DreamSkinImport = {
  theme: Record<string, unknown>;
  image?: Blob;
  css: string;
};
type ZipEntry = { name: string; size: number; compressed: Uint8Array; stored: boolean; crc: number };

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc;
});

function readZipEntry(entry: ZipEntry): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(entry.size);
  let written = 0;
  const append = (chunk: Uint8Array) => {
    if (written + chunk.length > bytes.length) throw new Error(INVALID_ZIP);
    bytes.set(chunk, written);
    written += chunk.length;
  };
  if (entry.stored) {
    append(entry.compressed);
  } else {
    // Measure the actual output in bounded chunks even if the ZIP lies about its size.
    const inflate = new Inflate(append);
    for (let offset = 0; offset < entry.compressed.length; offset += 4096) {
      const end = offset + 4096;
      inflate.push(entry.compressed.subarray(offset, end), end >= entry.compressed.length);
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  if (written !== entry.size || ((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw new Error(INVALID_ZIP);
  return bytes;
}

function zipEntries(bytes: Uint8Array): ZipEntry[] {
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new Error("皮肤 ZIP 最大支持 32 MiB。");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  let end = bytes.length - 22;
  const earliestEnd = Math.max(0, end - 65_535);
  while (end >= earliestEnd && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < earliestEnd || u32(end + 4) !== 0) throw new Error(INVALID_ZIP);
  const count = u16(end + 10);
  const directory = u32(end + 16);
  if (!count || count > MAX_ENTRIES || u16(end + 8) !== count || directory + u32(end + 12) !== end) {
    throw new Error(INVALID_ZIP);
  }

  const paths = new Set<string>();
  const entries: ZipEntry[] = [];
  let expanded = 0;
  let offset = directory;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) throw new Error(INVALID_ZIP);
    const flags = u16(offset + 8);
    const method = u16(offset + 10);
    const crc = u32(offset + 16);
    const compressedSize = u32(offset + 20);
    const size = u32(offset + 24);
    const nameLength = u16(offset + 28);
    const next = offset + 46 + nameLength + u16(offset + 30) + u16(offset + 32);
    const unixType = u32(offset + 38) >>> 28;
    const local = u32(offset + 42);
    expanded += size;
    // Support stored and deflated ordinary ZIPs, including streaming data descriptors.
    if (next > end || u16(offset + 34) || flags & ~0x080e || (method !== 0 && method !== 8) ||
      expanded > MAX_EXPANDED_BYTES || local + 30 > directory || u32(local) !== 0x04034b50) {
      throw new Error(INVALID_ZIP);
    }

    const rawName = bytes.subarray(offset + 46, offset + 46 + nameLength);
    const name = UTF8.decode(rawName).replace(/^\.\//, "");
    const isDirectory = name.endsWith("/");
    const path = isDirectory ? name.slice(0, -1) : name;
    if (CONTROL.test(path) || /[\\:]/.test(path) ||
      path.split("/").some(part => !part || part === "." || part === "..") ||
      paths.has(path.toLowerCase()) || (unixType && unixType !== (isDirectory ? 4 : 8))) {
      throw new Error("皮肤 ZIP 包含无效、重复或链接文件。");
    }
    paths.add(path.toLowerCase());

    const dataStart = local + 30 + u16(local + 26) + u16(local + 28);
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > directory || u16(local + 6) !== flags || u16(local + 8) !== method ||
      u16(local + 26) !== nameLength || rawName.some((byte, index) => bytes[local + 30 + index] !== byte) ||
      (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== compressedSize || u32(local + 22) !== size))) {
      throw new Error(INVALID_ZIP);
    }
    entries.push({ name, size, compressed: bytes.subarray(dataStart, dataEnd), stored: method === 0, crc });
    offset = next;
  }
  if (offset !== end) throw new Error(INVALID_ZIP);
  return entries;
}

function fileLimit(name: string, official: boolean): number {
  switch (name) {
    case "manifest.json":
    case "LICENSE.txt": return official ? 65_536 : 0;
    case "manifest.sig": return official ? 4096 : 0;
    case "theme.json": return official ? 65_536 : MAX_THEME_BYTES;
    case "theme.css": return MAX_CSS_BYTES;
    default:
      if (official) return Object.hasOwn(BACKGROUND_MEDIA, name) ? MAX_IMAGE_BYTES : 0;
      return /\.(?:png|jpe?g|webp)$/i.test(name) ? MAX_IMAGE_BYTES : 0;
  }
}

function zipFiles(bytes: Uint8Array): Files {
  const entries = zipEntries(bytes).filter(({ name }) =>
    !name.startsWith("__MACOSX/") && name.split("/").at(-1) !== ".DS_Store");
  const files = entries.filter(({ name }) => !name.endsWith("/"));
  const theme = files.find(({ name }) => name === "theme.json" || /^[^/]+\/theme\.json$/.test(name));
  if (!theme) throw new Error("皮肤 ZIP 缺少 theme.json。");
  const prefix = theme.name.slice(0, -"theme.json".length);
  const official = files.some(({ name }) => name === prefix + "manifest.json");
  for (const { name } of entries) {
    if (name === prefix) continue;
    if (!name.startsWith(prefix) || name.slice(prefix.length).includes("/")) {
      throw new Error("请将皮肤文件放在 ZIP 根目录或同一个顶层文件夹。");
    }
  }
  if (!official && files.length !== 3) {
    throw new Error("简化皮肤 ZIP 需要 theme.json、theme.css 和一张背景图。");
  }
  const result: Files = new Map();
  for (const entry of files) {
    const name = entry.name.slice(prefix.length);
    if (entry.size < 1 || entry.size > fileLimit(name, official)) {
      throw new Error("皮肤 ZIP 包含不支持的文件或文件大小超限。");
    }
    result.set(name, readZipEntry(entry));
  }
  return result;
}

function jsonObject(bytes: Uint8Array | undefined, name: string): Record<string, unknown> {
  if (bytes) {
    const value: unknown = JSON.parse(UTF8.decode(bytes));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  }
  throw new Error(`${name} 无法读取。`);
}

function backgroundName(path: string): Background | undefined {
  if (/\.jpe?g$/i.test(path)) return "background.jpg";
  if (/\.png$/i.test(path)) return "background.png";
  if (/\.webp$/i.test(path)) return "background.webp";
}

function imageTheme(image: Uint8Array, background: Background) {
  if (!image.length || image.length > MAX_IMAGE_BYTES) {
    throw new Error("背景图最大支持 10 MiB。");
  }
  if (!IMAGE_SIGNATURES[background].every((value, index) => image[index] === value)) {
    throw new Error("背景图文件内容与扩展名不一致。");
  }
  const metadata = readImageMetadata(image, background.slice("background".length));
  if (!metadata) throw new Error("背景图格式或尺寸不受支持。");
  return { image: background, artMetadata: metadata };
}

function localId(): string {
  return "local-" + crypto.randomUUID();
}

function normalizeTheme(source: Record<string, unknown>, fallbackName: string): Record<string, unknown> {
  const theme: Record<string, unknown> = { schemaVersion: 1, name: fallbackName };
  const id = source.id;
  theme.id = typeof id === "string" && id.length >= 3 && id.length <= 64 && THEME_ID.test(id) ? id : localId();
  for (const key of ["name", ...TEXT_FIELDS] as const) {
    const text = source[key];
    if (typeof text === "string" && !CONTROL.test(text) && [...text].length <= (key === "name" ? 80 : 120)) {
      if (text.trim()) theme[key] = text.trim();
    }
  }
  if (source.appearance === "light" || source.appearance === "dark" || source.appearance === "auto") {
    theme.appearance = source.appearance;
  }
  if (source.art && typeof source.art === "object") {
    const sourceArt = source.art as Record<string, unknown>;
    const art: Record<string, unknown> = {};
    for (const key of ["focusX", "focusY"] as const) {
      const value = sourceArt[key];
      if (typeof value === "number" && value >= 0 && value <= 1) art[key] = value;
    }
    const { safeArea, taskMode } = sourceArt;
    if (safeArea === "left" || safeArea === "right" || safeArea === "none") art.safeArea = safeArea;
    if (taskMode === "ambient" || taskMode === "full" || taskMode === "off") art.taskMode = taskMode;
    theme.art = art;
  }
  if (source.colors && typeof source.colors === "object") {
    const sourceColors = source.colors as Record<string, unknown>;
    const colors: Record<string, string> = {};
    for (const key of COLOR_FIELDS) {
      const value = sourceColors[key];
      if (typeof value === "string" && value.length <= 64 && COLOR.test(value.trim())) colors[key] = value.trim();
    }
    theme.colors = colors;
  }
  if (typeof source.promoUrl === "string" && source.promoUrl.length <= 512 && !CONTROL.test(source.promoUrl)) {
    try {
      if (new URL(source.promoUrl).protocol === "https:") theme.promoUrl = source.promoUrl;
    } catch {
      // Simplified packages may omit a valid promotion link.
    }
  }
  return theme;
}

function themeName(fileName: string): string {
  const name = fileName.replace(/\.[^.]+$/, "").trim();
  return !name || CONTROL.test(name) ? "Dream Skin" : [...name].slice(0, 80).join("");
}

export async function analyzeDreamSkinArt(source: Blob | string) {
  const image = new Image();
  const isBlob = typeof source !== "string";
  const url = isBlob ? URL.createObjectURL(source) : source;
  image.crossOrigin = "anonymous";
  try {
    image.src = url;
    await image.decode();
    return analyzeArtImage(image);
  } catch {
    return null;
  } finally {
    if (isBlob) URL.revokeObjectURL(url);
  }
}

function mediaType(name: string): string | undefined {
  switch (name) {
    case "theme.json": return "application/json";
    case "theme.css": return "text/css";
    case "LICENSE.txt": return "text/plain";
    default: return BACKGROUND_MEDIA[name as Background];
  }
}

function checkManifestCompatibility(manifest: Record<string, unknown>) {
  if (manifest.packageVersion !== 1 || manifest.skinApiVersion !== 1 ||
      typeof manifest.minClientVersion !== "string" ||
      !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(manifest.minClientVersion) ||
      manifest.minClientVersion.length > 32) {
    throw new Error("皮肤 ZIP 使用了不支持的 Dream Skin 版本。");
  }
  const version = manifest.minClientVersion.split(".").map(Number);
  const supported = [1, 5, 21];
  const different = version.findIndex((part, index) => part !== supported[index]);
  if (different !== -1 && version[different] > supported[different]) {
    throw new Error(`皮肤需要 Dream Skin ${manifest.minClientVersion} 或更新版本。`);
  }
  const platform = /^Mac/i.test(navigator.platform) ? "macos" : /^Win/i.test(navigator.platform) ? "windows" : "";
  if (!Array.isArray(manifest.platforms) || !manifest.platforms.length ||
      manifest.platforms.some(value => value !== "macos" && value !== "windows") ||
      (platform && !manifest.platforms.includes(platform))) {
    throw new Error("这个皮肤版本不支持当前平台。");
  }
}

async function checkManifest(files: Files, theme: Record<string, unknown>, background: Background) {
  const manifest = jsonObject(files.get("manifest.json"), "manifest.json");
  checkManifestCompatibility(manifest);
  if (manifest.themeId !== theme.id || typeof theme.id !== "string" || theme.id.length < 3 ||
      theme.id.length > 64 || !THEME_ID.test(theme.id) || theme.image !== background ||
      typeof theme.name !== "string" || !theme.name.trim() || CONTROL.test(theme.name) ||
      [...theme.name].length > 80 || !Array.isArray(manifest.capabilities) ||
      !manifest.capabilities.includes("safe-css") || !Array.isArray(manifest.files)) {
    throw new Error("manifest.json 与主题内容不一致。");
  }
  const expected = new Set([...files.keys()].filter(name => name !== "manifest.json" && name !== "manifest.sig"));
  for (const entry of manifest.files) {
    const bytes = entry && typeof entry.path === "string" ? files.get(entry.path) : undefined;
    if (!bytes || !expected.delete(entry.path) || entry.mediaType !== mediaType(entry.path) ||
        entry.bytes !== bytes.length || typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      throw new Error("皮肤 ZIP 的文件与 manifest.json 不一致。");
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hex = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
    if (hex !== entry.sha256) throw new Error(`${entry.path} 的 SHA-256 与 manifest.json 不一致。`);
  }
  if (expected.size || [...files.keys()].filter(name => Object.hasOwn(BACKGROUND_MEDIA, name)).length !== 1) {
    throw new Error("皮肤 ZIP 的文件与 manifest.json 不一致。");
  }
}

async function readDreamSkinPackage(bytes: Uint8Array): Promise<DreamSkinImport> {
  const files = zipFiles(bytes);
  const source = jsonObject(files.get("theme.json"), "theme.json");
  if (source.schemaVersion !== 1 || typeof source.image !== "string") {
    throw new Error("theme.json 的版本或背景图字段无效。");
  }
  const background = backgroundName(source.image);
  const image = files.get(source.image);
  const css = files.get("theme.css");
  if (!background || !image || !css) throw new Error("皮肤 ZIP 缺少指定的背景图或 theme.css。");
  if (files.has("manifest.json")) await checkManifest(files, source, background);

  const theme = { ...normalizeTheme(source, themeName(source.image)), ...imageTheme(image, background) };
  return { theme, image: new Blob([image], { type: BACKGROUND_MEDIA[background] }), css: decodeAndValidateSafeCss(css).source };
}

export async function readDreamSkinImport(source: PreparedDreamSkinImport, url: string): Promise<DreamSkinImport> {
  if (source.kind === "package") {
    const response = await fetch(url);
    if (!response.ok) throw new Error("无法读取皮肤 ZIP。");
    return readDreamSkinPackage(new Uint8Array(await response.arrayBuffer()));
  }
  const background = source.kind === "video" ? "background.jpg" : backgroundName(source.name);
  if (!background) throw new Error("请选择 JPG、PNG 或 WebP 背景图。");
  const theme = { schemaVersion: 1, id: localId(), name: themeName(source.name), image: background };
  const image = source.kind === "video" ? await videoPoster(url) : undefined;
  return { theme, image, css: "" };
}

async function videoPoster(url: string): Promise<Blob> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  let timeout = 0;
  let frameCallback: number | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      // WebKit can fire loadeddata before the frame is available to the canvas.
      if (typeof video.requestVideoFrameCallback === "function") {
        frameCallback = video.requestVideoFrameCallback(() => resolve());
      } else {
        video.onloadeddata = () => { video.currentTime = 0; };
        video.onseeked = () => resolve();
      }
      video.onerror = video.onabort = () => reject(new Error("无法解码视频，请选择受支持的 MP4 或 WebM 文件。"));
      timeout = window.setTimeout(() => reject(new Error("读取视频首帧超时。")), VIDEO_FRAME_TIMEOUT_MS);
      video.src = url;
    });
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(1, MAX_POSTER_EDGE / Math.max(videoWidth, videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context || !videoWidth || !videoHeight) throw new Error("无法读取视频首帧。");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!jpeg) throw new Error("无法生成视频预览图。");
    return jpeg;
  } finally {
    window.clearTimeout(timeout);
    if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
    video.onloadeddata = video.onseeked = video.onerror = video.onabort = null;
    video.removeAttribute("src");
    video.load();
  }
}
