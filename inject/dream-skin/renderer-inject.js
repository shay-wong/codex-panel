// Canonical cross-platform renderer. Run tools/sync-runtime-assets.mjs after editing.
((cssText, artSource, themeConfig, videoSource) => {
  const { analyzeArtImage, rgbToHsl } = (() => {
__DREAM_SKIN_ART_ANALYSIS_SOURCE__
    return { analyzeArtImage, rgbToHsl };
  })();
  const SELECTOR_CONTRACT = {"schema":"codex-dream-skin-selectors/1","selectors":[{"key":"shell-main","selector":"main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"])","tier":"L1","scope":"all","required":true},{"key":"left-panel","selector":"aside.app-shell-left-panel","tier":"L1","scope":"all","required":true},{"key":"header-tint","selector":"header:is(.app-header-tint, [data-app-shell-titlebar=\"true\"], [data-app-shell-header-edge-scroll], [class*=\"_Header_\"])","tier":"L1","scope":"all","required":true},{"key":"main-content-top-fade","selector":":is(.app-shell-main-content-top-fade, [data-app-shell-main-content-top-fade]:not(:has(*)), [class*=\"_MainContentTopFade_\"])","tier":"L2","scope":"all","required":false},{"key":"home-icon","selector":"[data-testid=\"home-icon\"]","tier":"L1","scope":"home","required":true},{"key":"home-route","selector":"[role=\"main\"]:has([data-testid=\"home-icon\"])","tier":"L1","scope":"home","required":true},{"key":"home-route-css","selector":"[role=\"main\"]","tier":"L1","scope":"home","required":true},{"key":"home-banners","selector":".home-banners","tier":"L2","scope":"home","required":false},{"key":"composer-chrome","selector":":is(.composer-surface-chrome, [class*=\"_ComposerLayoutRoot_\"], [data-composer-surface-variant][data-composer-radius-variant])","tier":"L2","scope":"home+thread","required":false},{"key":"composer-toolbar","selector":":is(.composer-surface-chrome [class*=\"_footer_\"], [class*=\"_ComposerLayoutRoot_\"] [class*=\"_ComposerLayoutFooter_\"], [data-composer-surface-variant][data-composer-radius-variant] :is([data-composer-footer-responsive], [class*=\"_ComposerLayoutFooter_\"], [class*=\"_footer_\"]))","tier":"L2","scope":"home+thread","required":false},{"key":"home-utility","selector":":is([class*=\"_homeUtilityBar_\"], [class*=\"_ComposerHomeUtilityBar_\"])","tier":"L2","scope":"home","required":false},{"key":"game-source","selector":"[data-feature=\"game-source\"]","tier":"L2","scope":"home","required":false},{"key":"home-suggestions","selector":".group\\/home-suggestions","tier":"L2","scope":"home","required":false},{"key":"project-selector","selector":".group\\/project-selector","tier":"L2","scope":"home config","required":false},{"key":"markdown","selector":"[class*=\"_markdown\"]","tier":"L2","scope":"thread","required":false},{"key":"thread-surface","selector":".thread-scroll-container","tier":"L2","scope":"thread","required":false},{"key":"message","selector":":is([data-message-author-role], .thread-scroll-container [data-user-message-bubble], [data-local-conversation-user-anchor]:not(:has([data-user-message-bubble])), [data-local-conversation-final-assistant])","tier":"L2","scope":"thread","required":false},{"key":"settings-panel","selector":"[data-settings-panel-slug=\"general-settings\"]","tier":"L2","scope":"settings","required":false},{"key":"appearance-radio","selector":"input[name=\"appearance-theme\"]","tier":"L2","scope":"settings","required":false},{"key":"overlay-menu","selector":"[role=\"menu\"]","tier":"L2","scope":"overlay","required":false},{"key":"overlay-dialog","selector":"[role=\"dialog\"]","tier":"L2","scope":"overlay","required":false},{"key":"overlay-popper","selector":"[data-radix-popper-content-wrapper]","tier":"L2","scope":"overlay","required":false}],"stableTestids":["app-shell-header-context-menu-surface","home-icon","theme-preview"]};
  const STATE_KEY = "__CODEX_DREAM_SKIN_STATE__";
  const DISABLED_KEY = "__CODEX_DREAM_SKIN_DISABLED__";
  const STYLE_REGISTRY_KEY = "__CODEX_DREAM_SKIN_STYLE_SHEETS__";
  const STYLE_ID = "codex-dream-skin-style";
  const SHELL_ATTR = "data-dream-shell";
  const PART_ATTR = "data-ds-part";
  const COMPOSER_BORDER_BRIDGES = [
    "border-color", "border-top-color", "border-right-color", "border-bottom-color",
    "border-left-color", "border-width", "border-top-width", "border-right-width",
    "border-bottom-width", "border-left-width", "border-style", "border-top-style",
    "border-right-style", "border-bottom-style", "border-left-style",
  ].map((property) => ({
    property,
    variable: `--ds-community-composer-${property}`,
  })).filter(({ variable }) => cssText.includes(`${variable}:`));
  const ROOT_ATTRS = [
    "data-dream-skin", SHELL_ATTR, "data-dream-upload-alpha",
    "data-dream-art-wide", "data-dream-art-safe", "data-dream-task-mode",
    "data-dream-art-safe-area", "data-dream-art-task-mode", "data-dream-art-aspect",
    "data-dream-art-ready", "data-dream-custom-colors",
  ];
  const initialRoute = new URLSearchParams(String(location.search || ""))
    .get("initialRoute") || "";
  const pathname = String(location.pathname || "");
  const excludedPetSurface = location.protocol === "app:" && (
    pathname.endsWith("/avatar-overlay-composition-surface.html") ||
    initialRoute === "/avatar-overlay" || initialRoute.startsWith("/avatar-overlay/")
  );
  if (excludedPetSurface) {
    const previous = window[STATE_KEY];
    if (typeof previous?.cleanup === "function") previous.cleanup();
    window[DISABLED_KEY] = true;
    return;
  }
  const VERSION = __DREAM_SKIN_VERSION_JSON__;
  const STYLE_REVISION = __DREAM_SKIN_STYLE_REVISION_JSON__;
  const PAYLOAD_REVISION = __DREAM_SKIN_PAYLOAD_REVISION_JSON__;
  const THEME = themeConfig && typeof themeConfig === "object" ? themeConfig : {};
  let userBackgroundOpacity = THEME.userBackgroundOpacity;
  let userOverlayOpacity = THEME.userOverlayOpacity;
  let userComposerOpacity = THEME.userComposerOpacity;
  let userComposerDefault = THEME.userComposerDefault;
  let userSurfacePreferences = THEME.userSurfacePreferences ?? {};
  let userHomeTitle = THEME.userHomeTitle;
  let userColors = THEME.userColors ?? {};
  // Only adapt declarations in the already validated community layer. Keep
  // foregrounds, borders and element opacity intact. Relative colors preserve
  // authored RGB/alpha (including percentages); local preferences replace alpha
  // rather than multiplying it. Opaque legacy literals use the same 30% default
  // as public background tokens. Explicit `transparent` remains an empty layer.
  const communityStart = cssText.indexOf("@layer dreamskin-community {");
  if (communityStart >= 0) {
    const communityCss = cssText.slice(communityStart).replace(
      /(^[ \t]*background-color:\s*)([^;]+?)(\s*!important;)/gm,
      (declaration, prefix, color, suffix) => {
        const value = color.trim();
        if (value.toLowerCase() === "transparent") return declaration;
        const hasAlpha = /^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(value)
          || /^rgba\(/i.test(value) || /^var\(/i.test(value);
        return `${prefix}rgb(from ${value} r g b / var(--ds-user-surface-alpha, ${hasAlpha ? "alpha" : "0.70"}))${suffix}`;
      },
    );
    cssText = cssText.slice(0, communityStart) + communityCss;
  }
  // Cache structural :has() predicates as element markers. Chromium otherwise
  // re-evaluates these stylesheet conditions during every native hover update.
  // Keep :has(*) on the fade itself in CSS. Caching it walks every element and its ancestors.
  const CSS_PREDICATES = [{"selector":":has([role=\"main\"])","attribute":"data-dream-has-0","branches":[{"selector":"[role=\"main\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-0]), :is(* [role=\"main\"]):not(*))"},{"selector":":has(main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"]))","attribute":"data-dream-has-1","branches":[{"selector":"main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"])","relation":"descendant"}],"replacement":":is(:where([data-dream-has-1]), :is(* main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"])):not(*))"},{"selector":":has(main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"]):not([data-app-shell-active-page=\"false\"], [data-app-shell-active-page=\"false\"] *) [role=\"main\"])","attribute":"data-dream-has-2","branches":[{"selector":"main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"]):not([data-app-shell-active-page=\"false\"], [data-app-shell-active-page=\"false\"] *) [role=\"main\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-2]), :is(* main:is(.main-surface, [data-app-shell-main-surface], [class*=\"_MainContentSurface_\"]):not([data-app-shell-active-page=\"false\"], [data-app-shell-active-page=\"false\"] *) [role=\"main\"]):not(*))"},{"selector":":has([data-testid=\"home-icon\"])","attribute":"data-dream-has-3","branches":[{"selector":"[data-testid=\"home-icon\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-3]), :is(* [data-testid=\"home-icon\"]):not(*))"},{"selector":":has(> .home-banners)","attribute":"data-dream-has-4","branches":[{"selector":".home-banners","relation":"child"}],"replacement":":is(:where([data-dream-has-4]), :is(* > .home-banners):not(*))"},{"selector":":has([data-ds-part=\"main\"])","attribute":"data-dream-has-5","branches":[{"selector":"[data-ds-part=\"main\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-5]), :is(* [data-ds-part=\"main\"]):not(*))"},{"selector":":has([data-ds-part=\"main\"], [data-ds-part=\"home\"])","attribute":"data-dream-has-6","branches":[{"selector":"[data-ds-part=\"main\"]","relation":"descendant"},{"selector":"[data-ds-part=\"home\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-6]), :is(* [data-ds-part=\"main\"], * [data-ds-part=\"home\"]):not(*))"},{"selector":":has(:is([class*=\"_homeUtilityBar_\"], [class*=\"_ComposerHomeUtilityBar_\"]))","attribute":"data-dream-has-7","branches":[{"selector":":is([class*=\"_homeUtilityBar_\"], [class*=\"_ComposerHomeUtilityBar_\"])","relation":"descendant"}],"replacement":":is(:where([data-dream-has-7]), :is(* :is([class*=\"_homeUtilityBar_\"], [class*=\"_ComposerHomeUtilityBar_\"])):not(*))"},{"selector":":has(input[type=\"text\"])","attribute":"data-dream-has-8","branches":[{"selector":"input[type=\"text\"]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-8]), :is(* input[type=\"text\"]):not(*))"},{"selector":":has(> input[type=\"text\"])","attribute":"data-dream-has-9","branches":[{"selector":"input[type=\"text\"]","relation":"child"}],"replacement":":is(:where([data-dream-has-9]), :is(* > input[type=\"text\"]):not(*))"},{"selector":":has([data-codex-composer-root])","attribute":"data-dream-has-10","branches":[{"selector":"[data-codex-composer-root]","relation":"descendant"}],"replacement":":is(:where([data-dream-has-10]), :is(* [data-codex-composer-root]):not(*))"},{"selector":":has(> .horizontal-scroll-fade-mask .group\\/project-selector)","attribute":"data-dream-has-12","branches":[{"selector":".horizontal-scroll-fade-mask .group\\/project-selector","relation":"child"}],"replacement":":is(:where([data-dream-has-12]), :is(* > .horizontal-scroll-fade-mask .group\\/project-selector):not(*))"},{"selector":":has(> [data-mention-list-scroll-area])","attribute":"data-dream-has-13","branches":[{"selector":"[data-mention-list-scroll-area]","relation":"child"}],"replacement":":is(:where([data-dream-has-13]), :is(* > [data-mention-list-scroll-area]):not(*))"},{"selector":":has(~ [role=\"dialog\"] [data-testid=\"image-preview-dismiss-area\"] table)","attribute":"data-dream-has-14","branches":[{"selector":"[role=\"dialog\"] [data-testid=\"image-preview-dismiss-area\"] table","relation":"sibling"}],"replacement":":is(:where([data-dream-has-14]), :is(* ~ [role=\"dialog\"] [data-testid=\"image-preview-dismiss-area\"] table):not(*))"},{"selector":":has([data-testid=\"image-preview-dismiss-area\"] table)","attribute":"data-dream-has-15","branches":[{"selector":"[data-testid=\"image-preview-dismiss-area\"] table","relation":"descendant"}],"replacement":":is(:where([data-dream-has-15]), :is(* [data-testid=\"image-preview-dismiss-area\"] table):not(*))"},{"selector":":has(table)","attribute":"data-dream-has-16","branches":[{"selector":"table","relation":"descendant"}],"replacement":":is(:where([data-dream-has-16]), :is(* table):not(*))"}]
    .filter((item) => cssText.includes(item.selector));
  for (const { selector, replacement } of CSS_PREDICATES) {
    cssText = cssText.replaceAll(selector, replacement);
  }
  const ART = THEME.art && typeof THEME.art === "object" ? THEME.art : {};
  const ART_METADATA = THEME.artMetadata && typeof THEME.artMetadata === "object"
    ? THEME.artMetadata : null;
  const ANALYSIS_CACHE_KEY = "__CODEX_DREAM_SKIN_ANALYSIS_CACHE__";
  const THEME_VARIABLES = [
    "--ds-upload-panel-alpha", "--ds-upload-bg-alpha", "--ds-upload-panel-alt-alpha",
    "--ds-user-surface-alpha", "--ds-overlay-alpha", "--ds-composer-alpha", "--ds-message-alpha",
    "--ds-message-blur", "--ds-overlay-blur", "--ds-composer-blur",
    "--ds-composer-default-alpha", "--ds-composer-background-alpha",
    "--ds-composer-color-background", "--ds-composer-color-panel-alt",
    "--ds-bg", "--ds-panel", "--ds-panel-2", "--ds-green", "--ds-lime", "--ds-on-accent",
    "--ds-cyan", "--ds-purple", "--ds-text", "--ds-muted", "--ds-activity-text", "--ds-line",
    "--ds-bg-rgb", "--ds-panel-rgb", "--ds-panel-2-rgb", "--ds-accent-rgb",
    "--ds-thread-tint", "--ds-thread-paper-alpha", "--ds-titlebar-tint", "--ds-sidebar-text", "--ds-sidebar-muted",
    "--ds-accent-alt-rgb", "--ds-secondary-rgb", "--ds-highlight-rgb",
    "--ds-text-rgb", "--ds-muted-rgb", "--ds-line-rgb",
    "--dream-art-focus-x", "--dream-art-focus-y", "--dream-art-position",
    "--dream-skin-focus-x", "--dream-skin-focus-y", "--dream-skin-art-position",
    "--dream-skin-name", "--dream-skin-tagline",
    "--dream-skin-project-label", "--dream-skin-brand-subtitle", "--dream-skin-status",
    "--dream-skin-quote", "--dream-skin-art",
    "--ds-theme-color-background", "--ds-theme-color-panel",
    "--ds-theme-color-panel-alt", "--ds-theme-color-accent",
    "--ds-theme-color-accent-alt", "--ds-theme-color-secondary",
    "--ds-theme-color-highlight", "--ds-theme-color-text",
    "--ds-theme-color-muted", "--ds-theme-color-line", "--ds-highlight-ink",
    "--ds-theme-font-family", "--ds-theme-font-scale",
    "--ds-theme-surface-radius", "--ds-theme-surface-opacity",
    "--ds-theme-surface-blur", "--ds-theme-surface-border-alpha",
    "--ds-theme-surface-shadow", "--ds-theme-image-focus-x",
    "--ds-theme-image-focus-y", "--ds-theme-image-zoom",
    "--ds-theme-image-dim", "--ds-theme-image-task-intensity",
    "--ds-theme-density-scale", "--ds-theme-motion-level",
  ];
  const selectorByKey = new Map(SELECTOR_CONTRACT.selectors.map((entry) => [entry.key, entry]));
  const stableTestidSelector = (testid) => SELECTOR_CONTRACT.stableTestids?.includes(testid)
    ? `[data-testid="${testid}"]` : null;
  const installToken = {};
  const existingAnalysisCache = window[ANALYSIS_CACHE_KEY];
  const analysisCache = existingAnalysisCache && typeof existingAnalysisCache.get === "function" &&
    typeof existingAnalysisCache.set === "function" ? existingAnalysisCache : new Map();
  window[ANALYSIS_CACHE_KEY] = analysisCache;
  let artAnalysis = THEME.artAnalysis ?? analysisCache.get(THEME.artKey) ?? null;
  let analysisTimer = null;
  let rootObserver = null;
  let partObserver = null;
  let bodyReadyHandler = null;
  let styleMode = null;
  let styleNode = null;
  let styleSheet = null;
  const now = () => typeof performance === "object" && typeof performance.now === "function"
    ? performance.now() : Date.now();
  const metrics = {
    ensureCalls: 0,
    rootPasses: 0,
    routePasses: 0,
    layoutReads: 0,
    attributeWrites: 0,
    styleWrites: 0,
    styleRepairs: 0,
    partPasses: 0,
    partWrites: 0,
    predicatePasses: 0,
    predicateWrites: 0,
    predicateMs: 0,
    navigationEvents: 0,
    analysisRuns: 0,
    analysisCacheHits: artAnalysis ? 1 : 0,
    firstEnsureMs: null,
    analysisMs: null,
  };

  const previous = window[STATE_KEY];
  if (typeof previous?.cleanup === "function") previous.cleanup();
  window[DISABLED_KEY] = false;

  const existingStyleRegistry = window[STYLE_REGISTRY_KEY];
  const styleRegistry = existingStyleRegistry instanceof Set ? existingStyleRegistry : new Set();
  window[STYLE_REGISTRY_KEY] = styleRegistry;
  const assetUrl = (source) => {
    if (!source?.startsWith("data:")) return source;
    const dataUrl = source;
    const comma = dataUrl.indexOf(",");
    const mime = dataUrl.slice(5, comma).split(";", 1)[0];
    const encoded = dataUrl.slice(comma + 1);
    if (typeof Uint8Array.fromBase64 === "function") {
      return URL.createObjectURL(new Blob([Uint8Array.fromBase64(encoded)], { type: mime }));
    }
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  };
  const artUrl = assetUrl(artSource);
  const videoUrl = assetUrl(videoSource);
  const wallpaper = videoUrl ? document.createElement("video") : null;
  const reducedMotion = wallpaper ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function syncWallpaperPlayback() {
    if (reducedMotion.matches) wallpaper.pause();
    else void wallpaper.play().catch(() => {});
  }
  if (wallpaper) {
    wallpaper.setAttribute("data-dream-wallpaper", "");
    wallpaper.setAttribute("aria-hidden", "true");
    wallpaper.poster = artUrl;
    wallpaper.muted = true;
    wallpaper.loop = true;
    wallpaper.playsInline = true;
    wallpaper.preload = "none";
    wallpaper.src = videoUrl;
  }

  const cssString = (value) => JSON.stringify(String(value ?? ""));

  const setStyleProperty = (root, name, value) => {
    if (root.style.getPropertyValue(name) !== value) {
      root.style.setProperty(name, value);
      metrics.styleWrites += 1;
    }
  };

  const setAttribute = (root, name, value) => {
    const normalized = String(value);
    if (root.getAttribute(name) !== normalized) {
      root.setAttribute(name, normalized);
      metrics.attributeWrites += 1;
    }
  };

  const parseRgb = (value) => {
    if (!value || value === "transparent") return null;
    const hex = String(value).trim().match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
    if (hex) {
      const digits = hex[1];
      const rgbHex = digits.length <= 4
        ? digits.slice(0, 3).split("").map((digit) => `${digit}${digit}`).join("")
        : digits.slice(0, 6);
      const alphaHex = digits.length === 4
        ? `${digits[3]}${digits[3]}`
        : digits.length === 8 ? digits.slice(6, 8) : "ff";
      const number = Number.parseInt(rgbHex, 16);
      return {
        r: number >> 16,
        g: (number >> 8) & 255,
        b: number & 255,
        alpha: Number.parseInt(alphaHex, 16) / 255,
      };
    }
    const source = String(value).trim();
    const m = source.match(
      /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+)(%)?)?\s*\)$/i,
    ) ?? source.match(
      /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%)?)?\s*\)$/i,
    );
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      alpha: m[4] === undefined ? 1 : clamp(Number(m[4]) / (m[5] ? 100 : 1), 0, 1),
    };
  };

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const rgbString = (value) => {
    const rgb = parseRgb(value);
    return rgb ? [rgb.r, rgb.g, rgb.b]
      .map((channel) => Math.round(clamp(channel, 0, 255)))
      .join(" ") : null;
  };

  const rgbToHex = ({ r, g, b }) => `#${[r, g, b]
    .map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0"))
    .join("")}`;

  const nativeComposerAccent = (root) => {
    const composer = queryAll("button.bg-composer-primary")[0]
      ?? queryAll("[data-composer-appearance]")[0] ?? root;
    const style = window.getComputedStyle(composer);
    let color = style.getPropertyValue("--color-background-composer-primary").trim()
      || style.getPropertyValue("--color-background-primary-solid").trim();
    if (!color || !window.CSS?.supports("color", color)) return null;

    let rgb = parseRgb(color);
    if (!rgb && document.head) {
      // Resolve context-sensitive values such as light-dark() using Codex's color scheme.
      const probe = document.createElement("meta");
      probe.style.colorScheme = style.colorScheme;
      probe.style.color = color;
      document.head.append(probe);
      color = window.getComputedStyle(probe).color;
      probe.remove();
      rgb = parseRgb(color);
    }
    if (!rgb) {
      // Let Chromium convert CSS colors such as OKLCH or Display P3 into sRGB.
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
      rgb = { r, g, b, alpha: alpha / 255 };
    }
    if (rgb.alpha === 0) return null;
    return rgb.alpha === 1 ? rgbToHex(rgb) : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${rgb.alpha})`;
  };

  const relativeLuminance = ({ r, g, b }) => {
    const channels = [r, g, b].map((value) => {
      const normalized = clamp(value, 0, 255) / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };

  const compositeColor = (value, background, alphaOverride = null) => {
    const foreground = parseRgb(value);
    if (!foreground) return background;
    const alpha = clamp(alphaOverride ?? foreground.alpha ?? 1, 0, 1);
    return {
      r: clamp(foreground.r, 0, 255) * alpha + background.r * (1 - alpha),
      g: clamp(foreground.g, 0, 255) * alpha + background.g * (1 - alpha),
      b: clamp(foreground.b, 0, 255) * alpha + background.b * (1 - alpha),
    };
  };

  const readableAccentInk = (accent, panel, panelAlpha = 0.94) => {
    // Match the composer background alpha and compare both possible backdrop
    // extremes so artwork cannot flip the decision.
    const luminances = [0, 255].map((backdrop) => {
      const surface = compositeColor(
        panel,
        { r: backdrop, g: backdrop, b: backdrop },
        panelAlpha,
      );
      return relativeLuminance(compositeColor(accent, surface));
    });
    const whiteContrast = Math.min(...luminances.map((value) => 1.05 / (value + 0.05)));
    const blackContrast = Math.min(...luminances.map((value) => (value + 0.05) / 0.05));
    return whiteContrast >= blackContrast ? "rgb(255 255 255)" : "rgb(0 0 0)";
  };

  const hslToRgb = ({ h, s, l }) => {
    const hue = ((h % 360) + 360) % 360 / 360;
    if (s === 0) {
      const neutral = Math.round(l * 255);
      return { r: neutral, g: neutral, b: neutral };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (offset) => {
      let t = hue + offset;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return { r: channel(1 / 3) * 255, g: channel(0) * 255, b: channel(-1 / 3) * 255 };
  };

  const detectShellAppearance = () => {
    const root = document.documentElement;
    const nativeTheme = root?.getAttribute("data-theme");
    if (nativeTheme === "dark" || nativeTheme === "light") return nativeTheme;
    if (root?.classList?.contains("electron-dark")) return "dark";
    if (root?.classList?.contains("electron-light")) return "light";
    try { return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch {}
    return "light";
  };

  const makeAdaptivePalette = (analysis, shell, panelAlpha) => {
    const source = analysis?.accentRgb || { r: 108, g: 126, b: 136 };
    const hsl = rgbToHsl(source);
    const hue = hsl.s < 0.12 ? 214 : hsl.h;
    const saturation = clamp(hsl.s, 0.38, 0.72);
    const accent = hslToRgb({ h: hue, s: saturation, l: shell === "light" ? 0.42 : 0.66 });
    const accentAlt = hslToRgb({ h: hue + 12, s: saturation * 0.82, l: shell === "light" ? 0.52 : 0.73 });
    const secondary = hslToRgb({ h: hue - 24, s: saturation * 0.64, l: shell === "light" ? 0.56 : 0.62 });
    const highlight = hslToRgb({ h: hue + 24, s: saturation * 0.76, l: shell === "light" ? 0.36 : 0.58 });
    const neutral = (lightness, chroma = 0.08) => rgbToHex(hslToRgb({ h: hue, s: chroma, l: lightness }));
    // Dark artwork shows through the light tint. Deepen only the automatic
    // foregrounds, keeping primary and secondary text distinct on thin tints.
    const brightness = analysis?.brightness ?? 1;
    const tintLightness = panelAlpha + (1 - panelAlpha) * brightness;
    const threadLightness = 0.987 * tintLightness;
    // The navigation sits directly on the tinted artwork, without message paper.
    const darkBackdrop = threadLightness * panelAlpha + brightness * (1 - panelAlpha) < 0.46;
    const lightInkScale = Math.max(0.35, tintLightness);
    return shell === "light" ? {
      background: neutral(0.965, 0.07),
      panel: neutral(0.987, 0.035),
      threadTint: neutral(threadLightness, 0),
      titlebarTint: neutral(darkBackdrop ? 0.08 : 0.98, 0.035),
      sidebarText: darkBackdrop ? neutral(0.98, 0.025) : null,
      sidebarMuted: darkBackdrop ? neutral(0.88, 0.03) : null,
      panelAlt: neutral(0.945, 0.09),
      accent: rgbToHex(accent),
      accentAlt: rgbToHex(accentAlt),
      secondary: rgbToHex(secondary),
      highlight: rgbToHex(highlight),
      text: neutral(0.13 * lightInkScale, 0.10),
      muted: neutral(0.38 * lightInkScale, 0.08),
      line: `rgba(${Math.round(accent.r)}, ${Math.round(accent.g)}, ${Math.round(accent.b)}, .24)`,
    } : {
      background: neutral(0.055, 0.045),
      panel: neutral(0.085, 0.04),
      panelAlt: neutral(0.125, 0.05),
      accent: rgbToHex(accent),
      accentAlt: rgbToHex(accentAlt),
      secondary: rgbToHex(secondary),
      highlight: rgbToHex(highlight),
      text: neutral(0.93, 0.025),
      muted: neutral(0.69, 0.03),
      line: `rgba(${Math.round(accent.r)}, ${Math.round(accent.g)}, ${Math.round(accent.b)}, .28)`,
    };
  };

  const resolvedShell = () => {
    if (THEME.appearance === "light" || THEME.appearance === "dark") return THEME.appearance;
    // Image luminance may tune accents and scrims, but auto appearance follows
    // Codex/ChatGPT (or the OS fallback) so a bright wallpaper cannot flip a
    // native dark session back to a light shell after analysis.
    return detectShellAppearance();
  };

  const opacityAlpha = (opacity) =>
    typeof opacity === "number" && opacity >= 0 && opacity <= 100 ? opacity / 100 : null;

  const resolvePreferredAccent = (root) =>
    userColors.accent ?? (THEME.followNativeAccent ? nativeComposerAccent(root) : null);
  const followsNativeAccent = () => THEME.followNativeAccent && !userColors.accent;
  let appliedAccent;
  const applyTheme = (root, shell, preferredAccent = resolvePreferredAccent(root)) => {
    appliedAccent = preferredAccent;
    const declaredColors = THEME.colors && typeof THEME.colors === "object" ? THEME.colors : {};
    const legacyPalette = THEME.palette && typeof THEME.palette === "object" ? THEME.palette : {};
    // macOS themes use the full `colors` contract; older Windows themes used
    // `palette.accent`. Accept both while keeping one renderer source.
    const colors = Object.keys(declaredColors).length ? declaredColors : legacyPalette;
    const hasExplicitKeyList = Array.isArray(THEME.explicitColorKeys);
    const explicit = new Set(hasExplicitKeyList ? THEME.explicitColorKeys : []);
    if (!hasExplicitKeyList && (THEME.colorMode === "explicit" || !Object.hasOwn(THEME, "colorMode"))) {
      for (const key of Object.keys(declaredColors)) explicit.add(key);
    }
    if (typeof legacyPalette.accent === "string") explicit.add("accent");
    const explicitAlpha = (name) => {
      const value = declaredColors[name];
      if (!explicit.has(name) || typeof value !== "string") return null;
      const source = value.trim();
      const supplied = /^#(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(source)
        || /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*\)$/i.test(source);
      return supplied ? parseRgb(source)?.alpha ?? null : null;
    };
    // Preferences are supplied by the local injector, never by the theme ZIP.
    const userAlpha = opacityAlpha(userBackgroundOpacity);
    const overlayAlpha = opacityAlpha(userOverlayOpacity);
    const composerAlpha = opacityAlpha(userComposerOpacity);
    const themePanelAlpha = explicitAlpha("panel") ?? 0.70;
    const themeBackgroundAlpha = explicitAlpha("background") ?? themePanelAlpha;
    const themePanelAltAlpha = explicitAlpha("panelAlt") ?? themePanelAlpha;
    const panelAlpha = userAlpha ?? themePanelAlpha;
    const backgroundAlpha = userAlpha ?? themeBackgroundAlpha;
    const panelAltAlpha = userAlpha ?? themePanelAltAlpha;
    const composerBackgroundAlpha = userComposerDefault ? opacityAlpha(userComposerDefault.backgroundOpacity) : userAlpha;
    const defaultComposerAlpha = composerBackgroundAlpha ?? themePanelAlpha;
    if (userAlpha !== null) setStyleProperty(root, "--ds-user-surface-alpha", String(userAlpha));
    else root.style.removeProperty("--ds-user-surface-alpha");
    if (overlayAlpha !== null) setStyleProperty(root, "--ds-overlay-alpha", String(overlayAlpha));
    else root.style.removeProperty("--ds-overlay-alpha");
    const messageAlpha = opacityAlpha(userSurfacePreferences.messageOpacity);
    if (messageAlpha !== null) setStyleProperty(root, "--ds-message-alpha", String(messageAlpha));
    else root.style.removeProperty("--ds-message-alpha");
    for (const [property, radius] of [
      ["--ds-message-blur", userSurfacePreferences.messageBlur],
      ["--ds-overlay-blur", userSurfacePreferences.overlayBlur],
      ["--ds-composer-blur", userSurfacePreferences.composerBlur],
    ]) {
      if (typeof radius === "number") setStyleProperty(root, property, radius === 0 ? "none" : `blur(${radius}px)`);
      else root.style.removeProperty(property);
    }
    if (composerAlpha !== null) setStyleProperty(root, "--ds-composer-alpha", String(composerAlpha));
    else root.style.removeProperty("--ds-composer-alpha");
    setStyleProperty(root, "--ds-composer-default-alpha", String(defaultComposerAlpha));
    if (composerBackgroundAlpha !== null) setStyleProperty(root, "--ds-composer-background-alpha", String(composerBackgroundAlpha));
    else root.style.removeProperty("--ds-composer-background-alpha");
    const uploadAlphas = {
      "--ds-upload-panel-alpha": panelAlpha,
      "--ds-upload-bg-alpha": backgroundAlpha,
      "--ds-upload-panel-alt-alpha": panelAltAlpha,
    };
    for (const [name, alpha] of Object.entries(uploadAlphas)) {
      if (alpha !== null) setStyleProperty(root, name, String(alpha));
      else root.style.removeProperty(name);
    }
    if (Object.values(uploadAlphas).some((alpha) => alpha !== null)) {
      setAttribute(root, "data-dream-upload-alpha", "true");
    } else root.removeAttribute("data-dream-upload-alpha");

    const adaptive = makeAdaptivePalette(artAnalysis, shell, panelAlpha);
    const legacyLight = (THEME.appearance === undefined || THEME.appearance === "auto")
      && THEME.colorMode !== "explicit" && shell === "light";
    const structural = new Set(["background", "panel", "panelAlt", "text", "muted"]);
    const pick = (name, automatic = adaptive[name]) => {
      const allowExplicit = explicit.has(name) && !(legacyLight && structural.has(name));
      return userColors[name] ?? (allowExplicit && typeof colors[name] === "string" ? colors[name] : automatic);
    };
    setStyleProperty(root, "--ds-activity-text", pick("muted", "var(--ds-text)"));
    // Keep the selected tint opacity, but concentrate the light backing under
    // text instead of whitening the entire photograph. Respect authored fills.
    if (shell === "light" && Number.isFinite(artAnalysis?.brightness) && !pick("panel", null) && !pick("background", null)) {
      setStyleProperty(root, "--ds-thread-tint", `rgb(${rgbString(adaptive.threadTint)} / ${panelAlpha})`);
      setStyleProperty(root, "--ds-titlebar-tint", adaptive.titlebarTint);
      setStyleProperty(root, "--ds-thread-paper-alpha", String(panelAlpha * (1 - artAnalysis.brightness)));
      setStyleProperty(root, "--ds-sidebar-text", pick("text", adaptive.sidebarText ?? adaptive.text));
      setStyleProperty(root, "--ds-sidebar-muted", pick("muted", adaptive.sidebarMuted ?? adaptive.muted));
    } else {
      root.style.removeProperty("--ds-thread-tint");
      root.style.removeProperty("--ds-titlebar-tint");
      root.style.removeProperty("--ds-thread-paper-alpha");
      root.style.removeProperty("--ds-sidebar-text");
      root.style.removeProperty("--ds-sidebar-muted");
    }
    const accent = preferredAccent ?? pick("accent");
    const accentAlt = userColors.accentAlt ?? preferredAccent
      ?? (explicit.has("accentAlt") ? pick("accentAlt") : (explicit.has("accent") ? accent : adaptive.accentAlt));
    const fields = [
      ["background", "--ds-bg", pick("background")],
      ["panel", "--ds-panel", pick("panel")],
      ["panelAlt", "--ds-panel-2", pick("panelAlt")],
      ["accent", "--ds-green", accent],
      ["accentAlt", "--ds-lime", accentAlt],
      ["secondary", "--ds-cyan", pick("secondary")],
      ["highlight", "--ds-purple", pick("highlight")],
      ["text", "--ds-text", pick("text")],
      ["muted", "--ds-muted", pick("muted")],
      ["line", "--ds-line", pick("line")],
    ];
    const variables = {};
    const resolvedColors = {};
    for (const [field, name, value] of fields) {
      if (typeof value !== "string" || !value) continue;
      setStyleProperty(root, name, value);
      variables[name] = value;
      const rgb = parseRgb(value);
      if (rgb) resolvedColors[field] = rgbToHex(rgb);
    }
    if (typeof THEME.artKey === "string") {
      setAttribute(root, "data-dream-palette", JSON.stringify({
        id: THEME.artKey, colors: resolvedColors, overrides: userColors,
      }));
    }
    if (preferredAccent || explicit.has("accent")) {
      const accentInk = readableAccentInk(
        accent,
        variables["--ds-panel"],
        panelAlpha ?? 0.94,
      );
      if (accentInk) setStyleProperty(root, "--ds-on-accent", accentInk);
    } else {
      root.style.removeProperty("--ds-on-accent");
    }
    const customColors = Object.keys(userColors).join(" ");
    if (customColors) setAttribute(root, "data-dream-custom-colors", customColors);
    else root.removeAttribute("data-dream-custom-colors");
    if (userColors.highlight) {
      setStyleProperty(root, "--ds-highlight-ink", readableAccentInk(userColors.highlight, variables["--ds-panel"], panelAlpha));
    } else {
      root.style.removeProperty("--ds-highlight-ink");
    }
    const publicColors = {
      "--ds-theme-color-background": `rgb(${rgbString(variables["--ds-bg"])} / ${backgroundAlpha})`,
      "--ds-theme-color-panel": `rgb(${rgbString(variables["--ds-panel"])} / ${panelAlpha})`,
      "--ds-theme-color-panel-alt": `rgb(${rgbString(variables["--ds-panel-2"])} / ${panelAltAlpha})`,
      "--ds-composer-color-background": `rgb(${rgbString(variables["--ds-bg"])} / ${composerBackgroundAlpha ?? themeBackgroundAlpha})`,
      "--ds-composer-color-panel-alt": `rgb(${rgbString(variables["--ds-panel-2"])} / ${composerBackgroundAlpha ?? themePanelAltAlpha})`,
      "--ds-theme-color-accent": variables["--ds-green"],
      "--ds-theme-color-accent-alt": variables["--ds-lime"],
      "--ds-theme-color-secondary": variables["--ds-cyan"],
      "--ds-theme-color-highlight": variables["--ds-purple"],
      "--ds-theme-color-text": variables["--ds-text"],
      "--ds-theme-color-muted": variables["--ds-muted"],
      "--ds-theme-color-line": variables["--ds-line"],
    };
    for (const [name, value] of Object.entries(publicColors)) {
      if (typeof value === "string" && value) setStyleProperty(root, name, value);
    }
    setStyleProperty(root, "--ds-theme-surface-radius", "12px");
    setStyleProperty(root, "--ds-theme-surface-opacity", "1");
    setStyleProperty(root, "--ds-theme-surface-blur", "0px");
    setStyleProperty(root, "--ds-theme-font-family", "system");
    setStyleProperty(root, "--ds-theme-font-scale", "1");
    setStyleProperty(root, "--ds-theme-surface-border-alpha", "0.14");
    setStyleProperty(root, "--ds-theme-surface-shadow", "soft");
    setStyleProperty(root, "--ds-theme-image-zoom", "1");
    setStyleProperty(root, "--ds-theme-image-dim", "0");
    setStyleProperty(root, "--ds-theme-image-task-intensity", "0.35");
    setStyleProperty(root, "--ds-theme-density-scale", "standard");
    setStyleProperty(root, "--ds-theme-motion-level", "standard");
    const rgbVariables = {
      "--ds-bg-rgb": variables["--ds-bg"],
      "--ds-panel-rgb": variables["--ds-panel"],
      "--ds-panel-2-rgb": variables["--ds-panel-2"],
      "--ds-accent-rgb": variables["--ds-green"],
      "--ds-accent-alt-rgb": variables["--ds-lime"],
      "--ds-secondary-rgb": variables["--ds-cyan"],
      "--ds-highlight-rgb": variables["--ds-purple"],
      "--ds-text-rgb": variables["--ds-text"],
      "--ds-muted-rgb": variables["--ds-muted"],
      "--ds-line-rgb": variables["--ds-line"],
    };
    for (const [name, value] of Object.entries(rgbVariables)) {
      const rgb = rgbString(value);
      if (rgb) setStyleProperty(root, name, rgb);
    }
    setStyleProperty(root, "--dream-skin-name", cssString(userHomeTitle ?? (THEME.name || "Codex Dream Skin")));
    if (THEME.tagline) setStyleProperty(root, "--dream-skin-tagline", cssString(THEME.tagline));
    setStyleProperty(root, "--dream-skin-quote", cssString(THEME.quote || "MAKE SOMETHING WONDERFUL"));
    setStyleProperty(root, "--dream-skin-brand-subtitle", cssString(
      THEME.brandSubtitle || "CODEX DREAM SKIN",
    ));
    setStyleProperty(root, "--dream-skin-status", cssString(THEME.statusText || "DREAM SKIN ONLINE"));
    setStyleProperty(root, "--dream-skin-project-label", cssString(THEME.projectLabel || "◉  选择项目"));
  };

  const applyArtMetadata = (root) => {
    const profile = artAnalysis || ART_METADATA;
    const inferredSafe = profile?.safeArea || "center";
    const safeArea = ART.safeArea && ART.safeArea !== "auto" ? ART.safeArea : inferredSafe;
    const canonicalSafe = ["left", "right", "center", "none"].includes(safeArea)
      ? safeArea : "center";
    const focusX = typeof ART.focusX === "number" ? ART.focusX
      : profile?.focusX ?? (safeArea === "left" ? 0.72 : safeArea === "right" ? 0.28 : 0.5);
    const focusY = typeof ART.focusY === "number" ? ART.focusY : profile?.focusY ?? 0.5;
    const taskMode = ART.taskMode && ART.taskMode !== "auto"
      ? ART.taskMode : profile?.taskMode || "ambient";
    const wide = Boolean(wallpaper) || profile?.wide || profile?.aspect === "wide" || profile?.aspect === "ultrawide";
    const aspect = profile?.aspect || "unknown";
    const focusXValue = `${(clamp(focusX, 0, 1) * 100).toFixed(2)}%`;
    const focusYValue = `${(clamp(focusY, 0, 1) * 100).toFixed(2)}%`;

    setAttribute(root, "data-dream-art-wide", wide ? "true" : "false");
    setAttribute(root, "data-dream-art-safe", canonicalSafe);
    setAttribute(root, "data-dream-task-mode", taskMode);
    setAttribute(root, "data-dream-art-safe-area", safeArea);
    setAttribute(root, "data-dream-art-task-mode", taskMode);
    setAttribute(root, "data-dream-art-aspect", aspect);
    setAttribute(root, "data-dream-art-ready", artAnalysis ? "true" : "false");
    setStyleProperty(root, "--dream-art-focus-x", focusXValue);
    setStyleProperty(root, "--dream-art-focus-y", focusYValue);
    setStyleProperty(root, "--dream-art-position", `${focusXValue} ${focusYValue}`);
    setStyleProperty(root, "--dream-skin-focus-x", focusXValue);
    setStyleProperty(root, "--dream-skin-focus-y", focusYValue);
    setStyleProperty(root, "--dream-skin-art-position", `${focusXValue} ${focusYValue}`);
    setStyleProperty(root, "--ds-theme-image-focus-x", String(Number(focusX.toFixed(4))));
    setStyleProperty(root, "--ds-theme-image-focus-y", String(Number(focusY.toFixed(4))));
  };

  const analyzeArt = () => new Promise((resolve) => {
    const startedAt = now();
    metrics.analysisRuns += 1;
    if (typeof window.Image !== "function" || !document?.createElement) {
      metrics.analysisMs = Number((now() - startedAt).toFixed(3));
      resolve(null);
      return;
    }
    const image = new window.Image();
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (analysisTimer) clearTimeout(analysisTimer);
      analysisTimer = null;
      metrics.analysisMs = Number((now() - startedAt).toFixed(3));
      resolve(value);
    };
    analysisTimer = setTimeout(() => finish(null), 6000);
    image.onerror = () => finish(null);
    image.onload = () => {
      try {
        finish(analyzeArtImage(image));
      } catch {
        finish(null);
      }
    };
    image.src = artUrl;
  });

  const installStyle = () => {
    try {
      if (!("adoptedStyleSheets" in document) || typeof CSSStyleSheet !== "function") {
        throw new Error("Constructable stylesheets are unavailable");
      }
      const sheet = new CSSStyleSheet();
      if (typeof sheet.replaceSync !== "function") throw new Error("replaceSync is unavailable");
      sheet.replaceSync(cssText);
      const retained = [...document.adoptedStyleSheets]
        .filter((candidate) => !styleRegistry.has(candidate));
      document.adoptedStyleSheets = [...retained, sheet];
      styleRegistry.clear();
      styleRegistry.add(sheet);
      document.getElementById(STYLE_ID)?.remove();
      styleSheet = sheet;
      styleMode = "adopted";
      return;
    } catch {
      styleSheet = null;
    }

    styleNode = document.getElementById(STYLE_ID) || document.createElement("style");
    styleNode.id = STYLE_ID;
    styleNode.textContent = cssText;
    if (!styleNode.parentElement) (document.head || document.documentElement).appendChild(styleNode);
    styleMode = "style";
  };

  const ensureStyle = () => {
    if (styleMode === "adopted" && styleSheet) {
      const current = [...document.adoptedStyleSheets];
      if (!current.includes(styleSheet)) {
        document.adoptedStyleSheets = [...current, styleSheet];
        metrics.styleRepairs += 1;
      }
      return;
    }
    if (styleNode && document.getElementById(STYLE_ID) !== styleNode) {
      document.getElementById(STYLE_ID)?.remove();
      (document.head || document.documentElement).appendChild(styleNode);
      metrics.styleRepairs += 1;
    }
  };

  installStyle();

  const applyRootState = (root) => {
    ensureStyle();
    const shell = resolvedShell();
    const accent = resolvePreferredAccent(root);
    if (root.getAttribute(SHELL_ATTR) === shell && appliedAccent === accent &&
      root.getAttribute("data-dream-art-ready") === String(Boolean(artAnalysis))) return;
    metrics.rootPasses += 1;
    setAttribute(root, "data-dream-skin", "active");
    setAttribute(root, SHELL_ATTR, shell);
    setStyleProperty(root, "--dream-skin-art", `url("${artUrl}")`);
    applyTheme(root, shell, accent);
    applyArtMetadata(root);
    return shell;
  };

  // Codex 26.930 retains previous routes in the DOM. Their anchors must not
  // select the active scope or receive public theme-part markers.
  let queryCache = null;
  const queryAll = (selector) => {
    if (!selector) return [];
    if (queryCache?.has(selector)) return queryCache.get(selector);
    try {
      const nodes = [...document.querySelectorAll(selector)]
        .filter((node) => !node.closest?.('[data-app-shell-active-page="false"]'));
      queryCache?.set(selector, nodes);
      return nodes;
    } catch { return []; }
  };
  const selectorHit = (key) => queryAll(selectorByKey.get(key)?.selector).length > 0;
  const stableTestidHit = (testid) => queryAll(stableTestidSelector(testid)).length > 0;

  const partNodes = new Set();
  const composerBorderRestores = new Map();
  const selectorNodes = (key) => queryAll(selectorByKey.get(key)?.selector);
  const genericNodes = (selector) => queryAll(selector)
    .filter((node) => node && typeof node.setAttribute === "function");
  const genericInputNodes = () => genericNodes(
    'textarea, [contenteditable="true"], [role="textbox"]',
  ).filter((node) => !node.closest?.('[role="dialog"], [aria-modal="true"]'));
  const resolvedMainNode = () => {
    const exact = selectorNodes("shell-main")[0];
    if (exact) return exact;
    for (const input of genericInputNodes()) {
      const main = input.closest?.('main, [role="main"]');
      if (main && typeof main.setAttribute === "function") return main;
    }
    return genericNodes('main, [role="main"]')
      .find((node) => !node.closest?.('[role="dialog"], [aria-modal="true"]')) ?? null;
  };
  const fallbackMainNodes = () => selectorNodes("shell-main").length
    ? [] : [resolvedMainNode()].filter(Boolean);
  const fallbackSidebarNodes = () => {
    if (selectorNodes("left-panel").length) return [];
    const main = resolvedMainNode();
    const mainParent = main?.parentElement;
    if (!main || !mainParent) return [];
    const candidate = genericNodes('aside, nav[aria-label]')
      .filter((node) => !main.contains?.(node))
      .filter((node) => !node.closest?.('[role="dialog"], [aria-modal="true"]'))
      .find((node) => node.parentElement === mainParent
        || node.parentElement?.parentElement === mainParent
        || node.parentElement === mainParent.parentElement);
    return candidate ? [candidate] : [];
  };
  const fallbackComposerNodes = () => selectorNodes("composer-chrome").length
    ? [] : (() => {
      const main = resolvedMainNode();
      for (const input of genericInputNodes()) {
        if (main && !main.contains?.(input)) continue;
        const layoutRoot = input.closest?.('[class*="_ComposerLayoutRoot_"]');
        if (layoutRoot && (!main || main.contains?.(layoutRoot))) return [layoutRoot];
        const semanticOwner = input.closest?.(
          '.composer-surface-chrome, [data-composer-surface-variant][data-composer-radius-variant], ' +
          '[class*="_ComposerLayoutRoot_"]',
        );
        if (semanticOwner && (!main || main.contains?.(semanticOwner))) return [semanticOwner];
        const ownerSelector =
          '[data-testid*="composer" i], [data-testid*="prompt" i], ' +
          '[class*="composer" i], [class*="prompt" i]';
        const nearest = input.closest?.(ownerSelector);
        if (!nearest || (main && !main.contains?.(nearest))) continue;
        let owner = nearest;
        for (let parent = nearest.parentElement; parent && parent !== main;
          parent = parent.parentElement) {
          if (parent.matches?.(ownerSelector)) owner = parent;
        }
        return [owner];
      }
      return [];
    })();
  const fallbackComposerToolbarNodes = (composerNodes) => {
    if (selectorNodes("composer-toolbar").length || !composerNodes.length) return [];
    return genericNodes(
      '[data-composer-footer-responsive], [class*="_ComposerLayoutFooter_"], [class*="_footer_"]',
    ).filter((node) => composerNodes.some((composer) =>
      composer !== node && composer.contains?.(node)));
  };
  const addPart = (desired, part, nodes) => {
    for (const node of nodes) {
      if (node && typeof node.setAttribute === "function" && !desired.has(node)) {
        desired.set(node, part);
      }
    }
  };
  const restoreComposerBorders = (node) => {
    const saved = composerBorderRestores.get(node);
    if (!saved) return;
    for (const [property, { value, priority }] of saved) {
      if (value) node.style.setProperty(property, value, priority);
      else node.style.removeProperty(property);
      metrics.styleWrites += 1;
    }
    composerBorderRestores.delete(node);
  };
  const refreshComposerBorders = (composerNodes) => {
    const desired = new Set(COMPOSER_BORDER_BRIDGES.length ? composerNodes : []);
    for (const node of composerBorderRestores.keys()) {
      if (!desired.has(node)) restoreComposerBorders(node);
    }
    for (const node of desired) {
      if (!node?.style || composerBorderRestores.has(node)) continue;
      const saved = new Map();
      for (const { property, variable } of COMPOSER_BORDER_BRIDGES) {
        saved.set(property, {
          value: node.style.getPropertyValue(property),
          priority: node.style.getPropertyPriority(property),
        });
        node.style.setProperty(property, `var(${variable})`, "important");
        metrics.styleWrites += 1;
      }
      composerBorderRestores.set(node, saved);
    }
  };
  const resolvedMessageNode = (node) => {
    if (!node?.hasAttribute?.("data-local-conversation-user-anchor")) return node;
    // Only older bubbles without a native marker need the anchor lookup.
    return node.querySelector?.(
      '[class*="max-w-"][class*="rounded-2xl"][class*="text-start"]',
    ) ?? node;
  };
  const messageSelector = selectorByKey.get("message").selector;
  const markedMessage = `[${PART_ATTR}="message"]`;
  const messageChangeSelector = `${messageSelector}, ${markedMessage}`;
  const messageAnchor = "[data-local-conversation-user-anchor]";
  const messageAttributes = [
    "data-message-author-role", "data-local-conversation-user-anchor",
    "data-user-message-bubble", "data-local-conversation-final-assistant",
  ];
  // A virtualized row may be inserted, recycled or detached without changing the shell.
  const refreshMessages = (root) => {
    const desired = new Set();
    if (root.isConnected && !root.closest('[data-app-shell-active-page="false"]')) {
      if (root.matches(messageSelector)) desired.add(resolvedMessageNode(root));
      for (const node of root.querySelectorAll(messageSelector)) {
        if (!node.closest('[data-app-shell-active-page="false"]')) desired.add(resolvedMessageNode(node));
      }
    }
    const previous = root.querySelectorAll(markedMessage);
    for (const node of root.matches(markedMessage) ? [root, ...previous] : previous) {
      if (desired.has(node)) continue;
      node.removeAttribute(PART_ATTR);
      partNodes.delete(node);
      metrics.partWrites += 1;
    }
    for (const node of desired) {
      if (node.hasAttribute(PART_ATTR)) continue;
      node.setAttribute(PART_ATTR, "message");
      partNodes.add(node);
      metrics.partWrites += 1;
    }
  };
  const refreshParts = () => {
    metrics.partPasses += 1;
    const desired = new Map();
    addPart(desired, "root", [document.documentElement]);
    addPart(desired, "sidebar", [...selectorNodes("left-panel"), ...fallbackSidebarNodes()]);
    addPart(desired, "header", selectorNodes("header-tint"));
    // Route-specific parts win when a generic shell collapses home and main
    // onto the same element.
    addPart(desired, "home", selectorNodes("home-route"));
    addPart(desired, "main", [...selectorNodes("shell-main"), ...fallbackMainNodes()]);
    addPart(desired, "project-list", selectorNodes("project-selector"));
    addPart(desired, "thread", selectorNodes("thread-surface"));
    addPart(desired, "message", selectorNodes("message").map(resolvedMessageNode));
    const composerNodes = [...selectorNodes("composer-chrome"), ...fallbackComposerNodes()];
    addPart(desired, "composer", composerNodes);
    addPart(desired, "composer-toolbar", [
      ...selectorNodes("composer-toolbar"), ...fallbackComposerToolbarNodes(composerNodes),
    ]);
    // A backdrop filter on the popover host breaks its child's anchor position.
    const dialogs = selectorNodes("overlay-dialog").map((dialog) =>
      dialog.hasAttribute("popover")
        ? dialog.querySelector(':scope > [data-anchor-positioning="native"][data-placement]') ?? dialog
        : dialog);
    addPart(desired, "dialog", dialogs);
    const homeHero = selectorNodes("game-source")[0] ??
      selectorNodes("home-icon")[0]?.parentElement;
    addPart(desired, "home-hero", homeHero ? [homeHero] : []);

    for (const node of partNodes) {
      if (!desired.has(node)) {
        node.removeAttribute?.(PART_ATTR);
        metrics.partWrites += 1;
      }
    }
    partNodes.clear();
    for (const [node, part] of desired) {
      if (node.getAttribute?.(PART_ATTR) !== part) {
        node.setAttribute(PART_ATTR, part);
        metrics.partWrites += 1;
      }
      partNodes.add(node);
    }
    refreshComposerBorders(composerNodes);
  };

  const predicateNodes = CSS_PREDICATES.map(() => new Set());
  const refreshPredicates = () => {
    if (!CSS_PREDICATES.length) return;
    const startedAt = now();
    metrics.predicatePasses += 1;
    CSS_PREDICATES.forEach(({ selector, attribute, branches }, index) => {
      // Find the rare landmarks first. Running an unanchored :has() query over
      // every element repeats subtree searches, even when the landmark is absent.
      const candidates = new Set();
      for (const branch of branches) {
        for (const leaf of document.querySelectorAll(branch.selector)) {
          if (branch.relation === "sibling" || branch.relation === "adjacent") {
            for (let ancestor = leaf; ancestor; ancestor = ancestor.parentElement) {
              for (let sibling = ancestor.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
                candidates.add(sibling);
              }
            }
          } else {
            for (let ancestor = leaf.parentElement; ancestor; ancestor = ancestor.parentElement) candidates.add(ancestor);
          }
        }
      }
      // Native editor contents never own these structural skin surfaces.
      // Their mutation observer normalizes unexpected attribute writes.
      const desired = new Set([...candidates].filter((node) =>
        !node.closest?.('[contenteditable="true"], .ProseMirror') && node.matches(selector)));
      const previous = predicateNodes[index];
      for (const node of previous) {
        if (!desired.has(node)) {
          node.removeAttribute(attribute);
          metrics.predicateWrites += 1;
        }
      }
      for (const node of desired) {
        if (node.getAttribute(attribute) !== "true") {
          node.setAttribute(attribute, "true");
          metrics.predicateWrites += 1;
        }
      }
      predicateNodes[index] = desired;
    });
    metrics.predicateMs += now() - startedAt;
  };
  const removePredicates = () => {
    CSS_PREDICATES.forEach(({ attribute }, index) => {
      // Sets retain detached owners so cleanup also restores removed routes.
      const nodes = new Set([...predicateNodes[index], ...document.querySelectorAll(`[${attribute}]`)]);
      for (const node of nodes) node.removeAttribute(attribute);
      predicateNodes[index].clear();
    });
  };

  const removeParts = () => {
    for (const node of [...composerBorderRestores.keys()]) restoreComposerBorders(node);
    for (const node of partNodes) node.removeAttribute?.(PART_ATTR);
    partNodes.clear();
    for (const node of document.querySelectorAll(`[${PART_ATTR}]`)) node.removeAttribute?.(PART_ATTR);
  };

  const scopeMatches = (scope, baseState, overlay) => {
    const active = new Set([baseState]);
    if (baseState !== "settings") active.add("all");
    if (overlay) active.add("overlay");
    const tokens = String(scope || "all").toLowerCase().match(/[a-z]+/g) || ["all"];
    return tokens.some((token) => token !== "config" && active.has(token));
  };

  const detectScope = () => {
    const overlay = selectorHit("overlay-menu") || selectorHit("overlay-dialog") ||
      selectorHit("overlay-popper");
    let baseState = "thread";
    if (selectorHit("settings-panel") || selectorHit("appearance-radio") ||
      stableTestidHit("theme-preview")) baseState = "settings";
    else if (selectorHit("home-icon") || selectorHit("home-route")) baseState = "home";
    else if (!selectorHit("shell-main") && !queryAll('main, [role="main"]').length) baseState = "settings";
    const missingL1 = SELECTOR_CONTRACT.selectors
      .filter((entry) => entry.tier === "L1" && entry.required &&
        scopeMatches(entry.scope, baseState, overlay) && !selectorHit(entry.key))
      .map((entry) => entry.key);
    return {
      state: overlay ? "overlay" : baseState,
      baseState,
      overlay,
      // Settings replaces (or partially replaces) the app shell on macOS and
      // can retain a shell on Windows.  It is therefore always an L0 scope;
      // never treat the absence of the home/thread L1 anchors as a failure.
      level: baseState === "settings" || missingL1.length ? "L0" : "L1",
      missingL1,
    };
  };

  const refreshScope = () => {
    metrics.routePasses += 1;
    const scope = detectScope();
    const state = window[STATE_KEY];
    if (state?.installToken === installToken) state.scope = scope;
    return scope;
  };

  const ensure = ({ root: rootPass = true, scope: scopePass = false, parts: partPass = false } = {}) => {
    if (window[DISABLED_KEY]) return;
    const root = document.documentElement;
    if (!root) return;
    metrics.ensureCalls += 1;
    if (rootPass) applyRootState(root);
    else if (partPass) ensureStyle();
    // Parts, fallbacks and route checks share only this synchronous DOM snapshot.
    if (partPass || scopePass) {
      queryCache = new Map();
      try {
        if (partPass) {
          refreshParts();
          refreshPredicates();
        }
        if (scopePass) refreshScope();
      } finally {
        queryCache = null;
      }
    }
  };

  const cleanup = () => {
    const state = window[STATE_KEY];
    if (state?.installToken !== installToken) return false;
    window[DISABLED_KEY] = true;
    const root = document.documentElement;
    for (const name of ROOT_ATTRS) root?.removeAttribute(name);
    for (const attribute of [...(root?.attributes || [])]) {
      if (attribute.name.startsWith("data-dream-")) root.removeAttribute(attribute.name);
    }
    for (const name of THEME_VARIABLES) root?.style.removeProperty(name);
    for (const property of [...(root?.style || [])]) {
      if (property.startsWith("--dream-") || property.startsWith("--ds-")) {
        root.style.removeProperty(property);
      }
    }
    removeParts();
    removePredicates();
    state?.rootObserver?.disconnect();
    state?.partObserver?.disconnect();
    if (bodyReadyHandler && typeof document.removeEventListener === "function") {
      document.removeEventListener("DOMContentLoaded", bodyReadyHandler);
    }
    if (state?.scheduler?.timeout) clearTimeout(state.scheduler.timeout);
    if (analysisTimer) clearTimeout(analysisTimer);
    if (state?.mediaHandler && state?.mediaQuery) {
      try { state.mediaQuery.removeEventListener("change", state.mediaHandler); } catch {}
    }
    if (state?.navigationHandler && state?.navigation) {
      try { state.navigation.removeEventListener("navigate", state.navigationHandler); } catch {}
    }
    if (styleSheet) {
      try {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets]
          .filter((candidate) => candidate !== styleSheet);
      } catch {}
      styleRegistry.delete(styleSheet);
    }
    styleNode?.remove();
    if (document.getElementById(STYLE_ID) === styleNode) document.getElementById(STYLE_ID)?.remove();
    if (styleRegistry.size === 0) delete window[STYLE_REGISTRY_KEY];
    if (wallpaper) {
      reducedMotion.removeEventListener("change", syncWallpaperPlayback);
      wallpaper.pause();
      wallpaper.removeAttribute("src");
      wallpaper.load();
      wallpaper.remove();
      if (videoUrl.startsWith("blob:")) URL.revokeObjectURL(videoUrl);
    }
    if (artUrl.startsWith("blob:")) URL.revokeObjectURL(artUrl);
    delete window[STATE_KEY];
    return true;
  };

  const scheduler = { timeout: null, root: false, scope: false, parts: false };
  const flushScheduledEnsure = () => {
    if (scheduler.timeout) clearTimeout(scheduler.timeout);
    scheduler.timeout = null;
    const pending = { root: scheduler.root, scope: scheduler.scope, parts: scheduler.parts };
    scheduler.root = false;
    scheduler.scope = false;
    scheduler.parts = false;
    ensure(pending);
  };
  const scheduleEnsure = ({ root = false, scope = false, parts = false } = {}, delay = 64) => {
    scheduler.root ||= root;
    scheduler.scope ||= scope;
    scheduler.parts ||= parts;
    if (scheduler.timeout) return;
    scheduler.timeout = setTimeout(flushScheduledEnsure, delay);
  };
  if (typeof MutationObserver === "function") {
    rootObserver = new MutationObserver(() => scheduleEnsure({ root: true }));
    // SPA route changes are observable as DOM mutations even when Chromium's
    // Navigation API emits no event. Keep verification scope and public parts
    // derived from the same post-mutation tree.
    const predicateClass = /main-surface|_MainContentSurface_|home-banners|_homeUtilityBar_|_ComposerHomeUtilityBar_|horizontal-scroll-fade-mask|group\/project-selector/;
    const structuralClasses = (value) => String(value || "").split(/\s+/)
      .filter((token) => predicateClass.test(token)).sort().join(" ");
    const structureSelector = [
      "main, aside, nav[aria-label], textarea, [role=main], [role=textbox], [contenteditable=true]",
      "[data-codex-composer-root], [data-composer-footer-responsive], [class*='_ComposerLayoutFooter_'], [class*='_footer_']",
      "[data-mention-list-scroll-area], input[type=text], [data-testid=theme-preview], [data-testid=image-preview-dismiss-area]",
      "[data-anchor-positioning=native][data-placement], [data-app-shell-active-page]",
      ...["header-tint", "home-icon", "home-banners", "home-utility", "game-source", "project-selector",
        "thread-surface", "composer-chrome", "settings-panel", "appearance-radio", "overlay-dialog",
        "overlay-menu", "overlay-popper"].map((key) => selectorByKey.get(key).selector),
    ].join(", ");
    const containsMatch = (node, selector) =>
      node.matches(selector) || (node.firstElementChild && node.querySelector(selector));
    partObserver = new MutationObserver((records) => {
      const messages = new Set();
      const watchAccent = followsNativeAccent();
      let accentChanged = false;
      const changed = records.some(({ type, target, addedNodes, removedNodes, attributeName, oldValue }) => {
        if (type === "attributes") {
          const current = target.getAttribute(attributeName);
          if (oldValue === current) return false;
          if (attributeName === "class") {
            if (watchAccent && target.localName === "button" && target.classList.contains("bg-composer-primary") !==
              (oldValue || "").split(/\s+/).includes("bg-composer-primary")) accentChanged = true;
            return structuralClasses(oldValue) !== structuralClasses(current);
          }
          if (attributeName === "data-composer-appearance") {
            accentChanged = true;
            return false;
          }
          if (attributeName === "data-placement" || attributeName === "data-anchor-positioning") {
            if (!target.parentElement?.matches('[role="dialog"][popover]')) return false;
            return attributeName === "data-placement"
              ? oldValue === null || current === null
              : oldValue === "native" || current === "native";
          }
          if (!messageAttributes.includes(attributeName)) return true;
          messages.add(target.closest(messageAnchor) ?? target);
          return false;
        }
        const elements = [...removedNodes, ...addedNodes].filter((node) => node.nodeType === 1);
        if (!elements.length || target.closest("[data-codex-xterm] .xterm-rows, [contenteditable=true]")) return false;
        const anchor = target.closest(messageAnchor);
        const inDialog = target.closest('[role="dialog"]');
        for (const node of elements) {
          if (containsMatch(node, structureSelector)) return true;
          if (inDialog && containsMatch(node, "table")) return true;
          if (watchAccent && containsMatch(node, "button.bg-composer-primary, [data-composer-appearance]")) {
            accentChanged = true;
          }
          if (anchor) messages.add(anchor);
          if (containsMatch(node, messageChangeSelector)) {
            messages.add(node.closest(messageAnchor) ?? node);
          }
        }
        return false;
      });
      const root = watchAccent && (changed || accentChanged);
      if (changed || root) scheduleEnsure({ root, scope: changed, parts: changed }, 80);
      if (!changed) for (const node of messages) refreshMessages(node);
    });
  }

  let mediaQuery = null;
  let mediaHandler = null;
  try {
    mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaHandler = () => scheduleEnsure({ root: true });
  } catch {}

  const navigationApi = window.navigation && typeof window.navigation.addEventListener === "function"
    ? window.navigation : null;
  const navigationHandler = navigationApi ? () => {
    metrics.navigationEvents += 1;
    scheduleEnsure({ root: followsNativeAccent(), scope: true, parts: true }, 180);
  } : null;

  window[STATE_KEY] = {
    ensure,
    cleanup,
    setPreferences(backgroundOpacity, overlayOpacity, composerOpacity, colors, homeTitle, revision, composerDefault, surfacePreferences = {}) {
      if (window[STATE_KEY]?.installToken !== installToken || !document.documentElement) return false;
      userBackgroundOpacity = backgroundOpacity;
      userOverlayOpacity = overlayOpacity;
      userComposerOpacity = composerOpacity;
      userComposerDefault = composerDefault;
      userSurfacePreferences = surfacePreferences;
      userColors = colors;
      userHomeTitle = homeTitle;
      applyTheme(document.documentElement, resolvedShell());
      this.revision = revision;
      return true;
    },
    rootObserver,
    partObserver,
    scheduler,
    mediaQuery,
    mediaHandler,
    navigation: navigationApi,
    navigationHandler,
    artUrl,
    installToken,
    styleMode,
    styleNode,
    styleSheet,
    styleRevision: STYLE_REVISION,
    analysis: artAnalysis,
    artMetadata: ART_METADATA,
    scope: null,
    selectorsSchema: SELECTOR_CONTRACT.schema,
    metrics,
    version: VERSION,
    themeId: THEME.id || "custom",
    revision: PAYLOAD_REVISION,
    detectShellAppearance,
  };
  const firstEnsureStartedAt = now();
  ensure({ root: true, parts: true, scope: true });
  const initialScope = window[STATE_KEY].scope;
  metrics.firstEnsureMs = Number((now() - firstEnsureStartedAt).toFixed(3));

  const observeAttributes = (node) => {
    if (!rootObserver || !node) return;
    rootObserver.observe(node, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "data-appearance", "data-color-mode"],
    });
  };
  const observePartTree = (node) => {
    if (!partObserver || !node) return;
    partObserver.observe(node, {
      childList: true, subtree: true,
      attributes: true, attributeOldValue: true,
      attributeFilter: [
        "class", "role", "data-testid", "data-app-shell-main-surface",
        "data-app-shell-active-page", "data-codex-composer-root", "type",
        "data-mention-list-scroll-area", "data-composer-appearance",
        "data-anchor-positioning", "data-placement", ...messageAttributes,
      ],
    });
  };
  observeAttributes(document.documentElement);
  const observeBody = () => {
    if (wallpaper) {
      document.body.prepend(wallpaper);
      reducedMotion.addEventListener("change", syncWallpaperPlayback);
      syncWallpaperPlayback();
    }
    observeAttributes(document.body);
    observePartTree(document.body);
  };
  if (document.body) observeBody();
  else if (typeof document.addEventListener === "function") {
    bodyReadyHandler = () => {
      if (!window[DISABLED_KEY]) {
        observeBody();
        scheduleEnsure({ scope: true, parts: true }, 0);
      }
    };
    document.addEventListener("DOMContentLoaded", bodyReadyHandler, { once: true });
  }
  if (mediaHandler && mediaQuery && typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", mediaHandler);
  }
  if (navigationHandler && navigationApi) {
    navigationApi.addEventListener("navigate", navigationHandler);
  }
  const analysisPromise = artAnalysis || !artSource.startsWith("data:") ? Promise.resolve(null) : analyzeArt();
  window[STATE_KEY].analysisTimer = analysisTimer;
  analysisPromise.then((analysis) => {
    const state = window[STATE_KEY];
    if (!analysis || state?.installToken !== installToken || window[DISABLED_KEY]) return;
    artAnalysis = analysis;
    state.analysis = analysis;
    if (typeof THEME.artKey === "string") {
      analysisCache.set(THEME.artKey, analysis);
      while (analysisCache.size > 8) analysisCache.delete(analysisCache.keys().next().value);
    }
    ensure({ root: true });
  }).catch(() => {});
  return {
    installed: true,
    version: VERSION,
    themeId: THEME.id || "custom",
    revision: PAYLOAD_REVISION,
    shell: resolvedShell(),
    scope: initialScope,
    styleMode,
    analysis: artAnalysis,
  };
})(__DREAM_SKIN_CSS_JSON__, __DREAM_SKIN_ART_JSON__, __DREAM_SKIN_THEME_JSON__, __DREAM_SKIN_VIDEO_JSON__)
