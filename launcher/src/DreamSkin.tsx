import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { AlertDialog, Badge, Box, Button, Flex, Heading, Select, Tabs, Text, TextField } from "@radix-ui/themes";
import { readDreamSkinImport, readDreamSkinPackage } from "./dreamSkinImport";

type Site = "gallery" | "studio";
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
export type DreamSkinPalette = {
  id: string;
  colors: Partial<Record<ColorField, string>>;
  overrides: Partial<Record<ColorField, string>>;
};
type AdditionalColorField = Exclude<ColorField, "accent">;
type OpacityField = "background-opacity" | "overlay-opacity" | "composer-opacity";
type PreferenceField = ColorField | OpacityField;
type PreferenceChange = { id: string } & (
  | { action: "color"; colorKey: AdditionalColorField; color: string | null }
  | { action: "accent"; accent: string | null }
  | { action: OpacityField; value: number | null }
);
type Theme = {
  id: string;
  name: string;
  homeTitle?: string | null;
  builtin: boolean;
  backgroundOpacity?: number | null;
  defaultBackgroundOpacity: number;
  overlayOpacity?: number | null;
  composerOpacity?: number | null;
  accent: string | null;
  colorOverrides?: Partial<Record<AdditionalColorField, string>>;
};
type Library = { themes: Theme[]; selectedId: string; enabled: boolean; importedId?: string };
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

function Opacity({ id, label, opacity, defaultOpacity, busy, onChange }: {
  id: string;
  label: string;
  opacity: number | null;
  defaultOpacity: number;
  busy: boolean;
  onChange: (value: number | null) => void;
}) {
  const value = opacity ?? defaultOpacity;

  return <Box>
    <Flex align="center" justify="between" gap="2" wrap="wrap">
      <Text as="label" htmlFor={id} size="2">{label}</Text>
      <Text size="2" color="gray">{value}%</Text>
    </Flex>
    <input id={id} className="dream-skin-opacity" type="range"
      min={0} max={100} value={value} aria-valuetext={value + "%"} disabled={busy}
      onChange={event => onChange(event.currentTarget.valueAsNumber)} />
    <Button size="1" variant="ghost" aria-label={`恢复${label}默认值`} disabled={busy || opacity === null}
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
  const [preview, setPreview] = useState<{ id: string; url?: string; error?: string } | null>(null);
  const [operation, setOperation] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [deleteTheme, setDeleteTheme] = useState<Theme | null>(null);
  const [community, setCommunity] = useState<{ versionId: string; theme?: CommunityTheme; error?: string } | null>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const packagePicker = useRef<HTMLInputElement>(null);
  const localTab = useRef<HTMLButtonElement>(null);
  const pendingPreferences = useRef(new Map<PreferenceField, PreferenceChange>());
  const savingPreferences = useRef(false);

  const selected = library?.themes.find(theme => theme.id === library.selectedId);
  const theme = library?.themes.find(theme => theme.id === themeId) ?? selected;
  const enabled = library?.enabled ?? false;
  const active = Boolean(enabled && theme?.id === selected?.id);
  const appliedPalette = active && connected && palette?.id === theme?.id ? palette : null;
  const busy = Boolean(operation) || preferenceDrafts.size > 0;
  const backgroundOpacityDraft = preferenceDrafts.get("background-opacity");
  const backgroundOpacity = backgroundOpacityDraft?.action === "background-opacity" && backgroundOpacityDraft.id === theme?.id
    ? backgroundOpacityDraft.value : theme?.backgroundOpacity ?? null;
  const overlayOpacityDraft = preferenceDrafts.get("overlay-opacity");
  const composerOpacityDraft = preferenceDrafts.get("composer-opacity");

  useEffect(() => {
    let cancelled = false;
    queueLibraryCommand(() => window.__TAURI__.core.invoke<Library>("dream_skin_state"))
      .then(state => { if (!cancelled) setLibrary(state); })
      .catch(cause => { if (!cancelled) setError(String(cause)); });
    return () => { cancelled = true; };
  }, [reload]);

  useEffect(() => {
    if (!theme) return;
    let cancelled = false;
    const id = theme.id;
    window.__TAURI__.core.invoke<string>("dream_skin_preview", { id })
      .then(url => { if (!cancelled) setPreview({ id, url }); })
      .catch(cause => { if (!cancelled) setPreview({ id, error: String(cause) }); });
    return () => { cancelled = true; };
  }, [theme?.id]);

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

  async function run(label: string, execute: () => Promise<Library>) {
    setOperation(label);
    setError("");
    try {
      const next = await queueLibraryCommand(execute);
      setLibrary(next);
      return next;
    } catch (cause) {
      setError(String(cause));
    } finally {
      setOperation("");
    }
  }

  async function importLocal(event: ChangeEvent<HTMLInputElement>, apply: boolean) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    await run(apply ? "正在应用图片…" : "正在导入皮肤…", async () => {
      const state = await action({ action: "import", ...await readDreamSkinImport(file) });
      if (!state.importedId) return state;
      setThemeId(state.importedId);
      if (!apply) return state;
      setLibrary(state);
      return action({ action: "apply", id: state.importedId });
    });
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
      const archive = await window.__TAURI__.core.invoke<string>("dream_skin_community_package", {
        versionId, sha256: communityTheme.packageSha256, bytes: communityTheme.packageBytes,
      });
      const imported = await readDreamSkinPackage(Uint8Array.from(atob(archive), char => char.charCodeAt(0)));
      if (imported.theme.id !== communityTheme.themeId) throw new Error("下载的皮肤与所选主题不一致。");
      const state = await action({ action: "import", ...imported });
      setLibrary(state);
      if (!state.importedId) throw new Error("未找到已导入的皮肤。");
      setThemeId(state.importedId);
      return action({ action: "apply", id: state.importedId });
    });
    if (next) onDismissCommunityLink(versionId);
  }

  return <Tabs.Root asChild value={tab} onValueChange={setTab} activationMode="manual">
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
            {selected && <Text as="p" size="1" color="gray" mt="1">
              {enabled ? (connected ? "已启用" : "等待连接") + " · " + selected.name : "皮肤未启用"}
            </Text>}
          </Box>
          <Flex gap="2" wrap="wrap">
            <input type="file" accept=".png,.jpg,.jpeg,.webp" ref={imagePicker} hidden onChange={event => void importLocal(event, true)} />
            <input type="file" accept=".zip" ref={packagePicker} hidden onChange={event => void importLocal(event, false)} />
            <Button size="2" variant="soft" disabled={busy || !library} onClick={() => imagePicker.current?.click()}>选图并应用</Button>
            <Button size="2" variant="soft" disabled={busy || !library} onClick={() => packagePicker.current?.click()}>导入主题包</Button>
          </Flex>
        </Flex>
        {operation && <Text as="p" size="2" color="gray" role="status" mb="3">{operation}</Text>}
        {error && <Text as="p" size="2" color="red" role="alert" mb="3">{error}</Text>}
        {!library && (error
          ? <Button size="2" variant="soft" onClick={() => { setError(""); setReload(value => value + 1); }}>重试</Button>
          : <Text as="p" size="2" color="gray" role="status">正在读取皮肤…</Text>)}
        {theme && <Flex direction="column" gap="3">
          <Flex align="center" justify="between" gap="2" wrap="wrap">
            <Select.Root value={theme.id} onValueChange={setThemeId} disabled={busy}>
              <Select.Trigger aria-label="选择皮肤" variant="soft" title={theme.name} />
              <Select.Content position="popper" className="dream-skin-menu">
                {library!.themes.map(item => <Select.Item value={item.id} key={item.id}>{item.name}</Select.Item>)}
              </Select.Content>
            </Select.Root>
            <Flex align="center" gap="2" wrap="wrap">
              {theme.builtin && <Badge variant="soft">内置</Badge>}
              {!active && <Button size="2" disabled={busy} onClick={() => void run("正在启用皮肤…", () => action({ action: "apply", id: theme.id }))}>应用</Button>}
              {enabled && <Button size="2" variant="soft" disabled={busy} onClick={() => void run("正在暂停皮肤…", () => action({ action: "pause" }))}>暂停皮肤</Button>}
            </Flex>
          </Flex>
          <div className="dream-skin-preview">
            {preview?.id === theme.id ? (
              preview.url ? <img src={preview.url} alt={theme.name + " 背景预览"} /> :
                <Text size="2" color="red" role="alert">无法预览皮肤。{preview.error}</Text>
            ) : <Text size="2" color="gray" role="status">正在读取预览…</Text>}
          </div>
          <HomeTitle key={theme.id} name={theme.name} saved={theme.homeTitle ?? null} busy={busy}
            onSave={async homeTitle => Boolean(await run("正在保存首页标题…", () => action({
              action: "home-title", id: theme.id, homeTitle,
            })))} />
          <Opacity
            id="dreamSkinBackgroundOpacity"
            label="背景底色不透明度"
            opacity={backgroundOpacity}
            defaultOpacity={theme.defaultBackgroundOpacity}
            busy={Boolean(operation)}
            onChange={value => changePreference({ action: "background-opacity", id: theme.id, value })}
          />
          <Opacity
            id="dreamSkinOverlayOpacity"
            label="浮层不透明度"
            opacity={overlayOpacityDraft?.action === "overlay-opacity" && overlayOpacityDraft.id === theme.id
              ? overlayOpacityDraft.value : theme.overlayOpacity ?? null}
            defaultOpacity={85}
            busy={Boolean(operation)}
            onChange={value => changePreference({ action: "overlay-opacity", id: theme.id, value })}
          />
          <Opacity
            id="dreamSkinComposerOpacity"
            label="输入框不透明度"
            opacity={composerOpacityDraft?.action === "composer-opacity" && composerOpacityDraft.id === theme.id
              ? composerOpacityDraft.value : theme.composerOpacity ?? null}
            defaultOpacity={backgroundOpacity ?? theme.defaultBackgroundOpacity}
            busy={Boolean(operation)}
            onChange={value => changePreference({ action: "composer-opacity", id: theme.id, value })}
          />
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
                const defaultColor = typeof reportedColor === "string" && /^#[\da-f]{6}$/i.test(reportedColor) ? reportedColor : undefined;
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
          {!theme.builtin && <Box>
            <AlertDialog.Root open={deleteTheme !== null} onOpenChange={open => { if (!open && !busy) setDeleteTheme(null); }}>
              <AlertDialog.Trigger>
                <Button size="1" color="red" variant="soft" disabled={busy || active} onClick={() => setDeleteTheme(theme)}>删除皮肤</Button>
              </AlertDialog.Trigger>
              <AlertDialog.Content maxWidth="400px">
                <AlertDialog.Title>删除皮肤</AlertDialog.Title>
                <AlertDialog.Description size="2">从本地主题库删除「{deleteTheme?.name}」？</AlertDialog.Description>
                <Flex gap="2" justify="end" mt="4">
                  <AlertDialog.Cancel><Button variant="soft" disabled={busy}>取消</Button></AlertDialog.Cancel>
                  <Button color="red" disabled={busy} onClick={async () => {
                    if (!deleteTheme) return;
                    if (await run("正在删除皮肤…", () => action({ action: "remove", id: deleteTheme.id }))) setDeleteTheme(null);
                  }}>{busy ? "正在删除…" : "删除"}</Button>
                </Flex>
                {error && <Text as="p" size="2" color="red" role="alert" mt="3">{error}</Text>}
              </AlertDialog.Content>
            </AlertDialog.Root>
          </Box>}
        </Flex>}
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
