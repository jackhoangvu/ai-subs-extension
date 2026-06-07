(() => {
  const DEFAULTS = {
    enabled: true,
    theme: "auto",
    density: "comfortable",
    hideShorts: false,
    stickyVideo: true,
    enhancedComments: true,
    searchFilters: true,
    tvMode: true,
    mutedTags: [],
    focusTags: []
  };

  const SELECTORS = {
    feedCards: [
      "ytd-rich-item-renderer",
      "ytd-video-renderer",
      "ytd-grid-video-renderer",
      "ytd-compact-video-renderer",
      "ytd-playlist-video-renderer",
      "yt-lockup-view-model",
      "ytm-shorts-lockup-view-model",
      "ytm-shorts-lockup-view-model-v2"
    ].join(","),
    watchCards: "ytd-compact-video-renderer, ytd-rich-item-renderer, yt-lockup-view-model",
    comments: "ytd-comment-thread-renderer, ytd-comment-view-model"
  };

  let settings = { ...DEFAULTS };
  let routeKey = "";
  let observer;
  let renderTimer;
  let session = {
    query: "",
    view: "grid",
    sort: "default",
    commentQuery: "",
    commentSort: "default"
  };
  let tvQueue = [];
  let tvIndex = 0;

  const storage = chrome?.storage?.local;

  function unique(list) {
    return [...new Set(list.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
  }

  function parseList(value) {
    if (Array.isArray(value)) return unique(value);
    if (typeof value !== "string") return [];
    return unique(value.split(/[,\n]/));
  }

  function $(selector, root = document) {
    return root.querySelector(selector);
  }

  function $$(selector, root = document) {
    return [...root.querySelectorAll(selector)];
  }

  function make(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;
      else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value !== undefined && value !== null) {
        node.setAttribute(key, String(value));
      }
    }
    for (const child of [].concat(children)) {
      if (!child) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function debounceRender(delay = 120) {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, delay);
  }

  function currentRoute() {
    const path = location.pathname;
    if (path === "/") return "home";
    if (path === "/watch") return "watch";
    if (path === "/results") return "search";
    if (path.startsWith("/shorts")) return "shorts";
    if (path.startsWith("/playlist")) return "playlist";
    if (path.startsWith("/feed/subscriptions")) return "subscriptions";
    if (path.startsWith("/feed/explore") || path.startsWith("/gaming") || path.startsWith("/music")) return "explore";
    if (path.startsWith("/feed/history")) return "history";
    if (path.startsWith("/feed/library") || path === "/feed/you") return "library";
    if (path.startsWith("/@") || path.startsWith("/channel/") || path.startsWith("/c/") || path.startsWith("/user/")) return "channel";
    return "other";
  }

  function routeLabel(route) {
    return {
      home: "For You",
      watch: "Watch",
      search: "Search",
      shorts: "Shorts",
      playlist: "Playlist",
      subscriptions: "Subscriptions",
      explore: "Explore",
      history: "History",
      library: "Library",
      channel: "Channel"
    }[route] || "YouTube";
  }

  function applyRootState() {
    const root = document.documentElement;
    const route = currentRoute();
    root.classList.toggle("yto-enabled", settings.enabled);
    root.classList.toggle("yto-theme-light", settings.enabled && resolveTheme() === "light");
    root.classList.toggle("yto-theme-dark", settings.enabled && resolveTheme() === "dark");
    root.classList.toggle("yto-density-compact", settings.enabled && settings.density === "compact");
    root.classList.toggle("yto-hide-shorts", settings.enabled && Boolean(settings.hideShorts));
    root.classList.toggle("yto-sticky-video", settings.enabled && Boolean(settings.stickyVideo));
    root.classList.toggle("yto-comments-enhanced", settings.enabled && Boolean(settings.enhancedComments));
    root.classList.toggle("yto-view-list", settings.enabled && session.view === "list");
    root.classList.toggle("yto-view-compact", settings.enabled && session.view === "compact");
    document.body?.setAttribute("data-yto-route", route);
  }

  function resolveTheme() {
    if (settings.theme === "light" || settings.theme === "dark") return settings.theme;
    const darkAttr = document.documentElement.getAttribute("dark") !== null || document.body?.hasAttribute("dark");
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
    return darkAttr || prefersDark ? "dark" : "light";
  }

  function removeOwnUi() {
    $$(".yto-panel, .yto-tv-overlay").forEach((node) => node.remove());
    $$(SELECTORS.feedCards + "," + SELECTORS.comments).forEach((node) => {
      node.classList.remove("yto-filter-hidden");
      node.style.removeProperty("order");
    });
  }

  function getMainContainer() {
    return $("#contents.ytd-rich-grid-renderer")?.parentElement
      || $("ytd-rich-grid-renderer")
      || $("ytd-two-column-browse-results-renderer")
      || $("ytd-section-list-renderer")
      || $("ytd-search")
      || $("ytd-browse")
      || $("ytd-page-manager")
      || document.body;
  }

  function insertPanel(id, panel, target = getMainContainer()) {
    let existing = document.getElementById(id);
    if (existing) return existing;
    panel.id = id;
    const anchor = target.firstElementChild;
    target.insertBefore(panel, anchor);
    return panel;
  }

  function getCardText(card) {
    return [
      card.querySelector("#video-title")?.textContent,
      card.querySelector("h3")?.textContent,
      card.querySelector("a[title]")?.getAttribute("title"),
      card.querySelector("ytd-channel-name")?.textContent,
      card.querySelector("#channel-name")?.textContent,
      card.querySelector("#metadata-line")?.textContent,
      card.textContent
    ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function getTitle(card) {
    return (
      card.querySelector("#video-title")?.textContent
      || card.querySelector("h3")?.textContent
      || card.querySelector("a[title]")?.getAttribute("title")
      || ""
    ).replace(/\s+/g, " ").trim();
  }

  function getChannel(card) {
    return (
      card.querySelector("ytd-channel-name")?.textContent
      || card.querySelector("#channel-name")?.textContent
      || ""
    ).replace(/\s+/g, " ").trim();
  }

  function visibleCards() {
    return $$(SELECTORS.feedCards).filter((card) => card.offsetParent !== null || card.getClientRects().length);
  }

  function extractSuggestedTags(cards) {
    const stop = new Set(["the", "and", "with", "from", "that", "this", "your", "you", "for", "why", "how", "what", "when", "video", "official"]);
    const counts = new Map();
    for (const card of cards.slice(0, 60)) {
      const title = getTitle(card).toLowerCase();
      for (const word of title.match(/[a-z0-9][a-z0-9+#.-]{2,}/g) || []) {
        if (stop.has(word)) continue;
        counts.set(word, (counts.get(word) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([word]) => word);
  }

  function persistPatch(patch) {
    Object.assign(settings, patch);
    storage?.set(patch);
    debounceRender(20);
  }

  function createFeedControls(route) {
    const panel = make("section", { class: "yto-panel", "data-yto-panel": "feed" }, [
      make("strong", { text: routeLabel(route) }),
      make("input", {
        type: "search",
        placeholder: "Filter loaded videos, channels, posts",
        value: session.query,
        "aria-label": "Filter loaded YouTube content",
        oninput: (event) => {
          session.query = event.currentTarget.value.trim().toLowerCase();
          applyLocalFilters();
        }
      }),
      make("select", {
        "aria-label": "Sort loaded content",
        onchange: (event) => {
          session.sort = event.currentTarget.value;
          applyLocalFilters();
        }
      }, [
        make("option", { value: "default", text: "Default" }),
        make("option", { value: "title", text: "Title" }),
        make("option", { value: "channel", text: "Channel" })
      ]),
      make("button", {
        type: "button",
        text: "Grid",
        "aria-pressed": session.view === "grid",
        onclick: () => setView("grid")
      }),
      make("button", {
        type: "button",
        text: "List",
        "aria-pressed": session.view === "list",
        onclick: () => setView("list")
      }),
      make("button", {
        type: "button",
        text: "Compact",
        "aria-pressed": session.view === "compact",
        onclick: () => setView("compact")
      }),
      make("button", {
        type: "button",
        text: settings.hideShorts ? "Show Shorts" : "Hide Shorts",
        onclick: () => persistPatch({ hideShorts: !settings.hideShorts })
      })
    ]);

    if (settings.tvMode) {
      panel.append(make("button", {
        type: "button",
        text: "TV Mode",
        onclick: openTvMode
      }));
    }

    const pills = make("div", { class: "yto-pill-row", "aria-label": "Suggested local tags" });
    for (const tag of extractSuggestedTags(visibleCards())) {
      pills.append(make("button", {
        type: "button",
        class: "yto-pill",
        text: tag,
        onclick: () => {
          const next = unique([...(settings.focusTags || []), tag]);
          persistPatch({ focusTags: next });
        }
      }));
    }
    panel.append(pills);

    const inserted = insertPanel("yto-feed-controls", panel);
    inserted.querySelector("select").value = session.sort;
    return inserted;
  }

  function setView(view) {
    session.view = view;
    applyRootState();
    render();
  }

  function applyLocalFilters() {
    const muted = parseList(settings.mutedTags);
    const focus = parseList(settings.focusTags);
    const query = session.query;
    const cards = $$(SELECTORS.feedCards);
    cards.forEach((card, index) => {
      const text = getCardText(card);
      const matchesQuery = !query || text.includes(query);
      const matchesMuted = muted.some((tag) => text.includes(tag));
      const matchesFocus = !focus.length || focus.some((tag) => text.includes(tag));
      const hidden = !matchesQuery || matchesMuted || !matchesFocus;
      card.classList.toggle("yto-filter-hidden", hidden);
      if (session.sort === "title") card.style.order = String(sortWeight(getTitle(card), index));
      else if (session.sort === "channel") card.style.order = String(sortWeight(getChannel(card), index));
      else card.style.removeProperty("order");
    });
  }

  function sortWeight(value, fallback) {
    if (!value) return 999000 + fallback;
    const normalized = value.toLowerCase().charCodeAt(0) || 122;
    return normalized * 1000 + fallback;
  }

  function enhanceNavigation() {
    const guide = $("ytd-guide-renderer #sections, #guide-inner-content #sections");
    if (!guide || $("#yto-quick-access", guide)) return;
    guide.dataset.ytoNavEnhanced = "true";
    const links = [
      ["/feed/explore", "Explore"],
      ["/feed/library", "Library"],
      ["/feed/history", "History"],
      ["/playlist?list=WL", "Watch Later"],
      ["/playlist?list=LL", "Liked Videos"],
      ["/account", "Settings"]
    ];
    const section = make("div", { id: "yto-quick-access", class: "yto-panel", style: "width:auto;margin:8px;display:block;" }, [
      make("strong", { text: "Quick Access" })
    ]);
    const row = make("div", { class: "yto-pill-row", style: "margin-top:8px;flex-wrap:wrap;" });
    for (const [href, label] of links) {
      row.append(make("a", { class: "yto-pill", href, text: label }));
    }
    section.append(row);
    guide.prepend(section);
  }

  function enhanceSearch(route) {
    if (!settings.searchFilters || route !== "search") return;
    const panel = make("section", { class: "yto-panel", "data-yto-panel": "search" }, [
      make("strong", { text: "Search Filters" }),
      make("button", { type: "button", text: "This Year", onclick: () => addSearchOperator("after", new Date().getFullYear() + "-01-01") }),
      make("button", { type: "button", text: "Before 2010", onclick: () => addSearchOperator("before", "2010-01-01") }),
      make("button", { type: "button", text: "Shorter Than 1m", onclick: () => addSearchText("short") }),
      make("button", { type: "button", text: "Long Videos", onclick: () => addSearchText("long") }),
      make("button", { type: "button", text: "Exact Results", onclick: () => applyLocalFilters() })
    ]);
    insertPanel("yto-search-controls", panel);
  }

  function addSearchOperator(key, value) {
    addSearchText(`${key}:${value}`);
  }

  function addSearchText(text) {
    const input = $("input[name='search_query']");
    const params = new URLSearchParams(location.search);
    const current = input?.value || params.get("search_query") || "";
    const next = `${current} ${text}`.replace(/\s+/g, " ").trim();
    if (input) input.value = next;
    location.href = `/results?search_query=${encodeURIComponent(next)}`;
  }

  function enhanceWatch(route) {
    if (route !== "watch") return;
    const meta = $("ytd-watch-metadata, #above-the-fold, ytd-video-primary-info-renderer");
    if (meta && !$("#yto-watch-tools", meta)) {
      meta.dataset.ytoWatchEnhanced = "true";
      const tools = make("section", { id: "yto-watch-tools", class: "yto-panel", style: "width:100%;margin:10px 0;" }, [
        make("span", { class: "yto-route-badge", text: "Clean Watch" }),
        make("button", {
          type: "button",
          text: settings.stickyVideo ? "Unstick Video" : "Stick Video",
          onclick: () => persistPatch({ stickyVideo: !settings.stickyVideo })
        }),
        make("button", {
          type: "button",
          text: "Watch Later",
          onclick: clickWatchLater
        }),
        make("button", {
          type: "button",
          text: "TV Mode",
          onclick: openTvMode
        })
      ]);
      meta.append(tools);
    }
    enhanceComments();
  }

  function clickWatchLater() {
    const direct = $("button[aria-label*='Watch later' i], .ytp-watch-later-button");
    if (direct) direct.click();
  }

  function enhanceComments() {
    if (!settings.enhancedComments) return;
    const comments = $("ytd-comments #sections, ytd-comments");
    if (!comments || $("#yto-comment-tools")) {
      applyCommentFilters();
      return;
    }
    const tools = make("section", { id: "yto-comment-tools", class: "yto-panel yto-comment-tools" }, [
      make("strong", { text: "Comments" }),
      make("input", {
        type: "search",
        placeholder: "Search loaded comments",
        value: session.commentQuery,
        oninput: (event) => {
          session.commentQuery = event.currentTarget.value.trim().toLowerCase();
          applyCommentFilters();
        }
      }),
      make("select", {
        onchange: (event) => {
          session.commentSort = event.currentTarget.value;
          applyCommentFilters();
        }
      }, [
        make("option", { value: "default", text: "Default" }),
        make("option", { value: "likes", text: "Most liked" }),
        make("option", { value: "creator", text: "Creator replies" })
      ])
    ]);
    comments.prepend(tools);
    applyCommentFilters();
  }

  function applyCommentFilters() {
    const comments = $$(SELECTORS.comments);
    const query = session.commentQuery;
    comments.forEach((comment, index) => {
      const text = comment.textContent.replace(/\s+/g, " ").toLowerCase();
      comment.classList.toggle("yto-filter-hidden", Boolean(query && !text.includes(query)));
      if (session.commentSort === "likes") comment.style.order = String(999000 - parseCount(text) + index);
      else if (session.commentSort === "creator") comment.style.order = text.includes("creator") || text.includes("author") ? "0" : String(index + 1000);
      else comment.style.removeProperty("order");
    });
  }

  function parseCount(text) {
    const match = text.match(/(\d+(?:\.\d+)?)(k|m)?/i);
    if (!match) return 0;
    const base = Number(match[1]);
    const unit = match[2]?.toLowerCase();
    return base * (unit === "m" ? 1000000 : unit === "k" ? 1000 : 1);
  }

  function enhanceChannel(route) {
    if (route !== "channel") return;
    const header = $("ytd-tabbed-page-header, ytd-c4-tabbed-header-renderer, yt-page-header-renderer, yt-page-header-view-model");
    if (header && !$("#yto-channel-tools", header)) {
      header.dataset.ytoChannelEnhanced = "true";
      const row = make("section", { id: "yto-channel-tools", class: "yto-panel", style: "width:100%;margin:12px 0;" }, [
        make("strong", { text: "Channel" }),
        make("input", {
          type: "search",
          placeholder: "Search loaded channel content",
          oninput: (event) => {
            session.query = event.currentTarget.value.trim().toLowerCase();
            applyLocalFilters();
          }
        }),
        make("a", { class: "yto-pill", href: `${location.pathname.replace(/\/(featured|videos|shorts|streams|playlists|community|search).*/, "")}/channels`, text: "Channels" }),
        make("a", { class: "yto-pill", href: `${location.pathname.replace(/\/(featured|videos|shorts|streams|playlists|community|search).*/, "")}/about`, text: "About" })
      ]);
      header.append(row);
    }
  }

  function enhanceExplore(route) {
    if (route !== "explore") return;
    const target = getMainContainer();
    if ($("#yto-explore-shortcuts")) return;
    const panel = make("section", { id: "yto-explore-shortcuts", class: "yto-panel" }, [
      make("strong", { text: "Explore" })
    ]);
    const topics = [
      ["Trending", "/feed/trending"],
      ["Music", "/music"],
      ["Gaming", "/gaming"],
      ["News", "/feed/news"],
      ["Sports", "/channel/UCEgdi0XIXXZ-qJOFPf4JSKw"],
      ["Technology", "/results?search_query=technology+news"]
    ];
    const row = make("div", { class: "yto-pill-row" });
    topics.forEach(([label, href]) => row.append(make("a", { class: "yto-pill", href, text: label })));
    panel.append(row);
    target.prepend(panel);
  }

  function enhanceShorts(route) {
    if (route !== "shorts") return;
    if (document.body.dataset.ytoShortsKeys) return;
    document.body.dataset.ytoShortsKeys = "true";
    document.addEventListener("keydown", (event) => {
      if (currentRoute() !== "shorts") return;
      const video = $("video");
      if (!video || /input|textarea/i.test(document.activeElement?.tagName || "")) return;
      if (event.key === "ArrowLeft") {
        video.currentTime = Math.max(0, video.currentTime - 5);
        event.preventDefault();
      }
      if (event.key === "ArrowRight") {
        video.currentTime = Math.min(video.duration || video.currentTime + 5, video.currentTime + 5);
        event.preventDefault();
      }
    }, true);
  }

  function collectVideoLinks() {
    const seen = new Set();
    const links = [];
    $$("a[href*='/watch?v=']").forEach((anchor) => {
      const href = anchor.getAttribute("href");
      if (!href) return;
      const url = new URL(href, location.origin);
      const id = url.searchParams.get("v");
      if (!id || seen.has(id)) return;
      const card = anchor.closest(SELECTORS.feedCards) || anchor;
      seen.add(id);
      links.push({ id, title: getTitle(card) || anchor.getAttribute("title") || "YouTube video" });
    });
    const current = new URLSearchParams(location.search).get("v");
    if (current && !seen.has(current)) links.unshift({ id: current, title: document.title.replace(" - YouTube", "") });
    return links.slice(0, 80);
  }

  function openTvMode() {
    tvQueue = collectVideoLinks();
    if (!tvQueue.length) return;
    tvIndex = 0;
    let overlay = $(".yto-tv-overlay");
    if (!overlay) {
      overlay = make("div", { class: "yto-tv-overlay", role: "dialog", "aria-label": "TV mode" }, [
        make("iframe", { class: "yto-tv-frame", allow: "autoplay; encrypted-media; picture-in-picture", allowfullscreen: "true" }),
        make("div", { class: "yto-tv-bar" }, [
          make("button", { type: "button", text: "Previous", onclick: () => moveTv(-1) }),
          make("span", { class: "yto-tv-title" }),
          make("button", { type: "button", text: "Next", onclick: () => moveTv(1) }),
          make("button", { type: "button", text: "Close", onclick: closeTvMode })
        ])
      ]);
      document.body.append(overlay);
    }
    updateTvFrame();
  }

  function moveTv(step) {
    if (!tvQueue.length) return;
    tvIndex = (tvIndex + step + tvQueue.length) % tvQueue.length;
    updateTvFrame();
  }

  function updateTvFrame() {
    const item = tvQueue[tvIndex];
    const overlay = $(".yto-tv-overlay");
    if (!item || !overlay) return;
    overlay.querySelector(".yto-tv-frame").src = `https://www.youtube.com/embed/${encodeURIComponent(item.id)}?autoplay=1&rel=0`;
    overlay.querySelector(".yto-tv-title").textContent = `${tvIndex + 1}/${tvQueue.length} ${item.title}`;
  }

  function closeTvMode() {
    const overlay = $(".yto-tv-overlay");
    if (overlay) overlay.remove();
  }

  function render() {
    applyRootState();
    if (!settings.enabled) {
      removeOwnUi();
      return;
    }

    const route = currentRoute();
    if (routeKey !== `${location.pathname}${location.search}`) {
      routeKey = `${location.pathname}${location.search}`;
      $$(".yto-panel:not(#yto-comment-tools)").forEach((node) => node.remove());
      session.query = "";
      session.sort = "default";
    }

    enhanceNavigation();
    if (!["watch", "shorts"].includes(route)) createFeedControls(route);
    enhanceSearch(route);
    enhanceWatch(route);
    enhanceChannel(route);
    enhanceExplore(route);
    enhanceShorts(route);
    applyLocalFilters();
  }

  async function init() {
    settings = { ...DEFAULTS, ...(await storage?.get(DEFAULTS)) };
    settings.mutedTags = parseList(settings.mutedTags);
    settings.focusTags = parseList(settings.focusTags);
    applyRootState();
    render();

    observer = new MutationObserver(() => debounceRender());
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.addEventListener("yt-navigate-finish", () => debounceRender(20));
    window.addEventListener("popstate", () => debounceRender(20));
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeTvMode();
    });

    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area !== "local") return;
      for (const [key, change] of Object.entries(changes)) {
        settings[key] = Array.isArray(DEFAULTS[key]) ? parseList(change.newValue) : change.newValue;
      }
      $$(".yto-panel:not(#yto-comment-tools)").forEach((node) => node.remove());
      applyRootState();
      debounceRender(20);
    });
  }

  init().catch((error) => {
    console.warn("[YouTube Modern Overhaul] failed to initialize", error);
  });
})();
