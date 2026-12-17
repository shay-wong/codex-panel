function createLayoutPreferenceRuntime(initialMode = 'system', modes = ['dialog', 'page']) {
  const normalize = value => modes.includes(value) ? value : 'system';
  let mode = normalize(initialMode);
  let sidebarLocation;
  const listeners = new Set();
  return {
    getSnapshot: () => mode,
    setSidebarLocation(location) {
      if (sidebarLocation === location) return;
      sidebarLocation = location;
      for (const listener of listeners) listener();
    },
    // 新版桌面仍提供完整侧栏和纯图标两种输出。只挂载一次原生导航，
    // 将会话部分送回可收起的左栏，图标部分留在工作区左侧。
    splitSidebar(React, Sidebar, SidebarProvider, Usage, Footer, Profile, sidebarArea) {
      const { createElement: h } = React;
      const width = 51;
      const Shell = React.createContext(null);
      const History = React.createContext(null);
      this.isHome = location => sidebarArea(location) === "home";
      // 新版把这三个区域的导航移到了页面内。沿用桌面端路由和原生左栏的收起、悬浮逻辑。
      function pageNavigation(area, location) {
        const zh = /^zh/i.test(document.documentElement.lang);
        const params = new URLSearchParams(location.search);
        const link = (label, pathname, search, selected) => h("button", {
          type: "button", className: "sidebar-item flex w-full items-center rounded-lg px-2 py-1.5 text-start hover:bg-token-list-hover-background aria-current:bg-token-list-hover-background",
          "aria-current": selected ? "page" : undefined,
          onClick: () => globalThis.__codexPanelInjection__.openSidebarPage(pathname, search),
        }, label);
        const group = (title, ...items) => h("nav", { "aria-label": title, className: "sidebar-foreground px-row-x pt-2" },
          h("div", { className: "px-2 pb-2 font-medium" }, title), ...items);
        if (area === "space") {
          const spaces = params.get("artifact") === "spaces" || location.pathname.startsWith("/spaces/");
          const mine = params.get("tab") === "all";
          return group(zh ? "资料空间" : "Space",
            link(zh ? "全部" : "All", "/space", "?tab=suggested", !spaces && !mine),
            link(zh ? "我的项目" : "Your items", "/space", "?tab=all", !spaces && mine),
            link(zh ? "空间" : "Spaces", "/space", "?artifact=spaces", spaces));
        }
        if (area === "scheduled") {
          const manage = params.get("view") === "manage";
          return group(zh ? "自动化" : "Automations",
            link(zh ? "任务" : "Tasks", "/scheduled", "", !manage),
            link(zh ? "管理任务" : "Manage tasks", "/scheduled", "?view=manage", manage));
        }
        if (area === "customize" || /^\/(plugins|skills)(\/|$)/.test(location.pathname)
            && !/^\/plugins\/[^/]+\/app\//.test(location.pathname)) {
          const skills = params.get("tab") === "skills" || location.state?.initialTab === "skills";
          const host = params.has("hostId") ? "&hostId=" + encodeURIComponent(params.get("hostId")) : "";
          return group(zh ? "自定义" : "Customize",
            link(zh ? "插件" : "Plugins", "/plugins", "?tab=plugins" + host, !skills),
            link(zh ? "技能" : "Skills", "/skills", "?tab=skills" + host, skills));
        }
      }
      const useLayout = (slot, leading) => {
        const layout = React.useSyncExternalStore(this.subscribe, this.getSnapshot);
        const location = React.useSyncExternalStore(this.subscribe, () => sidebarLocation);
        if (layout !== "rail" || !slot?.panelSidebarProps) {
          return { rail: 0, inset: leading?.width, leftSlot: slot };
        }
        // 任务面板沿用来源页的路径，但没有侧栏。固定的代码审查栏不参与折叠。
        const area = location === undefined ? "home" : location && sidebarArea(location);
        const navigation = !leading && location != null
          ? slot.panelSidebarProps.contextualNavigation ?? pageNavigation(area, location) : undefined;
        const hasHistory = !leading && !navigation && area === "home";
        const leftSlot = hasHistory || navigation ? slot : undefined;
        return {
          rail: width, inset: (leading?.width ?? 0) + width, leftSlot, hasHistory, navigation,
          canToggle: !!leftSlot && slot.collapsible !== false && !/^\/(settings|activity)(\/|$)/.test(location?.pathname),
        };
      };
      const RailItems = ({ Row, shortcuts }) => {
        const { hasHistory: selected } = React.useContext(Shell);
        // 原生「站点」也匹配「资料空间」。先确定唯一选中项，再由 Codex 分到图标栏和更多菜单。
        const items = shortcuts.props.availableDestinations;
        const current = selected ? null : items.find(item => item.isCurrentDestination && item.id !== "builtin:space")
          ?? items.find(item => item.isCurrentDestination);
        const menu = items.some(item => item.isCurrentDestination && item !== current)
          ? React.cloneElement(shortcuts, { availableDestinations: items.map(item =>
            item.isCurrentDestination && item !== current ? { ...item, isCurrentDestination: false } : item) })
          : shortcuts;
        const icon = h("svg", { className: "icon-leading", viewBox: "0 0 20 20", "aria-hidden": true },
          h("path", {
            d: "M2.08 8.75 3.33 7.76M17.92 8.75 16.67 7.76M3.33 7.76 7.52 4.45C9.64 2.78 10.36 2.78 12.48 4.45L16.67 7.76V14Q16.67 16.67 14 16.67H12.08V13.96a2.08 2.08 0 0 0-4.16 0v2.71H6Q3.33 16.67 3.33 14Z",
            fill: selected ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 1.33,
            strokeLinejoin: "round", strokeLinecap: "round",
          }));
        const home = h("div", { className: "px-row-x", style: { marginBottom: "var(--spacing-nav-row-gap)" } },
          h(Row, { item: {
            id: "builtin:home", label: /^zh/i.test(document.documentElement.lang) ? "主页" : "Home",
            icon, largeIcon: icon, isCurrentDestination: selected,
            onSelect: () => globalThis.__codexPanelInjection__?.goHome(),
          } }));
        return h(React.Fragment, null, home, menu);
      };
      function Content(props) {
        return React.useContext(History) ?? h(Sidebar, props);
      }
      function InlineFooter(props) {
        return React.useContext(History) ? null : h(Usage, props);
      }
      function RailFooter() {
        return h("div", { "data-codex-panel-rail-footer": true },
          h(Usage, { footer: true }, usage => h(Footer, {
            profile: h(Profile, { compact: true, hideUsage: usage != null }),
            usage,
          })));
      }
      function Floating() {
        const { rail, floating } = React.useContext(Shell);
        return rail ? null : floating;
      }
      function Panels({ children }) {
        const { rail, slot, canToggle, navigation, floating } = React.useContext(Shell);
        if (!rail) return children;
        return h(SidebarProvider, null, h(Sidebar, {
          ...slot.panelSidebarProps,
          contextualNavigation: navigation,
          renderBrowserPanels: (history, icons) => h(React.Fragment, null,
            h("nav", {
              "data-app-navigation-rail": true,
              "data-codex-panel-rail": true,
              "data-codex-panel-can-toggle": canToggle,
              className: "sidebar-foreground relative flex min-h-0 shrink-0 flex-col select-none",
              style: {
                width, paddingTop: "calc(var(--app-shell-titlebar-height, var(--height-toolbar)) + 7px)",
                borderInlineEnd: "1px solid var(--app-shell-sidebar-divider)",
                "--spacing-nav-row-gap": "8px", "--nav-item-height": "36px",
              },
            }, icons, h(RailFooter)),
            h(History.Provider, { value: history }, children, floating)
          ),
        }));
      }
      function historyTop(top, shortcuts) {
        const shared = shortcuts.props.children;
        const group = shared && h("div", { className: "px-row-x" }, shared);
        if (top === shortcuts) return group;
        // 部分账号把个人 Dot 和图片入口也放在列表顶部，保留原生容器。
        return React.cloneElement(top, null,
          React.Children.map(top.props.children, child => child === shortcuts ? group : child));
      }
      return { Content, RailItems, InlineFooter, Panels, Floating, Shell, useLayout, width, historyTop };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setMode(value) {
      const next = normalize(value);
      if (next === mode) return;
      mode = next;
      for (const listener of listeners) listener();
    },
  };
}
