import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AlertDialog, Badge, Box, Button, Flex, Heading, IconButton, RadioCards, Tabs, Text, TextField } from "@radix-ui/themes";
import presetSkin from "../../inject/dream-skin/theme.json";
import { LinearIcon } from "../../web/src/components/LinearIcon";
import { analyzeDreamSkinArt, readDreamSkinImport, type PreparedDreamSkinImport } from "./dreamSkinImport";

type Site = "gallery" | "studio";
const IMPORT_CHUNK_BYTES = 128 * 1024;
const MAX_BLUR_RADIUS = 24;

type DreamSkinFileDrag = {
  phase: "enter" | "over" | "drop" | "leave";
  x?: number;
  y?: number;
  count?: number;
  id?: string;
};

const colorFields = [
  ["accent", "强调色"],
  ["background", "背景底色"],
  ["panel", "面板底色"],
  ["panelAlt", "次级面板"],
  ["text", "主文字"],
  ["muted", "次级文字"],
  ["line", "边框"],
  ["accentAlt", "次强调色"],
  ["secondary", "辅助色"],
  ["highlight", "高亮色"],
] as const;
type ColorField = typeof colorFields[number][0];

function presetSwatch(field: ColorField): string | undefined {
  const color = presetSkin.colors[field];
  if (/^#[\da-f]{6}$/i.test(color)) return color;
  // The native picker edits RGB, including for the preset's translucent border.
  const match = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*[\d.]+\s*\)$/i.exec(color);
  if (!match) return undefined;
  const channels = match.slice(1, 4).map(Number);
  if (channels.some(channel => channel > 255)) return undefined;
  return `#${channels.map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
}

export type DreamSkinPalette = {
  id: string;
  colors: Partial<Record<ColorField, string>>;
  overrides: Partial<Record<ColorField, string>>;
};
type AdditionalColorField = Exclude<ColorField, "accent">;
type RangeField = "background-opacity" | "overlay-opacity" | "composer-opacity" | "message-opacity"
  | "overlay-blur" | "composer-blur" | "message-blur";
type PreferenceField = ColorField | RangeField;
type PreferenceChange = { id: string } & (
  | { action: "color"; colorKey: AdditionalColorField; color: string | null }
  | { action: "accent"; accent: string | null }
  | { action: RangeField; value: number | null }
);
type Theme = {
  id: string;
  name: string;
  homeTitle?: string | null;
  builtin: boolean;
  backgroundOpacity?: number | null;
  defaultBackgroundOpacity: number;
  overlayOpacity?: number | null;
  overlayBlur?: number | null;
  composerOpacity?: number | null;
  composerBlur?: number | null;
  composerDefault?: { backgroundOpacity: number | null };
  messageOpacity?: number | null;
  messageBlur?: number | null;
  accent: string | null;
  colorOverrides?: Partial<Record<AdditionalColorField, string>>;
};
type Library = { themes: Theme[]; selectedId: string | null; enabled: boolean; importedId?: string };
type CommunityTheme = {
  id: string;
  themeId: string;
  name: string;
  version: string;
  authorDisplayName: string;
  license: string;
  packageSha256: string;
  packageBytes: number;
  applyCompatible: boolean;
};

let siteCommands = Promise.resolve();
// Leaving the tab unmounts it. Later reads and writes must wait for its saves.
let libraryCommands: Promise<unknown> = Promise.resolve();

function queueSiteCommand(run: () => Promise<void>) {
  const operation = siteCommands.then(run);
  siteCommands = operation.catch(() => {});
  return operation;
}

function queueLibraryCommand<T>(run: () => Promise<T>) {
  const command = libraryCommands.then(run);
  libraryCommands = command.catch(() => {});
  return command;
}

function DreamSkinSite({ page }: { page: Site }) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const region = placeholder.current!;
    let stopped = false;
    let animationFrame = 0;
    let previousBounds = "";

    function measure() {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(() => {
        void queueSiteCommand(async () => {
          if (stopped) return;
          const rect = region.getBoundingClientRect();
          const x = Math.ceil(rect.left);
          const y = Math.ceil(rect.top);
          const width = Math.floor(rect.right) - x;
          const height = Math.floor(rect.bottom) - y;
          if (width <= 0 || height <= 0) {
            await window.__TAURI__.core.invoke("hide_dream_skin_site");
            previousBounds = "";
            return;
          }
          const bounds = { x, y, width, height };
          const key = JSON.stringify(bounds);
          if (key === previousBounds) return;
          await window.__TAURI__.core.invoke("show_dream_skin_site", { page, bounds });
          previousBounds = key;
          if (!stopped) setResult("");
        }).catch(cause => { if (!stopped) setResult(String(cause)); });
      });
    }

    const observer = new ResizeObserver(measure);
    observer.observe(region);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      stopped = true;
      observer.disconnect();
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(animationFrame);
      // Wait for any in-flight resize so it cannot reopen the previous page after hiding.
      void queueSiteCommand(() => window.__TAURI__.core.invoke("hide_dream_skin_site"))
        .catch(cause => console.error("Dream Skin site:", cause));
    };
  }, [page, retry]);

  return <div className="dream-skin-site" ref={placeholder} aria-label={page === "gallery" ? "Dream Skin Gallery" : "Dream Skin Studio"}>
    {result === null && <Text size="2" color="gray" role="status">正在打开…</Text>}
    {result && <Flex align="center" gap="3" wrap="wrap">
      <Text size="2" color="red" role="alert">{result}</Text>
      <Button size="1" variant="soft" onClick={() => { setResult(null); setRetry(value => value + 1); }}>重试</Button>
    </Flex>}
  </div>;
}

function SkinRange({ id, label, value, defaultValue, useSkinDefault, maxValue = 100, busy, canReset = value !== null, onChange }: {
  id: string;
  label: string;
  value: number | null;
  defaultValue: number;
  useSkinDefault?: boolean;
  maxValue?: number;
  busy: boolean;
  canReset?: boolean;
  onChange: (value: number | null) => void;
}) {
  const percent = Math.round((value ?? defaultValue) * 100 / maxValue);
  const showingSkinDefault = useSkinDefault && value === null;
  const valueLabel = showingSkinDefault ? "皮肤默认" : `${percent}%`;
  const setPercent = (next: number) => onChange(next * maxValue / 100);

  return <Box>
    <Flex align="center" justify="between" gap="2" wrap="wrap">
      <Text as="label" htmlFor={id} size="2">{label}</Text>
      <Text size="2" color="gray">{valueLabel}</Text>
    </Flex>
    <input id={id} className="dream-skin-range" type="range"
      min={0} max={100} value={percent} aria-valuetext={valueLabel} disabled={busy}
      onChange={event => setPercent(event.currentTarget.valueAsNumber)}
      onPointerUp={showingSkinDefault ? event => setPercent(event.currentTarget.valueAsNumber) : undefined}
      onKeyDown={showingSkinDefault && percent === 0 ? event => {
        if (event.key === "Home") onChange(0);
      } : undefined} />
    <Button size="1" variant="ghost" aria-label={`恢复${label}默认值`} disabled={busy || !canReset}
      onClick={() => onChange(null)}>恢复默认</Button>
  </Box>;
}

function HomeTitle({ name, saved, busy, onSave }: {
  name: string;
  saved: string | null;
  busy: boolean;
  onSave: (title: string | null) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved ?? "";
  const title = value.trim() || null;

  async function save(next: string | null) {
    if (await onSave(next)) setDraft(null);
  }

  return <form onSubmit={event => {
    event.preventDefault();
    if (!busy && title !== saved) void save(title);
  }}>
    <Text as="label" htmlFor="dreamSkinHomeTitle" size="2">首页标题</Text>
    <Flex gap="2" mt="1" align="center" wrap="wrap">
      <TextField.Root id="dreamSkinHomeTitle" size="2" value={value} placeholder={name}
        style={{ width: "min(100%, 240px)" }} disabled={busy} onChange={event => setDraft(event.target.value)} />
      <Button type="submit" size="2" variant="soft" disabled={busy || title === saved}>保存</Button>
      <Button type="button" size="2" variant="ghost" aria-label="恢复首页标题默认值" disabled={busy || saved === null}
        onClick={() => void save(null)}>恢复默认</Button>
    </Flex>
  </form>;
}

function SkinThumbnail({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return <span className="dream-skin-thumbnail" aria-hidden="true">
    {failed ? <Text size="1" color="gray">暂无预览</Text>
      : <img src={window.__TAURI__.core.convertFileSrc(id, "dreamskin-preview")} alt="" loading="lazy"
          decoding="async" onError={() => setFailed(true)} />}
  </span>;
}

async function saveImport(source: PreparedDreamSkinImport, expectedThemeId?: string) {
  const core = window.__TAURI__.core;
  const { id, url } = source;
  try {
    const { theme, image, css } = await readDreamSkinImport(source, url);
    if (expectedThemeId !== undefined && theme.id !== expectedThemeId) {
      throw new Error("下载的皮肤与所选主题不一致。");
    }
    const artAnalysis = await analyzeDreamSkinArt(image ?? url);
    if (image) {
      for (let offset = 0; offset < image.size; offset += IMPORT_CHUNK_BYTES) {
        const bytes = new Uint8Array(await image.slice(offset, offset + IMPORT_CHUNK_BYTES).arrayBuffer());
        await core.invoke("dream_skin_import_art_chunk", { id, offset, bytes });
      }
    }
    return await core.invoke<Library>("dream_skin_commit_import", { id, theme: { ...theme, artAnalysis }, css });
  } catch (cause) {
    await core.invoke("dream_skin_cancel_import", { id }).catch(() => {});
    throw cause;
  }
}

export function DreamSkin({ connected, palette, communityLink, onDismissCommunityLink }: {
  connected: boolean;
  palette?: DreamSkinPalette | null;
  communityLink: string | null;
  onDismissCommunityLink: (versionId: string) => void;
}) {
  const [tab, setTab] = useState("local");
  const [library, setLibrary] = useState<Library | null>(null);
  const [preferenceDrafts, setPreferenceDrafts] = useState(() => new Map<PreferenceField, PreferenceChange>());
  const [themeId, setThemeId] = useState<string | null>(null);
  const [operation, setOperation] = useState("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [deleteTheme, setDeleteTheme] = useState<Theme | null>(null);
  const [community, setCommunity] = useState<{ versionId: string; theme?: CommunityTheme; error?: string } | null>(null);
  const dropZone = useRef<HTMLParagraphElement>(null);
  const themeCards = useRef<HTMLDivElement>(null);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const localTab = useRef<HTMLButtonElement>(null);
  const pendingPreferences = useRef(new Map<PreferenceField, PreferenceChange>());
  const savingPreferences = useRef(false);

  const selected = library?.themes.find(theme => theme.id === library.selectedId);
  const theme = library?.themes.find(theme => theme.id === themeId) ?? selected;
  const enabled = library?.enabled ?? false;
  const active = Boolean(enabled && theme?.id === selected?.id);
  const appliedPalette = active && connected && palette?.id === theme?.id ? palette : null;
  const busy = Boolean(operation) || preferenceDrafts.size > 0;
  const savedBackgroundOpacity = theme?.backgroundOpacity ?? null;
  function rangeValue(field: RangeField, saved: number | null | undefined) {
    const draft = preferenceDrafts.get(field);
    return draft?.action === field && draft.id === theme?.id ? draft.value : saved ?? null;
  }
  const composerOpacityDraft = preferenceDrafts.get("composer-opacity");
  const hasComposerDraft = composerOpacityDraft?.action === "composer-opacity" && composerOpacityDraft.id === theme?.id;
  const composerOpacity = hasComposerDraft ? composerOpacityDraft.value : theme?.composerOpacity ?? null;
  const resettingComposer = hasComposerDraft && composerOpacity === null;
  const defaultComposerOpacity = !resettingComposer && theme?.composerDefault
    ? theme.composerDefault.backgroundOpacity : savedBackgroundOpacity;

  const onFileDrag = useEffectEvent(({ phase, x, y, count, id }: DreamSkinFileDrag) => {
    const overTarget = phase !== "leave" && tab === "local" && library && !busy &&
      x !== undefined && y !== undefined && dropZone.current?.contains(document.elementFromPoint(x, y));
    setDragging(Boolean(overTarget) && phase !== "drop");
    if (phase !== "drop" || !overTarget) return;
    if (count !== undefined && count > 1) {
      setError("请一次拖入一个文件。");
      return;
    }
    if (id) void importLocal(id);
  });

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    window.__TAURI__.event.listen<DreamSkinFileDrag>("dream-skin-file-drag", ({ payload }) => {
      if (!cancelled) onFileDrag(payload);
    }).then(stop => { if (cancelled) stop(); else unlisten = stop; })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueLibraryCommand(() => window.__TAURI__.core.invoke<Library>("dream_skin_state"))
      .then(state => { if (!cancelled) setLibrary(state); })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    return () => { cancelled = true; };
  }, [reload]);

  useEffect(() => {
    if (!communityLink) return;
    let cancelled = false;
    setTab("local");
    window.__TAURI__.core.invoke<CommunityTheme>("dream_skin_community_metadata", { versionId: communityLink })
      .then(theme => { if (!cancelled) setCommunity({ versionId: communityLink, theme }); })
      .catch(cause => { if (!cancelled) setCommunity({ versionId: communityLink, error: String(cause) }); });
    return () => { cancelled = true; };
  }, [communityLink]);

  function action(args: Record<string, unknown>) {
    return window.__TAURI__.core.invoke<Library>("dream_skin_action", args);
  }

  async function run(label: string, execute: () => Promise<Library | null>) {
    setOperation(label);
    setError("");
    try {
      const next = await queueLibraryCommand(execute);
      if (next) setLibrary(next);
      return next;
    } catch (cause) {
      setError(String(cause));
    } finally {
      setOperation("");
    }
  }

  async function importLocal(dropId: string | null) {
    if (busy || !library) return;
    const next = await run("正在导入皮肤…", async () => {
      const source = await window.__TAURI__.core.invoke<PreparedDreamSkinImport | null>("dream_skin_prepare_import", { dropId });
      return source ? saveImport(source) : null;
    });
    if (next?.importedId) setThemeId(next.importedId);
  }

  function changePreference(change: PreferenceChange) {
    const field = change.action === "color" ? change.colorKey : change.action;
    setPreferenceDrafts(current => new Map(current).set(field, change));
    const pending = pendingPreferences.current;
    pending.set(field, change);
    if (savingPreferences.current) return;

    savingPreferences.current = true;
    void queueLibraryCommand(async () => {
      // Coalesce repeated edits to the same field while the previous write is in flight.
      for (const [key, queued] of pending) {
        pending.delete(key);
        try {
          const [next] = await Promise.all([
            action(queued),
            new Promise(resolve => window.setTimeout(resolve, 80)),
          ]);
          setLibrary(next);
          setError("");
        } catch (cause) {
          setError(String(cause));
        }
        setPreferenceDrafts(current => {
          if (current.get(key) !== queued) return current;
          const remaining = new Map(current);
          remaining.delete(key);
          return remaining;
        });
      }
      savingPreferences.current = false;
    });
  }

  const link = community?.versionId === communityLink ? community : null;
  const communityTheme = link?.theme;

  async function installCommunity() {
    if (!communityLink || !communityTheme?.applyCompatible) return;
    const versionId = communityLink;
    const next = await run("正在下载并应用皮肤…", async () => {
      const source = await window.__TAURI__.core.invoke<PreparedDreamSkinImport>("dream_skin_community_package", {
        versionId, sha256: communityTheme.packageSha256, bytes: communityTheme.packageBytes,
      });
      const state = await saveImport(source, communityTheme.themeId);
      setLibrary(state);
      if (!state.importedId) throw new Error("未找到已导入的皮肤。");
      setThemeId(state.importedId);
      return action({ action: "apply", id: state.importedId });
    });
    if (next) onDismissCommunityLink(versionId);
  }

  return <Tabs.Root asChild value={tab} onValueChange={value => { setDragging(false); setTab(value); }} activationMode="manual">
    <section aria-label="Dream Skin" className="dream-skin">
      <Tabs.List className="preference-navigation" aria-label="皮肤来源">
        <Tabs.Trigger value="local" ref={localTab}>本地皮肤</Tabs.Trigger>
        <Tabs.Trigger value="gallery">Gallery</Tabs.Trigger>
        <Tabs.Trigger value="studio">Studio</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="gallery" className="dream-skin-remote">
        {tab === "gallery" && <DreamSkinSite page="gallery" />}
      </Tabs.Content>
      <Tabs.Content value="studio" className="dream-skin-remote">
        {tab === "studio" && <DreamSkinSite page="studio" />}
      </Tabs.Content>
      <Tabs.Content value="local">
        <Flex justify="between" align="start" gap="3" wrap="wrap" mb="3">
          <Box>
            <Heading as="h3" size="3">本地主题库</Heading>
            {library && <Text as="p" size="1" color="gray" mt="1">
              {selected ? (enabled ? (connected ? "已启用" : "等待连接") + " · " + selected.name : "皮肤未启用") : "暂无皮肤"}
            </Text>}
          </Box>
          <Button ref={importButton} size="2" variant="soft" disabled={busy || !library} onClick={() => void importLocal(null)}>导入文件</Button>
        </Flex>
        <Text as="p" size="2" color="gray" align="center" mb="3" className="dream-skin-dropzone" ref={dropZone}
          data-dragging={dragging && !busy ? true : undefined}>
          将图片、视频或主题 ZIP 拖到这里
        </Text>
        {operation && <Text as="p" size="2" color="gray" role="status" mb="3">{operation}</Text>}
        {error && <Text as="p" size="2" color="red" role="alert" mb="3">{error}</Text>}
        {!library && (error
          ? <Button size="2" variant="soft" onClick={() => { setError(""); setReload(value => value + 1); }}>重试</Button>
          : <Text as="p" size="2" color="gray" role="status">正在读取皮肤…</Text>)}
        {theme && library && <Flex direction="column" gap="3">
          <Flex align="center" justify="between" gap="2" wrap="wrap">
            <Flex align="center" gap="2" wrap="wrap">
              <Text size="2" weight="medium">{theme.name}</Text>
              {theme.builtin && <Badge variant="soft">内置</Badge>}
            </Flex>
            <Flex align="center" gap="2" wrap="wrap">
              {!active && <Button size="2" disabled={busy} onClick={() => void run("正在启用皮肤…", () => action({ action: "apply", id: theme.id }))}>应用</Button>}
              {enabled && <Button size="2" variant="soft" disabled={busy} onClick={() => void run("正在暂停皮肤…", () => action({ action: "pause" }))}>暂停皮肤</Button>}
            </Flex>
          </Flex>
          <RadioCards.Root ref={themeCards} className="dream-skin-library" aria-label="选择皮肤" size="1" variant="surface" color="blue"
            gap="3" value={theme.id} onValueChange={setThemeId} disabled={busy}>
            {[...library.themes].reverse().map(item => {
              const applied = enabled && item.id === library.selectedId;
              const label = applied ? item.name + (connected ? "，已应用" : "，等待连接") : item.name;
              return <div key={item.id} className="dream-skin-card-slot">
                <RadioCards.Item className="dream-skin-card" value={item.id} aria-label={label}>
                  <SkinThumbnail id={item.id} />
                  <Text size="1" truncate className="dream-skin-card-name" title={item.name}>{item.name}</Text>
                  {applied && <Badge className="dream-skin-card-applied" color="green" variant="solid" radius="full" aria-hidden="true">
                    <LinearIcon name="check" />
                  </Badge>}
                </RadioCards.Item>
                <IconButton type="button" size="1" color="red" radius="full" className="dream-skin-card-delete"
                  aria-label={`删除皮肤 ${item.name}`} aria-haspopup="dialog" disabled={busy} onClick={event => {
                    deleteTrigger.current = event.currentTarget;
                    setDeleteTheme(item);
                  }}>
                  <LinearIcon name="close" />
                </IconButton>
              </div>;
            })}
          </RadioCards.Root>
          <HomeTitle key={theme.id} name={theme.name} saved={theme.homeTitle ?? null} busy={busy}
            onSave={async homeTitle => Boolean(await run("正在保存首页标题…", () => action({
              action: "home-title", id: theme.id, homeTitle,
            })))} />
          <SkinRange
            id="dreamSkinBackgroundOpacity"
            label="背景底色不透明度"
            value={rangeValue("background-opacity", savedBackgroundOpacity)}
            defaultValue={theme.defaultBackgroundOpacity}
            busy={Boolean(operation)}
            onChange={value => changePreference({ action: "background-opacity", id: theme.id, value })}
          />
          <div className="dream-skin-ranges">
            <SkinRange
              id="dreamSkinOverlayOpacity"
              label="浮层不透明度"
              value={rangeValue("overlay-opacity", theme.overlayOpacity)}
              defaultValue={85}
              busy={Boolean(operation)}
              onChange={value => changePreference({ action: "overlay-opacity", id: theme.id, value })}
            />
            <SkinRange
              id="dreamSkinOverlayBlur"
              label="浮层模糊"
              value={rangeValue("overlay-blur", theme.overlayBlur)}
              defaultValue={20}
              useSkinDefault={!theme.builtin}
              maxValue={MAX_BLUR_RADIUS}
              busy={Boolean(operation)}
              onChange={value => changePreference({ action: "overlay-blur", id: theme.id, value })}
            />
            <SkinRange
              id="dreamSkinComposerOpacity"
              label="输入框不透明度"
              value={composerOpacity}
              defaultValue={defaultComposerOpacity ?? theme.defaultBackgroundOpacity}
              busy={Boolean(operation)}
              canReset={composerOpacity !== null || defaultComposerOpacity !== savedBackgroundOpacity}
              onChange={value => changePreference({ action: "composer-opacity", id: theme.id, value })}
            />
            <SkinRange
              id="dreamSkinComposerBlur"
              label="输入框模糊"
              value={rangeValue("composer-blur", theme.composerBlur)}
              defaultValue={0}
              useSkinDefault={!theme.builtin}
              maxValue={MAX_BLUR_RADIUS}
              busy={Boolean(operation)}
              onChange={value => changePreference({ action: "composer-blur", id: theme.id, value })}
            />
            <SkinRange
              id="dreamSkinMessageOpacity"
              label="消息背景不透明度"
              value={rangeValue("message-opacity", theme.messageOpacity)}
              defaultValue={46}
              useSkinDefault={!theme.builtin}
              busy={Boolean(operation)}
              onChange={value => changePreference({ action: "message-opacity", id: theme.id, value })}
            />
            <SkinRange
              id="dreamSkinMessageBlur"
              label="消息模糊"
              value={rangeValue("message-blur", theme.messageBlur)}
              defaultValue={20}
              useSkinDefault={!theme.builtin}
              maxValue={MAX_BLUR_RADIUS}
              busy={Boolean(operation)}
              onChange={value => changePreference({ action: "message-blur", id: theme.id, value })}
            />
          </div>
          <Box>
            <div className="dream-skin-colors">
              {colorFields.map(([colorKey, label]) => {
                const draft = preferenceDrafts.get(colorKey);
                const saved = colorKey === "accent" ? theme.accent : theme.colorOverrides?.[colorKey];
                const customColor = draft?.id === theme.id && (draft.action === "accent" || draft.action === "color")
                  ? (draft.action === "accent" ? draft.accent : draft.color)
                  : saved;
                // A reset can finish before Launcher receives the next renderer status.
                const reportedColor = appliedPalette?.overrides?.[colorKey] ? undefined : appliedPalette?.colors?.[colorKey];
                const defaultColor = typeof reportedColor === "string" && /^#[\da-f]{6}$/i.test(reportedColor)
                  ? reportedColor : theme.builtin ? presetSwatch(colorKey) : undefined;
                const color = customColor ?? defaultColor;
                const inputId = colorKey === "accent" ? "dreamSkinAccent" : `dreamSkinColor-${colorKey}`;
                const colorChange = (value: string | null): PreferenceChange => colorKey === "accent"
                  ? { action: "accent", id: theme.id, accent: value }
                  : { action: "color", id: theme.id, colorKey, color: value };
                return <div className="dream-skin-color-field" key={colorKey}>
                  <Text as="label" htmlFor={inputId} size="2">{label}</Text>
                  <input id={inputId} type="color" className="dream-skin-accent" value={color ?? "#808080"} disabled={Boolean(operation)}
                    data-color-unavailable={color ? undefined : true}
                    aria-label={colorKey === "accent" ? "自定义强调色" : undefined}
                    aria-describedby={customColor ? undefined : `${inputId}-default`}
                    onChange={event => changePreference(colorChange(event.currentTarget.value))} />
                  {customColor
                    ? <Button size="1" variant="ghost" disabled={busy} aria-label={`恢复${label}默认色`}
                      onClick={() => void run("正在恢复默认色…", () => action(colorChange(null)))}>恢复默认</Button>
                    : <Text id={`${inputId}-default`} size="1" color="gray">{defaultColor ? "默认" : "未读取"}</Text>}
                </div>;
              })}
            </div>
            <Button size="1" variant="soft" mt="2" disabled={busy || !(theme.accent || Object.keys(theme.colorOverrides ?? {}).length)}
              onClick={() => void run("正在恢复默认配色…", () => action({ action: "reset-colors", id: theme.id }))}>恢复默认配色</Button>
          </Box>
        </Flex>}
        <AlertDialog.Root open={deleteTheme !== null} onOpenChange={open => { if (!open && !busy) setDeleteTheme(null); }}>
          <AlertDialog.Content maxWidth="400px" onCloseAutoFocus={event => {
            event.preventDefault();
            const trigger = deleteTrigger.current;
            deleteTrigger.current = null;
            const next = trigger?.isConnected && !trigger.disabled ? trigger
              : themeCards.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? importButton.current;
            next?.focus();
          }}>
            <AlertDialog.Title>删除皮肤</AlertDialog.Title>
            <AlertDialog.Description size="2">
              从本地主题库删除「{deleteTheme?.name}」？
              {enabled && deleteTheme?.id === selected?.id && "删除后，Codex 会恢复原有外观。"}
            </AlertDialog.Description>
            <Flex gap="2" justify="end" mt="4">
              <AlertDialog.Cancel><Button variant="soft" disabled={busy}>取消</Button></AlertDialog.Cancel>
              <Button color="red" disabled={busy} onClick={async () => {
                if (!deleteTheme) return;
                const id = deleteTheme.id;
                if (await run("正在删除皮肤…", () => action({ action: "remove", id }))) {
                  setThemeId(current => current === id ? null : current);
                  setDeleteTheme(null);
                }
              }}>{busy ? "正在删除…" : "删除"}</Button>
            </Flex>
            {error && <Text as="p" size="2" color="red" role="alert" mt="3">{error}</Text>}
          </AlertDialog.Content>
        </AlertDialog.Root>
      </Tabs.Content>

      <AlertDialog.Root open={Boolean(communityLink) && tab === "local"} onOpenChange={open => {
        if (!open && !busy && communityLink) onDismissCommunityLink(communityLink);
      }}>
        <AlertDialog.Content maxWidth="440px" onCloseAutoFocus={event => {
          event.preventDefault();
          localTab.current?.focus();
        }}>
          <AlertDialog.Title>应用社区皮肤</AlertDialog.Title>
          <AlertDialog.Description size="2">{communityTheme
            ? "确认后下载此主题，保存到本地主题库并应用到 Codex。"
            : link?.error ? "无法读取该主题。" : "正在读取主题信息…"}</AlertDialog.Description>
          {communityTheme && <Box my="3">
            <Text as="p" size="2" weight="bold">{communityTheme.name} · {communityTheme.version}</Text>
            <Text as="p" size="2" color="gray">{communityTheme.authorDisplayName} · {communityTheme.license}</Text>
            {!communityTheme.applyCompatible && <Text as="p" size="2" color="red">此版本无法在 Panel 中应用。</Text>}
          </Box>}
          {(link?.error || error) && <Text as="p" size="2" color="red" role="alert" mt="3">{link?.error || error}</Text>}
          <Flex gap="2" justify="end" mt="4" wrap="wrap">
            <AlertDialog.Cancel><Button variant="soft" disabled={busy}>取消</Button></AlertDialog.Cancel>
            <Button disabled={busy || !communityTheme?.applyCompatible} onClick={() => void installCommunity()}>
              {busy ? "正在应用…" : "下载并应用"}
            </Button>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </section>
  </Tabs.Root>;
}
