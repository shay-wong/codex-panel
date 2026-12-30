(() => {
  "use strict";

  const VERSION = "0.6.13";
  const SOURCE_HASH = window.__CODEX_PANEL_SOURCE_HASH__;
  const SENTINEL_KEY = "__codexPanelInjection__";
  const DEFAULT_PANEL_URL = "http://127.0.0.1:47823/?host=codex";
  const ENTRY_ID = "codex-panel-entry";
  const NATIVE_PANEL_DESTINATION_ID = "builtin:codex-panel";
  const PAGE_ID = "codex-panel-page";
  const FRAME_ID = "codex-panel-frame";
  const DRAG_REGION_ID = "codex-panel-drag-region";
  const NO_DRAG_LEFT_ID = "codex-panel-no-drag-left";
  const NO_DRAG_RIGHT_ID = "codex-panel-no-drag-right";
  const STATUS_ID = "codex-panel-status";
  const STYLE_ID = "codex-panel-inject-style";
  const QUICK_PHRASES_ID = "codex-panel-quick-phrases";
  const QUICK_PHRASES_KEY = "codex-panel.quick-phrases.v1";
  const QUICK_PHRASES_ACTION_KEY = "codex-panel.quick-phrases.action.v1";
  const OWNED_ATTRIBUTE = "data-codex-panel-owned";
  const HIDDEN_ATTRIBUTE = "data-codex-panel-native-hidden";
  const USAGE_BANNER_HIDDEN_ATTRIBUTE = "data-codex-panel-usage-banner-hidden";
  const HOST_ATTRIBUTE = "data-codex-panel-page-host";
  const NATIVE_ICON_ATTRIBUTE = "data-codex-panel-native-icon";
  const HOST_REQUEST_MESSAGE = "__codexPanelHostRequestV1";
  const HOST_RESPONSE_MESSAGE = "__codexPanelHostResponseV1";
  const HOST_HEARTBEAT_MESSAGE = "__codexPanelHostHeartbeatV1";
  const HOST_STARTUP_TOKEN_NAME = "__codexPanelHostStartupTokenV1";
  const HOST_CAPABILITY = window.__CODEX_PANEL_HOST_CAPABILITY__;
  const FINDER_ICON = window.__CODEX_PANEL_FILE_PREVIEW_FINDER_ICON__;
  const FILE_HEADER_BUTTON_IMAGE = '[class~="@container/file-header"] button img';
  const REATTACH_DELAY_MS = 160;
  const FRAME_READY_TIMEOUT_MS = 12_000;
  const HOST_REQUEST_TIMEOUT_MS = 12_000;
  const TASK_CONVERSATION_REQUEST_TIMEOUT_MS = 75_000;
  const HOST_HEARTBEAT_MAX_AGE_MS = 8_000;
  const HOST_BINDING_READY_TIMEOUT_MS = 4_000;
  const THREAD_ASSOCIATION_TIMEOUT_MS = 10 * 60_000;
  const PENDING_THREAD_ASSOCIATION_KEY = "codex-panel.pending-thread-association.v1";
  const MACOS_TITLEBAR_SAFE_LEFT = 80;
  const FRAME_REFRESH_PARAM = "__codex_panel_refresh";
  const PLUGIN_LABELS = ["插件", "外掛程式", "plugins", "プラグイン"];
  const EXPLORE_LABELS = ["探索", "explore"];
  // Default rail artwork from the native home, clock, library, images and skills icons.
  const NATIVE_OUTLINE_ICONS = {
    "builtin:home": "<path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M9.16491 2.63173C9.71169 2.48215 10.289 2.48212 10.8358 2.63173C11.1778 2.72543 11.48 2.8889 11.7938 3.10145C12.1009 3.3095 12.4556 3.58934 12.8905 3.93251L17.079 7.23817L17.3319 7.43837V7.44032L18.329 8.22841C18.6169 8.45595 18.6666 8.87383 18.4393 9.162C18.2118 9.4502 17.793 9.49877 17.5048 9.27138L17.3319 9.13466V13.9999C17.3319 14.4554 17.3329 14.8371 17.3075 15.1483C17.2814 15.4673 17.2245 15.7709 17.078 16.0585C16.8546 16.4969 16.4978 16.8535 16.0594 17.077C15.772 17.2235 15.4682 17.2804 15.1493 17.3065C14.8382 17.3319 14.4562 17.3319 14.0008 17.3319H11.4188V13.9579C11.4186 13.175 10.7837 12.5404 10.0008 12.5399C9.21764 12.5399 8.58209 13.1747 8.5819 13.9579V17.3319H6.00084C5.54535 17.3319 5.16262 17.3319 4.85143 17.3065C4.53266 17.2805 4.22966 17.2234 3.94225 17.077C3.5036 16.8535 3.14627 16.4971 2.92272 16.0585C2.77621 15.7709 2.72027 15.4673 2.6942 15.1483C2.6688 14.8371 2.66881 14.4554 2.66881 13.9999V9.13466L2.49596 9.27138C2.20783 9.49885 1.79002 9.44991 1.56237 9.162C1.33486 8.87382 1.3837 8.45603 1.67174 8.22841L2.66881 7.44032V7.43837L2.92174 7.23817L7.1112 3.93251C7.54597 3.58945 7.89989 3.30942 8.2069 3.10145C8.52085 2.88883 8.82275 2.7254 9.16491 2.63173ZM9.99596 3.8495C9.91933 3.84967 9.84263 3.85439 9.76647 3.86415C9.68232 3.87496 9.59887 3.89241 9.51647 3.91493C9.42142 3.94095 9.31925 3.98378 9.19127 4.05556C9.12054 4.09534 9.04147 4.14337 8.95202 4.20399C8.69423 4.37873 8.38416 4.62336 7.93444 4.97841L3.99889 8.08485V13.9999C3.99889 14.4775 3.99942 14.7964 4.0194 15.0409C4.03875 15.2773 4.07319 15.3861 4.10827 15.455C4.20432 15.6432 4.35748 15.7965 4.54577 15.8925C4.61466 15.9275 4.72363 15.962 4.95983 15.9813C5.20432 16.0013 5.52348 16.0018 6.00084 16.0018H7.25182V13.9579C7.25201 12.4402 8.4831 11.2099 10.0008 11.2099C11.5182 11.2103 12.7487 12.4405 12.7489 13.9579V16.0018H14.0008C14.478 16.0018 14.7965 16.0013 15.0409 15.9813C15.277 15.962 15.3861 15.9275 15.4549 15.8925C15.6432 15.7964 15.7975 15.6433 15.8934 15.455C15.9285 15.3861 15.962 15.2772 15.9813 15.0409C16.0013 14.7964 16.0018 14.4775 16.0018 13.9999V8.08388L12.0673 4.97841C11.6172 4.6231 11.3066 4.37881 11.0487 4.20399C10.7979 4.034 10.6327 3.95536 10.4852 3.91493C10.3662 3.88233 10.2442 3.86252 10.1219 3.85438C10.08 3.8516 10.038 3.8494 9.99596 3.8495Z\" fill=\"currentColor\"/>",
    "builtin:automations": "<path d=\"M10 5.16895C10.3673 5.16895 10.665 5.46672 10.665 5.83398V9.82812C10.6649 10.1147 10.5513 10.3901 10.3486 10.5928L8.3877 12.5547C8.12804 12.814 7.70591 12.8141 7.44629 12.5547C7.18668 12.2951 7.18687 11.873 7.44629 11.6133L9.33496 9.72461V5.83398C9.33496 5.46685 9.63291 5.16916 10 5.16895Z\" fill=\"currentColor\"/> <path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M10 1.83496C14.5094 1.83496 18.165 5.49059 18.165 10C18.165 14.5094 14.5094 18.165 10 18.165C5.49059 18.165 1.83496 14.5094 1.83496 10C1.83496 5.49059 5.49059 1.83496 10 1.83496ZM10 3.16504C6.22513 3.16504 3.16504 6.22513 3.16504 10C3.16504 13.7749 6.22513 16.835 10 16.835C13.7749 16.835 16.835 13.7749 16.835 10C16.835 6.22513 13.7749 3.16504 10 3.16504Z\" fill=\"currentColor\"/>",
    "builtin:library": "<path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M14.1313 2.37447C15.3086 2.16719 16.4314 2.95315 16.6392 4.13033L18.4331 14.3071C18.6405 15.4844 17.8545 16.6071 16.6772 16.8149L15.2817 17.061C14.1043 17.2685 12.9815 16.4816 12.7739 15.3042L12.2905 12.5629V15.1665C12.2905 16.3619 11.3208 17.3311 10.1255 17.3315H8.7085C8.12542 17.3315 7.59678 17.0999 7.20752 16.7251C6.81832 17.0994 6.29107 17.3314 5.7085 17.3315H4.2915C3.09583 17.3315 2.12651 16.3621 2.12646 15.1665V4.83346C2.12646 3.63776 3.09581 2.66842 4.2915 2.66842H5.7085C6.29062 2.6685 6.8184 2.89905 7.20752 3.27291C7.5967 2.89857 8.12587 2.66842 8.7085 2.66842H10.1255C10.6837 2.66859 11.1908 2.8819 11.5747 3.22896C11.879 2.92154 12.2775 2.70138 12.7358 2.62056L14.1313 2.37447ZM4.2915 3.99849C3.83035 3.99849 3.45654 4.3723 3.45654 4.83346V15.1665C3.45659 15.6276 3.83037 16.0014 4.2915 16.0014H5.7085C6.16948 16.0012 6.54341 15.6275 6.54346 15.1665V4.83346C6.54346 4.37241 6.1695 3.99867 5.7085 3.99849H4.2915ZM8.7085 3.99849C8.24734 3.99849 7.87354 4.3723 7.87354 4.83346V15.1665C7.87358 15.6276 8.24736 16.0014 8.7085 16.0014H10.1255C10.5863 16.0011 10.9604 15.6274 10.9604 15.1665V4.97896C10.9502 4.88209 10.9432 4.78602 10.9458 4.69088C10.878 4.29801 10.5376 3.99883 10.1255 3.99849H8.7085ZM15.3296 4.36178C15.2495 3.90773 14.8159 3.60416 14.3618 3.68404L12.9663 3.93014C12.5919 3.99628 12.3196 4.30259 12.2808 4.66256C12.2852 4.71899 12.2905 4.77589 12.2905 4.83346V4.90279L14.0835 15.0737C14.1636 15.5278 14.5971 15.8315 15.0513 15.7514L16.4468 15.5053C16.9006 15.425 17.2036 14.9915 17.1235 14.5376L15.3296 4.36178Z\" fill=\"currentColor\"/>",
    "builtin:images": "<path d=\"M8.95794 8.50151C9.7853 8.50151 10.4567 9.17226 10.457 9.99956C10.457 10.8271 9.78545 11.4986 8.95794 11.4986C8.13064 11.4983 7.45989 10.8269 7.45989 9.99956C7.46013 9.17241 8.13079 8.50175 8.95794 8.50151Z\" fill=\"currentColor\"/> <path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M6.97356 3.95073C7.20937 2.27472 8.75937 1.1068 10.4355 1.34233L16.4101 2.18217C18.0862 2.41792 19.2541 3.96793 19.0185 5.64409L18.1786 11.6187C17.9429 13.2945 16.3936 14.4613 14.7177 14.2261L13.7802 14.0943L13.8095 14.3003C14.0449 15.9764 12.878 17.5265 11.2021 17.7623L5.22747 18.6011C3.55135 18.8367 2.00136 17.6697 1.76556 15.9937L0.925712 10.0191C0.690149 8.34297 1.85809 6.79299 3.53411 6.55717L6.6679 6.11577L6.97356 3.95073ZM6.45696 13.4781C5.86813 13.0344 5.02959 13.1519 4.58587 13.7408L3.07317 15.7476L3.08196 15.8082C3.21543 16.7568 4.09325 17.4179 5.04192 17.2847L10.4911 16.5181L6.45696 13.4781ZM9.69427 7.03471L3.71966 7.87358C2.77088 8.00692 2.10994 8.88478 2.24309 9.83354L2.81145 13.8843L3.52434 12.94C4.41016 11.765 6.08147 11.5301 7.25677 12.4156L11.9775 15.9732C12.3629 15.6007 12.5733 15.0575 12.4931 14.4859L11.6533 8.51128C11.5199 7.56254 10.643 6.90155 9.69427 7.03471ZM10.2509 2.65971C9.30204 2.52636 8.42434 3.18743 8.29095 4.13628L8.03899 5.92339L9.50872 5.71733C11.1849 5.4819 12.7351 6.65051 12.9706 8.32671L13.5878 12.7242L14.9023 12.9097C15.851 13.0429 16.7278 12.3818 16.8613 11.4332L17.7011 5.45854C17.8343 4.50986 17.1732 3.63205 16.2245 3.49858L10.2509 2.65971Z\" fill=\"currentColor\"/>",
    "builtin:skills": "<path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M10.5208 1.88086C15.7221 1.88086 18.3078 5.71869 18.3079 9.1875C18.3079 10.6634 17.6928 12.1653 16.6019 13.0332C16.0469 13.4746 15.3655 13.7517 14.598 13.7559C13.9313 13.7594 13.2416 13.5557 12.5511 13.1377C11.9219 13.6395 11.2034 13.9685 10.4534 14.0312C9.535 14.108 8.63654 13.7825 7.91047 13.0283L7.87238 12.9883C7.85039 12.965 7.8186 12.9309 7.77863 12.8887C7.69832 12.8039 7.58559 12.6849 7.45637 12.5488C7.19751 12.2762 6.87183 11.9348 6.60578 11.6572L6.54719 11.5889C6.27521 11.2405 6.30519 10.736 6.6302 10.4229L6.84504 10.2158L6.10383 9.44629C5.84919 9.18175 5.857 8.76058 6.12141 8.50586C6.38599 8.25118 6.80713 8.2589 7.06184 8.52344L7.80305 9.29297L9.59406 7.56836L8.85383 6.7998C8.59913 6.5352 8.60778 6.11407 8.87238 5.85938C9.13699 5.60473 9.55813 5.61237 9.81281 5.87695L10.553 6.64648L10.7747 6.43359C11.1235 6.098 11.6792 6.10952 12.013 6.45996L13.3167 7.8291C14.0599 8.59431 14.3531 9.50484 14.2337 10.4219C14.1535 11.0377 13.8891 11.6205 13.5052 12.1455C13.9126 12.3481 14.2758 12.4274 14.5911 12.4258C15.0278 12.4233 15.4257 12.269 15.7737 11.9922C16.4894 11.4229 16.9779 10.3387 16.9779 9.1875C16.9777 6.36405 14.9015 3.21094 10.5208 3.21094C6.8614 3.21118 3.69922 6.00766 3.45344 9.52734C3.17857 13.4658 5.9647 16.7887 10.2064 16.7891C11.8181 16.7891 13.4105 16.3859 14.5159 15.5303C14.8063 15.3055 15.2247 15.3591 15.4495 15.6494C15.6741 15.9398 15.6207 16.3573 15.3304 16.582C13.9169 17.6762 12.0013 18.1191 10.2064 18.1191C5.1481 18.1188 1.80089 14.096 2.12629 9.43457C2.42465 5.16205 6.22034 1.8811 10.5208 1.88086ZM7.8802 11.0654C8.06588 11.2601 8.25662 11.4605 8.42023 11.6328C8.54982 11.7693 8.66289 11.8886 8.74348 11.9736C8.78365 12.016 8.81607 12.0508 8.8382 12.0742L8.87238 12.1094C9.33016 12.583 9.83897 12.7472 10.3431 12.7051C10.8683 12.661 11.4519 12.3855 11.9945 11.8633C12.543 11.3352 12.848 10.7668 12.9154 10.25C12.9794 9.75778 12.8385 9.24516 12.3587 8.75293L12.3538 8.74707L11.3665 7.70996L7.8802 11.0654Z\" fill=\"currentColor\"/>"
  };
  NATIVE_OUTLINE_ICONS["builtin:customize"] = NATIVE_OUTLINE_ICONS["builtin:skills"];
  const PROJECT_SECTION_LABELS = ["projects", "项目"];
  const TASK_SECTION_LABELS = ["tasks", "任务", "chats", "对话"];
  const SEND_LABELS = ["send", "发送", "傳送"];
  const NATIVE_WORKTREE_LABELS = ["新建本地工作树", "新增本機工作樹", "new local worktree"];
  const PANEL_ROUTE_STATE = "__codexPanel";

  const previous = window[SENTINEL_KEY];
  if (previous?.sourceHash === SOURCE_HASH && previous.hostCapability === HOST_CAPABILITY && typeof previous.refresh === "function") {
    previous.refresh();
    return;
  }
  try {
    previous?.destroy?.();
  } catch (_) {}

  let entry = null;
  let entryLabel = null;
  let entryInRail = false;
  let page = null;
  let frame = null;
  let dragRegion = null;
  let noDragLeft = null;
  let noDragRight = null;
  let status = null;
  let frameOrigin = "";
  let panelOrigin = "";
  let framePanelUrl = "";
  let frameCapability = "";
  let frameChallenge = "";
  let frameReady = false;
  let frameReadyWaiters = new Set();
  let hostRequests = new Map();
  let hostRequestSequence = 0;
  let hostHeartbeatAt = 0;
  let observer = null;
  let reattachTimer = null;
  let hostContextTimer = null;
  let lastFocusedElement = null;
  let hostContextSnapshot = null;
  let codexProjectMetadata = new Map();
  let openGeneration = 0;
  let pendingThreadCreation = null;
  const taskPanelFailures = new Set();
  let pendingThreadAssociation = null;
  let nativeClaimPollInFlight = false;
  let lastNativeThreadId = "";
  let nativeNavigator = null;
  let detachNativeNavigation = null;
  let lastNativeLocation = null;
  let lastChatLocation = null;
  const panelLocationKeys = new Set(previous?.sourceHash === SOURCE_HASH ? previous.panelLocationKeys : []);
  let pendingPanelNavigation = false;
  let pendingPanelClose = null;
  let lastNativeProjectId = "";
  let currentCodexUser = null;
  let accountNeedsConfirmation = false;
  let suspendedNativeBrowserPanel = null;
  let active = false;
  let destroyed = false;
  let hideUsageBanner = false;
  let showThreadUsage = false;
  let threadUsageAboveComposer = false;
  let usageDotMatrix = true;
  let usageAnimationMode = "smooth";
  let usageAnimationMinSpeed = 5;
  let usageAnimationMaxSpeed = 40;
  let quickPhrasesPanel = null;
  let quickPhrasesDialog = null;
  let quickPhrasesRepositoryPicker = null;
  let quickPhrasesEditor = null;
  let disposeQuickPhraseLabels = null;
  let quickPhraseLabelsController = null;
  let quickPhraseSending = false;
  let quickPhraseErrorTimer = null;
  let quickPhrasesSyncFrame = 0;
  let quickPhrasesProjectId = "";
  let quickPhrasesProjectRevision = 0;
  let quickPhrasesWorkspaceLookup = null;
  let repositoryBranchPrefixDialog = null;

  function isExhaustedUsageBanner(banner) {
    const fiberKey = Object.keys(banner).find((key) => key.startsWith("__reactFiber$"));
    const propsKey = Object.keys(banner).find((key) => key.startsWith("__reactProps$"));
    let owner = banner[fiberKey];
    if (owner?.alternate && owner.alternate.memoizedProps === banner[propsKey]) owner = owner.alternate;
    // Read the owning banner's business type, not localized text or minified component names.
    for (let fiber = owner; fiber; fiber = fiber.return) {
      if (fiber.stateNode instanceof Element && fiber.stateNode !== banner) break;
      const type = fiber.memoizedProps?.banner?.banner_type;
      if (typeof type === "string") {
        return /^(?:pro|plus|plus_gpt6|prolite|free_trial|go_trial|free_or_go|business|cbp|legacy)_rate_limit_reached$/.test(type)
          || /^(?:workspace_member|workspace_owner)_(?:usage_limit_reached|credits_depleted)$/.test(type);
      }
    }
    return false;
  }

  function syncUsageBannerVisibility() {
    document.querySelectorAll("aside").forEach((banner) => {
      banner.toggleAttribute(USAGE_BANNER_HIDDEN_ATTRIBUTE, hideUsageBanner && isExhaustedUsageBanner(banner));
    });
  }

  function persistPendingThreadAssociation() {
    try {
      if (!pendingThreadAssociation) {
        window.localStorage.removeItem(PENDING_THREAD_ASSOCIATION_KEY);
        return;
      }
      window.localStorage.setItem(PENDING_THREAD_ASSOCIATION_KEY, JSON.stringify({
        taskId: pendingThreadAssociation.taskId,
        identifier: pendingThreadAssociation.identifier,
        existingThreadIds: [...pendingThreadAssociation.existingThreadIds],
        title: pendingThreadAssociation.title,
        projectId: pendingThreadAssociation.projectId,
        codexHostId: pendingThreadAssociation.codexHostId,
        workspacePath: pendingThreadAssociation.workspacePath,
        executionPreparation: pendingThreadAssociation.executionPreparation,
        planningPreparation: pendingThreadAssociation.planningPreparation,
        useWorktree: pendingThreadAssociation.useWorktree,
        threadId: pendingThreadAssociation.threadId,
        previousTurnId: pendingThreadAssociation.previousTurnId,
        developmentContext: pendingThreadAssociation.developmentContext,
        submitted: pendingThreadAssociation.submitted,
        expiresAt: pendingThreadAssociation.expiresAt,
      }));
    } catch {}
  }

  function setPendingThreadAssociation(value) {
    pendingThreadAssociation = value;
    persistPendingThreadAssociation();
  }

  function restorePendingThreadAssociation() {
    try {
      const stored = JSON.parse(window.localStorage.getItem(PENDING_THREAD_ASSOCIATION_KEY) || "null");
      if (
        typeof stored?.taskId !== "string"
        || typeof stored?.identifier !== "string"
        || !Array.isArray(stored?.existingThreadIds)
        || typeof stored?.expiresAt !== "number"
        || stored.expiresAt <= Date.now()
      ) {
        window.localStorage.removeItem(PENDING_THREAD_ASSOCIATION_KEY);
        return;
      }
      pendingThreadAssociation = {
        ...stored,
        title: typeof stored.title === "string" && stored.title.trim()
          ? stored.title.trim()
          : stored.identifier,
        composer: null,
        existingThreadIds: new Set(stored.existingThreadIds),
        confirming: false,
      };
    } catch {
      window.localStorage.removeItem(PENDING_THREAD_ASSOCIATION_KEY);
    }
  }

  restorePendingThreadAssociation();

  function hostText(chinese, english) {
    const language = (document.documentElement.lang || navigator.language).trim().replaceAll("_", "-").toLowerCase();
    return language === "zh" || language.startsWith("zh-") ? chinese : english;
  }

  function normalizedLabel(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function isInteractiveElement(element) {
    const rect = element?.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(element);
    const opacity = Number.parseFloat(style.opacity);
    if (
      style.display === "none"
      || style.visibility === "hidden"
      || style.visibility === "collapse"
      || style.pointerEvents === "none"
      || (Number.isFinite(opacity) && opacity <= 0)
    ) return false;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(hit && (hit === element || element.contains(hit)));
  }

  function normalizeThreadId(value) {
    return String(value || "").trim().replace(/^(?:local|cloud):/i, "");
  }

  function resolvePanelUrl() {
    const configuredValue = typeof window.__CODEX_PANEL_URL__ === "string"
      ? window.__CODEX_PANEL_URL__
      : window.__CODEX_TASKBOARD_URL__;
    const configured = typeof configuredValue === "string" ? configuredValue.trim() : "";
    try {
      const url = new URL(configured || DEFAULT_PANEL_URL);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("Unsupported panel URL protocol");
      }
      if (!url.searchParams.has("host")) url.searchParams.set("host", "codex");
      return url;
    } catch (_) {
      return new URL(DEFAULT_PANEL_URL);
    }
  }

  function installStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const selectedNativeDestination = `[aria-current="page"]:not([data-sidebar-destination="${NATIVE_PANEL_DESTINATION_ID}"])`;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.setAttribute(OWNED_ATTRIBUTE, "true");
    style.textContent = `
      #${QUICK_PHRASES_ID}, .codex-panel-phrases-dialog {
        color: var(--color-token-foreground, CanvasText); font: inherit; font-size: 14px; line-height: 1.5;
      }
      #${QUICK_PHRASES_ID} { overflow: auto; min-height: 0; flex: 0 1 auto; padding: 16px; box-sizing: border-box; -webkit-app-region: no-drag; }
      #${QUICK_PHRASES_ID}[hidden] { display: none; }
      .codex-panel-phrases-heading { display: flex; align-items: center; gap: 7px; list-style: none; }
      .codex-panel-phrases-heading::-webkit-details-marker { display: none; }
      #${QUICK_PHRASES_ID}[open] .codex-panel-phrases-chevron { transform: rotate(90deg); }
      .codex-panel-phrases-heading h2 { margin: 0; font-size: 14px; font-weight: 500; }
      .codex-panel-phrases-heading svg { width: 16px; height: 16px; flex: none; }
      .codex-panel-phrases-config { margin-left: auto; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--color-token-text-secondary, GrayText); font: inherit; font-size: 12px; }
      .codex-panel-phrases-hint { margin: 4px 0 12px; color: var(--color-token-text-secondary, GrayText); font-size: 12px; }
      .codex-panel-phrases-action { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; margin: 12px 0; color: var(--color-token-text-secondary, GrayText); font-size: 12px; }
      .codex-panel-phrases-action-description { grid-column: 1 / -1; margin: 0; line-height: 1.6; }
      .codex-panel-phrases-action-switch { display: grid; place-items: center; flex: none; width: 40px; height: 40px; padding: 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; }
      .codex-panel-phrases-action-switch:hover { background: var(--color-token-bg-tertiary, light-dark(#eee, #353535)); }
      .codex-panel-phrases-action-switch:focus-visible { outline: 2px solid var(--color-token-border, Highlight); outline-offset: 2px; }
      .codex-panel-phrases-action-switch svg { width: 16px; height: 16px; }
      .codex-panel-phrases-list { display: grid; gap: 7px; }
      .codex-panel-phrase { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 0; border-radius: 9px; background: var(--color-token-bg-secondary, light-dark(#f8f8f8, #292929)); color: inherit; font: inherit; text-align: left; }
      .codex-panel-phrase:hover, .codex-panel-phrases-config:hover { background: var(--color-token-bg-tertiary, light-dark(#eee, #353535)); }
      .codex-panel-phrase > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .codex-panel-phrase > svg { width: 14px; height: 14px; flex: none; color: var(--color-token-text-secondary, GrayText); }
      .codex-panel-phrase:disabled { opacity: .5; }
      .codex-panel-phrases-status { min-height: 18px; margin: 10px 0 0; color: var(--color-token-text-secondary, GrayText); font-size: 12px; overflow-wrap: anywhere; }
      #${QUICK_PHRASES_ID} .codex-panel-phrases-status { min-height: 0; overflow: hidden; }
      #${QUICK_PHRASES_ID} .codex-panel-phrases-status:empty { display: none; }
      .codex-panel-phrases-dialog { width: min(440px, calc(100vw - 32px)); margin: auto; padding: 24px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 18px; background: var(--color-token-main-surface-primary, Canvas); -webkit-app-region: no-drag; }
      .codex-panel-phrases-dialog::backdrop { background: rgb(0 0 0 / .3); }
      .codex-panel-phrases-dialog h2 { margin: 0 0 6px; font-size: 18px; font-weight: 500; }
      .codex-panel-phrases-dialog header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .codex-panel-phrases-other { padding: 4px 0; border: 0; background: transparent; color: var(--color-token-text-secondary, GrayText); font: inherit; font-size: 12px; }
      .codex-panel-phrases-repositories { display: grid; gap: 6px; max-height: 50vh; margin-top: 16px; overflow-y: auto; }
      .codex-panel-phrases-repositories button { display: grid; gap: 3px; padding: 10px 12px; border: 0; border-radius: 8px; background: var(--color-token-bg-secondary, light-dark(#f8f8f8, #292929)); color: inherit; font: inherit; text-align: left; overflow-wrap: anywhere; }
      .codex-panel-phrases-repositories small { color: var(--color-token-text-secondary, GrayText); font-size: 11px; }
      .codex-panel-phrases-dialog label { display: block; margin: 18px 0 8px; }
      .codex-panel-phrases-tabs { display: flex; gap: 20px; margin: 16px 0 12px; overflow-x: auto; border-bottom: 1px solid var(--color-token-border, light-dark(#ddd, #444)); }
      .codex-panel-phrases-tabs button { flex: 0 0 auto; max-width: 240px; min-width: 0; margin-bottom: -1px; padding: 8px 0 10px; overflow: hidden; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--color-token-text-secondary, GrayText); font: inherit; white-space: nowrap; text-overflow: ellipsis; }
      .codex-panel-phrases-tabs button[aria-selected="true"] { border-bottom-color: var(--color-token-foreground, CanvasText); color: var(--color-token-foreground, CanvasText); }
      .codex-panel-phrases-editor { box-sizing: border-box; min-height: 210px; max-height: 40vh; overflow-y: auto; padding: 12px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 10px; line-height: 1.9; }
      .codex-panel-phrases-editor > .ProseMirror { min-height: 184px; outline: none; white-space: pre-wrap; overflow-wrap: anywhere; }
      .codex-panel-phrases-editor p { margin: 0; }
      .codex-panel-phrases-commands { position: fixed; z-index: 1; width: 320px; max-height: 210px; overflow-y: auto; padding: 5px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 10px; background: var(--color-token-main-surface-primary, Canvas); box-shadow: 0 8px 24px rgb(0 0 0 / .15); }
      .codex-panel-phrases-commands button { display: block; width: 100%; padding: 7px 9px; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; text-align: left; }
      .codex-panel-phrases-commands button[aria-selected="true"] { background: var(--color-token-main-surface-secondary, light-dark(#f3f3f3, #333)); }
      .codex-panel-phrases-commands small { display: block; margin-top: 2px; color: var(--color-token-text-secondary, GrayText); font-size: 11px; }
      .codex-panel-phrases-commands p { margin: 8px; font-size: 12px; color: var(--color-token-text-secondary, GrayText); }
      .codex-panel-phrases-apply { margin-top: 10px; padding: 0; border: 0; background: transparent; color: var(--color-token-text-secondary, GrayText); font: inherit; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
      .codex-panel-phrases-apply-options { display: grid; gap: 6px; max-height: 45vh; overflow-y: auto; }
      .codex-panel-phrases-apply-options label, .codex-panel-phrases-dialog .codex-panel-phrases-select-all { display: flex; align-items: flex-start; gap: 10px; margin: 0; padding: 10px 12px; border-radius: 8px; overflow-wrap: anywhere; }
      .codex-panel-phrases-apply-options label { background: var(--color-token-bg-secondary, light-dark(#f8f8f8, #292929)); }
      .codex-panel-phrases-apply-options input, .codex-panel-phrases-select-all input { flex: none; margin-top: 3px; accent-color: var(--color-token-foreground, CanvasText); }
      .codex-panel-phrases-dialog footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
      .codex-panel-phrases-dialog footer button { padding: 7px 14px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 8px; background: transparent; color: inherit; font: inherit; }
      .codex-panel-phrases-dialog button[type="submit"] { background: var(--color-token-foreground, CanvasText); color: var(--color-token-main-surface-primary, Canvas); }
      .codex-panel-repository-prefix-entry { display: block; margin-top: 10px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
      .codex-panel-repository-prefix { box-sizing: border-box; width: min(640px, calc(100vw - 32px)); }
      .codex-panel-repository-prefix select, .codex-panel-repository-prefix input { box-sizing: border-box; width: 100%; padding: 9px 11px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 8px; background: var(--color-token-main-surface-primary, Canvas); color: inherit; font: inherit; }
      .codex-panel-repository-prefix [hidden], .codex-panel-repository-prefix .codex-panel-phrases-status:empty { display: none; }
      .codex-panel-repository-prefix .codex-panel-repository-prefix-path { margin: 8px 0 0; color: var(--color-token-text-secondary, GrayText); font-size: 12px; overflow-wrap: anywhere; }
      .codex-panel-prefix-list { max-height: 45vh; margin-top: 20px; overflow-y: auto; container-type: inline-size; }
      .codex-panel-prefix-row { display: grid; grid-template-columns: minmax(0, 1fr) 176px 32px; align-items: center; gap: 12px; padding: 16px 0; }
      .codex-panel-prefix-row + .codex-panel-prefix-row { border-top: 1px solid var(--color-token-border, light-dark(#ddd, #444)); }
      .codex-panel-prefix-copy { display: grid; gap: 4px; min-width: 0; }
      .codex-panel-prefix-copy strong { font-size: 14px; font-weight: 500; overflow-wrap: anywhere; }
      .codex-panel-prefix-copy small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 11px; color: var(--color-token-text-secondary, GrayText); }
      .codex-panel-prefix-copy small:focus { white-space: normal; overflow-wrap: anywhere; }
      .codex-panel-repository-prefix .codex-panel-prefix-value { min-width: 0; padding: 9px 11px; font-size: 13px; }
      .codex-panel-prefix-remove { display: grid; place-items: center; width: 32px; height: 32px; padding: 8px; border: 0; border-radius: 7px; background: transparent; color: var(--color-token-text-secondary, GrayText); }
      .codex-panel-prefix-remove svg { width: 16px; height: 16px; }
      .codex-panel-prefix-remove:hover { color: var(--color-token-text-error, light-dark(#c22, #ff8b8b)); background: var(--color-token-bg-tertiary, light-dark(#eee, #353535)); }
      .codex-panel-prefix-remove:focus-visible, .codex-panel-prefix-copy small:focus-visible { outline: 2px solid var(--color-token-foreground, Highlight); outline-offset: 2px; }
      .codex-panel-prefix-add { padding: 6px 9px; border: 1px solid var(--color-token-border, light-dark(#ddd, #444)); border-radius: 7px; background: transparent; color: inherit; font: inherit; font-size: 12px; }
      @container (max-width: 470px) {
        .codex-panel-prefix-row { grid-template-columns: minmax(0, 1fr) 32px; gap: 12px; }
        .codex-panel-prefix-copy { grid-column: 1; grid-row: 1; }
        .codex-panel-prefix-remove { grid-column: 2; grid-row: 1; }
        .codex-panel-prefix-value { grid-column: 1 / -1; grid-row: 2; }
      }
      .codex-panel-usage-number-text { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .codex-panel-usage-line { display: flex; align-items: center; justify-content: center; flex: none; }
      /* Keep present queues open when the native exit style remains applied. */
      [data-codex-panel-queued-messages][data-composer-rail-item="present"] { grid-template-rows: 1fr !important; }
      [data-composer-footer-responsive]:has(> .codex-panel-usage-toolbar), [data-composer-rows]:has(> .codex-panel-usage-toolbar) { position: relative; }
      .codex-panel-usage-toolbar { grid-column: 1 / -1; justify-self: center; width: max-content; max-width: 100%; white-space: nowrap; }
      .codex-panel-usage-toolbar[data-inline] { position: absolute; grid-column: auto; left: var(--usage-controls-center-x); bottom: var(--usage-controls-bottom-offset); transform: translate(-50%, 50%); }
      .codex-panel-usage-separator { margin-inline: 12px; }
      @container composer-footer (max-width: 250px) { .codex-panel-usage-toolbar [data-usage-cache] > .codex-panel-usage-prefix { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); } }
      .codex-panel-usage-line > [data-usage-speed], .codex-panel-usage-line > [data-usage-cache] { display: inline-flex; align-items: center; }
      .codex-panel-usage-odometer { display: inline-flex; height: 14px; font-variant-numeric: tabular-nums; }
      .codex-panel-usage-reel { display: block; width: 0.64em; height: 14px; overflow: hidden; }
      .codex-panel-usage-reel[hidden] { display: none; }
      .codex-panel-usage-odometer[data-dot-matrix="true"] .codex-panel-usage-reel { width: 8.8px; }
      .codex-panel-usage-odometer > .codex-panel-usage-glyph { width: 3px; }
      .codex-panel-usage-track { display: block; transform: translateY(calc(var(--usage-offset, 1) * -14px)); }
      .codex-panel-usage-glyph { display: flex; align-items: center; justify-content: center; height: 14px; line-height: 14px; }
      .codex-panel-usage-glyph::before { content: attr(data-digit); }
      .codex-panel-usage-prefix { margin-right: 3px; }
      .codex-panel-usage-suffix { margin-left: 3px; }
      .codex-panel-usage-line [data-usage-cache] > .codex-panel-usage-suffix { margin-left: 4px; }
      .codex-panel-usage-dots { display: inline-flex; align-items: center; justify-content: center; gap: 4px; width: 20px; height: 14px; margin-inline: 2px; vertical-align: middle; }
      .codex-panel-usage-dots i { width: 2px; height: 2px; border-radius: 50%; background: currentColor; animation: codex-panel-usage-bounce 900ms ease-in-out infinite; }
      .codex-panel-usage-dots i:nth-child(2) { animation-delay: 120ms; }
      .codex-panel-usage-dots i:nth-child(3) { animation-delay: 240ms; }
      @keyframes codex-panel-usage-bounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-2px); } }
      @media (prefers-reduced-motion: reduce) { .codex-panel-usage-dots i { animation: none; } }
      #${ENTRY_ID}:not([aria-current="page"]) {
        color: var(--button-text-color, var(--color-token-foreground, inherit));
      }
      #${ENTRY_ID}[aria-current="page"] {
        background: var(--color-token-list-hover-background, color-mix(in srgb, currentColor 8%, transparent));
        color: var(--color-token-foreground, inherit);
      }
      #${ENTRY_ID}:focus-visible {
        outline: 2px solid var(--color-token-border, Highlight);
        outline-offset: 2px;
      }
      [${HOST_ATTRIBUTE}="true"] {
        position: relative !important;
        pointer-events: none !important;
      }
      [${USAGE_BANNER_HIDDEN_ATTRIBUTE}] {
        display: none !important;
      }
      [${HIDDEN_ATTRIBUTE}="true"] {
        visibility: hidden !important;
        pointer-events: none !important;
      }
      [${HOST_ATTRIBUTE}="true"] nav[data-app-navigation-rail] {
        visibility: visible !important;
        pointer-events: auto !important;
      }
      [data-codex-panel-rail] > [data-sidebar-navigation-root] {
        --padding-row-x: 7px;
        --icon-leading-size: 20px;
        --padding-row-cell-x: calc((36px - var(--icon-leading-size)) / 2);
      }
      [data-codex-panel-rail] [data-sidebar-navigation-root] .icon-leading-slot svg {
        width: 20px;
        height: 20px;
      }
      [data-codex-panel-rail-footer] {
        flex: none;
        margin-top: auto;
        padding-block: 8px;
      }
      [data-codex-panel-rail-footer] .h-toolbar,
      [data-codex-panel-rail-footer] .h-toolbar > .flex {
        flex-direction: column-reverse;
        height: auto;
        padding-inline: 0;
        gap: 8px;
      }
      [data-codex-panel-rail-footer] .sidebar-item {
        width: 36px;
        height: 36px;
      }
      [data-app-shell-workspace-row]:has(> [data-codex-panel-rail]) [data-app-shell-surface-backing] {
        margin-inline-start: var(--codex-panel-rail-width);
      }
      [data-app-shell-workspace-row]:has(> [data-codex-panel-rail]) [data-testid="app-shell-floating-left-panel"] {
        /* 移动整个浮层，避免原生 ::before 的鼠标响应区盖住图标。 */
        left: var(--codex-panel-rail-width);
      }
      [data-app-shell-frame]:has([data-codex-panel-can-toggle="false"]) [data-app-shell-sidebar-trigger="true"] {
        display: none;
      }
      [data-app-shell-frame][data-app-shell-application-menu-bar="false"]
        [data-app-shell-workspace-row]:has(> [data-codex-panel-rail])
        > [data-app-shell-leading-sidebar] [data-plugin-contextual-sidebar] {
        padding-block-start: var(--app-shell-titlebar-height);
      }
      /* Codex gives contextual panes their own column beside the main content. */
      [data-app-shell-workspace-row]:is([${HOST_ATTRIBUTE}="true"], :has([${HOST_ATTRIBUTE}="true"])) > [data-app-shell-leading-sidebar] {
        display: none !important;
      }
      /* Preserve the native titlebar's drag shell, not its task-specific content. */
      [${HOST_ATTRIBUTE}="true"] [data-app-shell-titlebar="true"] {
        visibility: visible !important;
      }
      [${HOST_ATTRIBUTE}="true"] [data-app-shell-main-titlebar="true"] {
        visibility: hidden !important;
      }
      :root[data-codex-panel-open="true"] nav[data-app-navigation-rail] button[data-selected]:not(#${ENTRY_ID}):not(:hover) {
        color: var(--button-text-color) !important;
      }
      :root[data-codex-panel-open="true"] nav[data-app-navigation-rail] button[data-selected]:not(#${ENTRY_ID}):not(:hover)::before {
        opacity: 0 !important;
      }
      :root[data-codex-panel-open="true"] :is(#app-shell-sidebar, [data-codex-panel-rail])
        .sidebar-item:is(${selectedNativeDestination}, :has(> ${selectedNativeDestination})):not(:hover) {
        background-color: transparent !important;
        color: var(--color-text) !important;
      }
      :root[data-codex-panel-open="true"] #app-shell-sidebar
        [data-app-action-sidebar-thread-row][data-app-action-sidebar-thread-selected="true"]:not(:hover, [data-file-drop-active="true"]) {
        background-color: transparent !important;
      }
      #${ENTRY_ID} [data-panel-icon="filled"] {
        display: none;
      }
      #${ENTRY_ID}[data-selected] [data-panel-icon="outline"] {
        display: none;
      }
      #${ENTRY_ID}[data-selected] [data-panel-icon="filled"] {
        display: initial;
      }
      /* Keep React's SVG node and the native button's focus-ring pseudo-element. */
      :root[data-codex-panel-open="true"] button[data-selected][${NATIVE_ICON_ATTRIBUTE}] svg {
        background: currentColor;
        mask: var(--codex-panel-native-icon) center / contain no-repeat;
      }
      :root[data-codex-panel-open="true"] button[data-selected][${NATIVE_ICON_ATTRIBUTE}] svg > * {
        visibility: hidden;
      }
      #${PAGE_ID} {
        position: absolute;
        top: var(--app-shell-titlebar-height, 0px);
        right: 0;
        bottom: 0;
        left: 0;
        z-index: 1;
        border-radius: var(--radius-xl-base, 0px);
        min-width: 0;
        min-height: 0;
        overflow: hidden;
        background: Canvas;
        color: CanvasText;
        pointer-events: auto;
      }
      #${PAGE_ID}[hidden] {
        display: none !important;
      }
      #${FRAME_ID} {
        display: block;
        width: 100%;
        height: 100%;
        border: 0;
        background: Canvas;
      }
      #${FRAME_ID}[hidden] {
        display: none !important;
      }
      #${DRAG_REGION_ID} {
        position: absolute;
        z-index: 2;
        background: transparent;
        pointer-events: none;
        -webkit-app-region: drag;
      }
      #${NO_DRAG_LEFT_ID},
      #${NO_DRAG_RIGHT_ID} {
        position: absolute;
        z-index: 2;
        background: transparent;
        pointer-events: none;
        -webkit-app-region: no-drag;
      }
      #${DRAG_REGION_ID}[hidden],
      #${NO_DRAG_LEFT_ID}[hidden],
      #${NO_DRAG_RIGHT_ID}[hidden] {
        display: none !important;
      }
      #${STATUS_ID} {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        padding: 24px;
        color: var(--color-token-text-secondary, color-mix(in srgb, CanvasText 60%, transparent));
        font: 13px/1.5 system-ui, sans-serif;
        text-align: center;
      }
      #${STATUS_ID}[hidden] {
        display: none !important;
      }
      #${STATUS_ID} button {
        margin-top: 10px;
        border: 1px solid var(--color-token-border, color-mix(in srgb, CanvasText 16%, transparent));
        border-radius: 7px;
        padding: 5px 10px;
        background: var(--color-token-main-surface-secondary, Canvas);
        color: var(--color-token-foreground, CanvasText);
        cursor: pointer;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function buttonMatches(button, labels) {
    if (!button) return false;
    const text = normalizedLabel(button.textContent || button.getAttribute("aria-label"));
    return labels.includes(text);
  }

  function findReferenceButton() {
    // 新版可能保留多个侧边栏；跳过隐藏或 inert 的旧节点，不能只检查第一个。
    const available = (node) => !node.closest("[inert], [hidden]")
      && node.getBoundingClientRect().height > 0;
    const rail = Array.from(document.querySelectorAll("nav[data-app-navigation-rail]")).find(available);
    const explore = Array.from(rail?.querySelectorAll("button") || []).find((button) =>
      button.getAttribute(OWNED_ATTRIBUTE) !== "true" && buttonMatches(button.querySelector(".sr-only"), EXPLORE_LABELS));
    if (explore) return explore;
    const sidebar = Array.from(document.querySelectorAll("[data-slate-sidebar-content]"))
      .find(available);
    const destinations = Array.from(sidebar?.querySelectorAll("[data-sidebar-destination]") || [])
      .filter((node) => node.getAttribute(OWNED_ATTRIBUTE) !== "true"
        && available(node));
    if (destinations.length > 0) {
      return destinations.find((node) => buttonMatches(node, PLUGIN_LABELS)) || destinations.at(-1);
    }
    const scroll = Array.from((sidebar || document).querySelectorAll("[data-app-action-sidebar-scroll]"))
      .find(available);
    const buttons = Array.from(scroll?.querySelectorAll('button, a.sidebar-item, [role="button"].sidebar-item') || [])
      .filter((button) => button.getAttribute(OWNED_ATTRIBUTE) !== "true" && available(button));
    const plugin = buttons.find((button) => buttonMatches(button, PLUGIN_LABELS));
    if (plugin) return plugin;

    const firstSection = scroll?.querySelector("[data-app-action-sidebar-section]");
    const sectionTop = firstSection?.getBoundingClientRect().top;
    const reference = buttons.filter((button) => {
      const rect = button.getBoundingClientRect();
      return rect.height > 0
        && rect.bottom <= sectionTop;
    }).at(-1);
    if (reference) return reference;

    // Free 账号可能没有插件、宠物或 destination 行；仅在主侧边栏内借用新聊天入口。
    const root = sidebar || Array.from(document.querySelectorAll("aside")).find(available);
    return Array.from(root?.querySelectorAll('button, a, [role="button"]') || [])
      .find((node) => node.getAttribute(OWNED_ATTRIBUTE) !== "true"
        && available(node)
        && buttonMatches(node, ["新聊天", "新对话", "新增聊天", "新對話", "new chat", "new thread"])) || null;
  }

  function replaceEntryIcon(button) {
    const slot = button.querySelector(".icon-leading-slot");
    let icon = button.querySelector("svg");
    // 参考行可能使用宠物头像而非 SVG；清空整个图标槽，避免继承头像与动画。
    if (slot) {
      icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("class", "icon-leading");
      slot.replaceChildren(icon);
    }
    // 无独立文字节点的参考行会被替换为纯文字，仍需补上自己的图标。
    if (!icon) {
      icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("class", "icon-leading");
      icon.setAttribute("width", "20");
      icon.setAttribute("height", "20");
      button.prepend(icon);
    }
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.8");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.innerHTML = `
      <g data-panel-icon="outline">
        <rect x="3.5" y="4" width="17" height="16" rx="2.5"></rect>
        <path d="M9 4v16M14.5 8h2.5M14.5 12h2.5M14.5 16h2.5"></path>
      </g>
      <path data-panel-icon="filled" fill="currentColor" stroke="none" fill-rule="evenodd"
        d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm-1 3v12a1 1 0 0 0 1 1h2V5H6a1 1 0 0 0-1 1Zm8 1v2h5V7h-5Zm0 4v2h5v-2h-5Zm0 4v2h5v-2h-5Z"></path>
    `;
  }

  function createEntry(reference) {
    const button = reference.cloneNode(true);
    button.id = ENTRY_ID;
    button.type = "button";
    button.removeAttribute("disabled");
    button.removeAttribute("aria-haspopup");
    button.removeAttribute("aria-expanded");
    button.removeAttribute("aria-controls");
    button.removeAttribute("aria-describedby");
    button.removeAttribute("data-state");
    button.removeAttribute("href");
    button.removeAttribute("aria-labelledby");
    button.removeAttribute("aria-current");
    for (const name of button.getAttributeNames()) {
      if (name.startsWith("data-app-action-") || name.startsWith("data-sidebar-") || name.startsWith("data-slate-sidebar-")) button.removeAttribute(name);
    }
    button.setAttribute("role", "button");
    button.setAttribute("tabindex", "0");
    button.setAttribute(OWNED_ATTRIBUTE, "true");
    button.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    button.querySelectorAll("span.absolute.end-0.top-0").forEach((node) => node.remove());
    const label = button.querySelector(".sr-only") || button.querySelector(".text-fade-truncate")
      || Array.from(button.querySelectorAll("span")).find((node) => buttonMatches(node, PLUGIN_LABELS));
    if (label) {
      // 导航栏沿用本地图标容器；展开侧栏只保留图标和文字，去掉原生提示点。
      if (!reference.closest("nav[data-app-navigation-rail]")) {
        const icon = button.querySelector(".icon-leading-slot") || button.querySelector("svg");
        button.replaceChildren(...(icon ? [icon, label] : [label]));
      }
    } else {
      button.replaceChildren(document.createElement("span"));
    }
    entryLabel = label || button.firstElementChild;
    syncEntryText(button);
    replaceEntryIcon(button);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // 沿用原生返回路径，收起面板时恢复打开前的页面。
      if (active) leavePanel();
      else openPanel();
    });
    if (button.tagName !== "BUTTON") {
      button.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        button.click();
      });
    }
    return button;
  }

  function syncEntryText(button = entry) {
    if (!button) return;
    const label = hostText("任务面板", "Panel");
    const isOpen = button.getAttribute("aria-current") === "page";
    const ariaLabel = isOpen ? hostText("关闭任务面板", "Close Panel") : hostText("打开任务面板", "Open Panel");
    const title = isOpen ? ariaLabel : label;
    // 观察器也监听入口属性；只有文案变化时才写入，避免持续触发刷新。
    if (button.getAttribute("aria-label") !== ariaLabel) button.setAttribute("aria-label", ariaLabel);
    if (button.getAttribute("title") !== title) button.setAttribute("title", title);
    if (entryLabel && entryLabel.textContent !== label) entryLabel.textContent = label;
  }

  function syncEntryState() {
    window.__codexPanelSidebarEntryV1__?.setOpen(active);
    window.__codexPanelSidebarLayoutV1__?.setSidebarLocation?.(active ? null : lastNativeLocation);
    if (!entry) return;
    if (entry.hasAttribute("data-selected") !== active) {
      entry.toggleAttribute("data-selected", active);
    }
    if (active && entry.getAttribute("aria-current") !== "page") {
      entry.setAttribute("aria-current", "page");
    } else if (!active && entry.hasAttribute("aria-current")) {
      entry.removeAttribute("aria-current");
    }
    syncEntryText();
  }

  function ensureEntry() {
    if (destroyed || !document.body) return;
    installStyles();
    if (window.__codexPanelSidebarEntryV1__?.registered) {
      entry?.remove();
      entry = null;
      entryLabel = null;
      syncEntryState();
      return;
    }
    const reference = findReferenceButton();
    if (!reference?.parentElement) return;
    // 新聊天按钮可能只是横向行的一部分；在整行之后挂载，不能挤入快速聊天所在的行内。
    const row = reference.parentElement.closest(".sidebar-item") || reference;
    const inRail = Boolean(reference.closest("nav[data-app-navigation-rail]"));
    // 原生布局切换时重新借用对应样式，避免带文字的侧栏入口撑宽图标导航栏。
    if (!entry || entryInRail !== inRail) {
      entry?.remove();
      entry = createEntry(reference);
      entryInRail = inRail;
    }
    entry.style.height = row !== reference ? "var(--nav-item-height, var(--height-token-row, 36px))" : "";
    entry.style.flex = row !== reference ? "none" : "";
    entry.style.width = row !== reference ? "100%" : "";
    if (reference.closest("nav[data-app-navigation-rail]")) {
      if (entry.parentElement !== reference.parentElement || entry.nextElementSibling !== reference) {
        reference.before(entry);
      }
    } else if (entry.parentElement !== row.parentElement || entry.previousElementSibling !== row) {
      row.after(entry);
    }
    syncEntryState();
  }

  const pageViewportSelector = 'main[data-app-shell-main-surface="default"], [data-app-shell-main-content-layout]';

  function findPageHost() {
    // 新版 Codex 保留多个隐藏工作区；面板打开后原内容被隐藏，继续复用已挂载的区域。
    const viewport = Array.from(document.querySelectorAll(
      `:is(${pageViewportSelector}):not([data-app-shell-active-page="false"], [data-app-shell-active-page="false"] *, [inert], [inert] *, [hidden], [hidden] *)`,
    ))
      .find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return (rect.width > 0 && rect.height > 0)
          || (page?.isConnected && page.parentElement === candidate.parentElement);
      });
    if (!viewport) return null;
    const direct = viewport.querySelector("[data-app-shell-main-pane], .app-shell-main-content-frame");
    if (direct) return direct;
    const viewportRect = viewport.getBoundingClientRect();
    return Array.from(viewport.children).find((candidate) => {
      const rect = candidate.getBoundingClientRect();
      return rect.width >= viewportRect.width * 0.8
        && rect.height >= viewportRect.height * 0.7;
    }) || null;
  }

  function findPageMount() {
    const frameHost = findPageHost();
    const viewport = frameHost?.closest?.(pageViewportSelector);
    const workspace = viewport?.closest("[data-app-shell-workspace-row]");
    const rail = workspace?.querySelector("nav[data-app-navigation-rail]");
    const main = viewport?.closest("main");
    const surface = rail ? workspace : viewport === main ? main : viewport?.parentElement;
    if (!frameHost || !viewport || !surface || (!rail && !surface.closest("main"))) return null;
    return { frameHost, surface, rail };
  }

  function syncNativeRailIcons() {
    document.querySelectorAll('nav[data-app-navigation-rail] [data-sidebar-destination]')
      .forEach((button) => {
        const body = NATIVE_OUTLINE_ICONS[button.getAttribute("data-sidebar-destination")];
        if (!body || button.hasAttribute(NATIVE_ICON_ATTRIBUTE)) return;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">${body}</svg>`;
        button.style.setProperty("--codex-panel-native-icon", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
        button.setAttribute(NATIVE_ICON_ATTRIBUTE, "outline");
      });
  }

  function restoreNativeRailIcons() {
    document.querySelectorAll(`button[${NATIVE_ICON_ATTRIBUTE}]`).forEach((button) => {
      button.removeAttribute(NATIVE_ICON_ATTRIBUTE);
      button.style.removeProperty("--codex-panel-native-icon");
    });
  }

  function currentTheme() {
    const root = document.documentElement;
    const explicit = String(root.dataset.theme || root.getAttribute("data-color-theme") || "").toLowerCase();
    if (explicit.includes("dark") || root.classList.contains("dark")) return "dark";
    if (explicit.includes("light") || root.classList.contains("light")) return "light";
    try {
      return window.getComputedStyle(root).colorScheme.includes("dark") ? "dark" : "light";
    } catch (_) {
      return "light";
    }
  }

  function threadIdFromLocation() {
    // 原生路由先于侧栏更新，窗口 URL 在新版中一直停留在 index.html。
    const routeMatch = nativeNavigator?.location?.pathname?.match(/^\/local\/([^/]+)$/);
    if (routeMatch) return normalizeThreadId(decodeURIComponent(routeMatch[1]));
    const activeId = normalizeThreadId(activeThreadRow()?.getAttribute("data-app-action-sidebar-thread-id"));
    if (activeId) return activeId;
    const source = `${window.location.pathname || ""}${window.location.search || ""}${window.location.hash || ""}`;
    const match = source.match(/(?:session|conversation|thread)(?:\/|=|:|-)([A-Za-z0-9_.-]+)/i)
      || source.match(/\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:[/?#]|$)/)
      || source.match(/\/([A-Za-z0-9_-]{24,})(?:[/?#]|$)/);
    return match ? decodeURIComponent(match[1]) : "";
  }

  function activeThreadRow() {
    const rows = Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"));
    return rows.find((row) => row.getAttribute("data-app-action-sidebar-thread-active") === "true")
      || rows.find((row) => ["page", "true"].includes(row.getAttribute("aria-current")))
      || null;
  }

  let nativeDesktopServicesPromise;
  async function nativeDesktopServices() {
    if (!nativeDesktopServicesPromise) {
      nativeDesktopServicesPromise = (async () => {
        const runtime = window.__codexPanelRspack__;
        const reference = runtime?.nativeServices?.desktopServices;
        const isService = value => typeof value?.projectCatalog?.readSelection === "function"
          && typeof value.projectCatalog?.readLocalProjects === "function"
          && typeof value.projectCatalog?.readRemoteProjects === "function";
        const serviceFromExports = exports => [exports?.appServices, exports, ...Object.values(exports ?? {})].find(isService);
        if (reference) {
          const module = await runtime.loadModule(reference.id);
          const services = module[reference.exportName];
          if (isService(services)) return services;
        }
        const cached = Object.values(runtime?.require?.c ?? {})
          .map(module => serviceFromExports(module?.exports)).find(Boolean);
        if (cached) return cached;
        const urls = new Set([
          ...Array.from(document.querySelectorAll('script[type="module"][src],link[rel="modulepreload"][href]'))
            .map((node) => node.src || node.href),
        ]);
        const current = new URL(location.href);
        for (const url of urls) {
          const parsed = new URL(url, location.href);
          if (parsed.protocol !== current.protocol || parsed.host !== current.host) continue;
          let module;
          try { module = await import(url); } catch { continue; }
          const service = serviceFromExports(module) ?? Object.values(module.__webpack_require__?.c ?? {})
            .map(cached => serviceFromExports(cached?.exports)).find(Boolean);
          if (service) return service;
        }
        return null;
      })().catch(() => null).then(services => {
        if (!services) nativeDesktopServicesPromise = undefined;
        return services;
      });
    }
    return nativeDesktopServicesPromise;
  }

  async function requestNativeAppServer(hostId, request, timeoutMs, { allowLegacyMcp = false } = {}) {
    const services = await nativeDesktopServices();
    const server = services?.appServer;
    const bridge = window.electronBridge;
    let send;
    if (typeof server?.request === "function") {
      send = message => server.request(message);
    } else if ((typeof services?.appServerManagers?.openAccount === "function" || allowLegacyMcp)
      && typeof bridge?.sendMessageFromView === "function") {
      // Build 36969 通过 Electron 的消息接口把通用请求交给对应主机。
      send = message => bridge.sendMessageFromView({ type: "mcp-request", ...message });
    } else {
      return null;
    }
    return new Promise(resolve => {
      let settled = false;
      const finish = result => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener("message", receive, true);
        resolve(result);
      };
      // 共享窗口中的其他请求也会广播到这里，只消费当前主机和请求编号都相符的响应。
      const accept = (reply, event) => {
        if (reply?.type !== "mcp-response" || reply.hostId !== hostId || reply.message?.id !== request.id) return;
        event?.stopImmediatePropagation();
        const { error, result } = reply.message;
        finish(error
          ? { ok: false, error: error.message || "Codex App Server request failed", rpcError: error }
          : { ok: true, result });
      };
      const receive = event => accept(event.data, event);
      const timer = window.setTimeout(() => finish({
        ok: false, error: "Codex App Server request timed out", failure: "timeout",
      }), timeoutMs);
      window.addEventListener("message", receive, true);
      // 原生服务可能直接返回响应，也可能通过窗口事件异步交付。超时和异常都不能重发写请求。
      Promise.resolve().then(async () => {
        const reply = await send({
          hostId, request, priority: "interactive", source: "panel_thread_create",
          timeoutMs, expiresAtMs: Date.now() + timeoutMs,
        });
        try { accept(reply); } finally { reply?.[Symbol.dispose]?.(); }
      }).catch(error => finish({ ok: false, error: error?.message || String(error) }));
    });
  }

  async function requestNativeFetch(path, body) {
    // 新版已移除项目 fetch handler，直接复用原生目录服务并实时读取选择结果。
    if (path === "get-global-state") {
      const method = {
        "selected-project": "readSelection",
        "local-projects": "readLocalProjects",
        "remote-projects": "readRemoteProjects",
      }[body?.key];
      if (method) {
        const catalog = (await nativeDesktopServices())?.projectCatalog;
        if (catalog) return { value: await catalog[method]() };
      }
    }
    if (path === "active-workspace-roots") {
      const catalog = (await nativeDesktopServices())?.projectCatalog;
      if (catalog) {
        const selection = await catalog.readSelection();
        if (selection?.type === "local") {
          const projects = await catalog.readLocalProjects();
          return { roots: projects?.[selection.projectId]?.rootPaths ?? [] };
        }
        return { roots: [] };
      }
    }
    if (path === "workspace-root-options") {
      const roots = (await nativeDesktopServices())?.workspaceRoots;
      if (roots) return roots.read(crypto.randomUUID(), body);
    }
    const bridge = window.electronBridge;
    if (!bridge || typeof bridge.sendMessageFromView !== "function") return Promise.resolve(undefined);
    if (requestNativeFetch.nativeFetchUnavailable === true) return undefined;
    return new Promise((resolve) => {
      const requestId = `panel-native-fetch-${crypto.randomUUID()}`;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        window.removeEventListener("message", onMessage);
        resolve(value);
      };
      const onMessage = (event) => {
        const message = event.data;
        if (
          !message
          || typeof message !== "object"
          || message.type !== "fetch-response"
          || message.requestId !== requestId
        ) return;
        if (!Number.isInteger(message.status) || message.status < 200 || message.status >= 300) {
          finish(undefined);
          return;
        }
        try {
          finish(JSON.parse(message.bodyJsonString || "null"));
        } catch (_) {
          finish(undefined);
        }
      };
      const timeout = window.setTimeout(() => finish(undefined), 1_000);
      window.addEventListener("message", onMessage);
      try {
        const pending = bridge.sendMessageFromView({
          type: "fetch",
          requestId,
          method: "POST",
          url: `vscode://codex/${path}`,
          body: JSON.stringify(body),
        });
        if (pending && typeof pending.then === "function") {
          pending.then(undefined, error => {
            if (/HTTP fetch service/i.test(String(error?.message ?? error))) requestNativeFetch.nativeFetchUnavailable = true;
            finish(undefined);
          });
        }
      } catch (error) {
        if (/HTTP fetch service/i.test(String(error?.message ?? error))) requestNativeFetch.nativeFetchUnavailable = true;
        finish(undefined);
      }
    });
  }

  async function selectedNativeProjectId() {
    const selectedProject = (await requestNativeFetch(
      "get-global-state",
      { key: "selected-project" },
    ))?.value;
    return typeof selectedProject?.projectId === "string" ? selectedProject.projectId : "";
  }

  async function readCodexProjectMetadata() {
    const bootstrap = await window.electronBridge?.getInitialSidebarBootstrap?.();
    const entries = new Map(
      (Array.isArray(bootstrap?.globalStateEntries) ? bootstrap.globalStateEntries : [])
        .map((entry) => [entry?.key, entry?.value]),
    );
    const [currentLocalProjects, currentRemoteProjects] = await Promise.all([
      requestNativeFetch("get-global-state", { key: "local-projects" }),
      requestNativeFetch("get-global-state", { key: "remote-projects" }),
    ]);
    const metadata = new Map();
    const localProjects = currentLocalProjects === undefined
      ? entries.get("local-projects")
      : currentLocalProjects?.value;
    if (localProjects && typeof localProjects === "object" && !Array.isArray(localProjects)) {
      Object.entries(localProjects).forEach(([projectId, project]) => {
        const id = projectId.trim();
        const workspacePath = Array.isArray(project?.rootPaths)
          ? project.rootPaths.find((root) => typeof root === "string" && root.trim())?.trim()
          : "";
        if (!id) return;
        metadata.set(id, {
          projectKind: "local",
          hostId: "local",
          ...(workspacePath ? { workspacePath } : {}),
        });
      });
    }
    const remoteProjects = currentRemoteProjects === undefined
      ? entries.get("remote-projects")
      : currentRemoteProjects?.value;
    if (Array.isArray(remoteProjects)) {
      remoteProjects.forEach((project) => {
        const id = typeof project?.id === "string" ? project.id.trim() : "";
        const workspacePath = typeof project?.remotePath === "string"
          ? project.remotePath.trim()
          : "";
        const hostId = typeof project?.hostId === "string" ? project.hostId.trim() : "";
        if (!id || !workspacePath || !hostId) return;
        metadata.set(id, {
          projectKind: "remote",
          workspacePath,
          hostId,
          name: typeof project?.label === "string" && project.label.trim()
            ? project.label.trim()
            : id,
        });
      });
    }
    return metadata;
  }

  async function activeNativeWorkspaceRoots() {
    const response = await requestNativeFetch("active-workspace-roots", {});
    const roots = response?.roots;
    // Keep an unavailable endpoint distinct from a successful response with no
    // workspace roots. The latter must not be treated as a confirmed switch.
    return {
      available: Array.isArray(roots),
      roots: Array.isArray(roots) ? roots.filter((root) => typeof root === "string") : [],
    };
  }

  function normalizeNativeRootPath(value) {
    const path = String(value || "").trim();
    if (!path) return "";
    const windowsPath = /^[A-Za-z]:[\\/]/.test(path) || path.includes("\\");
    const normalizedSlashes = windowsPath ? path.replace(/\\/g, "/") : path;
    const withoutTrailingSlash = normalizedSlashes.replace(/\/+$/, "")
      || (normalizedSlashes.startsWith("/") ? "/" : normalizedSlashes);
    if (!windowsPath || !/^[A-Za-z]:/.test(withoutTrailingSlash)) return withoutTrailingSlash;
    return `${withoutTrailingSlash[0].toLowerCase()}${withoutTrailingSlash.slice(1)}`;
  }

  async function canonicalNativeRootPaths(roots) {
    const normalizedRoots = roots.map((root) => normalizeNativeRootPath(root));
    const response = await requestNativeFetch("workspace-root-options", {
      hostId: "local",
      canonicalizeRoots: roots,
    });
    const canonicalPathByRoot = response?.canonicalPathByRoot;
    if (!canonicalPathByRoot || typeof canonicalPathByRoot !== "object") return normalizedRoots;
    const canonicalRoots = roots.map((root) => (
      typeof canonicalPathByRoot[root] === "string"
        ? normalizeNativeRootPath(canonicalPathByRoot[root])
        : ""
    ));
    return canonicalRoots.every(Boolean) ? canonicalRoots : normalizedRoots;
  }

  function readCodexProjects(metadata = codexProjectMetadata) {
    const seen = new Set();
    const projects = Array.from(document.querySelectorAll("[data-app-action-sidebar-project-row]"))
      .flatMap((row) => {
        const id = row.getAttribute("data-app-action-sidebar-project-id")?.trim();
        const name = (
          row.getAttribute("data-app-action-sidebar-project-label")
          || row.getAttribute("aria-label")
          || ""
        ).trim();
        if (!id || !name || seen.has(id)) return [];
        seen.add(id);
        return [{ id, name, ...metadata.get(id) }];
      });
    for (const [id, project] of metadata) {
      if (project.projectKind !== "remote" || seen.has(id)) continue;
      projects.push({ id, ...project });
    }
    return projects;
  }

  function findProjectsSection() {
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-section-heading]"))
      .find((node) => PROJECT_SECTION_LABELS.includes(normalizedLabel(
        node.getAttribute("data-app-action-sidebar-section-heading") || node.textContent,
      )))
      ?.closest("[data-app-action-sidebar-section]") || null;
  }

  function findTasksSection() {
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-section]"))
      .find((section) => {
        const heading = section.querySelector("[data-app-action-sidebar-section-heading]");
        const label = heading?.getAttribute("data-app-action-sidebar-section-heading")
          || heading?.textContent
          || section.textContent;
        return TASK_SECTION_LABELS.includes(normalizedLabel(label));
      }) || null;
  }

  async function captureHostContext() {
    const todoProgress = nativeTodoProgress();
    const [selectedProjectId, metadata, currentUser] = await Promise.all([
      selectedNativeProjectId(),
      readCodexProjectMetadata(),
      requestHost("read-current-user"),
    ]);
    const user = await readCodexUser(typeof currentUser?.userId === "string" ? currentUser.userId : "");
    codexProjectMetadata = metadata;
    if (selectedProjectId) lastNativeProjectId = selectedProjectId;
    let projects = readCodexProjects();
    let section = findProjectsSection();
    const sectionDeadline = Date.now() + 1_200;
    while (!section && Date.now() < sectionDeadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      section = findProjectsSection();
    }
    const tasksSection = findTasksSection();
    const expandedSections = [section, tasksSection].filter((candidate) => (
      candidate?.getAttribute("data-app-action-sidebar-section-collapsed") === "true"
    ));
    expandedSections.forEach((candidate) => (
      candidate.querySelector("[data-app-action-sidebar-section-toggle]")?.click()
    ));
    if (expandedSections.length > 0) {
      const deadline = Date.now() + 1_200;
      do {
        await new Promise((resolve) => window.setTimeout(resolve, 40));
        projects = readCodexProjects();
      } while ((projects.length === 0 || !activeThreadRow()) && Date.now() < deadline);
    }
    const context = { ...readHostContext(projects, lastNativeProjectId), user };
    if (context.threadRunning && todoProgress) context.threadTodoProgress = todoProgress;
    expandedSections.forEach((candidate) => {
      if (candidate.isConnected && candidate.getAttribute("data-app-action-sidebar-section-collapsed") === "false") {
        candidate.querySelector("[data-app-action-sidebar-section-toggle]")?.click();
      }
    });
    return context;
  }

  function workspaceFromLocation() {
    try {
      const url = new URL(window.location.href);
      return url.searchParams.get("workspace") || url.searchParams.get("cwd") || "";
    } catch (_) {
      return "";
    }
  }

  function titlebarLeftInset() {
    if (!/Macintosh|Mac OS X/.test(navigator.userAgent)) return 0;
    if (nativeSidebarCollapsed()) return MACOS_TITLEBAR_SAFE_LEFT;
    const mount = findPageMount();
    const surfaceLeft = mount?.rail?.getBoundingClientRect().right ?? mount?.surface.getBoundingClientRect().left;
    if (!Number.isFinite(surfaceLeft)) return 0;
    return Math.max(0, Math.ceil(MACOS_TITLEBAR_SAFE_LEFT - surfaceLeft));
  }

  function nativeSidebarTrigger() {
    const triggers = Array.from(
      document.querySelectorAll('[data-app-shell-sidebar-trigger="true"]'),
    );
    return triggers.find((trigger) => getComputedStyle(trigger).visibility !== "hidden")
      || triggers[0]
      || null;
  }

  function nativeSidebarCollapsed() {
    const label = normalizedLabel(nativeSidebarTrigger()?.getAttribute("aria-label"));
    return label.startsWith("显示") || label.startsWith("show ");
  }

  function sidebarThreadRow(threadId) {
    const normalizedThreadId = normalizeThreadId(threadId);
    if (!normalizedThreadId) return null;
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"))
      .find((candidate) => normalizeThreadId(
        candidate.getAttribute("data-app-action-sidebar-thread-id"),
      ) === normalizedThreadId) || null;
  }

  function nativeRunningThreadRow(preferredThreadId, preferredProjectId) {
    const rows = Array.from(document.querySelectorAll(".sidebar-item .animate-spin"))
      .map((spinner) => spinner.closest("[data-app-action-sidebar-thread-id]"))
      .filter(Boolean);
    const normalizedPreferredThreadId = normalizeThreadId(preferredThreadId);
    if (normalizedPreferredThreadId) {
      return rows.find((candidate) => normalizeThreadId(
        candidate.getAttribute("data-app-action-sidebar-thread-id"),
      ) === normalizedPreferredThreadId) || null;
    }
    if (preferredProjectId) {
      const projectRows = rows.filter((candidate) => (
        candidate.closest("[data-app-action-sidebar-project-list-id]")
          ?.getAttribute("data-app-action-sidebar-project-list-id") === preferredProjectId
      ));
      if (projectRows.length === 1) return projectRows[0];
    }
    return rows.length === 1 ? rows[0] : null;
  }

  function nativeThreadRunning(threadId) {
    const normalizedThreadId = normalizeThreadId(threadId);
    const threadRow = sidebarThreadRow(normalizedThreadId);
    if (threadRow?.querySelector(".animate-spin")) return true;
    const running = Array.from(document.querySelectorAll("button[aria-label]")).some((button) => {
      const label = normalizedLabel(button.getAttribute("aria-label"));
      return ["停止", "停止生成", "stop", "stop generating"].includes(label);
    });
    const activeThreadId = normalizeThreadId(
      activeThreadRow()?.getAttribute("data-app-action-sidebar-thread-id"),
    );
    if (running && (!normalizedThreadId || activeThreadId === normalizedThreadId)) return true;
    if (threadRow) return false;
    const composer = document.querySelector(
      "[contenteditable='true'][role='textbox'], textarea",
    );
    return composer ? false : undefined;
  }

  function nativeTodoProgress() {
    const indicator = Array.from(
      document.querySelectorAll('[data-in-progress-fixed-content="true"]'),
    ).at(-1);
    const label = Array.from(indicator?.querySelectorAll("span") ?? [])
      .map((element) => element.textContent?.trim() ?? "")
      .find((text) => /\d+\s*\/\s*\d+/.test(text));
    const match = label?.match(/(\d+)\s*\/\s*(\d+)/);
    if (!match) return null;
    const current = Number(match[1]);
    const total = Number(match[2]);
    return {
      completed: Math.max(0, Math.min(total, current - 1)),
      total,
    };
  }

  function expandNativeSidebar() {
    const trigger = nativeSidebarTrigger();
    if (!trigger || !nativeSidebarCollapsed()) return;
    trigger.click();
    window.setTimeout(postHostContext, REATTACH_DELAY_MS);
  }

  function userIdFromName(name) {
    const slug = name.normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 96);
    if (slug) return slug;
    let hash = 2166136261;
    for (const character of name) {
      hash ^= character.codePointAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return `codex-user-${(hash >>> 0).toString(36)}`;
  }

  function codexProfileMenu(profileButton) {
    const menuId = profileButton.getAttribute("aria-controls");
    const menu = menuId ? document.getElementById(menuId) : null;
    return menu?.getAttribute("role") === "menu"
      && menu.getAttribute("aria-labelledby") === profileButton.id
      ? menu
      : null;
  }

  function hostError(chinese, english) {
    const error = new Error(chinese);
    error.englishMessage = english;
    return error;
  }

  function readCodexProfileIdentity(profileButton) {
    const menu = codexProfileMenu(profileButton);
    for (const row of menu?.querySelectorAll('[role="menuitem"], [role="separator"]') ?? []) {
      if (row.getAttribute("role") === "separator") break;
      if (row.hasAttribute("aria-label")) continue;
      const content = row.querySelector("[data-menu-row-content]");
      // The name is separate from both the leading avatar and the optional plan.
      const name = content?.querySelector(
        ":scope > div.flex.min-w-0.flex-1.flex-col > span.min-w-0.truncate:first-child,"
        + ":scope > span.flex-1.min-w-0",
      )?.textContent?.replace(/\s+/g, " ").trim();
      if (!name) continue;
      const avatar = content.querySelector(":scope > span img") || profileButton.querySelector("img");
      return { name, avatarUrl: avatar?.currentSrc || avatar?.src || null };
    }
    return null;
  }

  async function normalizeCodexAvatar(avatarUrl) {
    if (!avatarUrl?.startsWith("data:")) return avatarUrl;
    const image = new Image();
    image.src = avatarUrl;
    await image.decode();
    const canvas = document.createElement("canvas");
    const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
    // Keep inline avatars within the existing 2048-character actor header budget.
    for (const size of [48, 32, 16]) {
      canvas.width = canvas.height = size;
      canvas.getContext("2d").drawImage(
        image,
        (image.naturalWidth - sourceSize) / 2, (image.naturalHeight - sourceSize) / 2,
        sourceSize, sourceSize, 0, 0, size, size,
      );
      const result = canvas.toDataURL("image/webp", 0.8);
      if (result.startsWith("data:image/webp;base64,") && result.length <= 2048) return result;
    }
    throw hostError("无法将 Codex 头像缩小至身份请求头限制", "Could not fit the Codex avatar into the identity header");
  }

  async function readCodexUser(userId) {
    const profileButton = Array.from(document.querySelectorAll('button[aria-haspopup="menu"]')).find((button) => (
      normalizedLabel(button.getAttribute("aria-label")).includes("profile")
      || normalizedLabel(button.getAttribute("aria-label")).includes("个人资料")
    ));
    if (!profileButton) return null;
    // The compact rail already carries the identity in its profile component.
    // Opening its menu to read hidden text visibly opens Codex's settings menu.
    const fiberKey = Object.keys(profileButton).find((key) => key.startsWith("__reactFiber$"));
    const propsKey = Object.keys(profileButton).find((key) => key.startsWith("__reactProps$"));
    let owner = profileButton[fiberKey];
    if (owner?.alternate && owner.alternate.memoizedProps === profileButton[propsKey]) owner = owner.alternate;
    for (let fiber = owner; fiber; fiber = fiber.return) {
      const footer = fiber.memoizedProps?.sidebarFooter;
      if (!footer) continue;
      const identity = footer.profileIdentity;
      const name = identity?.displayName?.trim();
      if (!name) return null;
      return {
        type: "user", id: userId || userIdFromName(name), name,
        avatarUrl: await normalizeCodexAvatar(identity.profileImageUrl ?? null),
      };
    }
    const name = profileButton.textContent?.replace(/\s+/g, " ").trim();
    if (userId && name) {
      const avatar = profileButton.querySelector("img");
      return { type: "user", id: userId, name, avatarUrl: await normalizeCodexAvatar(avatar?.currentSrc || avatar?.src || null) };
    }
    // Older layouts may expose identity in an already-open menu. Reading it
    // must never open a settings menu as a side effect of opening Panel.
    const identity = readCodexProfileIdentity(profileButton);
    if (!identity) return null;
    return {
      type: "user",
      id: userId || userIdFromName(identity.name),
      name: identity.name,
      avatarUrl: await normalizeCodexAvatar(identity.avatarUrl),
    };
  }

  function readHostContext(projects = readCodexProjects(), preferredProjectId = lastNativeProjectId) {
    const row = activeThreadRow();
    const activeThreadId = normalizeThreadId(row?.getAttribute("data-app-action-sidebar-thread-id"));
    const projectList = row?.closest?.("[data-app-action-sidebar-project-list-id]");
    const projectRow = row?.closest?.("[data-app-action-sidebar-project-id]")
      || document.querySelector('[data-app-action-sidebar-project-row][aria-current="page"]')
      || document.querySelector('[data-app-action-sidebar-project-row][data-app-action-sidebar-project-active="true"]');
    const projectId = projectList?.getAttribute("data-app-action-sidebar-project-list-id")
      || projectRow?.getAttribute("data-app-action-sidebar-project-id")
      || preferredProjectId
      || "";
    const preferredThreadId = activeThreadId || lastNativeThreadId;
    const runningThreadId = normalizeThreadId(
      nativeRunningThreadRow(preferredThreadId, projectId)
        ?.getAttribute("data-app-action-sidebar-thread-id"),
    );
    const currentThreadId = activeThreadId || runningThreadId || lastNativeThreadId;
    if (activeThreadId || (!lastNativeThreadId && runningThreadId)) {
      lastNativeThreadId = currentThreadId;
    }
    const threadId = currentThreadId || lastNativeThreadId || normalizeThreadId(threadIdFromLocation());
    const workspacePath = workspaceFromLocation();
    const threadRunning = nativeThreadRunning(threadId);
    const payload = {
      theme: currentTheme(),
      projects,
      user: currentCodexUser ?? undefined,
      titlebarLeftInset: titlebarLeftInset(),
      sidebarCollapsed: nativeSidebarCollapsed(),
    };
    if (threadRunning !== undefined) payload.threadRunning = threadRunning;
    if (threadRunning) {
      const todoProgress = nativeTodoProgress();
      if (todoProgress) payload.threadTodoProgress = todoProgress;
    }
    if (workspacePath) payload.workspacePath = workspacePath;
    if (projectId) payload.projectId = projectId;
    if (threadId) payload.threadId = threadId;
    return payload;
  }

  function postToFrame(message, allowUnready = false) {
    if (!frame?.contentWindow || !frameOrigin || (!allowUnready && !frameReady)) return;
    frame.contentWindow.postMessage(message, frameOrigin === "null" ? "*" : frameOrigin);
  }

  function nativeThreadIds() {
    return new Set(
      Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"))
        .map((row) => normalizeThreadId(row.getAttribute("data-app-action-sidebar-thread-id")))
        .filter(Boolean),
    );
  }

  function markPendingThreadAssociationSubmitted(event) {
    const enter = event.type === "keydown" && event.key === "Enter"
      && !event.shiftKey
      && !event.isComposing;
    const button = event.type === "click" ? event.target?.closest?.("button") : null;
    if (!enter && (!button || !SEND_LABELS.includes(normalizedLabel(button.getAttribute("aria-label"))))) return;
    const pending = pendingThreadAssociation;
    if (!pending || pending.submitted || Date.now() > pending.expiresAt) return;
    const selector = '[data-codex-composer="true"][contenteditable="true"]';
    let editor = pending.composer;
    if (enter && event.target !== editor) {
      editor = event.target?.closest?.(selector);
    } else if (button && (!editor?.isConnected || !editor.closest?.("[data-codex-composer-root]")?.contains(button))) {
      editor = Array.from(button.closest("[data-codex-composer-root]")?.querySelectorAll(selector) ?? [])
        .find(candidate => candidate.getClientRects().length > 0);
    }
    if (!editor?.isConnected) return;
    if (editor !== pending.composer) {
      // Native navigation can replace the editor; restored drafts have no DOM reference.
      const identifier = normalizedLabel(pending.identifier).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!identifier || !new RegExp(`(^|[^a-z0-9_.-])${identifier}($|[^a-z0-9_.-])`, "i").test(editor.textContent || "")) return;
      pending.composer = editor;
    }
    pending.submitted = true;
    persistPendingThreadAssociation();
  }

  async function publishPendingThreadAssociation() {
    if (!isTrustedPanelOrigin()) return;
    // 发送可以先发生，关联必须等预填校验和上一轮标识准备完毕。
    if (pendingThreadCreation) return;
    const pending = pendingThreadAssociation;
    if (!pending) return;
    if (Date.now() > pending.expiresAt) {
      setPendingThreadAssociation(null);
      return;
    }
    if (!pending.submitted || pending.confirming) return;
    const threadId = normalizeThreadId(threadIdFromLocation());
    // 临时路由还没有可供宿主读取的会话，正式路由切换时会再次确认。
    if (threadId.startsWith("client-new-thread:")) return;
    if (!threadId || (pending.threadId ? threadId !== pending.threadId : pending.existingThreadIds.has(threadId))) return;
    // 会话身份、工作目录和首条消息由 host 核验；侧栏未渲染不能阻止命名和绑定。
    pending.confirming = true;
    try {
      if (pending.threadId && pending.previousTurnId === undefined) {
        throw new Error(hostText(
          "Codex 未确认上一轮消息，请重新准备草稿",
          "Codex could not confirm the previous turn. Prepare the draft again.",
        ));
      }
      const confirmed = await requestHost("confirm-task-conversation", {
        threadId,
        codexHostId: pending.codexHostId || "local",
        targetRoot: pending.workspacePath,
        identifier: pending.identifier,
        title: pending.title || pending.identifier,
        ...(pending.executionPreparation ? {
          executionPreparation: true,
          codexProjectId: pending.projectId,
          useWorktree: pending.useWorktree === true,
          previousTurnId: pending.previousTurnId ?? null,
        } : {}),
      }, TASK_CONVERSATION_REQUEST_TIMEOUT_MS);
      if (pendingThreadAssociation !== pending) return;
      setPendingThreadAssociation(null);
      lastNativeThreadId = threadId;
      postToFrame({
        type: "panel:thread-created",
        payload: { taskId: pending.taskId, threadId, ...(pending.executionPreparation ? {
          executionPreparation: true,
          planningPreparation: pending.planningPreparation === true,
          threadBinding: confirmed.threadBinding,
          developmentContext: pending.developmentContext ?? confirmed.developmentContext,
        } : {}) },
      });
    } catch (error) {
      if (pendingThreadAssociation !== pending) return;
      setPendingThreadAssociation(null);
      postToFrame({
        type: "panel:thread-create-error",
        payload: {
          taskId: pending.taskId,
          error: error instanceof Error ? error.message : "无法确认新建 Codex 对话",
        },
      });
    }
  }

  function dispatchHostMessage(message) {
    window.postMessage(message, window.location.origin);
  }

  function postFrameChallenge() {
    if (!frameChallenge) return;
    postToFrame({
      type: "panel:frame-challenge",
      payload: { challenge: frameChallenge },
    }, true);
  }

  function usesPrivateFrame() {
    return window.__CODEX_PANEL_PRIVATE_FRAME__ === true;
  }

  function postHostContext() {
    if (!frame || accountNeedsConfirmation) return;
    const theme = currentTheme();
    postToFrame({ type: "panel:theme", theme });
    if (!isTrustedPanelOrigin()) return;
    const liveContext = readHostContext();
    const payload = hostContextSnapshot
      ? {
          ...hostContextSnapshot,
          ...liveContext,
          projects: liveContext.projects.length > 0
            ? liveContext.projects
            : hostContextSnapshot.projects,
        }
      : liveContext;
    postToFrame({ type: "panel:host-context", payload });
  }

  function findThreadRow(threadId) {
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"))
      .find((row) => normalizeThreadId(row.getAttribute("data-app-action-sidebar-thread-id")) === normalizeThreadId(threadId)) || null;
  }

  function routeForThread(threadId) {
    return `/local/${encodeURIComponent(threadId)}`;
  }

  function threadRowProjectId(row) {
    return row?.closest?.("[data-app-action-sidebar-project-list-id]")
      ?.getAttribute("data-app-action-sidebar-project-list-id")
      || row?.closest?.("[data-app-action-sidebar-project-id]")
        ?.getAttribute("data-app-action-sidebar-project-id")
      || "";
  }

  function findThreadRowInProject(threadId, projectId, hostId) {
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"))
      .find((row) => (
        normalizeThreadId(row.getAttribute("data-app-action-sidebar-thread-id")) === normalizeThreadId(threadId)
        && threadRowProjectId(row) === projectId
        && row.getAttribute("data-app-action-sidebar-thread-host-id") === hostId
      )) || null;
  }

  async function confirmRemoteProject(projectId, hostId, workspacePath) {
    if (!projectId || !hostId || hostId === "local" || !workspacePath) {
      throw new Error("SSH 远程项目缺少项目、主机或工作目录");
    }
    const metadata = await readCodexProjectMetadata();
    const project = metadata.get(projectId);
    if (project?.projectKind !== "remote" || project.hostId !== hostId || project.workspacePath !== workspacePath) {
      throw new Error("Codex 没有确认目标 SSH 远程项目和主机");
    }
    codexProjectMetadata = metadata;
  }

  async function waitForRemoteProject(projectId, hostId) {
    // 新版 Codex 的远程草稿只切换当前窗口的项目，全局选择可能仍指向上一个项目。
    dispatchHostMessage({
      type: "navigate-to-route",
      path: "/",
      state: {
        codexAppMode: "codex",
        focusComposerNonce: Date.now(),
        prefillComposerMode: "local",
        prefillRemoteExecutionHostId: hostId,
        project: { type: "remote", projectId },
      },
    });
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const editor = taskComposerEditor(true);
      const root = editor?.closest("[data-codex-composer-root]");
      if (root) {
        const props = Array.from(quickPhraseComposerProps(root, editor))
          .find(item => item && Object.hasOwn(item, "selectedProject"));
        const selected = props?.selectedProject;
        if (selected?.type === "remote" && selected.projectId === projectId) {
          const controller = quickPhraseController(root, editor);
          if (controller?.view.dom === editor) {
            lastNativeProjectId = projectId;
            return controller;
          }
        }
      }
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    throw new Error("Codex 未在新对话中选中目标 SSH 远程项目");
  }

  async function waitForRemoteThreadRow(threadId, projectId, hostId) {
    await ensureProjectRows();
    const deadline = Date.now() + 8_000;
    let expanded = false;
    while (Date.now() < deadline) {
      const thread = findThreadRowInProject(threadId, projectId, hostId);
      if (thread) return thread;
      const row = projectRowById(projectId);
      if (!expanded && row?.getAttribute("data-app-action-sidebar-project-collapsed") === "true") {
        expanded = true;
        row.click?.();
      }
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    return null;
  }

  async function openThread(payload) {
    const threadId = typeof payload?.threadId === "string" ? payload.threadId : "";
    if (typeof threadId !== "string" || !threadId.trim()) return;
    const normalizedThreadId = normalizeThreadId(threadId);
    if (payload?.codexProjectKind === "remote") {
      const projectId = typeof payload?.codexProjectId === "string" ? payload.codexProjectId.trim() : "";
      const hostId = typeof payload?.codexHostId === "string" ? payload.codexHostId.trim() : "";
      const workspacePath = typeof payload?.workspacePath === "string" ? payload.workspacePath.trim() : "";
      await confirmRemoteProject(projectId, hostId, workspacePath);
      const row = await waitForRemoteThreadRow(normalizedThreadId, projectId, hostId);
      if (!row?.isConnected) throw new Error("目标 SSH 远程项目中找不到该对话");
      lastNativeProjectId = projectId;
      lastNativeThreadId = normalizedThreadId;
      closePanel(false);
      row.click?.();
      return;
    }
    lastNativeThreadId = normalizedThreadId;
    const row = findThreadRow(normalizedThreadId);
    closePanel(false);

    if (row?.isConnected) {
      row.click?.();
      return;
    }

    await dispatchHostMessage({
      type: "navigate-to-route",
      path: routeForThread(normalizedThreadId),
    });
  }

  function projectRowById(projectId) {
    if (typeof projectId !== "string" || !projectId.trim()) return null;
    return Array.from(document.querySelectorAll("[data-app-action-sidebar-project-row]"))
      .find((row) => row.getAttribute("data-app-action-sidebar-project-id") === projectId.trim()) || null;
  }

  async function nativeProjectContext() {
    const bootstrap = await window.electronBridge?.getInitialSidebarBootstrap?.();
    const entries = bootstrap?.globalStateEntries ?? [];
    const currentLocalProjects = await requestNativeFetch(
      "get-global-state",
      { key: "local-projects" },
    );
    const localProjects = currentLocalProjects === undefined
      ? entries.find((entry) => entry.key === "local-projects")?.value
      : currentLocalProjects?.value;
    const projectEntries = localProjects
      && typeof localProjects === "object"
      && !Array.isArray(localProjects)
      ? Object.entries(localProjects)
      : [];
    return {
      projects: projectEntries.flatMap(([id, project]) => (
        project && Array.isArray(project.rootPaths)
          ? [{ ...project, id }]
          : []
      )),
    };
  }

  async function resolveNativeProject(requestedProjectId, workspacePath, { requireUniqueProject = false } = {}) {
    const context = await nativeProjectContext();
    const normalizedWorkspacePath = normalizeNativeRootPath(workspacePath);
    let project = context.projects.find((candidate) => candidate.id === requestedProjectId) ?? null;
    if (!project && normalizedWorkspacePath) {
      const projectRoots = context.projects.flatMap((candidate) => candidate.rootPaths.flatMap((root) => (
        typeof root === "string" && normalizeNativeRootPath(root)
          ? [{ project: candidate, root }]
          : []
      )));
      const canonicalRoots = await canonicalNativeRootPaths([
        workspacePath,
        ...projectRoots.map(({ root }) => root),
      ]);
      const matchingProjects = new Set(projectRoots
        .filter((_, index) => canonicalRoots[index + 1] === canonicalRoots[0])
        .map(({ project }) => project));
      if (!requireUniqueProject || matchingProjects.size === 1) project = matchingProjects.values().next().value ?? null;
    }
    const targetRoot = normalizedWorkspacePath ? workspacePath : project?.rootPaths[0];
    return project && typeof targetRoot === "string" && normalizeNativeRootPath(targetRoot)
      ? { projectId: project.id, targetRoot }
      : null;
  }

  async function ensureProjectRows() {
    let section = findProjectsSection();
    const deadline = Date.now() + 1_200;
    while (!section && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      section = findProjectsSection();
    }
    if (section?.getAttribute("data-app-action-sidebar-section-collapsed") === "true") {
      section.querySelector("[data-app-action-sidebar-section-toggle]")?.click();
    }
    while (readCodexProjects().length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
  }

  function taskComposerEditor(home, scope = document) {
    return Array.from(scope.querySelectorAll(home
      ? '[data-codex-composer-root][data-composer-placement="home"] [data-codex-composer="true"][contenteditable="true"]'
      : '[data-codex-composer="true"][contenteditable="true"]',
    )).find((candidate) => candidate.getClientRects().length > 0
      && !candidate.closest('[data-app-shell-active-page="false"], [data-codex-panel-native-hidden="true"], [inert], [hidden]'));
  }

  async function waitForPreparedComposer(identifier = "", home = false) {
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      // 切换到已有会话时，路由可能先于输入框更新，等目标会话的编辑器挂载。
      const editor = home ? taskComposerEditor(true) : activeTaskEditor("thread");
      if (editor && (!identifier || normalizedLabel(editor.textContent).includes(normalizedLabel(identifier)))) return editor;
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    if (home) throw new Error("Codex 未打开新对话输入框");
    throw new Error(identifier ? "Codex 对话输入框未显示预期的任务内容" : "Codex 未显示可用的对话输入框");
  }

  async function waitForNativeProject(targetRoot, expectedProjectId) {
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const editor = taskComposerEditor(true);
      // 路由只切换当前窗口的草稿项目，目录中的全局选择可能仍是上一个项目。
      let props;
      for (let fiber = currentComposerFiber(editor); fiber; fiber = fiber.return) {
        if (fiber.memoizedProps && Object.hasOwn(fiber.memoizedProps, "selectedProject")) {
          props = fiber.memoizedProps;
          break;
        }
      }
      let projectId, activeWorkspace;
      if (props) {
        const selected = props.selectedProject;
        if (selected?.type === "local" && selected.projectId === expectedProjectId) {
          projectId = selected.projectId;
          const projects = await requestNativeFetch("get-global-state", { key: "local-projects" });
          const roots = projects?.value?.[projectId]?.rootPaths;
          activeWorkspace = { available: true, roots: Array.isArray(roots) ? roots : [] };
        }
      } else if (editor) {
        [projectId, activeWorkspace] = await Promise.all([
          selectedNativeProjectId(),
          activeNativeWorkspaceRoots(),
        ]);
      }
      if (projectId) {
        // Some Codex desktop builds no longer expose active-workspace-roots.
        // A confirmed selected project is still safe when that endpoint is unavailable;
        // keep rejecting an explicitly reported, mismatched workspace root.
        if (!activeWorkspace.available) {
          if (projectId === expectedProjectId) return projectId;
          await new Promise((resolve) => window.setTimeout(resolve, 80));
          continue;
        }
        const [canonicalTargetRoot, ...canonicalActiveRoots] = await canonicalNativeRootPaths([
          targetRoot,
          ...activeWorkspace.roots,
        ]);
        if (canonicalActiveRoots.some((root) => root === canonicalTargetRoot)) return projectId;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    throw new Error(hostText(
      "Codex 未在限定时间内切换到目标项目或 worktree",
      "Codex did not switch to the target project or worktree in time",
    ));
  }

  async function selectNativeWorktree(useWorktree = true) {
    const labels = useWorktree ? NATIVE_WORKTREE_LABELS : ["local", "work locally", "本地", "本地模式", "本機", "本機作業"];
    const visibleLabel = (element) => normalizedLabel(element.innerText ?? element.textContent);
    const settingsLabels = ["configure local environment", "配置本地环境", "設定本機環境", "additional settings", "更多设置", "其他設定"];
    const locationLabels = ["location", "work in", "位置", "工作位置"];
    const computerLabels = ["this computer", "此计算机", "這部電腦", "這台電腦"];
    const newControl = (names, root = document) => Array.from(root.querySelectorAll('button[aria-label]'))
      .find((button) => names.includes(normalizedLabel(button.getAttribute("aria-label")))
        && button.closest("[data-codex-composer-root]") && !button.disabled && isInteractiveElement(button));
    const destination = useWorktree ? "新建本地工作树" : "本地目录";
    const readyDeadline = Date.now() + 4_000;
    let trigger;
    while (!trigger && Date.now() < readyDeadline) {
      trigger = Array.from(document.querySelectorAll(
        '[data-composer-navigation-target="run-location"]',
      )).find(isInteractiveElement) || newControl(settingsLabels) || newControl(locationLabels);
      if (!trigger) await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
    if (!trigger) throw new Error("Codex 没有显示运行位置选择器");
    if (trigger.getAttribute("data-composer-navigation-target") !== "run-location") {
      const root = trigger.closest("[data-codex-composer-root]");
      const waitFor = async (read, message) => {
        const deadline = Date.now() + 4_000;
        while (Date.now() < deadline) {
          const value = read();
          if (value) return value;
          await new Promise((resolve) => window.setTimeout(resolve, 40));
        }
        throw new Error(message);
      };
      const location = newControl(locationLabels, root);
      if (!location) throw new Error("Codex 没有显示工作位置选择器");
      if (!computerLabels.includes(visibleLabel(location))) {
        location.click();
        const local = await waitFor(() => Array.from(document.querySelectorAll('[role="menuitem"]'))
          .find((item) => isInteractiveElement(item) && computerLabels.includes(visibleLabel(item))),
        "Codex 工作位置菜单中未找到此计算机");
        local.click();
        await waitFor(() => {
          const selected = newControl(locationLabels, root);
          return selected && computerLabels.includes(visibleLabel(selected));
        }, "Codex 未确认已切换到此计算机");
      }
      // 新版把工作树移到独立环境弹层；按 label 的关联开关读写，不再匹配位置菜单文本。
      const settings = await waitFor(() => newControl(settingsLabels, root), "Codex 没有显示本地环境设置");
      settings.click();
      const worktreeLabels = ["new worktree", "worktree", "新建工作树", "工作树", "新增 worktree", "新增工作樹", "工作樹"];
      const readSwitch = () => Array.from(document.querySelectorAll("label[for]"))
        .filter((label) => worktreeLabels.includes(visibleLabel(label)))
        .map((label) => document.getElementById(label.htmlFor))
        .find((control) => control?.getAttribute("role") === "switch" && !control.disabled && isInteractiveElement(control));
      const control = await waitFor(readSwitch, "Codex 本地环境中没有可用的工作树开关");
      if (control.getAttribute("aria-checked") !== String(useWorktree)) control.click();
      await waitFor(() => readSwitch()?.getAttribute("aria-checked") === String(useWorktree),
        `Codex 未确认已切换到${destination}`);
      settings.click();
      return;
    }
    if (labels.includes(visibleLabel(trigger))) return;
    trigger.click();
    const deadline = Date.now() + 4_000;
    let menuOpened = false;
    let itemSelected = false;
    while (Date.now() < deadline) {
      const expanded = Array.from(document.querySelectorAll(
        '[data-composer-navigation-target="run-location"]',
      )).some((candidate) => (
        isInteractiveElement(candidate)
        && (
          candidate.getAttribute("aria-expanded") === "true"
          || candidate.getAttribute("data-state") === "open"
        )
      ));
      if (!expanded) {
        await new Promise((resolve) => window.setTimeout(resolve, 40));
        continue;
      }
      menuOpened = true;
      const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find((candidate) => (
        isInteractiveElement(candidate)
        && labels.includes(visibleLabel(candidate))
      ));
      if (!item) {
        await new Promise((resolve) => window.setTimeout(resolve, 40));
        continue;
      }
      item.click();
      itemSelected = true;
      while (Date.now() < deadline) {
        const selected = Array.from(document.querySelectorAll(
          '[data-composer-navigation-target="run-location"]',
        )).find(isInteractiveElement);
        if (selected && labels.includes(visibleLabel(selected))) return;
        await new Promise((resolve) => window.setTimeout(resolve, 40));
      }
    }
    throw new Error(!menuOpened ? "Codex 运行位置菜单未打开"
      : !itemSelected ? `Codex 运行位置菜单中未找到${destination}`
        : `Codex 未确认已切换到${destination}`);
  }

  async function selectNativeCollaborationMode(mode, composer) {
    if (mode !== "plan" && mode !== "default") return;
    const root = composer.closest("[data-codex-composer-root]");
    if (!root) throw new Error("Codex 中找不到当前对话输入框");
    const expected = mode === "plan";
    const deadline = Date.now() + 8_000;
    let command = nativePlanCommand(composer, root);
    if (command) {
      let requested = false;
      while (Date.now() < deadline) {
        const controls = command?.modeControls;
        if (controls && !controls.isLoading) {
          if (controls.isPlanMode === expected) return;
          if (!requested && (!expected || controls.hasPlanMode && command.providePlanCommand !== false)) {
            composer.focus();
            if (expected) command.onEnablePlanMode();
            controls.setSelectedMode(expected ? "plan" : controls.hasDefaultMode ? "default" : null);
            requested = true;
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 40));
        command = nativePlanCommand(composer, root);
      }
      throw new Error(expected ? "Codex 没有切换到计划模式" : "Codex 没有退出计划模式");
    }
    const planLabels = ["Plan", "计划", "計劃", "方案"];
    const isPlanMode = () => Array.from(root.querySelectorAll("button[aria-label]"))
      .some((button) => planLabels.includes(button.getAttribute("aria-label"))
        && isInteractiveElement(button));
    if (isPlanMode() === expected) return;
    composer.focus();
    dispatchHostMessage({ type: "run-command", id: "composer.togglePlanMode" });
    while (Date.now() < deadline) {
      if (isPlanMode() === expected) return;
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
    throw new Error(expected ? "Codex 没有切换到计划模式" : "Codex 没有退出计划模式");
  }

  function nativePlanCommand(composer, root) {
    // 新版把计划命令放在编辑器旁。快捷键也可能插入 Plan 技能，直接走原生模式切换并回读。
    for (let fiber = currentComposerFiber(composer); fiber; fiber = fiber.return) {
      const props = fiber.sibling?.memoizedProps;
      if (typeof props?.onEnablePlanMode === "function" && typeof props.modeControls?.setSelectedMode === "function") {
        return props;
      }
      if (fiber.stateNode === root) break;
    }
  }

  function activeTaskEditor(placement) {
    const root = quickPhraseComposer(placement);
    return root && taskComposerEditor(false, root);
  }

  function taskDraft(controller, skills, instruction) {
    // 与快捷短语使用同一种原生技能链接。先在内存里解析，避免把未识别的链接写进草稿。
    const links = skills.map(skill => {
      const label = new URLSearchParams({ label: skill.displayName });
      const path = skill.path.replace(/[\\()]/g, "\\$&");
      return `[$${skill.name}?${label}](${path})`;
    });
    const prompt = [...links, instruction].join(" ");
    // Markdown 模式会把列表、链接等转换为文档节点，正文也按同一模式解析。
    const body = controller.parsePromptText(instruction).textContent.trim();
    verifyTaskDraft(controller.parsePromptText(prompt), skills, body);
    return { prompt, body };
  }

  function verifyTaskDraft(doc, skills, body) {
    const mentions = [];
    let text = "";
    doc.descendants(node => {
      // Codex 的 skillMention.leafText 会返回技能标签，不能把它算进正文。
      if (node.type.name === "skillMention") mentions.push(node.attrs);
      else if (node.isLeaf) text += node.textContent;
    });
    if (mentions.length !== skills.length || skills.some((skill, i) =>
      mentions[i].name !== skill.name || mentions[i].path !== skill.path)) {
      throw new Error("Codex 未正确解析任务技能和路径");
    }
    if (!body || text.trim() !== body) throw new Error("Codex 未完整保留任务草稿正文");
  }

  function writeTaskDraft(controller, skills, instruction) {
    const { prompt, body } = taskDraft(controller, skills, instruction);
    controller.setPromptText(prompt);
    verifyTaskDraft(controller.view.state.doc, skills, body);
    return body;
  }

  function checkTaskDraft(controller, path) {
    // 只调用原型上的原生方法，绑定到真实输入框的实例函数不能用于检查。
    const prototype = Object.getPrototypeOf(controller);
    if (prototype.setPromptText !== controller.setPromptText || prototype.parsePromptText !== controller.parsePromptText) {
      return false;
    }
    const state = controller.view.state;
    const probe = Object.assign(Object.create(prototype), {
      markdownEditor: controller.markdownEditor,
      plainTextMode: controller.plainTextMode,
      restoreMarkdownLinksAsTextLinks: controller.restoreMarkdownLinksAsTextLinks,
      restorePathLinksAsFileMentions: controller.restorePathLinksAsFileMentions,
      inputTiming: { reset() {} },
      view: {
        state: state.constructor.create({ schema: state.schema }),
        dispatch(transaction) { this.state = this.state.apply(transaction); },
      },
    });
    const sample = "Panel 规划检查";
    return writeTaskDraft(probe, [{ name: "manage-panel", displayName: "Manage Panel", path }], sample) === sample;
  }

  async function fillTaskDraft(controller, skills, instruction) {
    if (!controller) throw new Error("当前任务输入框尚未就绪");
    const root = controller.view.dom.closest("[data-codex-composer-root]");
    if (controller.getText().trim() || root.querySelector("[data-composer-attachment-pill]")) {
      throw Object.assign(new Error("输入框已有草稿或附件，请先发送或清空"), { code: "DRAFT_OCCUPIED" });
    }
    writeTaskDraft(controller, skills, instruction);
    controller.view.focus();
  }

  async function checkTaskPanelData({ threadId, hostId }) {
    const record = value => value && typeof value === "object" && !Array.isArray(value);
    const projects = await requestNativeFetch("get-global-state", { key: "local-projects" }).catch(() => null);
    if (!record(projects?.value)) return "无法读取 Codex 项目目录";
    const projectRoots = Object.create(null);
    for (const [id, project] of Object.entries(projects.value)) {
      if (!id.trim() || !Array.isArray(project?.rootPaths)
          || !project.rootPaths.every(root => typeof root === "string" && root.trim())) {
        return "无法识别 Codex 本地项目根目录格式";
      }
      projectRoots[id] = project.rootPaths;
    }

    const services = await nativeDesktopServices();
    const service = services?.threadProjectAssignments;
    let memberships;
    try {
      if (service?.readMemberships) {
        memberships = await service.readMemberships();
      } else if (!services) {
        const [assigned, ungrouped] = await Promise.all(["thread-project-assignments", "projectless-thread-ids"]
          .map(key => requestNativeFetch("get-global-state", { key })));
        memberships = { assignments: assigned?.value, projectlessThreadIds: ungrouped?.value ?? [] };
      } else {
        return "Codex 原生会话归属接口不可用";
      }
    } catch {
      return "无法读取 Codex 原生会话归属";
    }
    if (!record(memberships?.assignments) || !Array.isArray(memberships.projectlessThreadIds)) {
      return "无法识别 Codex 原生会话归属格式";
    }
    const projectless = new Set(memberships.projectlessThreadIds);
    const assignments = Object.create(null);
    for (const [id, assignment] of Object.entries(memberships.assignments)) {
      if (projectless.has(id) || assignment?.projectKind === "remote") continue;
      if (assignment?.projectKind !== "local" || typeof assignment.projectId !== "string" || !assignment.projectId.trim()) {
        return "无法识别 Codex 原生会话归属格式";
      }
      if (projectRoots[assignment.projectId]) assignments[id] = assignment.projectId;
    }

    // 新项目会话可能只有 App Server 的 projectId，尚未写入旧归属表。
    const local = threadId && !threadId.startsWith("client-new-thread:") && !projectless.has(threadId)
      && (!hostId || hostId === "local")
      && (assignments[threadId] || (!memberships.assignments[threadId] && hostId === "local"));
    const result = await requestHost("check-task-panel", {
      projectRoots, assignments, currentThreadId: local ? threadId : null,
    }).catch(() => null);
    if (result?.failure) return result.failure;
    if (typeof result?.identityChecked !== "boolean" || !result.managePanelSkillPath) return "无法完成 Panel 本机仓库与会话归属检查";
    const remote = await requestNativeFetch("get-global-state", { key: "remote-projects" }).catch(() => null);
    if (!Array.isArray(remote?.value) || remote.value.some(project =>
      ![project?.id, project?.hostId, project?.remotePath].every(value => typeof value === "string" && value.trim()))) {
      return "无法读取 Codex SSH 项目的主机和工作目录";
    }
    return { identityChecked: result.identityChecked, skillPath: result.managePanelSkillPath };
  }

  function taskThreadContext() {
    const threadId = threadIdFromLocation();
    if (!threadId) return { threadId };
    const row = findThreadRow(threadId);
    const hostId = Array.from(quickPhraseComposerProps(quickPhraseComposer("thread")))
      .map(props => props?.hostId ?? props?.input?.hostId).find(Boolean)
      ?? row?.getAttribute("data-app-action-sidebar-thread-host-id");
    return { threadId, hostId, projectId: threadRowProjectId(row) };
  }

  let taskPanelCanRecheck = null;
  async function checkTaskPanel() {
    taskPanelCanRecheck = null;
    await waitForLiveHostBinding();
    if (typeof window.electronBridge?.sendMessageFromView !== "function") return "原生对话导航不可用";
    const context = taskThreadContext();
    const data = await checkTaskPanelData(context);
    if (threadIdFromLocation() !== context.threadId) {
      taskPanelCanRecheck = () => true;
      return { pending: "会话已切换，等待核对当前会话" };
    }
    if (typeof data === "string") return data;
    // 设置或任务页没有可见输入框，等用户返回聊天后再检查，不切页或写草稿。
    const placement = data.identityChecked ? "thread" : undefined;
    const editor = activeTaskEditor(placement);
    if (!editor) {
      taskPanelCanRecheck = () => threadIdFromLocation() !== context.threadId
        || Boolean(activeTaskEditor(placement));
      return { pending: "等待聊天输入框加载后检查计划模式和草稿接口" };
    }
    const root = editor.closest("[data-codex-composer-root]");
    const controller = quickPhraseController(root, editor);
    if (!controller?.view.state?.schema?.nodes?.skillMention) return "原生草稿编辑器或技能引用不可用";
    if (typeof controller.getText !== "function" || typeof controller.view.focus !== "function") return "任务草稿读取或聚焦接口不可用";
    try {
      if (!checkTaskDraft(controller, data.skillPath)) return "无法独立验证 Codex 草稿写入接口";
    } catch {
      return "Codex 未能完整写入并回读 Manage Panel 技能和正文";
    }
    const command = nativePlanCommand(controller.view.dom, root);
    if (!command) return "未找到当前输入框的计划模式控制器";
    if (command.modeControls.isLoading) {
      taskPanelCanRecheck = () => {
        if (threadIdFromLocation() !== context.threadId) return true;
        const current = activeTaskEditor(placement);
        return current && (current !== editor || !nativePlanCommand(current, root)?.modeControls.isLoading);
      };
      return { pending: "等待计划模式加载完成" };
    }
    if (!command.modeControls.isPlanMode && (!command.modeControls.hasPlanMode || command.providePlanCommand === false)) {
      return "当前输入框无法启用计划模式";
    }
    if (!data.identityChecked) {
      taskPanelCanRecheck = () => {
        const next = taskThreadContext();
        return next.threadId && (next.threadId !== context.threadId
          || next.hostId !== context.hostId || next.projectId !== context.projectId);
      };
      return { pending: "等待打开归属于本地项目的会话，核实首次绑定所需的身份" };
    }
    return true;
  }

  // 实际使用也要回报适配问题。只记录失败步骤，不传递任务内容、路径或服务端错误。
  async function taskPanelStep(step, operation) {
    try {
      const result = await operation;
      taskPanelFailures.delete(step);
      return result;
    } catch (error) {
      if (!["THREAD_BUSY", "DRAFT_OCCUPIED", "CLAIM_RESERVATION_EXPIRED"].includes(error?.code)) {
        taskPanelFailures.add(step);
      }
      throw error;
    }
  }

  async function fillRemoteTaskDraft(controller, instruction, identifier) {
    controller.setPromptText(instruction);
    return waitForPreparedComposer(identifier, true);
  }

  async function prepareTaskComposer(mode, home = false) {
    const composer = await taskPanelStep("打开输入框", waitForPreparedComposer("", home));
    return prepareTaskMode(mode, composer);
  }

  async function prepareTaskMode(mode, composer) {
    if (mode === "plan" || mode === "default") {
      await taskPanelStep(mode === "plan" ? "切换计划模式" : "退出计划模式", selectNativeCollaborationMode(mode, composer));
    }
    return composer;
  }

  async function createThreadForTask(payload) {
    const taskId = typeof payload?.taskId === "string" ? payload.taskId.trim() : "";
    const identifier = typeof payload?.identifier === "string" ? payload.identifier.trim() : "";
    const title = typeof payload?.title === "string" ? payload.title.trim() : "";
    const instruction = typeof payload?.instruction === "string" ? payload.instruction.trim() : "";
    const skillName = typeof payload?.skillName === "string" ? payload.skillName.trim() : "";
    const skillDisplayName = typeof payload?.skillDisplayName === "string"
      ? payload.skillDisplayName.trim()
      : "";
    const skillPath = typeof payload?.skillPath === "string" ? payload.skillPath.trim() : "";
    const rawSkillReferences = Array.isArray(payload?.skillReferences)
      ? payload.skillReferences
      : [{ name: skillName, displayName: skillDisplayName, path: skillPath }];
    const skillReferences = rawSkillReferences.length > 0
      && rawSkillReferences.length <= 41
      && rawSkillReferences.every((skill) => (
        typeof skill?.name === "string"
        && /^[a-z0-9_-]+(?::[a-z0-9_-]+)?$/i.test(skill.name.trim())
        && skill.name.trim().length <= 256
        && typeof skill?.displayName === "string"
        && skill.displayName.trim()
        && typeof skill?.path === "string"
        && skill.path.trim()
      ))
        ? rawSkillReferences.map((skill) => ({
            name: skill.name.trim(),
            displayName: skill.displayName.trim(),
            path: skill.path.trim(),
          }))
        : [];
    const workspacePath = typeof payload?.workspacePath === "string"
      ? payload.workspacePath.trim()
      : "";
    const projectless = payload?.projectless === true;
    const codexProjectKind = payload?.codexProjectKind === "remote" ? "remote" : "local";
    const autoSubmit = payload?.autoSubmit === true;
    const reservationId = typeof payload?.reservationId === "string"
      ? payload.reservationId.trim()
      : "";
    if (
      !taskId
      || !identifier
      || !title
      || !instruction
      || (codexProjectKind === "local" && skillReferences.length === 0)
      || (autoSubmit && (!reservationId || projectless || codexProjectKind !== "local"))
      || pendingThreadCreation
    ) return;
    pendingThreadCreation = taskId;
    let startedThreadId = "";
    setPendingThreadAssociation(null);
    try {
      if (payload.existingPlanningThreadId && !autoSubmit) {
        const threadId = normalizeThreadId(payload.existingPlanningThreadId);
        if (!threadId) throw new Error("规划会话标识无效");
        await openTaskThread({ threadId, legacyLocal: true });
        const composer = await prepareTaskComposer(payload.collaborationMode === "plan" ? "plan" : "default");
        // 已明确绑定已有规划会话，只填草稿；不重命名、不重复绑定、不自动发送。
        await prefillTaskComposer({ composer, instruction, skills: skillReferences, threadId });
        postToFrame({ type: "panel:thread-prepared", payload: { taskId } });
        return;
      }
      if (!payload.newConversation && !autoSubmit && payload.executionPreparation && payload.threadBinding) {
        const binding = payload.threadBinding;
        await openTaskThread(binding);
        const composer = await prepareTaskComposer(payload.collaborationMode === "plan" ? "plan" : "default");
        const previousTurnId = await taskPanelStep("读取任务会话上一轮", readTaskTurn(binding.threadId));
        setPendingThreadAssociation({
          taskId, identifier, title, composer, existingThreadIds: nativeThreadIds(),
          threadId: binding.threadId, previousTurnId,
          developmentContext: payload.developmentContext,
          executionPreparation: true, useWorktree: false,
          planningPreparation: payload.planningPreparation === true,
          projectId: binding.codexProjectId, codexHostId: binding.codexHostId,
          workspacePath: binding.workspacePath, submitted: false, confirming: false,
          expiresAt: Date.now() + THREAD_ASSOCIATION_TIMEOUT_MS,
        });
        await prefillTaskComposer({
          composer, instruction, skills: skillReferences, threadId: binding.threadId,
        });
        postToFrame({ type: "panel:thread-prepared", payload: { taskId } });
        return;
      }
      if (autoSubmit && payload.threadBinding) {
        const binding = payload.threadBinding;
        const started = await requestHost("start-task-conversation", {
          taskId,
          threadId: binding.threadId,
          previousThreadId: binding.threadId,
          codexProjectId: binding.codexProjectId,
          codexHostId: binding.codexHostId,
          targetRoot: binding.workspacePath,
          projectless: false,
          instruction,
          title,
          useWorktree: false,
          skills: skillReferences,
          collaborationMode: "default",
        }, TASK_CONVERSATION_REQUEST_TIMEOUT_MS);
        startedThreadId = started.threadBinding.threadId;
        await requestHost("bind-native-claim", {
          reservationId,
          taskId,
          threadBinding: started.threadBinding,
          developmentContext: payload.developmentContext,
        });
        await openTaskThread(started.threadBinding);
        return;
      }
      if (!payload.newConversation && payload?.recoverExisting === true && !autoSubmit) {
        const codexHostId = typeof payload?.codexHostId === "string"
          ? payload.codexHostId.trim() || "local"
          : "local";
        const recovery = await taskPanelStep("搜索已有会话", requestHost("find-task-conversations", {
          codexHostId,
          identifier,
        }, TASK_CONVERSATION_REQUEST_TIMEOUT_MS));
        const matches = Array.isArray(recovery?.matches) ? recovery.matches : [];
        const currentThreadId = normalizeThreadId(threadIdFromLocation() || lastNativeThreadId);
        const recovered = matches.find((match) => (
          normalizeThreadId(match?.threadId) === currentThreadId
        )) ?? (matches.length === 1 ? matches[0] : null);
        if (matches.length > 1 && !recovered) {
          throw new Error(`发现多个 ${identifier} 对话，请先打开要关联的对话后重试`);
        }
        if (typeof recovered?.threadId === "string" && recovered.threadId.trim()) {
          postToFrame({
            type: "panel:thread-created",
            payload: { taskId, threadId: recovered.threadId.trim() },
          });
          return;
        }
      }

      const bridge = window.electronBridge;
      if (!bridge || typeof bridge.sendMessageFromView !== "function") {
        throw new Error("当前 Codex 版本没有提供原生对话导航能力");
      }

      if (!projectless && codexProjectKind === "remote") {
        const requestedProjectId = typeof payload?.codexProjectId === "string"
          ? payload.codexProjectId.trim()
          : "";
        const codexHostId = typeof payload?.codexHostId === "string"
          ? payload.codexHostId.trim()
          : "";
        const targetRoot = typeof payload?.codexProjectWorkspacePath === "string"
          ? payload.codexProjectWorkspacePath.trim()
          : "";
        await taskPanelStep("核对 SSH 远程项目", confirmRemoteProject(requestedProjectId, codexHostId, targetRoot));
        const controller = await taskPanelStep("切换 SSH 远程项目", waitForRemoteProject(requestedProjectId, codexHostId));
        closePanel(false);
        const existingThreadIds = nativeThreadIds();
        const root = controller.view.dom.closest("[data-codex-composer-root]");
        if (controller.getText().trim() || root.querySelector("[data-composer-attachment-pill]")) {
          throw new Error("输入框已有草稿或附件，请先发送或清空");
        }
        const composer = await taskPanelStep("填入 SSH 任务草稿", fillRemoteTaskDraft(controller, instruction, identifier));
        await prepareTaskMode(payload.collaborationMode, composer);
        setPendingThreadAssociation({
          taskId,
          identifier,
          title,
          composer,
          existingThreadIds,
          projectId: requestedProjectId,
          codexHostId,
          workspacePath: targetRoot,
          submitted: false,
          confirming: false,
          expiresAt: Date.now() + THREAD_ASSOCIATION_TIMEOUT_MS,
        });
        postToFrame({ type: "panel:thread-prepared", payload: { taskId } });
        return;
      }

      const previousThreadId = normalizeThreadId(threadIdFromLocation() || lastNativeThreadId);
      let target = null;
      if (!projectless) {
        const requestedProjectId = typeof payload.codexProjectId === "string"
          ? payload.codexProjectId.trim()
          : "";
        target = await resolveNativeProject(requestedProjectId, workspacePath);
        if (!target) {
          throw new Error(hostText(
            "Codex 中没有映射目标项目或 worktree",
            "The target project or worktree is not mapped in Codex",
          ));
        }
      }

      await dispatchHostMessage({
        type: "navigate-to-route",
        path: "/",
        state: {
          focusComposerNonce: Date.now(),
          project: target ? { type: "local", projectId: target.projectId } : null,
        },
      });
      const selectedProjectId = target
        ? await taskPanelStep("切换项目或工作树", waitForNativeProject(target.targetRoot, target.projectId))
        : payload.codexProjectId || "";
      if (target) lastNativeProjectId = selectedProjectId;
      closePanel(false);
      const existingThreadIds = nativeThreadIds();
      if (!projectless && (autoSubmit || payload.executionPreparation)) {
        await taskPanelStep("选择工作位置", selectNativeWorktree(payload.useWorktree !== false));
      }
      const composer = await prepareTaskComposer(autoSubmit ? "default" : payload.collaborationMode, true);
      // 预填前先登记，确保用户在输入框获得焦点后立即发送也能关联。
      if (!autoSubmit) setPendingThreadAssociation({
        taskId,
        identifier,
        title,
        composer,
        existingThreadIds,
        projectId: selectedProjectId,
        codexHostId: "local",
        workspacePath,
        executionPreparation: payload.executionPreparation === true,
        planningPreparation: payload.planningPreparation === true,
        useWorktree: payload.useWorktree === true,
        submitted: false,
        confirming: false,
        expiresAt: Date.now() + THREAD_ASSOCIATION_TIMEOUT_MS,
      });
      await prefillTaskComposer({
        composer,
        instruction,
        skills: skillReferences,
      });
      if (autoSubmit) {
        const started = await requestHostTaskConversationStart({
          taskId,
          previousThreadId,
          codexProjectId: selectedProjectId,
          codexHostId: "local",
          targetRoot: workspacePath,
          projectless: false,
          instruction,
          skills: skillReferences,
          title,
          useWorktree: payload?.useWorktree !== false,
        });
        startedThreadId = started.threadBinding.threadId;
        await requestHost("bind-native-claim", {
          reservationId,
          taskId,
          threadBinding: started.threadBinding,
          developmentContext: started.developmentContext ?? null,
        });
        return;
      }
      postToFrame({ type: "panel:thread-prepared", payload: { taskId } });
    } catch (error) {
      setPendingThreadAssociation(null);
      if (autoSubmit && reservationId) {
        try {
          const threadId = startedThreadId || error?.threadId;
          const failure = threadId || error?.uncertain === true
            ? hostText(
                "Codex 可能已收到执行消息，请检查原会话后再重试。",
                "Codex may have received the execution message. Check the original conversation before trying again.",
              ) + (threadId ? ` (${threadId})` : "")
            : error instanceof Error ? error.message : "无法创建 Codex 对话";
          await requestHost("fail-native-claim", {
            reservationId,
            taskId,
            error: failure,
          });
          // The queue owns execution errors and clears them after a confirmed
          // takeover; a second global banner would outlive that recovery.
          return;
        } catch (_) {}
      }
      postToFrame({
        type: "panel:thread-create-error",
        payload: {
          taskId,
          error: error instanceof Error ? error.message : "无法创建 Codex 对话",
          ...(typeof error?.threadId === "string" ? { threadId: error.threadId } : {}),
          ...(error?.uncertain === true ? { uncertain: true } : {}),
        },
      });
    } finally {
      pendingThreadCreation = null;
      void publishPendingThreadAssociation();
    }
  }

  async function openTaskThread(binding) {
    return taskPanelStep("切换任务会话", confirmTaskThread(binding));
  }

  async function confirmTaskThread(binding) {
    await openThread(binding);
    const threadId = normalizeThreadId(binding.threadId);
    const deadline = Date.now() + 8_000;
    while (normalizeThreadId(threadIdFromLocation()) !== threadId) {
      if (Date.now() >= deadline) {
        throw new Error("Codex 未确认已切换到绑定对话");
      }
      await new Promise(resolve => window.setTimeout(resolve, 40));
    }
  }

  function buildAutomationHostPayload(payload) {
    return {
      requestId: payload.requestId,
      operation: payload.operation,
      panelProjectId: payload.panelProjectId,
      codexProjectId: payload.codexProjectId,
      projectName: payload.projectName,
      workspacePath: payload.workspacePath,
      skillPath: payload.skillPath,
      ...(payload.automationId === undefined ? {} : { automationId: payload.automationId }),
      enabledByUser: payload.enabledByUser,
      quotaAware: payload.quotaAware,
      intervalMinutes: payload.intervalMinutes,
      model: payload.model,
      reasoningEffort: payload.reasoningEffort,
    };
  }

  async function handleAutomationRequest(payload) {
    const requestId = typeof payload?.requestId === "string" ? payload.requestId : "";
    if (!requestId) return;
    if (!isTrustedPanelOrigin()) {
      postToFrame({
        type: "panel:automation-response",
        payload: { requestId, ok: false, error: "仅本地任务面板可用" },
      });
      return;
    }
    try {
      const response = await requestHost(
        "automation",
        buildAutomationHostPayload(payload),
      );
      postToFrame({
        type: "panel:automation-response",
        payload: response.error
          ? { requestId, ok: false, error: response.error }
          : {
              requestId,
              ok: true,
              item: response.item,
              items: response.items,
              quota: response.quota,
              idleReason: response.idleReason,
              policy: response.policy,
              state: response.state,
              run: response.run,
            },
      });
    } catch (error) {
      postToFrame({
        type: "panel:automation-response",
        payload: {
          requestId,
          ok: false,
          error: error instanceof Error ? error.message : "Codex 自动任务操作失败",
        },
      });
    }
  }

  function handleExternalOpen(payload) {
    try {
      const url = new URL(payload?.url);
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      void requestHost("open-external", { url: url.href }).catch(() => {});
    } catch (_) {}
  }

  async function handleAttachmentOpen(payload) {
    try {
      const result = await requestHost("open-attachment", {
        attachmentId: payload?.attachmentId,
        filename: payload?.filename,
        operation: payload?.operation,
      });
      postToFrame({
        type: "panel:attachment-local-path",
        payload: {
          attachmentId: payload?.attachmentId,
          filename: payload?.filename,
          localPath: result.localPath ?? null,
        },
      });
    } catch (_) {
      postToFrame({
        type: "panel:attachment-local-path",
        payload: { attachmentId: payload?.attachmentId, filename: payload?.filename, localPath: null },
      });
      if (payload?.operation === "local-path") return;
      postToFrame({
        type: "panel:attachment-open-error",
        payload: {
          error: "无法显示附件所在位置，请重新打开附件后重试。",
        },
      });
    }
  }

  function handleDatePickerRequest(payload) {
    const requestId = typeof payload?.requestId === "string" ? payload.requestId : "";
    const value = typeof payload?.value === "string" ? payload.value : "";
    const rect = payload?.rect;
    if (
      !requestId
      || !frame
      || !rect
      || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    ) return;

    const frameRect = frame.getBoundingClientRect();
    const input = document.createElement("input");
    input.type = "date";
    input.value = value;
    input.style.position = "fixed";
    input.style.left = `${frameRect.left + rect.x}px`;
    input.style.top = `${frameRect.top + rect.y}px`;
    input.style.width = `${rect.width}px`;
    input.style.height = `${rect.height}px`;
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    document.body.append(input);
    input.addEventListener("change", () => {
      postToFrame({
        type: "taskboard:date-picker-response",
        payload: { requestId, value: input.value },
      });
      input.remove();
    }, { once: true });
    input.getBoundingClientRect();
    input.showPicker();
  }

  function challengeFrameDocument(event) {
    if (!frame || event.currentTarget !== frame) return;
    frameReady = false;
    frameChallenge = crypto.randomUUID();
    if (active) showLoading();
    postFrameChallenge();
  }

  function onFrameMessage(event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
    const message = event.data;
    if (!usesPrivateFrame()) {
      if (!message || typeof message !== "object") return;
      if (message.type === "panel:frame-awaiting-challenge" || message.type === "taskboard:frame-awaiting-challenge") {
        frameChallenge = crypto.randomUUID();
        postFrameChallenge();
        return;
      }
      if (message.type === "panel:ready") {
        frameReady = true;
        frameReadyWaiters.forEach(({ resolve, timer }) => {
          window.clearTimeout(timer);
          resolve();
        });
        frameReadyWaiters.clear();
        if (active) showFrame();
        postHostContext();
        return;
      }
    } else {
    if (
      !message
      || typeof message !== "object"
      || !frameCapability
      || message.capability !== frameCapability
    ) return;
    if (message.type === "panel:frame-awaiting-challenge" || message.type === "taskboard:frame-awaiting-challenge") {
      if (!frameChallenge) frameChallenge = crypto.randomUUID();
      postFrameChallenge();
      return;
    }
    if (!frameChallenge || message.challenge !== frameChallenge) return;
    if (message.type === "panel:ready" || message.type === "taskboard:ready") {
      if (frameReady) return;
      frameReady = true;
      frameReadyWaiters.forEach(({ resolve, timer }) => {
        window.clearTimeout(timer);
        resolve();
      });
      frameReadyWaiters.clear();
      if (active) showFrame();
      postHostContext();
      return;
    }
    }
    if (message.type === "panel:drag-region") {
      updateDragRegion(message.payload);
      return;
    }
    if (!isTrustedPanelOrigin()) return;
    if (message.type === "panel:open-thread" || message.type === "taskboard:open-thread") {
      if (!message.payload?.threadId) return;
      void openTaskThread(message.payload).catch(error => {
        postToFrame({ type: "panel:thread-open-error", payload: { error: error.message || "无法打开 Codex 对话" } });
      });
      return;
    }
    if (message.type === "panel:expand-sidebar") {
      expandNativeSidebar();
      return;
    }
    if (message.type === "panel:automation-request") {
      void handleAutomationRequest(message.payload);
      return;
    }
    if (message.type === "panel:open-external" || message.type === "taskboard:open-external") {
      handleExternalOpen(message.payload);
      return;
    }
    if (message.type === "panel:open-attachment" || message.type === "taskboard:open-attachment") {
      void handleAttachmentOpen(message.payload);
      return;
    }
    if (message.type === "panel:date-picker-request" || message.type === "taskboard:date-picker-request") {
      handleDatePickerRequest(message.payload);
      return;
    }
    if (message.type === "panel:create-thread" || message.type === "taskboard:create-thread") {
      void createThreadForTask(message.payload);
    }
  }

  function updateDragRegion(payload) {
    if (!dragRegion || !noDragLeft || !noDragRight) return;
    const [x, y, width, height] = [payload?.x, payload?.y, payload?.width, payload?.height];
    if (![x, y, width, height].every((value) => Number.isFinite(value)) || width <= 0 || height <= 0) {
      dragRegion.hidden = true;
      noDragLeft.hidden = true;
      noDragRight.hidden = true;
      return;
    }
    const left = Math.max(0, x);
    const right = left + width;
    dragRegion.style.left = `${left}px`;
    dragRegion.style.top = `${Math.max(0, y)}px`;
    dragRegion.style.width = `${width}px`;
    dragRegion.style.height = `${height}px`;
    noDragLeft.style.left = "0";
    noDragLeft.style.top = `${Math.max(0, y)}px`;
    noDragLeft.style.width = `${left}px`;
    noDragLeft.style.height = `${height}px`;
    noDragRight.style.left = `${right}px`;
    noDragRight.style.top = `${Math.max(0, y)}px`;
    noDragRight.style.right = "0";
    noDragRight.style.height = `${height}px`;
    dragRegion.hidden = false;
    noDragLeft.hidden = left <= 0;
    noDragRight.hidden = right >= page.clientWidth;
  }

  function createPage() {
    const section = document.createElement("section");
    section.id = PAGE_ID;
    section.hidden = true;
    section.setAttribute(OWNED_ATTRIBUTE, "true");
    section.setAttribute("role", "region");
    section.setAttribute("aria-label", "任务面板");

    status = document.createElement("div");
    status.id = STATUS_ID;
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    section.appendChild(status);

    dragRegion = document.createElement("div");
    dragRegion.id = DRAG_REGION_ID;
    dragRegion.hidden = true;
    dragRegion.setAttribute(OWNED_ATTRIBUTE, "true");
    dragRegion.setAttribute("aria-hidden", "true");
    section.appendChild(dragRegion);

    noDragLeft = document.createElement("div");
    noDragLeft.id = NO_DRAG_LEFT_ID;
    noDragLeft.hidden = true;
    noDragLeft.setAttribute(OWNED_ATTRIBUTE, "true");
    noDragLeft.setAttribute("aria-hidden", "true");
    section.appendChild(noDragLeft);

    noDragRight = document.createElement("div");
    noDragRight.id = NO_DRAG_RIGHT_ID;
    noDragRight.hidden = true;
    noDragRight.setAttribute(OWNED_ATTRIBUTE, "true");
    noDragRight.setAttribute("aria-hidden", "true");
    section.appendChild(noDragRight);
    return section;
  }

  function showLoading() {
    if (!status) return;
    status.replaceChildren(document.createTextNode("正在启动任务面板…"));
    status.hidden = false;
    if (frame) frame.hidden = true;
  }

  function showFrame() {
    if (accountNeedsConfirmation) return;
    taskPanelFailures.delete("加载任务面板");
    if (status) status.hidden = true;
    if (frame) {
      frame.hidden = false;
      frame.focus?.();
    }
  }

  function showLoadError(message) {
    taskPanelFailures.add("加载任务面板");
    if (!status) return;
    const content = document.createElement("div");
    const text = document.createElement("div");
    text.textContent = message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "重新加载";
    retry.addEventListener("click", showPanel);
    content.append(text, retry);
    status.replaceChildren(content);
    status.hidden = false;
    if (frame) frame.hidden = true;
  }

  function cancelFrameReadyWaiters(error) {
    frameReadyWaiters.forEach(({ reject, timer }) => {
      window.clearTimeout(timer);
      reject(error);
    });
    frameReadyWaiters.clear();
  }

  function waitForFrameReady() {
    if (frameReady) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        timer: window.setTimeout(() => {
          frameReadyWaiters.delete(waiter);
          reject(new Error("任务面板页面加载超时"));
        }, FRAME_READY_TIMEOUT_MS),
      };
      frameReadyWaiters.add(waiter);
    });
  }

  function loadPanelFrame(cacheBust = false) {
    cancelFrameReadyWaiters(new Error("任务面板正在重新加载"));
    frame?.remove();
    frame = null;
    framePanelUrl = "";
    frameCapability = "";
    frameChallenge = "";
    frameReady = false;
    if (dragRegion) dragRegion.hidden = true;
    if (noDragLeft) noDragLeft.hidden = true;
    if (noDragRight) noDragRight.hidden = true;

    const panelUrl = resolvePanelUrl();
    if (cacheBust) {
      panelUrl.searchParams.set(FRAME_REFRESH_PARAM, Date.now().toString(36));
    }
    panelOrigin = panelUrl.origin;
    framePanelUrl = panelUrl.href;
    const privateFrame = usesPrivateFrame();
    frameOrigin = privateFrame ? "null" : panelUrl.origin;
    const frameName = privateFrame ? `codex-panel-${crypto.randomUUID()}` : "";
    frameCapability = privateFrame ? crypto.randomUUID() : "";
    const nextFrame = document.createElement("iframe");
    nextFrame.id = FRAME_ID;
    if (frameName) nextFrame.name = frameName;
    nextFrame.hidden = true;
    if (privateFrame) {
      nextFrame.setAttribute("sandbox", "allow-scripts allow-forms allow-modals allow-downloads");
      nextFrame.src = "about:blank";
      nextFrame.addEventListener("load", challengeFrameDocument);
    } else {
      nextFrame.src = panelUrl.href;
      nextFrame.setAttribute(
        "allow",
        "clipboard-read; clipboard-write; local-network-access; loopback-network; local-network",
      );
      nextFrame.addEventListener("load", postHostContext);
    }
    nextFrame.title = "任务面板";
    nextFrame.referrerPolicy = "no-referrer";
    if (privateFrame) nextFrame.setAttribute("allow", "clipboard-read; clipboard-write");
    frame = nextFrame;
    page.appendChild(nextFrame);
    return { frameName, frameCapability };
  }

  function reloadFrame() {
    if (!frame) return false;
    const generation = ++openGeneration;
    if (active && accountNeedsConfirmation) {
      void preparePanel(generation, true);
      return true;
    }
    if (active) showLoading();
    const frameRequest = loadPanelFrame(true);
    void (usesPrivateFrame() ? requestHostLoadFrame(frameRequest) : Promise.resolve())
      .then(() => waitForFrameReady())
      .then(() => {
          if (!active || generation !== openGeneration) return;
          showFrame();
          postHostContext();
      })
      .catch((error) => {
        if (!active || generation !== openGeneration) return;
        showLoadError(error.message);
      });
    return true;
  }

  function managedPanelOrigin() {
    const configuredValue = typeof window.__CODEX_PANEL_MANAGED_ORIGIN__ === "string"
      ? window.__CODEX_PANEL_MANAGED_ORIGIN__
      : window.__CODEX_TASKBOARD_MANAGED_ORIGIN__;
    const configured = typeof configuredValue === "string" ? configuredValue.trim() : "";
    try {
      return new URL(configured || DEFAULT_PANEL_URL).origin;
    } catch (_) {
      return new URL(DEFAULT_PANEL_URL).origin;
    }
  }

  function isTrustedPanelOrigin(origin = panelOrigin || frameOrigin) {
    return Boolean(origin) && origin === managedPanelOrigin();
  }

  function hasLiveHostBinding() {
    return typeof HOST_CAPABILITY === "string"
      && HOST_CAPABILITY.length > 0
      && Number.isFinite(hostHeartbeatAt)
      && Date.now() - hostHeartbeatAt <= HOST_HEARTBEAT_MAX_AGE_MS;
  }

  async function waitForLiveHostBinding() {
    const deadline = Date.now() + HOST_BINDING_READY_TIMEOUT_MS;
    while (!hasLiveHostBinding() && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    if (!hasLiveHostBinding()) {
      throw new Error("Codex 桥接尚未就绪，请稍后重试");
    }
  }

  async function requestHost(action, payload = {}, timeoutMs = HOST_REQUEST_TIMEOUT_MS) {
    await waitForLiveHostBinding();
    const id = `${Date.now().toString(36)}-${(++hostRequestSequence).toString(36)}`;
    const operation = new Promise((resolve, reject) => {
      const timeout = timeoutMs === null
        ? null
        : window.setTimeout(() => {
            hostRequests.delete(id);
            const error = new Error("任务面板启动器没有响应");
            if (action === "start-task-conversation") error.uncertain = true;
            reject(error);
          }, timeoutMs);
      hostRequests.set(id, { resolve, reject, timeout });
      try {
        window.postMessage({
          type: HOST_REQUEST_MESSAGE,
          capability: HOST_CAPABILITY,
          payload: { ...payload, id, action },
        }, window.location.origin);
      } catch (error) {
        if (timeout !== null) window.clearTimeout(timeout);
        hostRequests.delete(id);
        reject(error);
      }
    });
    const step = {
      "confirm-task-conversation": "确认并命名任务会话",
      "start-task-conversation": "启动任务会话",
      "bind-native-claim": "关联任务会话",
      "next-native-claim": "读取待执行任务",
    }[action];
    return step ? taskPanelStep(step, operation) : operation;
  }

  function requestHostEnsure(panelUrl) {
    if (panelUrl.origin !== managedPanelOrigin() || !hasLiveHostBinding()) {
      return Promise.resolve({ managed: false, restarted: false });
    }
    return requestHost("ensure");
  }

  function requestHostLoadFrame({ frameName, frameCapability: capability }) {
    return requestHost("load-frame", { frameName, frameCapability: capability });
  }

  async function readTaskTurn(threadId) {
    const prepared = await requestHost("read-task-turn", { threadId });
    if (prepared?.previousTurnId !== null && !prepared?.previousTurnId) {
      throw new Error(hostText("Codex 未确认上一轮消息，请重新准备草稿",
        "Codex could not confirm the previous turn. Prepare the draft again."));
    }
    return prepared.previousTurnId;
  }

  function prefillTaskComposer({ composer, instruction, skills, threadId }) {
    if (activeTaskEditor(threadId ? "thread" : "home") !== composer
      || (threadId && normalizeThreadId(threadIdFromLocation()) !== normalizeThreadId(threadId))) {
      throw new Error("当前会话或输入框已切换，请重新准备草稿");
    }
    const controller = quickPhraseController(composer.closest("[data-codex-composer-root]"), composer);
    return taskPanelStep("填入技能和草稿", fillTaskDraft(controller, skills, instruction));
  }

  function requestHostTaskConversationStart({
    taskId,
    previousThreadId,
    codexProjectId,
    codexHostId,
    targetRoot,
    projectless = !targetRoot,
    instruction,
    skills,
    title,
    useWorktree = false,
  }) {
    return requestHost("start-task-conversation", {
      taskId,
      previousThreadId,
      codexProjectId,
      codexHostId,
      targetRoot,
      projectless,
      instruction,
      skills,
      title,
      useWorktree,
    }, TASK_CONVERSATION_REQUEST_TIMEOUT_MS);
  }

  async function pollNativeClaim() {
    if (
      nativeClaimPollInFlight
      || pendingThreadCreation
      || (pendingThreadAssociation && Date.now() <= pendingThreadAssociation.expiresAt)
      || !hasLiveHostBinding()
    ) return;
    nativeClaimPollInFlight = true;
    try {
      const response = await requestHost("next-native-claim");
      if (response?.claim) await createThreadForTask(response.claim);
    } catch (_) {
      // The next heartbeat retries after the launcher or Panel service recovers.
    } finally {
      nativeClaimPollInFlight = false;
    }
  }

  function frameMatchesPanelUrl(panelUrl) {
    if (!frame || !framePanelUrl) return false;
    try {
      const loadedUrl = new URL(framePanelUrl);
      loadedUrl.searchParams.delete(FRAME_REFRESH_PARAM);
      const expectedUrl = new URL(panelUrl.href);
      expectedUrl.searchParams.delete(FRAME_REFRESH_PARAM);
      return loadedUrl.href === expectedUrl.href;
    } catch (_) {
      return false;
    }
  }

  function onHostResponse(response) {
    if (!response || typeof response !== "object" || typeof response.id !== "string") return;
    const pending = hostRequests.get(response.id);
    if (!pending) return;
    if (pending.timeout !== null) window.clearTimeout(pending.timeout);
    hostRequests.delete(response.id);
    if (response.ok) pending.resolve(response);
    else {
      const error = new Error(response.error || "任务面板服务启动失败");
      if (typeof response.code === "string") error.code = response.code;
      if (typeof response.threadId === "string") error.threadId = response.threadId;
      if (response.uncertain === true) error.uncertain = true;
      pending.reject(error);
    }
  }

  function onHostBridgeMessage(event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const message = event.data;
    if (!message || typeof message !== "object" || message.capability !== HOST_CAPABILITY) return;
    if (message.type === HOST_HEARTBEAT_MESSAGE) {
      hostHeartbeatAt = Number(message.at) || 0;
      hideUsageBanner = message.hideUsageBanner === true;
      setUsageDotMatrix(message.usageDotMatrix !== false);
      setUsageAnimationMode(message.usageAnimationMode);
      setUsageAnimationSpeeds(message.usageAnimationMinSpeed, message.usageAnimationMaxSpeed);
      setThreadUsageAboveComposer(message.threadUsageAboveComposer === true);
      setThreadUsageVisible(message.showThreadUsage !== false);
      window.__codexPanelProviderQuotaV1__?.setEnabled(message.customProviderQuotaFix === true);
      window.__codexPanelProviderUltrafastV1__?.setEnabled(message.customProviderUltrafast === true);
      window.__codexPanelDotEntryV1__?.setEnabled(message.showCustomProviderDot === true);
      window.__codexPanelProjectlessChatV1__?.setEnabled(message.defaultProjectlessChat === true);
      window.__codexPanelForceReloadSkillsV1__?.setEnabled(message.showForceReloadSkills === true);
      window.__codexPanelSettingsPresentationV1__?.setMode(message.nativeSettingsMode);
      window.__codexPanelSidebarLayoutV1__?.setMode(message.nativeSidebarLayout);
      window.__codexPanelSummaryLayoutV1__?.setMode(message.nativeSummaryLayout);
      window.__codexPanelBottomTerminalV1__?.setLayout(message.terminalLayout);
      syncUsageBannerVisibility();
      window[HOST_STARTUP_TOKEN_NAME] = message.startupToken ?? null;
      return;
    }
    if (message.type === HOST_RESPONSE_MESSAGE) onHostResponse(message.response);
  }

  async function preparePanel(generation, cacheBust = false) {
    const panelUrl = resolvePanelUrl();
    const canReuse = !cacheBust && frameReady && frame?.isConnected && status?.hidden && frameMatchesPanelUrl(panelUrl);
    if (canReuse && !accountNeedsConfirmation) {
      showFrame();
      postHostContext();
      return;
    }
    if (!canReuse) showLoading();

    try {
      const [result, context] = await Promise.all([
        requestHostEnsure(panelUrl),
        isTrustedPanelOrigin(panelUrl.origin)
          ? captureHostContext()
          : Promise.resolve(null),
      ]);
      if (!active || generation !== openGeneration) return;
      const user = context?.user ?? null;
      const accountChanged = currentCodexUser?.id !== user?.id;
      currentCodexUser = user;
      accountNeedsConfirmation = false;
      if (accountChanged) hostContextSnapshot = null;
      hostContextSnapshot = {
        ...hostContextSnapshot,
        ...context,
        projects: context?.projects?.length > 0
          ? context.projects
          : hostContextSnapshot?.projects ?? [],
      };
      if (!canReuse || !frameReady || result.restarted || accountChanged) {
        showLoading();
        const frameRequest = loadPanelFrame(cacheBust);
        if (usesPrivateFrame()) await requestHostLoadFrame(frameRequest);
        await waitForFrameReady();
      }
      if (!active || generation !== openGeneration) return;
      postHostContext();
      showFrame();
    } catch (error) {
      if (!active || generation !== openGeneration) return;
      const bindingAvailable = hasLiveHostBinding();
      showLoadError(bindingAvailable
        ? error.message
        : "未连接到 Panel 启动器。请在 Codex Panel 中启动或重启服务，然后点击“重新加载”。");
    }
  }

  function onCodexAccountNotification(event) {
    if ((event.source !== window || event.origin !== window.location.origin) && (event.source !== null || event.origin)) return;
    const message = event.data;
    if (message?.type !== "mcp-notification" || message.hostId !== "local") return;
    if (message.method !== "account/updated" && (message.method !== "account/login/completed" || message.params?.success !== true)) return;
    if (!isTrustedPanelOrigin(resolvePanelUrl().origin)) return;
    accountNeedsConfirmation = true;
    if (frame) frame.hidden = true;
    if (active) void preparePanel(++openGeneration);
  }

  function restoreNativeContent() {
    document.querySelectorAll(`[${HIDDEN_ATTRIBUTE}="true"]`)
      .forEach((node) => node.removeAttribute(HIDDEN_ATTRIBUTE));
    document.querySelectorAll(`[${HOST_ATTRIBUTE}="true"]`)
      .forEach((node) => node.removeAttribute(HOST_ATTRIBUTE));
  }

  function closeNativeBrowserPanel() {
    if (suspendedNativeBrowserPanel) return;
    const browserPanel = Array.from(
      document.querySelectorAll("[data-browser-sidebar-webview]"),
    ).find((node) => window.getComputedStyle(node).visibility !== "hidden");
    if (!browserPanel) return;
    const webview = browserPanel.querySelector("webview");
    suspendedNativeBrowserPanel = {
      conversationId: webview?.getAttribute("data-browser-sidebar-conversation-id") || null,
      browserTabId: webview?.getAttribute("data-browser-sidebar-browser-tab-id") || null,
    };
    window.dispatchEvent(new MessageEvent("message", {
      data: {
        type: "toggle-browser-panel",
        open: false,
        source: "manual",
        initiator: "panel_open",
      },
    }));
  }

  function restoreNativeBrowserPanel() {
    const browserPanel = suspendedNativeBrowserPanel;
    suspendedNativeBrowserPanel = null;
    if (!browserPanel) return;
    const data = {
      type: "toggle-browser-panel",
      open: true,
      source: "manual",
      initiator: "panel_close",
    };
    if (browserPanel.conversationId) data.conversationId = browserPanel.conversationId;
    if (browserPanel.browserTabId) data.browserTabId = browserPanel.browserTabId;
    window.dispatchEvent(new MessageEvent("message", { data }));
  }

  function mountActivePage() {
    if (!active) return false;
    if (!page) page = createPage();
    const mount = findPageMount();
    if (!mount) return false;
    const { surface, rail } = mount;

    let remounted = false;
    if (page.parentElement !== surface) {
      restoreNativeContent();
      surface.appendChild(page);
      // Moving the page rebuilds the frame's browsing context, so the document
      // the host installed with Page.setDocumentContent is gone for good.
      if (frame) {
        frameReady = false;
        remounted = true;
      }
    }
    surface.setAttribute(HOST_ATTRIBUTE, "true");
    page.style.left = rail ? `${rail.getBoundingClientRect().right - surface.getBoundingClientRect().left}px` : "0px";
    page.style.top = rail ? "" : "0px";
    Array.from(surface.children).forEach((child) => {
      if (child !== page && child !== rail && child.getAttribute(OWNED_ATTRIBUTE) !== "true") {
        child.setAttribute(HIDDEN_ATTRIBUTE, "true");
      }
    });
    syncNativeRailIcons();
    page.hidden = false;
    document.documentElement.setAttribute("data-codex-panel-open", "true");
    return remounted;
  }

  function closePanel(restoreFocus = true) {
    if (!active && page?.hidden !== false) return;
    openGeneration += 1;
    active = false;
    if (page) page.hidden = true;
    restoreNativeContent();
    restoreNativeBrowserPanel();
    restoreNativeRailIcons();
    document.documentElement.removeAttribute("data-codex-panel-open");
    syncEntryState();
    if (restoreFocus) lastFocusedElement?.focus?.();
    lastFocusedElement = null;
    if (hostContextSnapshot) hostContextSnapshot = { projects: hostContextSnapshot.projects };
  }

  function showPanel() {
    if (destroyed) return;
    if (!active) {
      lastFocusedElement = document.activeElement;
      const context = readHostContext();
      hostContextSnapshot = {
        ...context,
        projects: context.projects.length > 0 ? context.projects : hostContextSnapshot?.projects ?? [],
      };
    }
    const generation = ++openGeneration;
    active = true;
    closeNativeBrowserPanel();
    ensureEntry();
    mountActivePage();
    syncEntryState();
    void preparePanel(generation);
  }

  function connectNativeNavigation() {
    if (nativeNavigator) return true;
    const surface = document.querySelector("aside") || document.querySelector("main");
    const fiberKey = surface && Object.keys(surface).find((key) => key.startsWith("__reactFiber$"));
    // Codex's MemoryRouter exposes its navigator through the ancestor Router props.
    // Do not call listen(): memory history has a single listener owned by React.
    for (let fiber = surface?.[fiberKey]; fiber; fiber = fiber.return) {
      const props = fiber.memoizedProps;
      // 新版 Data Router 的 navigator 没有 location；通过 router 的状态与订阅跟随原生导航。
      const router = props?.router || props?.value?.router;
      if (router?.state?.location && typeof router.navigate === "function" && typeof router.subscribe === "function") {
        nativeNavigator = {
          get location() { return router.state.location; },
          get action() { return router.state.historyAction; },
          push(path, state) { return router.navigate(path, { state }); },
          go(delta) { return router.navigate(delta); },
        };
        const unsubscribe = router.subscribe(syncNativeNavigation);
        detachNativeNavigation = () => {
          unsubscribe();
          nativeNavigator = null;
        };
        return true;
      }
      const navigator = props?.navigator || props?.value?.navigator;
      if (!navigator?.location || !["push", "replace", "go"].every((name) => typeof navigator[name] === "function")) continue;
      nativeNavigator = navigator;
      const restore = [];
      for (const name of ["push", "replace", "go"]) {
        const original = navigator[name];
        const wrapped = function (...args) {
          const result = original.apply(this, args);
          syncNativeNavigation();
          return result;
        };
        navigator[name] = wrapped;
        restore.push(() => { if (navigator[name] === wrapped) navigator[name] = original; });
      }
      detachNativeNavigation = () => {
        restore.forEach((restoreMethod) => restoreMethod());
        nativeNavigator = null;
      };
      return true;
    }
    return false;
  }

  function syncNativeNavigation() {
    if (destroyed || !nativeNavigator) return;
    const location = nativeNavigator.location;
    if (location === lastNativeLocation) return;
    const previousLocation = lastNativeLocation;
    lastNativeLocation = location;
    pendingPanelClose = null;
    // Codex replaces route state in place and assigns a new key after Panel opens.
    if (nativeNavigator.action === "REPLACE"
      && panelLocationKeys.has(previousLocation?.key)
      && location.state?.[PANEL_ROUTE_STATE] === true
      && location.pathname === previousLocation.pathname
      && location.search === previousLocation.search
      && location.hash === previousLocation.hash) {
      panelLocationKeys.delete(previousLocation.key);
      panelLocationKeys.add(location.key);
    }
    const match = location.pathname.match(/^\/local\/([^/]+)$/);
    if (match) lastNativeThreadId = normalizeThreadId(decodeURIComponent(match[1]));
    // Native destinations copy cached route state into new history entries.
    // Only history keys created by opening Panel may restore it.
    if (pendingPanelNavigation && location.state?.[PANEL_ROUTE_STATE] === true) {
      panelLocationKeys.add(location.key);
      pendingPanelNavigation = false;
    }
    if (location.state?.[PANEL_ROUTE_STATE] === true && panelLocationKeys.has(location.key)) {
      if (!active) showPanel();
    } else {
      const home = window.__codexPanelSidebarLayoutV1__?.isHome?.(location) ?? (match || location.pathname === "/");
      if (home) lastChatLocation = location;
      if (active) closePanel(false);
      else syncEntryState();
    }
    void publishPendingThreadAssociation();
    syncQuickPhrases();
  }

  async function openPanel() {
    if (destroyed || active || pendingPanelNavigation) return;
    if (!connectNativeNavigation()) {
      throw new Error("无法连接 Codex 原生导航，请等待页面加载后重试");
    }
    const { pathname, search, hash, state } = nativeNavigator.location;
    if (state?.[PANEL_ROUTE_STATE] === true && panelLocationKeys.has(nativeNavigator.location.key)) {
      showPanel();
    } else {
      pendingPanelNavigation = true;
      try {
        await nativeNavigator.push({ pathname, search, hash }, { [PANEL_ROUTE_STATE]: true });
      } finally {
        pendingPanelNavigation = false;
      }
    }
  }

  function leavePanel() {
    const location = nativeNavigator?.location;
    if (location?.state?.[PANEL_ROUTE_STATE] === true && panelLocationKeys.has(location.key)) {
      // 原生返回可能比点击处理晚提交，同一面板页只发出一次返回。
      if (pendingPanelClose === location) return;
      pendingPanelClose = location;
      nativeNavigator.go(-1);
    } else {
      closePanel();
    }
  }

  function goHome() {
    if (!connectNativeNavigation() || nativeNavigator.location === lastChatLocation) return;
    const { pathname, search, hash, state } = lastChatLocation ?? { pathname: "/" };
    nativeNavigator.push({ pathname, search, hash }, state);
  }

  function openSidebarPage(pathname, search) {
    if (active || !connectNativeNavigation()) return;
    nativeNavigator.push({ pathname, search, hash: "" });
  }

  function onDocumentClick(event) {
    const destination = event.target?.closest?.(':is(nav[data-app-navigation-rail], #app-shell-sidebar) [data-sidebar-destination], [data-codex-panel-rail] .sidebar-item[aria-current="page"]');
    if (!destination || destination.getAttribute("data-sidebar-destination") === NATIVE_PANEL_DESTINATION_ID) return;
    pendingPanelNavigation = false;
    if (!active || destination.getAttribute("aria-current") !== "page") return;
    event.preventDefault();
    event.stopPropagation();
    if (!destination.closest("nav[data-app-navigation-rail]")) {
      leavePanel();
      return;
    }
    const { pathname, search, hash, state } = nativeNavigator.location;
    nativeNavigator.push({ pathname, search, hash }, { ...state, [PANEL_ROUTE_STATE]: false });
  }

  function scheduleRefresh() {
    if (destroyed) return;
    syncUsageBannerVisibility();
    syncQuickPhrases();
    if (reattachTimer !== null) return;
    reattachTimer = window.setTimeout(() => {
      reattachTimer = null;
      connectNativeNavigation();
      syncNativeNavigation();
      ensureEntry();
      syncRepositoryBranchPrefixEntry();
      if (mountActivePage()) reloadFrame();
      void publishPendingThreadAssociation();
      postHostContext();
      syncQuickPhrases();
    }, REATTACH_DELAY_MS);
  }

  function refresh() {
    connectNativeNavigation();
    syncNativeNavigation();
    syncUsageBannerVisibility();
    ensureEntry();
    syncRepositoryBranchPrefixEntry();
    if (mountActivePage()) reloadFrame();
    void publishPendingThreadAssociation();
    postHostContext();
    syncQuickPhrases();
  }

  function syncRepositoryBranchPrefixEntry() {
    const input = document.querySelector('input[aria-label="Branch prefix"], input[aria-label="分支前缀"], input[aria-label="分支前綴"]');
    if (!input || input.closest(`[${OWNED_ATTRIBUTE}]`) || input.parentElement.querySelector(".codex-panel-repository-prefix-entry")) return;
    installStyles();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "codex-panel-repository-prefix-entry cursor-interaction";
    button.setAttribute(OWNED_ATTRIBUTE, "true");
    button.textContent = hostText("按仓库配置…", "Configure by repository…");
    button.addEventListener("click", () => void configureRepositoryBranchPrefix());
    input.parentElement.append(button);
  }

  async function configureRepositoryBranchPrefix() {
    if (repositoryBranchPrefixDialog) { repositoryBranchPrefixDialog.showModal(); return; }
    const dialog = document.createElement("dialog");
    dialog.className = "codex-panel-phrases-dialog codex-panel-repository-prefix";
    dialog.setAttribute(OWNED_ATTRIBUTE, "true");
    dialog.setAttribute("aria-labelledby", "codex-panel-repository-prefix-title");
    dialog.innerHTML = '<header><h2 id="codex-panel-repository-prefix-title"></h2><button type="button" class="codex-panel-prefix-add cursor-interaction"></button></header><p class="codex-panel-phrases-hint"></p><p class="codex-panel-phrases-status" role="alert"></p><section class="codex-panel-prefix-list-view"><div class="codex-panel-prefix-list" role="list"></div><footer><button type="button"></button></footer></section><form hidden><label for="codex-panel-prefix-repository"></label><select id="codex-panel-prefix-repository"></select><p class="codex-panel-repository-prefix-path"></p><label for="codex-panel-prefix-mode"></label><select id="codex-panel-prefix-mode"></select><label for="codex-panel-prefix-value"></label><input id="codex-panel-prefix-value" type="text" maxlength="200" autocomplete="off" spellcheck="false"><footer><button type="button"></button><button type="submit"></button></footer></form>';
    const title = dialog.querySelector("h2");
    title.textContent = hostText("仓库分支前缀", "Repository branch prefixes");
    dialog.querySelector(".codex-panel-phrases-hint").textContent = hostText("直接修改前缀，移开焦点或按 Enter 保存；留空则不添加前缀。删除配置后恢复全局设置。应用到新建会话和分支名称建议，已有会话可能保留原指令。", "Edit a prefix directly, then leave the field or press Enter to save. Leave it empty for no prefix; delete the configuration to use the global setting. Applies to new chats and suggested branch names; existing chats may retain their instructions.");
    const listView = dialog.querySelector(".codex-panel-prefix-list-view");
    const list = dialog.querySelector('[role="list"]');
    list.setAttribute("aria-label", hostText("已配置的仓库", "Configured repositories"));
    const form = dialog.querySelector("form");
    const add = dialog.querySelector(".codex-panel-prefix-add");
    add.textContent = hostText("添加", "Add");
    const repository = dialog.querySelector("#codex-panel-prefix-repository");
    const mode = dialog.querySelector("#codex-panel-prefix-mode");
    const value = dialog.querySelector("#codex-panel-prefix-value");
    const status = dialog.querySelector('[role="alert"]');
    const submit = form.querySelector('button[type="submit"]');
    const cancel = form.querySelector('button[type="button"]');
    dialog.querySelector('label[for="codex-panel-prefix-repository"]').textContent = hostText("仓库", "Repository");
    dialog.querySelector('label[for="codex-panel-prefix-mode"]').textContent = hostText("前缀模式", "Prefix mode");
    dialog.querySelector('label[for="codex-panel-prefix-value"]').textContent = hostText("自定义前缀", "Custom prefix");
    value.placeholder = "feature/";
    for (const [id, label] of [["custom", hostText("自定义前缀", "Custom prefix")], ["none", hostText("不添加前缀", "No prefix")]]) {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = label;
      mode.append(option);
    }
    submit.textContent = hostText("保存", "Save");
    cancel.textContent = hostText("取消", "Cancel");
    const close = listView.querySelector("button");
    close.textContent = hostText("完成", "Done");
    close.addEventListener("click", () => dialog.close());
    const updateMode = () => {
      value.hidden = mode.value !== "custom";
      value.required = mode.value === "custom";
      dialog.querySelector('label[for="codex-panel-prefix-value"]').hidden = value.hidden;
    };
    mode.addEventListener("change", updateMode);
    let projects = [], loading = true;
    const runtime = () => window.__codexPanelRepositoryBranchPrefixV1__;
    const projectFor = id => {
      const saved = runtime()?.get(id);
      return projects.find(project => project.id === id) ?? {
        id,
        name: saved?.rootPaths[0]?.split(/[\\/]/).filter(Boolean).at(-1) || id,
        hostId: saved?.hostId,
        rootPaths: saved?.rootPaths,
        workspacePath: saved?.rootPaths[0],
      };
    };
    const updatePath = () => {
      dialog.querySelector(".codex-panel-repository-prefix-path").textContent = projectFor(repository.value).workspacePath ?? "";
    };
    repository.addEventListener("change", updatePath);
    const renderList = () => {
      form.hidden = true;
      listView.hidden = false;
      add.hidden = false;
      title.textContent = hostText("仓库分支前缀", "Repository branch prefixes");
      list.replaceChildren();
      const configured = Object.keys(runtime()?.list() ?? {}).filter(id => runtime().get(id))
        .map(id => projectFor(id)).sort((left, right) => left.name.localeCompare(right.name));
      for (const project of configured) {
        const saved = runtime().get(project.id);
        const row = document.createElement("div");
        row.className = "codex-panel-prefix-row";
        row.setAttribute("role", "listitem");
        const copy = document.createElement("div");
        copy.className = "codex-panel-prefix-copy";
        const name = document.createElement("strong");
        name.textContent = project.name;
        const prefix = document.createElement("input");
        prefix.type = "text";
        prefix.className = "codex-panel-prefix-value";
        prefix.value = saved.prefix;
        prefix.placeholder = hostText("不添加前缀", "No prefix");
        prefix.maxLength = 200;
        prefix.disabled = loading;
        prefix.autocomplete = "off";
        prefix.spellcheck = false;
        prefix.setAttribute("aria-label", hostText(`${project.name} 的分支前缀`, `Branch prefix for ${project.name}`));
        prefix.addEventListener("blur", () => {
          try {
            const next = prefix.value.trim();
            if (runtime().get(project.id)?.prefix !== next) runtime().set(project.id, { ...saved, prefix: next });
            prefix.value = next;
            prefix.removeAttribute("aria-invalid");
            status.textContent = "";
          } catch (error) { prefix.setAttribute("aria-invalid", "true"); status.textContent = error.message; }
        });
        prefix.addEventListener("keydown", event => {
          if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); prefix.blur(); }
        });
        copy.append(name);
        if (project.workspacePath) {
          const path = document.createElement("small");
          path.textContent = project.workspacePath;
          path.title = project.workspacePath;
          path.tabIndex = 0;
          copy.append(path);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "codex-panel-prefix-remove cursor-interaction";
        remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>';
        remove.title = hostText("删除配置，恢复全局设置", "Delete configuration and use the global setting");
        remove.setAttribute("aria-label", hostText(`删除 ${project.name} 的配置，恢复全局设置`, `Delete configuration for ${project.name} and use the global setting`));
        remove.addEventListener("click", () => {
          try { runtime().remove(project.id); status.textContent = ""; renderList(); }
          catch (error) { status.textContent = error.message; }
        });
        row.append(copy, prefix, remove);
        list.append(row);
      }
      if (!configured.length) list.textContent = hostText("还没有单独配置的仓库，点击“添加”设置。", "No repository configurations yet. Choose Add to create one.");
      add.disabled = loading || !projects.some(project => !runtime()?.get(project.id));
    };
    const openAddForm = () => {
      const choices = projects.filter(project => !runtime()?.get(project.id));
      if (!choices.length) return;
      repository.replaceChildren();
      for (const project of choices) {
        const option = document.createElement("option");
        option.value = project.id;
        option.textContent = project.name;
        repository.append(option);
      }
      if (choices.some(project => project.id === quickPhrasesProjectId)) repository.value = quickPhrasesProjectId;
      mode.value = "custom";
      value.value = "";
      status.textContent = "";
      title.textContent = hostText("添加仓库前缀", "Add repository prefix");
      add.hidden = true;
      listView.hidden = true;
      form.hidden = false;
      updatePath();
      updateMode();
      repository.focus();
    };
    add.addEventListener("click", openAddForm);
    cancel.addEventListener("click", () => { status.textContent = ""; renderList(); (add.disabled ? close : add).focus(); });
    form.addEventListener("submit", event => {
      event.preventDefault();
      try {
        if (!runtime()) throw new Error(hostText("仓库分支前缀适配尚未就绪", "Repository branch prefixes are not ready"));
        const project = projectFor(repository.value);
        if (mode.value === "custom" && !value.value.trim()) throw new Error(hostText("请输入自定义前缀，或选择“不添加前缀”。", "Enter a custom prefix, or choose No prefix."));
        runtime().set(project.id, { prefix: mode.value === "none" ? "" : value.value.trim(), hostId: project.hostId ?? "local", rootPaths: project.rootPaths ?? (project.workspacePath ? [project.workspacePath] : []) });
        status.textContent = "";
        renderList();
        (add.disabled ? close : add).focus();
      } catch (error) { status.textContent = error.message; }
    });
    dialog.addEventListener("close", () => { dialog.remove(); repositoryBranchPrefixDialog = null; });
    document.body.append(dialog);
    repositoryBranchPrefixDialog = dialog;
    renderList();
    status.textContent = hostText("正在读取仓库…", "Loading repositories…");
    dialog.showModal();
    try {
      projects = await quickPhraseRepositories();
      if (!dialog.open) return;
      status.textContent = "";
    } catch { status.textContent = hostText("无法读取仓库，请稍后重试。", "Could not load repositories. Please try again."); }
    finally { loading = false; if (dialog.open && form.hidden) renderList(); }
  }

  function quickPhrasesStorageKey(projectId) {
    return projectId ? `${QUICK_PHRASES_KEY}.project.${encodeURIComponent(projectId)}` : QUICK_PHRASES_KEY;
  }

  function readQuickPhrases(projectId = quickPhrasesProjectId) {
    const saved = window.localStorage.getItem(quickPhrasesStorageKey(projectId))
      ?? window.localStorage.getItem(QUICK_PHRASES_KEY);
    return (saved ?? hostText(
      "继续\n按这个方案执行\n先给我一个 demo\n检查改动并说明影响\n运行相关检查\n总结当前进度",
      "Continue\nImplement this plan\nShow me a demo first\nReview the changes and their impact\nRun the relevant checks\nSummarize the current progress",
    )).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  }

  function quickPhraseAction() {
    return window.localStorage.getItem(QUICK_PHRASES_ACTION_KEY) || "queue";
  }

  function createQuickPhraseActionControl(status) {
    const row = document.createElement("div");
    row.className = "codex-panel-phrases-action";
    row.innerHTML = '<span class="codex-panel-phrases-action-mode" aria-live="polite"></span><button type="button" class="codex-panel-phrases-action-switch cursor-interaction"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/></svg></button><p class="codex-panel-phrases-action-description"></p>';
    const button = row.querySelector("button");
    button.setAttribute("aria-label", hostText("切换快捷短语模式", "Switch quick phrase mode"));
    button.title = hostText("切换模式", "Switch mode");
    button.addEventListener("click", () => {
      try {
        const actions = ["queue", "steer", "fill"];
        const next = actions[(actions.indexOf(quickPhraseAction()) + 1) % actions.length];
        window.localStorage.setItem(QUICK_PHRASES_ACTION_KEY, next);
        renderQuickPhrases();
        setQuickPhraseStatus(status, "");
      } catch {
        setQuickPhraseStatus(status, hostText("无法保存点击动作，请重试。", "Could not save the click action. Please try again."));
      }
    });
    return row;
  }

  function quickPhraseComposer(placement) {
    const threadId = threadIdFromLocation();
    return Array.from(document.querySelectorAll('[data-codex-composer-root][data-composer-placement="home"], [data-codex-composer-root][data-composer-placement="thread"]'))
      .find(root => (!placement || root.getAttribute("data-composer-placement") === placement)
        && root.getClientRects().length > 0
        && !root.closest('[data-app-shell-active-page="false"], [inert], [hidden]')
        && (root.getAttribute('data-composer-placement') === "home"
          || normalizeThreadId(root.querySelector('[data-above-composer-conversation-id]')
            ?.getAttribute('data-above-composer-conversation-id')) === threadId));
  }

  function quickPhraseLabel(phrase) {
    return phrase.replace(/\[(\$[^\]\r\n]+)\]\([^\r\n)]+\)/g, (_, label) => {
      const query = label.indexOf("?");
      const appearance = new URLSearchParams(query < 0 ? "" : label.slice(query + 1));
      return appearance.get("label") || (appearance.has("label") || appearance.has("icon") ? label.slice(0, query) : label);
    });
  }

  function currentComposerFiber(editor) {
    let owner = editor;
    while (owner && !Object.keys(owner).some(key => key.startsWith("__reactFiber$"))) owner = owner.parentElement;
    const fiberKey = owner && Object.keys(owner).find(key => key.startsWith("__reactFiber$"));
    const fiber = owner?.[fiberKey];
    // DOM 保存的引用可能仍指向上一次提交，模式切换后从当前树读取状态。
    let tree = fiber;
    while (tree?.return) tree = tree.return;
    return fiber?.alternate && tree.alternate && tree.stateNode?.current === tree.alternate ? fiber.alternate : fiber;
  }

  function* quickPhraseComposerProps(root, editor = root && taskComposerEditor(false, root)) {
    for (let fiber = currentComposerFiber(editor); fiber; fiber = fiber.return) {
      yield fiber.memoizedProps;
    }
  }

  function quickPhraseController(root, editor = root && taskComposerEditor(false, root)) {
    if (!editor) return null;
    for (const props of quickPhraseComposerProps(root, editor)) {
      const candidate = props?.composerController ?? props?.input?.composerController;
      if (candidate?.view?.dom === editor && typeof candidate.setPromptText === "function") return candidate;
    }
    return null;
  }

  async function requestComposerRpc(hostId, method, params, timeoutMs = 10_000) {
    const request = { id: crypto.randomUUID(), method, params };
    const reply = await requestNativeAppServer(hostId, request, timeoutMs, { allowLegacyMcp: true });
    if (!reply?.ok) throw reply?.rpcError ?? new Error(reply?.error || "Codex App Server bridge is unavailable");
    return reply.result;
  }

  const pendingSpeedSaves = new Map();
  async function requestSpeed(params) {
    const request = { ...params, deadlineMs: Date.now() + 9_000 };
    if (window.__codexPanelProviderUltrafastV1__?.bundledCua === true) {
      // 宿主并发处理请求。发送和菜单回读只等同一会话之前的保存。
      const { threadId } = request;
      const previous = pendingSpeedSaves.get(threadId);
      const send = () => requestHost("request-speed", request, Math.max(1, request.deadlineMs + 1_000 - Date.now()));
      const result = previous ? previous.then(send, send) : send();
      if (Object.hasOwn(request, "tier")) pendingSpeedSaves.set(threadId, result);
      try {
        const response = await result;
        return response.scope ? { scope: response.scope, tier: response.tier } : null;
      } finally {
        if (pendingSpeedSaves.get(threadId) === result) pendingSpeedSaves.delete(threadId);
      }
    }
    return requestComposerRpc("local", "codexPanel/requestSpeed", request);
  }

  async function quickPhraseSkills(composer, projectId, workspaceLookup) {
    let client, hostId, cwd;
    for (const props of quickPhraseComposerProps(composer)) {
      client ??= [props?.client, props?.queryClient, props?.value]
        .find(value => typeof value?.getQueryCache === "function");
      hostId ??= props?.hostId ?? props?.input?.hostId;
      cwd ??= props?.cwd ?? props?.input?.cwd;
    }
    const project = projectId && (codexProjectMetadata.get(projectId) ?? (await readCodexProjectMetadata()).get(projectId));
    const host = hostId ?? project?.hostId ?? "local";
    if (!cwd && workspaceLookup?.threadId) cwd = await quickPhraseThreadWorkspace(workspaceLookup, host);
    const root = cwd || project?.workspacePath;
    const cwds = root ? [root] : [];
    const query = client?.getQueryCache().findAll({ queryKey: ["skills", host] }).find(query => {
      const roots = query.queryKey[2];
      return roots?.length === cwds.length
        && (!root || normalizeNativeRootPath(roots[0]) === normalizeNativeRootPath(root));
    });
    let result = query?.state.data;
    if (!result?.data?.some(entry => entry.skills?.length)) {
      result = query ? await query.fetch() : await requestComposerRpc(host, "skills/list", cwds.length ? { cwds } : {});
    }
    const skills = new Map();
    for (const entry of result?.data ?? []) {
      for (const skill of entry.skills ?? []) {
        if (!skill.enabled || !skill.name || !skill.path) continue;
        skills.set(skill.path, skill);
      }
    }
    return Array.from(skills.values()).sort((left, right) => left.name.localeCompare(right.name));
  }

  function quickPhraseCommandRank(skill, query) {
    const name = skill.name.toLocaleLowerCase();
    const tail = name.split(":").at(-1);
    const display = (skill.interface?.displayName ?? "").toLocaleLowerCase();
    if (!query || name === query || tail === query) return 0;
    if (display === query) return 1;
    if ([name, tail, display].some(value => value.startsWith(query))) return 2;
    if ([name, display].some(value => value.includes(query))) return 3;
    return `${skill.interface?.shortDescription ?? ""} ${skill.shortDescription ?? ""} ${skill.description ?? ""}`
      .toLocaleLowerCase().includes(query) ? 4 : -1;
  }

  function quickPhrasesDocument(controller, text) {
    // Each saved line is one entry, regardless of the conversation's Markdown mode.
    const parser = Object.create(controller);
    parser.plainTextMode = true;
    return parser.parsePromptText(text);
  }

  function quickPhrasesText(controller, state) {
    const transaction = state.tr;
    state.doc.descendants((node, position) => {
      if (node.type.name !== "skillMention") return;
      const name = `$${node.attrs.name}`;
      const saved = node.attrs.promptLinkLabel || name;
      const appearance = new URLSearchParams(saved.startsWith(`${name}?`) ? saved.slice(name.length + 1) : "");
      if (!appearance.has("label") && node.attrs.displayName) appearance.set("label", node.attrs.displayName);
      if (!appearance.has("icon") && node.attrs.skillIcon) appearance.set("icon", node.attrs.skillIcon);
      // Native plain serialization otherwise drops the inserted mention's display name and icon.
      if (appearance.size) transaction.setNodeAttribute(position, "promptLinkLabel", `${name}?${appearance}`);
    });
    return controller.getPersistedText(transaction.doc, { format: "plain" });
  }

  function renderQuickPhrases() {
    if (!quickPhrasesPanel) return;
    const list = quickPhrasesPanel.querySelector(".codex-panel-phrases-list");
    const composer = quickPhraseComposer();
    const threadId = quickPhraseComposerThreadId(composer);
    const projectId = quickPhrasesWorkspaceLookup?.threadId === threadId ? quickPhrasesProjectId : "";
    const phrases = readQuickPhrases(projectId);
    const action = quickPhraseAction();
    for (const root of [quickPhrasesPanel, quickPhrasesDialog]) {
      const mode = root?.querySelector(".codex-panel-phrases-action-mode");
      if (mode) mode.textContent = action === "fill" ? hostText("填入输入框", "Fill composer")
        : action === "steer" ? hostText("直接引导", "Steer now") : hostText("加入队列", "Add to queue");
      const description = root?.querySelector(".codex-panel-phrases-action-description");
      if (description) description.textContent = action === "fill" ? hostText("只填入输入框，不自动发送。", "Fill the composer without sending.")
        : action === "steer" ? hostText("执行中立即补充指令，引导当前任务；空闲时直接发送。", "Guide the current task immediately, or send normally when idle.")
          : hostText("执行中加入队列，等当前任务结束后发送；空闲时直接发送。", "Wait for the current task to finish, or send immediately when idle.");
    }
    const actionLabel = action === "fill" ? hostText("填入：", "Fill: ")
      : action === "steer" ? hostText("引导：", "Steer: ") : hostText("排队：", "Queue: ");
    disposeQuickPhraseLabels?.();
    const controller = quickPhraseController(composer);
    quickPhraseLabelsController = controller;
    const registry = controller?.inlineMentionIconRegistry;
    const mentions = [];
    disposeQuickPhraseLabels = () => {
      for (const mention of mentions) mention.destroy();
      registry?.publish();
    };
    list.replaceChildren();
    for (const phrase of phrases) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "codex-panel-phrase cursor-interaction";
      button.disabled = quickPhraseSending;
      button.setAttribute("aria-label", actionLabel + quickPhraseLabel(phrase));
      button.title = quickPhraseLabel(phrase);
      const label = document.createElement("span");
      if (controller?.parsePromptText && registry?.createView) {
        quickPhrasesDocument(controller, phrase).firstChild.forEach(node => {
          if (node.isText) label.append(document.createTextNode(node.text));
          else {
            const mention = registry.createView(document, node.type.spec.toDOM(node));
            mentions.push(mention);
            label.append(mention.dom);
          }
        });
      } else label.textContent = quickPhraseLabel(phrase);
      button.append(label);
      button.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>');
      button.addEventListener("click", () => void sendQuickPhrase(phrase, composer, threadId));
      list.append(button);
    }
    registry?.publish();
    if (!phrases.length) list.textContent = hostText("还没有短语，点击配置添加", "No phrases yet. Add them in Configure.");
  }

  function setQuickPhraseSending(sending) {
    quickPhraseSending = sending;
    quickPhrasesPanel?.querySelectorAll(".codex-panel-phrase").forEach(button => {
      button.disabled = sending;
    });
  }

  function configureQuickPhrases() {
    const composer = quickPhraseComposer();
    const controller = quickPhraseController(composer);
    if (!controller) {
      setQuickPhraseStatus(quickPhrasesPanel.querySelector('[role="status"]'), hostText("当前会话输入框尚未就绪", "The current composer is not ready"));
      return;
    }
    if (!quickPhrasesDialog) {
      const dialog = document.createElement("dialog");
      dialog.className = "codex-panel-phrases-dialog";
      dialog.setAttribute(OWNED_ATTRIBUTE, "true");
      dialog.setAttribute("aria-labelledby", "codex-panel-phrases-title");
      dialog.innerHTML = `<form><header><h2 id="codex-panel-phrases-title"></h2><button type="button" class="codex-panel-phrases-other cursor-interaction"></button></header><div role="tablist" class="codex-panel-phrases-tabs"></div><p class="codex-panel-phrases-hint"></p><label id="codex-panel-phrases-input-label"></label><div id="codex-panel-phrases-input" class="codex-panel-phrases-editor" role="tabpanel"></div><button type="button" class="codex-panel-phrases-apply cursor-interaction"></button><p role="alert" class="codex-panel-phrases-status"></p><footer><button type="button" class="codex-panel-phrases-reset cursor-interaction"></button><button type="button" class="codex-panel-phrases-cancel cursor-interaction"></button><button type="submit" class="cursor-interaction"></button></footer></form>`;
      dialog.querySelector("h2").textContent = hostText("配置快捷短语", "Configure quick phrases");
      dialog.querySelector("header").after(createQuickPhraseActionControl(dialog.querySelector('[role="alert"]')));
      const other = dialog.querySelector(".codex-panel-phrases-other");
      other.textContent = hostText("其他仓库…", "Other repositories…");
      other.addEventListener("click", () => void chooseQuickPhrasesRepository());
      dialog.querySelector(".codex-panel-phrases-hint").textContent = hostText("每行一条，输入 @ 搜索当前会话可用的 Skill 命令，也可粘贴引用或追加指令。仓库配置覆盖基础配置，未定制时使用基础配置。", "One entry per line. Type @ to find Skill commands available in this chat, or paste a reference and add instructions. Repository entries replace the base list; otherwise the base list applies.");
      const tabs = dialog.querySelector('[role="tablist"]');
      tabs.setAttribute("aria-label", hostText("配置范围", "Configure for"));
      dialog.querySelector("#codex-panel-phrases-input-label").textContent = hostText("短语内容", "Phrases");
      dialog.querySelector("#codex-panel-phrases-input-label").addEventListener("click", () => quickPhrasesEditor?.view.focus());
      const reset = dialog.querySelector(".codex-panel-phrases-reset");
      reset.textContent = hostText("恢复基础配置", "Use base phrases");
      tabs.addEventListener("click", event => {
        const tab = event.target.closest('[role="tab"]');
        if (!tab) return;
        tabs.dataset.projectId = tab.dataset.projectId;
        for (const button of tabs.querySelectorAll("button")) {
          button.setAttribute("aria-selected", String(button === tab));
          button.tabIndex = button === tab ? 0 : -1;
        }
        dialog.querySelector('[role="tabpanel"]').setAttribute("aria-labelledby", tab.id);
        quickPhrasesEditor.closeCommands();
        quickPhrasesEditor.view.updateState(quickPhrasesEditor.view.state.constructor.create({
          schema: quickPhrasesEditor.view.state.schema,
          doc: quickPhrasesDocument(quickPhrasesEditor.controller, readQuickPhrases(tabs.dataset.projectId).join("\n")),
          plugins: quickPhrasesEditor.view.state.plugins,
        }));
        reset.hidden = !tabs.dataset.projectId;
        dialog.querySelector('[role="alert"]').textContent = "";
        tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      tabs.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const buttons = Array.from(tabs.querySelectorAll("button"));
        const index = buttons.indexOf(document.activeElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next].click();
        buttons[next].focus();
      });
      const apply = dialog.querySelector(".codex-panel-phrases-apply");
      apply.textContent = hostText("应用到所有自定义仓库…", "Apply to all customized repositories…");
      apply.addEventListener("click", chooseQuickPhrasesToApply);
      reset.addEventListener("click", () => {
        try {
          window.localStorage.removeItem(quickPhrasesStorageKey(tabs.dataset.projectId));
          renderQuickPhrases();
          dialog.close();
        } catch {
          dialog.querySelector('[role="alert"]').textContent = hostText("无法保存快捷短语，请重试。", "Could not save quick phrases. Please try again.");
        }
      });
      const cancel = dialog.querySelector(".codex-panel-phrases-cancel");
      cancel.textContent = hostText("取消", "Cancel");
      cancel.addEventListener("click", () => dialog.close());
      dialog.querySelector('button[type="submit"]').textContent = hostText("保存", "Save");
      dialog.querySelector("form").addEventListener("submit", event => {
        event.preventDefault();
        try {
          const phrases = quickPhrasesText(quickPhrasesEditor.controller, quickPhrasesEditor.view.state)
            .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          window.localStorage.setItem(quickPhrasesStorageKey(tabs.dataset.projectId), phrases.join("\n"));
          renderQuickPhrases();
          dialog.close();
        } catch {
          dialog.querySelector('[role="alert"]').textContent = hostText("无法保存快捷短语，请重试。", "Could not save quick phrases. Please try again.");
        }
      });
      dialog.addEventListener("close", () => {
        quickPhrasesRepositoryPicker?.close();
        dialog.querySelector(".codex-panel-phrases-apply-dialog")?.close();
        quickPhrasesEditor?.commands.remove();
        quickPhrasesEditor?.view.destroy();
        quickPhrasesEditor = null;
      });
      document.body.append(dialog);
      quickPhrasesDialog = dialog;
    }
    renderQuickPhrases();
    const tabs = quickPhrasesDialog.querySelector('[role="tablist"]');
    tabs.replaceChildren();
    tabs.dataset.projectId = quickPhrasesProjectId;
    const currentProjectId = quickPhrasesProjectId;
    const workspaceLookup = quickPhrasesWorkspaceLookup;
    const name = readCodexProjects().find(project => project.id === currentProjectId)?.name;
    const currentLabel = name && name !== currentProjectId
      ? hostText("当前仓库：", "Current repository: ") + name : hostText("当前仓库", "Current repository");
    for (const [id, projectId, label] of [
      ["base", "", hostText("基础配置", "Base phrases")],
      ...(currentProjectId ? [["repository", currentProjectId, currentLabel]] : []),
    ]) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "cursor-interaction";
      tab.id = `codex-panel-phrases-tab-${id}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", "codex-panel-phrases-input");
      tab.setAttribute("aria-selected", String(projectId === quickPhrasesProjectId));
      tab.tabIndex = projectId === quickPhrasesProjectId ? 0 : -1;
      tab.dataset.projectId = projectId;
      tab.textContent = label;
      tab.title = label;
      tabs.append(tab);
    }
    if (currentProjectId && (!name || name === currentProjectId)) {
      const tab = tabs.querySelector("#codex-panel-phrases-tab-repository");
      void quickPhraseRepositories().then(projects => {
        const name = projects.find(project => project.id === currentProjectId)?.name;
        if (!name || name === currentProjectId || !tab.isConnected
          || tab.dataset.projectId !== currentProjectId || quickPhrasesProjectId !== currentProjectId) return;
        tab.textContent = hostText("当前仓库：", "Current repository: ") + name;
        tab.title = tab.textContent;
      }).catch(() => {});
    }
    quickPhrasesDialog.querySelector('[role="tabpanel"]').setAttribute("aria-labelledby", tabs.querySelector('[aria-selected="true"]').id);
    quickPhrasesDialog.querySelector(".codex-panel-phrases-reset").hidden = !quickPhrasesProjectId;
    const nativeView = controller.view;
    const commands = document.createElement("div");
    commands.id = "codex-panel-phrases-commands";
    commands.className = "codex-panel-phrases-commands";
    commands.setAttribute("role", "listbox");
    commands.setAttribute("aria-label", hostText("当前会话可用命令", "Commands available in this chat"));
    commands.hidden = true;
    quickPhrasesDialog.append(commands);
    let skills = [], matches = [], commandRange, dismissedCommand, commandError;
    let loadingSkills, commandsLoaded = false, selectedCommand = 0;
    const closeCommands = () => {
      commands.hidden = true;
      view.dom.setAttribute("aria-expanded", "false");
      view.dom.removeAttribute("aria-activedescendant");
    };
    const selectCommand = index => {
      const skill = matches[index];
      if (!skill || !commandRange) return;
      const transaction = view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, commandRange.from, commandRange.to));
      view.dispatch(transaction);
      const editorController = Object.create(controller);
      editorController.view = view;
      editorController.insertSkillMentionAtSelection(skill);
      closeCommands();
    };
    const highlightCommand = () => {
      for (const [index, option] of Array.from(commands.querySelectorAll('[role="option"]')).entries()) {
        option.setAttribute("aria-selected", String(index === selectedCommand));
      }
      const active = commands.querySelector('[aria-selected="true"]');
      if (active) {
        view.dom.setAttribute("aria-activedescendant", active.id);
        active.scrollIntoView({ block: "nearest" });
      }
    };
    const updateCommands = () => {
      const { selection } = view.state;
      const before = selection.$from.parent.textBetween(0, selection.$from.parentOffset, "", "\ufffc");
      const match = selection.empty && /(?:^|[^\w@$])([@$])([^\s@$]*)$/.exec(before);
      if (!match || !view.hasFocus() || view.composing) {
        dismissedCommand = undefined;
        closeCommands();
        return;
      }
      const from = selection.from - match[1].length - match[2].length;
      const identity = `${from}:${selection.from}:${match[0]}`;
      if (identity === dismissedCommand) { closeCommands(); return; }
      dismissedCommand = undefined;
      loadingSkills ??= quickPhraseSkills(composer, currentProjectId, workspaceLookup).then(result => { skills = result; }).catch(error => { commandError = error; }).finally(() => {
        commandsLoaded = true;
        if (quickPhrasesEditor?.view === view) updateCommands();
      });
      if (commandRange?.identity !== identity) selectedCommand = 0;
      commandRange = { from, to: selection.from, identity };
      const query = match[2].toLocaleLowerCase();
      matches = skills.map(skill => ({ skill, rank: quickPhraseCommandRank(skill, query) }))
        .filter(({ rank }) => rank >= 0)
        .sort((left, right) => left.rank - right.rank || left.skill.name.localeCompare(right.skill.name))
        .map(({ skill }) => skill);
      commands.replaceChildren();
      for (const [index, skill] of matches.entries()) {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "cursor-interaction";
        option.id = `codex-panel-phrases-command-${index}`;
        option.setAttribute("role", "option");
        option.textContent = `$${skill.name}`;
        const description = document.createElement("small");
        description.textContent = skill.interface?.shortDescription || skill.shortDescription || skill.description || "";
        option.append(description);
        option.addEventListener("mousedown", event => event.preventDefault());
        option.addEventListener("click", () => selectCommand(index));
        commands.append(option);
      }
      if (!matches.length) {
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        status.textContent = commandError ? hostText("命令读取失败，请关闭配置后重试。", "Could not load commands. Reopen Configure to retry.")
          : !commandsLoaded ? hostText("正在读取命令…", "Loading commands…")
            : hostText("没有匹配的命令", "No matching commands");
        commands.append(status);
      }
      commands.hidden = false;
      const caret = view.coordsAtPos(selection.from);
      commands.style.left = `${Math.max(8, Math.min(caret.left, window.innerWidth - 340))}px`;
      commands.style.top = `${caret.bottom + 4}px`;
      if (commands.getBoundingClientRect().bottom > window.innerHeight - 8) commands.style.top = `${Math.max(8, caret.top - commands.offsetHeight - 4)}px`;
      view.dom.setAttribute("aria-expanded", "true");
      highlightCommand();
    };
    const view = new nativeView.constructor(quickPhrasesDialog.querySelector("#codex-panel-phrases-input"), {
      state: nativeView.state.constructor.create({
        schema: nativeView.state.schema,
        doc: quickPhrasesDocument(controller, readQuickPhrases().join("\n")),
        plugins: [controller.inlineMentionIconRegistry.createPlugin(nativeView.state.schema)],
      }),
      attributes: {
        class: nativeView.dom.className,
        role: "textbox",
        "aria-labelledby": "codex-panel-phrases-input-label",
        "aria-multiline": "true",
        "aria-autocomplete": "list",
        "aria-controls": commands.id,
        "aria-expanded": "false",
        spellcheck: "false",
      },
      dispatchTransaction(transaction) {
        this.updateState(this.state.apply(transaction));
        updateCommands();
      },
      handleDOMEvents: {
        blur() { closeCommands(); return false; },
        compositionend() {
          window.requestAnimationFrame(() => { if (quickPhrasesEditor?.view === view) updateCommands(); });
          return false;
        },
      },
      handleKeyDown(view, event) {
        if (event.isComposing) return false;
        if (!commands.hidden) {
          if (event.key === "Escape") {
            dismissedCommand = commandRange?.identity;
            closeCommands();
            return true;
          }
          if (matches.length && ["ArrowUp", "ArrowDown"].includes(event.key)) {
            selectedCommand = (selectedCommand + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
            highlightCommand();
            return true;
          }
          if (matches.length && ["Enter", "Tab"].includes(event.key)) {
            selectCommand(selectedCommand);
            return true;
          }
        }
        const { selection } = view.state;
        if (!selection.empty && ["Backspace", "Delete"].includes(event.key)) {
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView());
          return true;
        }
        if (selection.empty && selection.$from.depth === 1) {
          const { $from } = selection;
          const boundary = event.key === "Backspace" && $from.parentOffset === 0 ? $from.before()
            : event.key === "Delete" && $from.parentOffset === $from.parent.content.size ? $from.after() : 0;
          if (boundary > 0 && boundary < view.state.doc.content.size) {
            view.dispatch(view.state.tr.join(boundary).scrollIntoView());
            return true;
          }
        }
        if (event.key !== "Enter") return false;
        const transaction = view.state.tr.deleteSelection();
        view.dispatch(transaction.split(transaction.selection.from).scrollIntoView());
        return true;
      },
      handlePaste(view, event, slice) {
        const text = event.clipboardData?.getData("text/plain");
        if (!text?.includes("[$")) return false;
        const doc = quickPhrasesDocument(controller, text);
        view.dispatch(view.state.tr.replaceSelection(new slice.constructor(doc.content, 1, 1)).scrollIntoView());
        return true;
      },
    });
    quickPhrasesEditor = { view, controller, commands, closeCommands };
    quickPhrasesDialog.querySelector('[role="alert"]').textContent = "";
    quickPhrasesDialog.showModal();
    tabs.querySelector('[aria-selected="true"]').focus();
  }

  function chooseQuickPhrasesToApply() {
    const { view, controller } = quickPhrasesEditor;
    const phrases = [...new Set(quickPhrasesText(controller, view.state)
      .split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
    const status = quickPhrasesDialog.querySelector('[role="alert"]');
    status.textContent = "";
    if (!phrases.length) {
      status.textContent = hostText("请先填写需要应用的短语。", "Enter the phrases you want to apply first.");
      return;
    }
    quickPhrasesEditor.closeCommands();
    const picker = document.createElement("dialog");
    picker.className = "codex-panel-phrases-dialog codex-panel-phrases-apply-dialog";
    picker.setAttribute(OWNED_ATTRIBUTE, "true");
    picker.setAttribute("aria-labelledby", "codex-panel-phrases-apply-title");
    picker.innerHTML = '<form><h2 id="codex-panel-phrases-apply-title"></h2><p class="codex-panel-phrases-hint"></p><label class="codex-panel-phrases-select-all"><input type="checkbox"><span></span></label><div class="codex-panel-phrases-apply-options"></div><p role="alert" class="codex-panel-phrases-status"></p><footer><button type="button" class="cursor-interaction"></button><button type="submit" class="cursor-interaction" disabled></button></footer></form>';
    picker.querySelector("h2").textContent = hostText("选择要应用的短语", "Choose phrases to apply");
    picker.querySelector(".codex-panel-phrases-hint").textContent = hostText("应用后立即追加到所有已自定义的仓库，相同短语不会重复添加。", "Apply to add these phrases immediately to every customized repository. Existing identical entries are not duplicated.");
    picker.querySelector(".codex-panel-phrases-select-all span").textContent = hostText("全选", "Select all");
    const all = picker.querySelector(".codex-panel-phrases-select-all input");
    const list = picker.querySelector(".codex-panel-phrases-apply-options");
    for (const phrase of phrases) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = phrase;
      const text = document.createElement("span");
      text.textContent = quickPhraseLabel(phrase);
      label.append(input, text);
      list.append(label);
    }
    const inputs = Array.from(list.querySelectorAll("input"));
    const confirm = picker.querySelector('button[type="submit"]');
    const updateSelection = () => {
      const count = inputs.filter(input => input.checked).length;
      all.checked = count === inputs.length;
      all.indeterminate = count > 0 && count < inputs.length;
      confirm.disabled = count === 0;
      confirm.textContent = count ? hostText(`应用 ${count} 条短语`, `Apply ${count} phrases`) : hostText("应用", "Apply");
    };
    list.addEventListener("change", updateSelection);
    all.addEventListener("change", () => {
      for (const input of inputs) input.checked = all.checked;
      updateSelection();
    });
    updateSelection();
    const cancel = picker.querySelector('button[type="button"]');
    cancel.textContent = hostText("取消", "Cancel");
    cancel.addEventListener("click", () => picker.close());
    picker.querySelector("form").addEventListener("submit", event => {
      event.preventDefault();
      const selected = inputs.filter(input => input.checked).map(input => input.value);
      if (!selected.length) return;
      try {
        const keys = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
          .filter(key => key?.startsWith(`${QUICK_PHRASES_KEY}.project.`));
        for (const key of keys) {
          const saved = window.localStorage.getItem(key).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          const additions = selected.filter(phrase => !saved.includes(phrase));
          if (additions.length) window.localStorage.setItem(key, [...saved, ...additions].join("\n"));
        }
        renderQuickPhrases();
        status.textContent = keys.length
          ? hostText(`已将 ${selected.length} 条短语应用到 ${keys.length} 个自定义仓库。`, `Applied ${selected.length} phrases to ${keys.length} customized repositories.`)
          : hostText("还没有自定义过的仓库配置。", "No repositories have custom phrases yet.");
        picker.close();
      } catch {
        renderQuickPhrases();
        picker.querySelector('[role="alert"]').textContent = hostText("未能应用到全部自定义仓库，请重试。", "Could not apply to every customized repository. Please try again.");
      }
    });
    picker.addEventListener("close", () => {
      picker.remove();
      if (quickPhrasesDialog.open) quickPhrasesDialog.querySelector(".codex-panel-phrases-apply").focus();
    });
    quickPhrasesDialog.append(picker);
    picker.showModal();
  }

  async function quickPhraseRepositories() {
    const projects = new Map(readCodexProjects().map(project => [project.id, project]));
    const [local, remote] = await Promise.all([
      requestNativeFetch("get-global-state", { key: "local-projects" }),
      requestNativeFetch("get-global-state", { key: "remote-projects" }),
    ]);
    for (const [id, project] of Object.entries(local?.value ?? {})) {
      if (!id || typeof project?.name !== "string") continue;
      projects.set(id, {
        id,
        name: projects.get(id)?.name || project.name || id,
        hostId: "local",
        rootPaths: Array.isArray(project.rootPaths) ? project.rootPaths.filter(root => typeof root === "string" && root) : [],
        workspacePath: Array.isArray(project.rootPaths) ? project.rootPaths.find(root => typeof root === "string" && root) : undefined,
      });
    }
    for (const project of Array.isArray(remote?.value) ? remote.value : []) {
      if (typeof project?.id !== "string" || !project.id) continue;
      projects.set(project.id, {
        id: project.id,
        name: projects.get(project.id)?.name || (typeof project.label === "string" && project.label) || project.id,
        hostId: project.hostId,
        rootPaths: project.remotePath ? [project.remotePath] : [],
        workspacePath: project.remotePath,
      });
    }
    const prefix = `${QUICK_PHRASES_KEY}.project.`;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const id = decodeURIComponent(key.slice(prefix.length));
      if (id && !projects.has(id)) projects.set(id, { id, name: id });
    }
    return Array.from(projects.values()).sort((left, right) => left.name.localeCompare(right.name));
  }

  async function chooseQuickPhrasesRepository() {
    if (!quickPhrasesRepositoryPicker) {
      const picker = document.createElement("dialog");
      picker.className = "codex-panel-phrases-dialog";
      picker.setAttribute(OWNED_ATTRIBUTE, "true");
      picker.setAttribute("aria-labelledby", "codex-panel-phrases-repository-title");
      picker.innerHTML = '<h2 id="codex-panel-phrases-repository-title"></h2><div class="codex-panel-phrases-repositories"></div><footer><button type="button" class="cursor-interaction"></button></footer>';
      picker.querySelector("h2").textContent = hostText("选择其他仓库", "Choose another repository");
      const back = picker.querySelector("button");
      back.textContent = hostText("返回", "Back");
      back.addEventListener("click", () => picker.close());
      document.body.append(picker);
      quickPhrasesRepositoryPicker = picker;
    }
    const picker = quickPhrasesRepositoryPicker;
    const list = picker.querySelector(".codex-panel-phrases-repositories");
    const editor = quickPhrasesEditor;
    list.textContent = hostText("正在读取仓库…", "Loading repositories…");
    picker.showModal();
    try {
      const projects = await quickPhraseRepositories();
      if (!picker.open || quickPhrasesEditor !== editor) return;
      list.replaceChildren();
      for (const project of projects.filter(project => project.id !== quickPhrasesProjectId)) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cursor-interaction";
        const name = document.createElement("span");
        name.textContent = project.name;
        const detail = document.createElement("small");
        detail.textContent = project.workspacePath || project.id;
        button.append(name, detail);
        button.addEventListener("click", () => {
          const tabs = quickPhrasesDialog.querySelector('[role="tablist"]');
          let tab = Array.from(tabs.querySelectorAll('[role="tab"]'))
            .find(tab => tab.dataset.projectId === project.id);
          if (!tab) {
            tab = document.createElement("button");
            tab.type = "button";
            tab.id = `codex-panel-phrases-tab-other-${encodeURIComponent(project.id)}`;
            tab.className = "cursor-interaction";
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", "codex-panel-phrases-input");
            tab.setAttribute("data-other-repository", "");
            tabs.append(tab);
          }
          tab.dataset.projectId = project.id;
          tab.textContent = project.name;
          tab.title = project.name;
          picker.close();
          tab.click();
          tab.focus();
        });
        list.append(button);
      }
      if (!list.childElementCount) list.textContent = hostText("暂无其他仓库", "No other repositories");
    } catch {
      list.textContent = hostText("无法读取仓库，请稍后重试。", "Could not load repositories. Please try again.");
    }
  }

  function quickPhraseThreadProjectId(threadId) {
    const projectId = Array.from(document.querySelectorAll("[data-app-action-sidebar-thread-id]"))
      .filter(row => normalizeThreadId(row.getAttribute("data-app-action-sidebar-thread-id")) === threadId)
      .map(threadRowProjectId).find(Boolean);
    if (projectId) return projectId;
    // shortcut: native sidebar groups retain thread keys when collapsed; update if Codex changes these props.
    for (const row of document.querySelectorAll("[data-app-action-sidebar-project-row]")) {
      const fiberKey = Object.keys(row).find(key => key.startsWith("__reactFiber$"));
      const propsKey = Object.keys(row).find(key => key.startsWith("__reactProps$"));
      let owner = row[fiberKey];
      if (owner?.alternate && owner.alternate.memoizedProps === row[propsKey]) owner = owner.alternate;
      for (let fiber = owner; fiber; fiber = fiber.return) {
        const group = fiber.memoizedProps?.group;
        if (group?.projectId === row.getAttribute("data-app-action-sidebar-project-id")
          && group.threadKeys?.some(key => normalizeThreadId(key) === threadId)) return group.projectId;
      }
    }
    return "";
  }

  function quickPhraseComposerThreadId(composer) {
    const marker = composer?.querySelector("[data-above-composer-conversation-id]");
    return normalizeThreadId(marker?.getAttribute("data-above-composer-conversation-id"));
  }

  function quickPhraseThreadWorkspace(lookup, hostId) {
    return lookup.workspace ??= requestComposerRpc(hostId, "thread/read", { threadId: lookup.threadId, includeTurns: false }, 3_000)
      .then(({ thread }) => thread?.id === lookup.threadId && typeof thread.cwd === "string" ? thread.cwd : "")
      .catch(() => "");
  }

  async function resolveQuickPhraseThreadProject(composer, lookup, refreshWorkspace) {
    const { threadId } = lookup;
    const sidebarProject = quickPhraseThreadProjectId(threadId);
    if (sidebarProject) return sidebarProject;
    const memberships = await (await nativeDesktopServices())?.threadProjectAssignments?.readMemberships();
    const assignedProject = memberships?.assignments?.[threadId]?.projectId;
    const projectless = memberships?.projectlessThreadIds;
    if (Array.isArray(projectless) && projectless.includes(threadId)) return "";
    if (assignedProject || !Array.isArray(projectless)) return assignedProject || "";

    const hostId = Array.from(quickPhraseComposerProps(composer))
      .map(props => props?.hostId ?? props?.input?.hostId).find(Boolean);
    if (hostId !== "local") return "";
    if (!lookup.promise || (refreshWorkspace && lookup.finished)) {
      // The Recent sidebar row can omit a project that Codex derives from the thread's workspace.
      if (refreshWorkspace && lookup.finished) lookup.workspace = undefined;
      lookup.finished = false;
      lookup.promise = quickPhraseThreadWorkspace(lookup, hostId)
        .then(cwd => cwd ? resolveNativeProject("", cwd, { requireUniqueProject: true }) : null)
        .then(project => project?.projectId ?? "")
        .catch(() => "")
        .finally(() => { lookup.finished = true; });
    }
    return lookup.promise;
  }

  function setQuickPhrasesProject(projectId) {
    quickPhrasesProjectId = projectId;
    if (quickPhrasesDialog?.open) quickPhrasesDialog.close();
    renderQuickPhrases();
  }

  async function syncQuickPhrasesProject({ composer = quickPhraseComposer(), refreshWorkspace = false } = {}) {
    const revision = ++quickPhrasesProjectRevision;
    if (!composer) return false;
    const threadId = quickPhraseComposerThreadId(composer);
    if (quickPhrasesWorkspaceLookup?.threadId !== threadId) {
      quickPhrasesWorkspaceLookup = { threadId };
      setQuickPhrasesProject("");
    }
    const project = nativeNavigator?.location?.state?.project;
    const projectId = threadId ? await resolveQuickPhraseThreadProject(composer, quickPhrasesWorkspaceLookup, refreshWorkspace).catch(() => "")
      : project === null ? "" : project?.projectId || await selectedNativeProjectId().catch(() => "");
    if (destroyed || revision !== quickPhrasesProjectRevision || quickPhraseComposer() !== composer
      || quickPhraseComposerThreadId(composer) !== threadId) return false;
    if (projectId !== quickPhrasesProjectId) setQuickPhrasesProject(projectId);
    return true;
  }

  function setQuickPhraseStatus(status, message) {
    if (!message && !status.textContent) return;
    const visible = status.textContent !== "";
    const style = getComputedStyle(status);
    const from = { height: `${status.getBoundingClientRect().height}px`, marginTop: visible ? style.marginTop : "0px", opacity: visible ? style.opacity : 0 };
    status.getAnimations().forEach(animation => animation.cancel());
    if (message) status.textContent = message;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { status.textContent = message; return; }
    const to = { height: message ? `${status.scrollHeight}px` : "0px", marginTop: message ? "10px" : "0px", opacity: message ? 1 : 0 };
    const animation = status.animate([from, to], { duration: 180, easing: "ease-out", fill: "forwards" });
    animation.onfinish = () => {
      status.textContent = message;
      animation.cancel();
    };
  }

  async function showQuickPhraseError(status, message) {
    window.clearTimeout(quickPhraseErrorTimer);
    const runtime = window.__codexPanelRspack__;
    const reference = runtime?.nativeServices?.toast;
    if (reference) {
      try {
        const module = await runtime.loadModule(reference.id);
        const toast = module[reference.exportName]();
        // 窗口挂载前，原生接口返回的空服务也有 danger，但没有通知视图。
        if (typeof toast?.registerViewport === "function") {
          toast.danger(message, { id: "codex-panel-quick-phrase-error", duration: 5 });
          setQuickPhraseStatus(status, "");
          return;
        }
      } catch { /* 原生通知暂不可用时沿用卡片提示。 */ }
    }
    setQuickPhraseStatus(status, message);
    quickPhraseErrorTimer = window.setTimeout(() => {
      if (status.textContent === message) setQuickPhraseStatus(status, "");
    }, 5_000);
  }

  async function sendQuickPhrase(phrase, root, threadId) {
    if (quickPhraseSending || quickPhraseComposer() !== root || quickPhraseComposerThreadId(root) !== threadId) return;
    const status = quickPhrasesPanel.querySelector('[role="status"]');
    try {
      const controller = quickPhraseController(root);
      const action = quickPhraseAction();
      if (!controller) throw new Error(hostText("当前会话输入框尚未就绪", "The current composer is not ready"));
      if (controller.getText().trim() || root.querySelector('[data-composer-attachment-pill]')) {
        throw new Error(hostText("输入框已有草稿或附件，请先发送或清空", "Send or clear the existing draft or attachments first"));
      }
      setQuickPhraseSending(true);
      setQuickPhraseStatus(status, "");
      controller.setPromptText(phrase);
      controller.view.focus();
      if (action === "fill") return;
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      if (quickPhraseComposer() !== root || quickPhraseComposerThreadId(root) !== threadId) {
        throw new Error(hostText("会话已切换，短语保留在原输入框中", "The conversation changed. The phrase remains in the original composer."));
      }
      const editorProps = Array.from(quickPhraseComposerProps(root))
        .find(props => props?.composerController === controller && typeof props.submitReady === "boolean");
      if (editorProps?.submitReady === false) throw new Error(hostText("当前暂时无法提交，短语已填入输入框", "Submission is unavailable. The phrase is in the composer."));
      dispatchHostMessage({ type: "run-command", id: action === "steer" ? "composer.steer" : "composer.queue" });
    } catch (error) {
      await showQuickPhraseError(status, error.message);
    } finally {
      setQuickPhraseSending(false);
    }
  }

  function syncQuickPhrasesNow() {
    if (destroyed) return;
    // 摘要关闭后，原生动画容器仍有尺寸。此时短语应回到页面右上角。
    const hiddenPanel = '[inert], [hidden], [aria-hidden="true"]';
    const summary = Array.from(document.querySelectorAll('[data-summary-panel-variant]'))
      .find(panel => panel.getClientRects().length > 0 && !panel.closest(hiddenPanel));
    const container = summary?.parentElement?.closest(".flex.flex-col.gap-3");
    // 停靠的摘要与文件预览共用右栏，短语仍挂在摘要的纵向容器内。
    const rightPanelOpen = Array.from(document.querySelectorAll('aside[data-app-shell-focus-area="right-panel"]'))
      .some(panel => panel.getBoundingClientRect().width > 0
        && panel.getClientRects().length > 0 && !panel.closest(hiddenPanel)
        && !(container && panel.contains(container)));
    const composer = quickPhraseComposer();
    if (active || rightPanelOpen || !composer) {
      quickPhrasesPanel?.toggleAttribute("hidden", true);
      quickPhrasesDialog?.close();
      return;
    }
    if (!quickPhrasesPanel) {
      installStyles();
      quickPhrasesPanel = document.createElement("details");
      quickPhrasesPanel.id = QUICK_PHRASES_ID;
      quickPhrasesPanel.open = true;
      quickPhrasesPanel.className = "rounded-2xl bg-surface-elevated-secondary electron:elevation-prominent";
      quickPhrasesPanel.setAttribute(OWNED_ATTRIBUTE, "true");
      quickPhrasesPanel.setAttribute("aria-label", hostText("快捷短语", "Quick phrases"));
      quickPhrasesPanel.innerHTML = '<summary class="codex-panel-phrases-heading cursor-interaction"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 10-12h-7z"/></svg><h2></h2><button type="button" class="codex-panel-phrases-config cursor-interaction"></button><svg class="codex-panel-phrases-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></summary><p class="codex-panel-phrases-hint"></p><div class="codex-panel-phrases-list"></div><p role="status" class="codex-panel-phrases-status"></p>';
      quickPhrasesPanel.querySelector("h2").textContent = hostText("快捷短语", "Quick phrases");
      const configure = quickPhrasesPanel.querySelector("button");
      configure.textContent = hostText("配置", "Configure");
      configure.addEventListener("click", async event => {
        event.preventDefault();
        if (quickPhrasesDialog?.open) return;
        configure.disabled = true;
        try {
          if (await syncQuickPhrasesProject({ refreshWorkspace: true }) && !quickPhrasesPanel.hidden) configureQuickPhrases();
        } finally {
          configure.disabled = false;
          syncQuickPhrases();
        }
      });
      quickPhrasesPanel.querySelector(".codex-panel-phrases-hint").replaceWith(createQuickPhraseActionControl(quickPhrasesPanel.querySelector('[role="status"]')));
    }
    // 首次挂载和切换会话时，仓库同步会先绘制基础短语。
    const threadChanged = quickPhrasesWorkspaceLookup?.threadId !== quickPhraseComposerThreadId(composer);
    const controller = quickPhraseController(composer);
    if (!threadChanged && controller && controller !== quickPhraseLabelsController) renderQuickPhrases();
    if (threadChanged || !quickPhrasesPanel.querySelector(".codex-panel-phrases-config").disabled) {
      void syncQuickPhrasesProject({ composer });
    }
    // Share the summary animation when available; keep independent placement otherwise.
    if (container) {
      if (quickPhrasesPanel.parentElement !== container) container.append(quickPhrasesPanel);
      quickPhrasesPanel.removeAttribute("style");
      quickPhrasesPanel.toggleAttribute("hidden", false);
    } else {
      if (quickPhrasesPanel.parentElement !== document.body) document.body.append(quickPhrasesPanel);
      quickPhrasesPanel.style.position = "fixed";
      quickPhrasesPanel.style.zIndex = "30";
      const width = Math.min(300, window.innerWidth - 32);
      const rect = summary?.getBoundingClientRect() ?? { left: window.innerWidth - width - 16, bottom: 52, width };
      const top = rect.bottom + 20;
      quickPhrasesPanel.toggleAttribute("hidden", rect.width < 180 || top >= window.innerHeight - 80);
      quickPhrasesPanel.style.left = `${rect.left}px`;
      quickPhrasesPanel.style.top = `${top}px`;
      quickPhrasesPanel.style.width = `${rect.width}px`;
      quickPhrasesPanel.style.maxHeight = `${Math.max(0, window.innerHeight - top - 20)}px`;
    }
  }

  function syncQuickPhrases() {
    if (quickPhrasesSyncFrame) return;
    const schedule = window.requestAnimationFrame ?? (callback => window.setTimeout(callback, 0));
    quickPhrasesSyncFrame = schedule(() => {
      quickPhrasesSyncFrame = 0;
      syncQuickPhrasesNow();
    });
  }

  const usageLines = new Map();
  const usageLineObserver = typeof ResizeObserver === "function" ? new ResizeObserver(entries => {
    const resized = new Set(entries.map(({ target }) => target));
    for (const { line, footer } of usageLines.values()) {
      if (footer && (resized.has(line) || resized.has(footer))) {
        positionUsageInToolbar(footer, line);
      }
    }
  }) : null;
  const usageSpeedWindowMs = 3_000;
  const usageNotificationMethods = ["turn/started", "item/agentMessage/delta", "thread/tokenUsage/updated", "turn/completed"];
  const usageValueAnimations = new WeakMap();
  const usageDigitPatterns = {
    "0": "01110/10001/10001/10001/10001/10001/01110",
    "1": "00100/01100/00100/00100/00100/00100/01110",
    "2": "01110/10001/00001/00010/00100/01000/11111",
    "3": "11110/00001/00001/01110/00001/00001/11110",
    "4": "00010/00110/01010/10010/11111/00010/00010",
    "5": "11111/10000/10000/11110/00001/00001/11110",
    "6": "01110/10000/10000/11110/10001/10001/01110",
    "7": "11111/00001/00010/00100/01000/01000/01000",
    "8": "01110/10001/10001/01110/10001/10001/01110",
    "9": "01110/10001/10001/01111/00001/00001/01110",
    ".": "0/0/0/0/0/0/1",
  };
  let usagePollInFlight = false;
  let usagePolledAt = 0;
  let nativeUsageSubscription = null;

  function disconnectNativeUsage() {
    nativeUsageSubscription?.stop();
  }

  async function connectNativeUsage() {
    if (nativeUsageSubscription || destroyed || !showThreadUsage || !usageLines.size) return;
    const connection = { direct: false, stop: () => {} };
    nativeUsageSubscription = connection;
    const dispose = value => value?.[Symbol.dispose]?.();
    const current = () => nativeUsageSubscription === connection && !destroyed && showThreadUsage;
    let managers, managerPending, managerLease, client, pending, lease;
    const stopClient = () => {
      connection.direct = false;
      const previous = [pending, lease, client];
      pending = lease = client = null;
      previous.forEach(dispose);
    };
    connection.stop = () => {
      if (nativeUsageSubscription === connection) nativeUsageSubscription = null;
      stopClient();
      const previous = [managerPending, managerLease, managers];
      managerPending = managerLease = managers = null;
      previous.forEach(dispose);
    };
    try {
      const services = await nativeDesktopServices();
      if (!current()) return;
      managers = services?.appServerManagers?.dup();
      if (!managers) { connection.stop(); return; }
      // 新版可能只通过原生订阅发送轮次和正文；两者需从同一通道按序处理。
      managerPending = managers.subscribe("local", snapshot => {
        stopClient();
        if (!current() || snapshot.status !== "ready") return;
        const subscribedClient = client = snapshot.manager.dup();
        const active = () => current() && client === subscribedClient;
        const broken = () => { if (active()) connection.stop(); };
        pending = client.subscribe({
          type: "notification", key: { hostId: "local" }, methods: usageNotificationMethods,
          listener: (notification, receivedAtMs) => {
            if (active()) onUsageNotification({ source: null, origin: "", data: {
              type: "mcp-notification", hostId: "local", method: notification.method, params: notification.params,
            } }, true, receivedAtMs);
          },
        });
        connection.direct = true;
        pending.onRpcBroken(broken);
        pending.then(value => {
          if (!active()) { dispose(value); return; }
          lease = value;
          lease.onRpcBroken(broken);
        }, broken);
      });
      managerPending.onRpcBroken(connection.stop);
      managerPending.then(value => {
        if (!current()) { dispose(value); return; }
        managerLease = value;
        managerLease.onRpcBroken(connection.stop);
      }, connection.stop);
    } catch {
      connection.stop();
    }
  }

  function setThreadUsageVisible(enabled) {
    if (showThreadUsage === enabled) return;
    showThreadUsage = enabled;
    if (enabled) {
      usagePolledAt = 0;
      void pollThreadUsage();
    } else {
      disconnectNativeUsage();
      usageLineObserver?.disconnect();
      for (const { line } of usageLines.values()) line.remove();
      usageLines.clear();
    }
  }

  function setThreadUsageAboveComposer(enabled) {
    if (threadUsageAboveComposer === enabled) return;
    threadUsageAboveComposer = enabled;
    void pollThreadUsage();
  }

  function setUsageAnimationSpeeds(minimum, maximum) {
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0 || maximum < minimum) return;
    usageAnimationMinSpeed = minimum;
    usageAnimationMaxSpeed = maximum;
  }

  function setUsageAnimationMode(mode) {
    const next = mode === "morph" ? "morph" : "smooth";
    if (usageAnimationMode === next) return;
    usageAnimationMode = next;
    for (const state of usageLines.values()) renderUsageState(state);
  }

  function currentUsageSpeed(state) {
    // 分批传输和工具间歇不会使已测读数失效；仅新采样更新它，新轮次清空它。
    return state.usage ? state.lastSpeed ?? null : null;
  }

  function recordUsageDelta(state, tokens, itemId, receivedAtMs) {
    // 直连携带原始接收时刻，避免界面队列把不同时间的片段压到同一回调批次。
    const now = Number.isFinite(receivedAtMs) ? receivedAtMs : Date.now();
    const samples = state.speedSamples ??= [];
    // 同一正文可以隔几秒到一批；只在切换消息时重采样，排除消息之间的工具等待。
    if (typeof itemId === "string" && itemId !== state.speedItemId) {
      samples.length = 0;
      state.speedItemId = itemId;
    }
    const last = samples.at(-1);
    if (last?.at === now) last.tokens += tokens;
    else samples.push({ at: now, tokens });
    const cutoff = now - usageSpeedWindowMs;
    while (samples.length && samples[0].at <= cutoff) samples.shift();
    // 客户端会集中回传整段正文；固定窗口计数不能用几毫秒的回调间隔冒充生成耗时。
    state.lastSpeed = samples.reduce((sum, sample) => sum + sample.tokens, 0) / (usageSpeedWindowMs / 1000);
  }

  function renderUsageState(state) {
    if (!state.usage) return;
    const usage = { ...state.usage, speed: currentUsageSpeed(state) };
    usage.estimated = usage.speed != null;
    usage.outputTokens += state.pendingTokens;
    renderUsageLine(state.line, usage);
  }

  function setUsageDotMatrix(enabled) {
    if (usageDotMatrix === enabled) return;
    usageDotMatrix = enabled;
    for (const state of usageLines.values()) renderUsageState(state);
  }

  function onUsageNotification(event, fromNative = false, receivedAtMs = null) {
    if (!showThreadUsage) return;
    // 原生 preload 通过无 source/origin 的 MessageEvent 广播；排除嵌入页面消息。
    if (event.source !== null && (event.source !== window || event.origin !== window.location.origin)) return;
    if (event.source === null && event.origin) return;
    const message = event.data;
    if (message?.type !== "mcp-notification" || message.hostId !== "local") return;
    const { method, params } = message;
    if (!params || typeof params.threadId !== "string") return;
    if (!usageNotificationMethods.includes(method) || (nativeUsageSubscription?.direct && !fromNative)) return;
    const starting = method === "turn/started";
    const delta = method === "item/agentMessage/delta";
    if (delta && (typeof params.delta !== "string" || !params.delta)) return;
    const turnId = params.turn?.id ?? params.turnId;
    if (typeof turnId !== "string") return;
    const receivedAt = Number.isFinite(receivedAtMs) ? receivedAtMs : Date.now();
    for (const [card, state] of usageLines) {
      if (state.threadId !== params.threadId || usageComposerThread(card) !== params.threadId) continue;
      if (state.usage?.turnId !== turnId) {
        // 原生订阅不重放已开始的轮次。第一段正文也能为当前会话建立采样。
        const previousAt = state.usage?.endedAt ?? state.usage?.startedAt ?? state.turnSeenAt ?? 0;
        if (!starting && (!delta || receivedAt < previousAt)) continue;
        state.usage = {
          turnId, startedAt: Number.isFinite(params.turn?.startedAt) ? params.turn.startedAt * 1000 : starting ? receivedAt : null,
          endedAt: null, inProgress: true, outputTokens: 0, inputTokens: 0, cachedInputTokens: 0,
          totalTokens: state.usage?.totalTokens ?? null, cache: null,
        };
        state.turnSeenAt = receivedAt;
        state.pendingTokens = 0;
        state.speedSamples = [];
        state.speedItemId = null;
        state.lastSpeed = null;
      } else if (starting) continue;

      const usage = state.usage;
      if (delta) {
        if (!usage.inProgress) continue;
        // shortcut: ASCII 约 4 字符/token，其他字符约 1；若原生提供逐 token 用量则替换估算。
        let tokens = 0;
        for (const character of params.delta) tokens += character.codePointAt(0) < 128 ? 0.25 : 1;
        state.pendingTokens += tokens;
        recordUsageDelta(state, tokens, params.itemId, receivedAt);
      } else if (method === "thread/tokenUsage/updated") {
        const { last, total } = params.tokenUsage ?? {};
        if (!last || !total || !Number.isFinite(total.totalTokens) || total.totalTokens < 0
          || ![last.outputTokens, last.inputTokens, last.cachedInputTokens].every(value => Number.isFinite(value) && value >= 0)
          || total.totalTokens === usage.totalTokens) continue;
        usage.outputTokens += last.outputTokens;
        usage.inputTokens += last.inputTokens;
        usage.cachedInputTokens += Math.min(last.cachedInputTokens, last.inputTokens);
        usage.cache = usage.inputTokens > 0 ? usage.cachedInputTokens / usage.inputTokens * 100 : null;
        usage.totalTokens = total.totalTokens;
        usage.observedAt = Date.now();
        state.pendingTokens = 0;
      } else if (method === "turn/completed") {
        usage.inProgress = false;
        usage.endedAt = Number.isFinite(params.turn?.durationMs) && usage.startedAt != null
          ? usage.startedAt + params.turn.durationMs
          : Number.isFinite(params.turn?.completedAt) ? params.turn.completedAt * 1000 : receivedAt;
      }
      state.revision++;
      renderUsageState(state);
    }
  }

  function usageComposerThread(card) {
    const root = card.closest("[data-codex-composer-root]");
    const placement = root?.getAttribute("data-composer-placement");
    const identity = root?.querySelector("[data-above-composer-conversation-id]")
      ?.getAttribute("data-above-composer-conversation-id");
    // 并排会话优先认各自输入框，首页草稿与远端会话不能继承侧栏旧读数。
    if (placement === "home" || (identity && identity.includes(":") && !identity.startsWith("local:"))) return "";
    const id = identity ? normalizeThreadId(identity)
      : (!placement || placement === "thread") ? normalizeThreadId(threadIdFromLocation()) : "";
    return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ? id : "";
  }

  function usageNumberShape(text) {
    const points = [];
    let left = 0;
    for (const digit of text) {
      const rows = usageDigitPatterns[digit].split("/");
      rows.forEach((row, y) => [...row].forEach((on, x) => {
        if (on === "1") points.push({ x: left + 1 + x * 1.5, y: 1.4 + y * 1.5 });
      }));
      left += (rows[0].length + 1) * 1.5;
    }
    const first = Math.min(...points.map(point => point.x)) - 0.65;
    const last = Math.max(...points.map(point => point.x)) + 0.65;
    return { points: points.map(point => ({ ...point, x: point.x - first })), width: last - first };
  }

  function replaceUsageLabel(label, contents, prefix, suffix) {
    const before = document.createElement("span");
    before.className = "codex-panel-usage-prefix";
    before.textContent = prefix.trimEnd();
    const after = document.createElement("span");
    after.className = "codex-panel-usage-suffix";
    after.textContent = suffix.trimStart();
    label.replaceChildren(...(prefix ? [before] : []), ...contents, ...(suffix ? [after] : []));
  }

  function createUsageGlyph(digit) {
    const glyph = document.createElement("span");
    glyph.className = "codex-panel-usage-glyph";
    if (!usageDotMatrix) {
      glyph.dataset.digit = String(digit);
      return glyph;
    }
    const shape = usageNumberShape(String(digit));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("height", "12");
    svg.setAttribute("width", String(shape.width));
    svg.style.fill = "currentColor";
    for (const point of shape.points) {
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", String(point.x));
      circle.setAttribute("cy", String(point.y));
      circle.setAttribute("r", "0.65");
      svg.append(circle);
    }
    glyph.append(svg);
    return glyph;
  }

  function drawUsageNumber(state) {
    const settled = state.value === state.target;
    const scaled = settled ? Math.round(state.value * 10) : state.value * 10;
    const count = Math.max(2, String(Math.floor(scaled)).length);
    while (state.columns.length < count) {
      const index = state.columns.length;
      const reel = document.createElement("span");
      reel.className = "codex-panel-usage-reel";
      const track = document.createElement("span");
      track.className = "codex-panel-usage-track";
      track.append(...Array.from({ length: 12 }, (_, digit) => createUsageGlyph((digit + 9) % 10)));
      reel.append(track);
      if (index === 0) state.odometer.append(reel);
      else state.odometer.prepend(reel);
      state.columns.push({ place: 10 ** index, reel, track });
    }
    for (const [index, column] of state.columns.entries()) {
      const whole = Math.floor(scaled / column.place);
      const remainder = scaled - whole * column.place;
      const phase = whole + Math.max(0, remainder - (column.place - 1));
      column.track.style.setProperty("--usage-offset", String(1 + (phase % 10 + 10) % 10));
      column.reel.hidden = index >= count;
    }
    const text = state.value.toFixed(1);
    if (state.accessible.textContent !== text) state.accessible.textContent = text;
    state.needle?.setAttribute("transform", `rotate(${Math.min(state.value, 100) / 100 * 180 - 90} 12 15)`);
  }

  function cancelUsageAnimations(state) {
    if (state?.frame) window.cancelAnimationFrame(state.frame);
    state?.animations?.forEach(animation => animation.cancel());
  }

  function renderUsagePlainMorph(label, number, prefix, suffix) {
    let state = usageValueAnimations.get(label);
    let node = label.querySelector(".codex-panel-usage-plain-number");
    if (!node || state?.prefix !== prefix || state.suffix !== suffix) {
      cancelUsageAnimations(state);
      node = document.createElement("span");
      node.className = "codex-panel-usage-plain-number";
      node.textContent = String(number);
      replaceUsageLabel(label, [node], prefix, suffix);
      state = { mode: "morph", prefix, suffix, animations: [] };
      usageValueAnimations.set(label, state);
    }
    state.target = String(number);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      cancelUsageAnimations(state);
      state.animations = [];
      if (node.textContent !== state.target) node.textContent = state.target;
      return;
    }
    // 让本次淡出和淡入播完，期间到达的读数只更新目标值。
    if (state.animations.length || node.textContent === state.target) return;
    const fadeOut = node.animate([{ opacity: getComputedStyle(node).opacity }, { opacity: 0 }], { duration: 120, easing: "ease-in", fill: "forwards" });
    state.animations.push(fadeOut);
    fadeOut.onfinish = () => {
      if (usageValueAnimations.get(label) !== state) return;
      fadeOut.cancel();
      node.textContent = state.target;
      const fadeIn = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
      state.animations = [fadeIn];
      fadeIn.onfinish = () => {
        if (usageValueAnimations.get(label) !== state) return;
        state.animations = [];
        if (node.textContent !== state.target) renderUsagePlainMorph(label, state.target, prefix, suffix);
      };
    };
  }

  function renderUsageDotMorph(label, number, prefix, suffix) {
    const text = prefix + number + suffix;
    let previous = usageValueAnimations.get(label);
    if (previous?.mode === "morph" && previous.points && previous.text === text) return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const loadingDots = !reducedMotion && label.querySelector(".codex-panel-usage-dots");
    const loadingPoints = loadingDots && [...loadingDots.children].map(dot => dot.getBoundingClientRect());
    const loadingWidth = loadingDots && loadingDots.offsetWidth + 4;
    const shape = usageNumberShape(String(number));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("height", "12");
    svg.setAttribute("width", String(shape.width));
    svg.style.cssText = "display:inline-block;vertical-align:-1px;fill:currentColor;overflow:visible;";
    const accessible = document.createElement("span");
    accessible.className = "codex-panel-usage-number-text";
    accessible.textContent = String(number);
    replaceUsageLabel(label, [svg, accessible], prefix, suffix);
    if (loadingPoints) {
      const width = loadingWidth - parseFloat(getComputedStyle(svg).marginRight || "0");
      svg.style.width = `${width}px`;
      const bounds = svg.getBoundingClientRect();
      const scale = bounds.width / width;
      previous = { points: loadingPoints.map(point => ({
        x: (point.left + point.width / 2 - bounds.left) / scale,
        y: (point.top + point.height / 2 - bounds.top) / scale,
        radius: point.width / 2 / scale,
      })), width };
    }
    cancelUsageAnimations(usageValueAnimations.get(label));
    const state = { ...shape, mode: "morph", text, animations: [] };
    usageValueAnimations.set(label, state);
    const animate = previous?.points && !reducedMotion;
    const remaining = animate ? [...previous.points] : [];
    const motion = { duration: 500, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
    const distance = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    const nearest = (points, target) => points.reduce((best, point, index) => distance(point, target) < distance(points[best], target) ? index : best, 0);
    const addPoint = (target, from, entering = false, leaving = false) => {
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", String(target.x));
      circle.setAttribute("cy", String(target.y));
      circle.setAttribute("r", "0.65");
      svg.append(circle);
      if (!animate || (!entering && !leaving && from.x === target.x && from.y === target.y)) return;
      const animation = circle.animate([
        { transform: `translate(${from.x - target.x}px, ${from.y - target.y}px)`, opacity: entering ? 0 : 1, r: `${from.radius ?? 0.65}px` },
        { transform: "translate(0, 0)", opacity: leaving ? 0 : 1, r: "0.65px" },
      ], motion);
      if (leaving) animation.onfinish = () => circle.remove();
      state.animations.push(animation);
    };
    for (const target of shape.points) {
      const from = remaining.length ? remaining.splice(nearest(remaining, target), 1)[0] : null;
      addPoint(target, from ?? (animate ? previous.points[nearest(previous.points, target)] : target), !from);
    }
    if (animate) {
      for (const from of remaining) addPoint(shape.points[nearest(shape.points, from)], from, false, true);
      state.animations.push(svg.animate([{ width: `${previous.width}px` }, { width: `${shape.width}px` }], motion));
    }
    svg.style.removeProperty("width");
  }

  function renderUsageNumber(label, number, prefix, suffix) {
    if (!usageDotMatrix || usageAnimationMode === "morph") {
      if (usageDotMatrix) renderUsageDotMorph(label, Number(number).toFixed(1), prefix, suffix);
      else renderUsagePlainMorph(label, Number(number).toFixed(1), prefix, suffix);
      label.previousElementSibling?.querySelector("[data-usage-needle]")
        ?.setAttribute("transform", `rotate(${Math.min(number, 100) / 100 * 180 - 90} 12 15)`);
      return;
    }
    let state = usageValueAnimations.get(label);
    const target = Number(number);
    if (!state || state.mode !== "smooth" || state.dotMatrix !== usageDotMatrix || state.prefix !== prefix || state.suffix !== suffix) {
      cancelUsageAnimations(state);
      const odometer = document.createElement("span");
      odometer.className = "codex-panel-usage-odometer";
      odometer.dataset.dotMatrix = String(usageDotMatrix);
      odometer.setAttribute("aria-hidden", "true");
      odometer.append(createUsageGlyph("."));
      const accessible = document.createElement("span");
      accessible.className = "codex-panel-usage-number-text";
      state = { mode: "smooth", value: state?.value ?? target, velocity: state?.velocity ?? 0, target: state?.target ?? target,
        dotMatrix: usageDotMatrix, prefix, suffix, odometer, accessible,
        needle: label.previousElementSibling?.querySelector("[data-usage-needle]"), columns: [], frame: 0 };
      replaceUsageLabel(label, [odometer, accessible], prefix, suffix);
      usageValueAnimations.set(label, state);
    }
    state.target = target;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      window.cancelAnimationFrame(state.frame);
      state.frame = 0;
      state.value = state.target = target;
      state.velocity = 0;
    }
    drawUsageNumber(state);
    if (reducedMotion || state.frame || state.value === state.target) return;
    state.updatedAt = performance.now();
    const tick = now => {
      if (!label.isConnected) { state.frame = 0; return; }
      const dt = (now - state.updatedAt) / 1000;
      state.updatedAt = now;
      const difference = state.target - state.value;
      const distance = Math.abs(difference);
      const speed = Math.min(usageAnimationMaxSpeed, Math.max(usageAnimationMinSpeed, distance * 2));
      const desiredVelocity = Math.sign(difference) * speed;
      if (state.velocity * difference < 0) state.velocity = 0;
      state.velocity += (desiredVelocity - state.velocity) * (1 - Math.exp(-dt / 0.12));
      state.velocity = Math.max(-usageAnimationMaxSpeed, Math.min(usageAnimationMaxSpeed, state.velocity));
      const next = state.value + state.velocity * dt;
      if (difference === 0 || (difference > 0 && next >= state.target) || (difference < 0 && next <= state.target)) {
        state.value = state.target;
        state.velocity = 0;
      } else {
        state.value = Math.max(0, next);
        if (next < 0) state.velocity = 0;
      }
      drawUsageNumber(state);
      state.frame = state.value === state.target ? 0 : window.requestAnimationFrame(tick);
    };
    state.frame = window.requestAnimationFrame(tick);
  }

  function renderUsageValue(label, number, prefix, suffix, loading, emptyLabel = "--") {
    if (number == null && loading) {
      cancelUsageAnimations(usageValueAnimations.get(label));
      usageValueAnimations.delete(label);
      if (label.getAttribute("aria-busy") !== "true") {
        label.innerHTML = '<span class="codex-panel-usage-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
        replaceUsageLabel(label, [label.firstElementChild], prefix, suffix);
        label.setAttribute("aria-busy", "true");
      }
      label.setAttribute("aria-label", prefix + loading + suffix);
      return;
    }
    if (label.hasAttribute("aria-busy")) {
      label.removeAttribute("aria-busy");
      label.removeAttribute("aria-label");
    }
    if (number == null) {
      cancelUsageAnimations(usageValueAnimations.get(label));
      usageValueAnimations.delete(label);
      const value = number ?? emptyLabel;
      const text = prefix.trimEnd() + value + suffix.trimStart();
      if (label.textContent !== text || label.querySelector("svg")) replaceUsageLabel(label, [value], prefix, suffix);
      return;
    }
    renderUsageNumber(label, number, prefix, suffix);
  }

  function renderUsageLine(line, usage, unavailable = false) {
    const zh = !document.documentElement.lang || document.documentElement.lang.startsWith("zh");
    const speedLabel = line.querySelector("[data-usage-speed]");
    const cacheLabel = line.querySelector("[data-usage-cache]");
    const loading = !unavailable && usage?.inProgress ? (zh ? "统计中" : "Calculating") : "";
    renderUsageValue(speedLabel, usage?.speed ?? null, "", " tok/s", "");
    renderUsageValue(cacheLabel, usage?.cache ?? null, `${zh ? "缓存命中" : "Cache hit"} `, usage?.cache == null ? "" : "%", loading);
    if (usage?.speed == null) line.querySelector("[data-usage-needle]")?.setAttribute("transform", "rotate(-90 12 15)");
    line.title = unavailable ? (zh ? "暂时无法读取本机会话用量" : "Local usage is unavailable")
      : zh ? "正文接收速率：最近 3 秒收到的正文 Token 数 ÷ 3，首批正文即可显示；两次接收之间及结束后保留最后读数，无正文时显示 --。缓存命中：同轮缓存输入 ÷ 输入 Token。"
        : "Response receive rate: text tokens received in the last 3 seconds divided by 3, available from the first text. Keep the last reading between arrivals and after completion; show -- before text arrives. Cache hit is cached/input tokens within the turn.";
    if (usage?.estimated) line.title += zh ? " Token 数按正文文本估算；集中传输无法还原模型的真实生成速度，不计入思考摘要、计划或工具内容。" : "Token counts are estimated from response text; batched delivery cannot reveal the model's true generation speed. Reasoning summaries, plans and tool content are excluded.";
    if (usage?.partial) line.title += zh ? " 日志尾部缺少轮边界，仅显示最近一次调用。" : " Turn boundary unavailable; latest call only.";
    const end = usage?.inProgress ? Date.now() : usage?.endedAt;
    if (Number.isFinite(usage?.outputTokens) && Number.isFinite(usage?.startedAt) && Number.isFinite(end) && end >= usage.startedAt) {
      line.title += zh
        ? ` 本轮 ${Math.round(usage.outputTokens)} 输出 Token / ${((end - usage.startedAt) / 1000).toFixed(1)} 秒。`
        : ` This turn: ${Math.round(usage.outputTokens)} output tokens / ${((end - usage.startedAt) / 1000).toFixed(1)} seconds.`;
    }
    line.title += zh ? " 指针量程为 0–100 tok/s，超过时仅指针到顶，数字仍显示实际速度。" : " Needle range: 0–100 tok/s; only the needle stops at the limit, while the number shows the actual rate.";
    if (loading && usage.cache == null) line.title += zh ? " 本轮数据统计中…" : " Calculating this turn’s usage…";
    line.style.opacity = usage?.observedAt && Date.now() - usage.observedAt > 120_000 ? "0.55" : "1";
  }

  function positionUsageInToolbar(footer, line) {
    const footerBounds = footer.getBoundingClientRect();
    const lineBounds = line.getBoundingClientRect();
    const controls = [...footer.querySelectorAll('button, [role="button"], [tabindex="0"], [contenteditable="true"], [data-composer-trailing-controls] [role="img"]')];
    const boxes = controls.map(control => ({
      bounds: control.getBoundingClientRect(),
      trailing: Boolean(control.closest("[data-composer-trailing-controls]")),
      visible: getComputedStyle(control).visibility === "visible",
    })).filter(({ bounds, visible }) => visible && bounds.width && bounds.height);
    const row = boxes.findLast(({ trailing }) => trailing)?.bounds;
    if (!row) {
      line.removeAttribute("data-inline");
      return;
    }
    const centerY = row.top + row.height / 2;
    let left = footerBounds.left;
    let right = footerBounds.right;
    for (const { bounds, trailing } of boxes) {
      if (bounds.bottom <= centerY - lineBounds.height / 2 || bounds.top >= centerY + lineBounds.height / 2) continue;
      if (trailing) right = Math.min(right, bounds.left);
      else left = Math.max(left, bounds.right);
    }
    line.style.setProperty("--usage-controls-center-x", `${(left + right) / 2 - footerBounds.left}px`);
    line.style.setProperty("--usage-controls-bottom-offset", `${footerBounds.bottom - centerY}px`);
    line.toggleAttribute("data-inline", right - left >= lineBounds.width + 12);
  }

  function removeUsageLine({ line, footer }) {
    usageLineObserver?.unobserve(line);
    if (footer) usageLineObserver?.unobserve(footer);
    line.remove();
  }

  async function pollThreadUsage() {
    if (destroyed || document.hidden || !showThreadUsage) return;
    const visible = new Set();
    for (const card of document.querySelectorAll("[data-composer-surface-variant], .composer-surface-chrome")) {
      if (card.closest('[inert], [hidden]') || !card.getBoundingClientRect().height) continue;
      const threadId = usageComposerThread(card);
      if (!threadId) continue;
      visible.add(card);
      let state = usageLines.get(card);
      if (!state || state.threadId !== threadId) {
        if (state) removeUsageLine(state);
        const line = document.createElement("div");
        line.setAttribute(OWNED_ATTRIBUTE, "true");
        line.className = "codex-panel-usage-line";
        line.style.cssText = "font-size:12px;line-height:24px;text-align:center;color:var(--color-token-text-secondary,#888);font-variant-numeric:tabular-nums;";
        line.innerHTML = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-right:6px"><path d="M3 18a9 9 0 1 1 18 0"/><path data-usage-needle d="M12 15V8" transform="rotate(-90 12 15)"/><circle cx="12" cy="15" r="1"/></svg><span data-usage-speed></span><span class="codex-panel-usage-separator" aria-hidden="true">·</span><svg aria-hidden="true" width="14" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;margin-right:4px"><ellipse cx="12" cy="5" rx="7" ry="3"/><path d="M5 5v14c0 4 14 4 14 0V5M5 12c0 4 14 4 14 0"/></svg><span data-usage-cache></span>';
        state = { threadId, line, footer: null, usage: null, pendingTokens: 0, revision: 0 };
        usageLines.set(card, state);
        usageLineObserver?.observe(line);
        renderUsageLine(line, null);
      }
      const footer = threadUsageAboveComposer ? null : card.querySelector("[data-composer-trailing-controls]")
        ?.closest("[data-composer-footer-responsive], [data-composer-rows]") ?? null;
      if (state.footer !== footer) {
        if (state.footer) usageLineObserver?.unobserve(state.footer);
        if (footer) usageLineObserver?.observe(footer);
        state.footer = footer;
      }
      state.line.classList.toggle("codex-panel-usage-toolbar", Boolean(footer));
      if (footer) {
        // 原生控件重绘可能追加在统计后面；统计须保持最后一项，避免网格把控件挤到下一行。
        if (footer.lastElementChild !== state.line) footer.append(state.line);
      } else if (threadUsageAboveComposer) {
        if (card.previousElementSibling !== state.line) card.before(state.line);
      } else if (card.nextElementSibling !== state.line) card.after(state.line);
      renderUsageState(state);
      if (footer) positionUsageInToolbar(footer, state.line);
    }
    for (const [card, state] of usageLines) {
      if (!visible.has(card)) {
        removeUsageLine(state);
        usageLines.delete(card);
      }
    }
    if (usageLines.size) void connectNativeUsage();
    else disconnectNativeUsage();
    if (usagePollInFlight || !usageLines.size || Date.now() - usagePolledAt < 1_000 || !hasLiveHostBinding()) return;
    usagePollInFlight = true;
    usagePolledAt = Date.now();
    try {
      const ids = [...new Set([...usageLines.values()].map((state) => state.threadId))];
      for (const threadId of ids) {
        const revisions = new Map([...usageLines.values()].map(state => [state, state.revision]));
        let result;
        let unavailable = false;
        try { result = await requestHost("read-thread-usage", { threadId }, 5_000); }
        catch { unavailable = true; }
        if (destroyed) return;
        // 请求期间切换标签时丢弃旧结果，不把上一会话的指标写到新输入框。
        for (const [card, state] of usageLines) {
          if (state.threadId === threadId && usageComposerThread(card) === threadId) {
            if (state.revision !== revisions.get(state)) continue;
            const usage = result?.usage;
            // 一次回读失败不能丢失正在接收增量的轮次身份和统计。
            if (!usage && state.usage) continue;
            if (usage && state.usage) {
              const currentStartedAt = state.usage.startedAt ?? state.turnSeenAt ?? 0;
              if (usage.turnId !== state.usage.turnId && currentStartedAt > (usage.startedAt ?? 0)) continue;
              if (usage.turnId === state.usage.turnId && (usage.outputTokens < state.usage.outputTokens
                || (!state.usage.inProgress && usage.inProgress))) continue;
            }
            if (!usage || !usage.inProgress || usage.turnId !== state.usage?.turnId
              || usage.outputTokens > (state.usage?.outputTokens ?? 0)) state.pendingTokens = 0;
            if (usage?.turnId !== state.usage?.turnId) {
              state.turnSeenAt = null;
              state.speedSamples = [];
              state.speedItemId = null;
              state.lastSpeed = null;
            }
            state.usage = usage ?? null;
            if (usage) renderUsageState(state);
            else renderUsageLine(state.line, null, unavailable);
          }
        }
      }
    } finally { usagePollInFlight = false; }
  }

  function restoreFileHeaderFinderIcon(image) {
    if (image instanceof HTMLImageElement
        && image.src === "app://-/apps/finder.png"
        && image.matches(FILE_HEADER_BUTTON_IMAGE)) {
      image.src = FINDER_ICON;
    }
  }

  function onFileHeaderImageError(event) {
    restoreFileHeaderFinderIcon(event.target);
  }

  function onHostMutations(records) {
    // 终端输出只改变行内容。同一批有其他界面变动时仍要同步。
    const needsRefresh = records.some(({ target }) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      return !element?.closest("[data-codex-xterm] .xterm-rows");
    });
    if (needsRefresh) scheduleRefresh();
  }

  function mount() {
    document.removeEventListener("DOMContentLoaded", mount);
    if (destroyed || observer || !document.documentElement) return;
    ensureEntry();
    syncRepositoryBranchPrefixEntry();
    connectNativeNavigation();
    syncNativeNavigation();
    syncQuickPhrases();
    observer = new MutationObserver(onHostMutations);
    observer.observe(document.documentElement, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "lang",
        "inert",
        "hidden",
        "aria-hidden",
        "class",
        "data-theme",
        "data-color-theme",
        "data-app-action-sidebar-thread-active",
        "aria-label",
        "aria-current",
        "data-selected",
        "contenteditable",
        "data-codex-composer",
      ],
    });
    hostContextTimer = window.setInterval(() => {
      postHostContext();
      void pollNativeClaim();
      void pollThreadUsage();
    }, 1_000);
    postHostContext();
    void pollNativeClaim();
    void pollThreadUsage();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    disposeQuickPhraseLabels?.();
    disposeQuickPhraseLabels = null;
    quickPhraseLabelsController = null;
    quickPhrasesEditor?.view.destroy();
    quickPhrasesEditor = null;
    window.clearTimeout(quickPhraseErrorTimer);
    usageLineObserver?.disconnect();
    for (const { line } of usageLines.values()) line.remove();
    usageLines.clear();
    if (reattachTimer !== null) window.clearTimeout(reattachTimer);
    reattachTimer = null;
    if (hostContextTimer !== null) window.clearInterval(hostContextTimer);
    hostContextTimer = null;
    detachNativeNavigation?.();
    detachNativeNavigation = null;
    observer?.disconnect();
    observer = null;
    hideUsageBanner = false;
    syncUsageBannerVisibility();
    cancelFrameReadyWaiters(new Error("任务面板已关闭"));
    hostRequests.forEach(({ reject, timeout }) => {
      window.clearTimeout(timeout);
      reject(new Error("任务面板已关闭"));
    });
    hostRequests.clear();
    pendingThreadCreation = null;
    pendingThreadAssociation = null;
    document.removeEventListener("DOMContentLoaded", mount);
    document.removeEventListener("click", onDocumentClick, true);
    document.removeEventListener("click", markPendingThreadAssociationSubmitted, true);
    document.removeEventListener("keydown", markPendingThreadAssociationSubmitted, true);
    document.removeEventListener("error", onFileHeaderImageError, true);
    window.removeEventListener("message", onFrameMessage);
    window.removeEventListener("message", onCodexAccountNotification);
    window.removeEventListener("message", onHostBridgeMessage);
    window.removeEventListener("message", onUsageNotification);
    disconnectNativeUsage();
    window.removeEventListener("resize", scheduleRefresh);
    closePanel(false);
    document.querySelectorAll(`[${OWNED_ATTRIBUTE}="true"]`).forEach((node) => node.remove());
    entry = null;
    entryLabel = null;
    page = null;
    frame = null;
    dragRegion = null;
    noDragLeft = null;
    noDragRight = null;
    status = null;
    frameOrigin = "";
    panelOrigin = "";
    framePanelUrl = "";
    if (window[SENTINEL_KEY] === api) delete window[SENTINEL_KEY];
  }

  const api = {
    version: VERSION,
    sourceHash: SOURCE_HASH,
    hostCapability: HOST_CAPABILITY,
    panelLocationKeys,
    get ready() {
      return frameReady;
    },
    get heartbeatAt() {
      return hostHeartbeatAt || null;
    },
    checkTaskPanel,
    get taskPanelFailure() {
      return taskPanelFailures.size ? [...taskPanelFailures].join("、") + "失败" : null;
    },
    get taskPanelComposerAvailable() {
      return Boolean(taskPanelCanRecheck?.());
    },
    get startupToken() {
      return window[HOST_STARTUP_TOKEN_NAME] ?? null;
    },
    refresh,
    reloadFrame,
    goHome,
    openSidebarPage,
    open: openPanel,
    close: leavePanel,
    destroy,
    requestNativeAppServer,
    requestSpeed,
    prepareUltrafastCatalog: ({ cwd, modelProvider }) => requestHost("prepare-ultrafast-catalog", {
      cwd, ...(typeof modelProvider === "string" ? { modelProvider } : {}),
    }, 35_000),
  };
  window[SENTINEL_KEY] = api;

  window.addEventListener("message", onFrameMessage);
  window.addEventListener("message", onCodexAccountNotification);
  window.addEventListener("message", onHostBridgeMessage);
  window.addEventListener("message", onUsageNotification);
  window.addEventListener("resize", scheduleRefresh);
  document.addEventListener("click", onDocumentClick, true);
  document.addEventListener("click", markPendingThreadAssociationSubmitted, true);
  document.addEventListener("keydown", markPendingThreadAssociationSubmitted, true);
  if (FINDER_ICON) {
    document.addEventListener("error", onFileHeaderImageError, true);
    for (const image of document.querySelectorAll(FILE_HEADER_BUTTON_IMAGE)) {
      if (image.complete && image.naturalWidth === 0) restoreFileHeaderFinderIcon(image);
    }
  }
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
