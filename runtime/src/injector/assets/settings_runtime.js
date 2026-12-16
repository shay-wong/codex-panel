function createLayoutPreferenceRuntime(initialMode = 'system', modes = ['dialog', 'page']) {
  const normalize = value => modes.includes(value) ? value : 'system';
  let mode = normalize(initialMode);
  let homeActive = true;
  const listeners = new Set();
  return {
    getSnapshot: () => mode,
    setHomeActive(active) {
      if (homeActive === active) return;
      homeActive = active;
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
      const useHomeActive = () => React.useSyncExternalStore(this.subscribe, () => homeActive);
      const useLayout = (slot, leading) => {
        const layout = React.useSyncExternalStore(this.subscribe, this.getSnapshot);
        const home = useHomeActive();
        const railWidth = layout === "rail" && slot?.panelSidebarProps ? width : 0;
        return {
          railWidth,
          inset: railWidth ? (leading?.width ?? 0) + railWidth : leading?.width,
          historySlot: railWidth && (!home || leading) ? undefined : slot,
        };
      };
      const Home = ({ Row }) => {
        const selected = useHomeActive();
        const icon = h("svg", { className: "icon-leading", viewBox: "0 0 20 20", "aria-hidden": true },
          h("path", {
            d: "M2.08 8.75 3.33 7.76M17.92 8.75 16.67 7.76M3.33 7.76 7.52 4.45C9.64 2.78 10.36 2.78 12.48 4.45L16.67 7.76V14Q16.67 16.67 14 16.67H12.08V13.96a2.08 2.08 0 0 0-4.16 0v2.71H6Q3.33 16.67 3.33 14Z",
            fill: selected ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 1.33,
            strokeLinejoin: "round", strokeLinecap: "round",
          }));
        return h("div", { className: "px-row-x", style: { marginBottom: "var(--spacing-nav-row-gap)" } },
          h(Row, { item: {
            id: "builtin:home", label: /^zh/i.test(document.documentElement.lang) ? "主页" : "Home",
            icon, largeIcon: icon, isCurrentDestination: selected,
            onSelect: () => globalThis.__codexPanelInjection__?.goHome(),
          } }));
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
        const { rail, slot, floating } = React.useContext(Shell);
        if (!rail) return children;
        return h(SidebarProvider, null, h(Sidebar, {
          ...slot.panelSidebarProps,
          renderBrowserPanels: (history, icons) => h(React.Fragment, null,
            h("nav", {
              "data-app-navigation-rail": true,
              "data-codex-panel-rail": true,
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
      return { Content, Home, InlineFooter, Panels, Floating, Shell, useLayout, width, historyTop };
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
