import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const config = window.SUPABASE_CONFIG;
const accountSession = window.FamilyAccountSession;
const slug = accountSession?.getProfileSlug();
const accessToken = accountSession?.getAccessToken();
const refreshToken = accountSession?.getRefreshToken();
const statusBox = document.getElementById("app-status");
const mediaBucket = "family-social-media";
const familyRootBranches = [
  { slug: "atam-david", full_name: "Atam David" },
  { slug: "enang-tiana-lasib", full_name: "Enang Tiana Lasib" },
  { slug: "lamfana-tiana-tok", full_name: "Lamfana Tiana Tok" },
  { slug: "gusting-tiana", full_name: "Gusting Tiana" },
  { slug: "gumising-tiana", full_name: "Gumising Tiana" },
  { slug: "fening-tiana-lawian", full_name: "Fening Tiana Lawian" },
  { slug: "miguel-tiana", full_name: "Miguel Tiana" },
  { slug: "lita-tiana-tubong", full_name: "Lita Tiana Tubong" }
];
const mediaLimits = {
  image: 5 * 1024 * 1024,
  video: 15 * 1024 * 1024
};
const mediaExtensions = {
  "image/jpeg": ["image", "jpg"],
  "image/png": ["image", "png"],
  "image/webp": ["image", "webp"],
  "video/mp4": ["video", "mp4"],
  "video/webm": ["video", "webm"]
};
const client = config && createClient(config.url, config.publishableKey, {
  auth: { autoRefreshToken: true, persistSession: false, detectSessionInUrl: false },
  realtime: { params: { eventsPerSecond: 20 } }
});

const state = {
  profile: null,
  profiles: [],
  friendships: [],
  branchRootSlug: "",
  branchTreeProfiles: [],
  branchTreeRelations: [],
  pendingRelativeOwner: null,
  profileBySlug: new Map(),
  onlineSlugs: new Set(),
  conversations: [],
  currentConversation: null,
  messagesTimer: 0,
  refreshTimer: 0,
  presenceChannel: null,
  feedTimer: 0,
  incomingTimer: 0,
  notesBySlug: new Map(),
  seenCalls: new Set(),
  pendingCall: null,
  call: null,
  live: null,
  storyBySlug: new Map(),
  mediaRecorder: null,
  recordedChunks: [],
  recentUnreadMessages: [],
  messageSnapshotReady: false,
  reactionSnapshotReady: false,
  seenReactionKeys: new Set()
};

const unreadStorageKey = `family-message-unread:${slug || "member"}`;
const unreadReadStorageKey = `family-message-read:${slug || "member"}`;

function getUnreadState() {
  try {
    return JSON.parse(localStorage.getItem(unreadStorageKey) || "{}");
  } catch {
    return {};
  }
}

function saveUnreadState(unread) {
  localStorage.setItem(unreadStorageKey, JSON.stringify(unread));
}

function getReadState() {
  try {
    return JSON.parse(localStorage.getItem(unreadReadStorageKey) || "{}");
  } catch {
    return {};
  }
}

function saveReadState(read) {
  localStorage.setItem(unreadReadStorageKey, JSON.stringify(read));
}

function updateUnreadBadge() {
  const unread = getUnreadState();
  const total = Object.values(unread).reduce((sum, count) => sum + (Number(count) || 0), 0);
  ["mobile-unread-badge", "desktop-unread-badge", "desktop-sidebar-unread-badge"].forEach((badgeId) => {
    const badge = document.getElementById(badgeId);
    if (!badge) return;
    badge.textContent = total > 99 ? "99+" : String(total);
    badge.classList.toggle("hidden", total <= 0);
  });
}

updateUnreadBadge();

document.body.dataset.familyView = "home";

function showStatus(message, isError = false) {
  statusBox.textContent = message;
  statusBox.classList.remove("hidden", "border-cyan-200", "bg-cyan-50", "text-cyan-950", "border-red-200", "bg-red-50", "text-red-900");
  statusBox.classList.add(...(isError
    ? ["border-red-200", "bg-red-50", "text-red-900"]
    : ["border-cyan-200", "bg-cyan-50", "text-cyan-950"]));
}

function hideStatus() {
  statusBox.classList.add("hidden");
}

function showFamilyActivity({ title, message, notificationBody, openView = "notifications", tag }) {
  const container = document.getElementById("activity-toast-container");
  if (!container) return;

  const toast = makeElement("button", "pointer-events-auto w-full rounded-2xl border border-cyan-200 bg-white p-4 text-left shadow-xl");
  toast.type = "button";
  toast.append(
    makeElement("span", "block text-sm font-bold text-slate-900", title),
    makeElement("span", "mt-1 block break-words text-sm text-slate-700", message)
  );
  toast.addEventListener("click", () => {
    setView(openView);
    toast.remove();
  });
  container.append(toast);
  window.setTimeout(() => toast.remove(), 10000);

  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const appUrl = new URL(`family-home.html?open=${encodeURIComponent(openView)}`, window.location.href);
  const options = {
    body: notificationBody,
    tag,
    icon: new URL("../assets/pwa-icon-192.png", window.location.href).href,
    badge: new URL("../assets/pwa-icon-192.png", window.location.href).href,
    data: { url: appUrl.href }
  };
  navigator.serviceWorker?.ready
    .then((registration) => registration.showNotification("Fanyawan & Davi Fam", options))
    .catch((error) => console.warn("Could not display the phone notification:", error));
}

function phoneNotificationsEnabled() {
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

function showLocalStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.remove("hidden", "text-cyan-800", "text-red-700");
  element.classList.add(isError ? "text-red-700" : "text-cyan-800");
}

function makeElement(tag, classes, text) {
  const element = document.createElement(tag);
  if (classes) element.className = classes;
  if (text !== undefined) element.textContent = text;
  return element;
}

function initials(name) {
  return String(name || "F").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "F";
}

function makeAvatar(profile, size = "h-11 w-11") {
  const avatar = makeElement("span", `${size} relative inline-flex shrink-0 items-center justify-center rounded-full bg-cyan-800 font-bold text-white`);
  if (profile?.photo_url) {
    const image = makeElement("img", `${size} absolute inset-0 rounded-full object-cover`);
    image.src = familyAssetUrl(profile.photo_url);
    image.alt = "";
    image.onerror = () => image.remove();
    avatar.append(image);
  }
  avatar.append(makeElement("span", "truncate px-1 text-xs", initials(profile?.full_name)));
  return avatar;
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatRelativeTime(value) {
  const date = new Date(value);
  const minutes = Math.max(0, Math.round((date.getTime() - Date.now()) / 60000));
  if (!Number.isFinite(minutes)) return "";
  if (Math.abs(minutes) < 1) return "just now";
  const unit = Math.abs(minutes) < 60 ? "minute" : Math.abs(minutes) < 1440 ? "hour" : "day";
  const amount = unit === "minute" ? minutes : unit === "hour" ? Math.round(minutes / 60) : Math.round(minutes / 1440);
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(amount, unit);
}

function formatCallDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function updateCallDuration(call) {
  if (!call.startedAt) return;
  call.durationSeconds = Math.max(0, Math.floor((Date.now() - call.startedAt.getTime()) / 1000));
  const duration = document.getElementById("call-duration");
  duration.textContent = formatCallDuration(call.durationSeconds);
  duration.dateTime = `PT${call.durationSeconds}S`;
}

function startCallDuration(call) {
  call.startedAt = call.startedAt || new Date();
  window.clearInterval(call.durationTimer);
  updateCallDuration(call);
  call.durationTimer = window.setInterval(() => updateCallDuration(call), 1000);
}

function stopCallDuration(call) {
  window.clearInterval(call.durationTimer);
  call.durationTimer = 0;
  updateCallDuration(call);
}

function getProfile(profileSlug) {
  return state.profileBySlug.get(profileSlug) || { slug: profileSlug, full_name: profileSlug.replaceAll("-", " ") };
}

function familyAssetUrl(assetUrl) {
  if (!assetUrl) return "";
  if (/^https?:\/\//i.test(assetUrl)) return assetUrl;
  const cleanPath = String(assetUrl).replace(/^(?:\.{1,2}\/)+/, "").replace(/^\/+/, "");
  const repoPath = cleanPath.startsWith("auth/")
    ? cleanPath.slice("auth/".length)
    : cleanPath;
  const currentPath = window.location.pathname.replaceAll("\\", "/");
  const authIndex = currentPath.lastIndexOf("/auth/");
  const basePath = authIndex >= 0 ? currentPath.slice(0, authIndex + 1) : "/";
  const baseUrl = window.location.protocol === "file:"
    ? `file://${basePath}`
    : `${window.location.origin}${basePath}`;
  return new URL(repoPath, baseUrl).href;
}

function getError(error, fallback) {
  return error?.message || fallback;
}

function setBusy(button, busy, label) {
  if (!button.dataset.originalLabel) button.dataset.originalLabel = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? label : button.dataset.originalLabel;
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog.open) dialog.showModal();
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog.open) dialog.close();
}

function setView(view) {
  document.body.dataset.familyView = view;
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.panel !== view);
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.setAttribute("aria-current", active ? "page" : "false");
    button.classList.toggle("bg-cyan-50", active);
    button.classList.toggle("text-cyan-900", active);
    button.classList.toggle("font-bold", active);
  });
  if (view === "messages" || view === "groups") loadConversations().catch((error) => showStatus(getError(error, "Could not load conversations."), true));
  if (view === "friends" && state.profile) loadFriendships().catch((error) => showStatus(getError(error, "Could not load friends."), true));
  if (view === "notifications") loadNotifications().catch((error) => showStatus(getError(error, "Could not load notifications."), true));
  if (view === "live") loadLiveSessions().catch((error) => showLiveStatus(getError(error, "Could not load live sessions."), true));
}

async function loadNotifications() {
  const list = document.getElementById("notifications-list");
  const empty = document.getElementById("notifications-empty");
  list.replaceChildren();
  const { data: ownPosts, error: postsError } = await client
    .from("family_posts")
    .select("id,body,created_at")
    .eq("profile_slug", slug);
  if (postsError) throw postsError;
  const postIds = (ownPosts || []).map((post) => post.id);
  if (!postIds.length) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");
  const [{ data: reactions, error: reactionsError }, { data: comments, error: commentsError }] = await Promise.all([
    client.from("family_post_reactions").select("post_id,profile_slug,reaction_type,created_at").in("post_id", postIds).neq("profile_slug", slug).order("created_at", { ascending: false }).limit(100),
    client.from("family_post_comments").select("id,post_id,profile_slug,body,created_at").in("post_id", postIds).neq("profile_slug", slug).order("created_at", { ascending: false }).limit(100)
  ]);
  if (reactionsError) throw reactionsError;
  if (commentsError) throw commentsError;
  const events = [
    ...(reactions || []).map((item) => ({ ...item, kind: "reaction", at: item.created_at })),
    ...(comments || []).map((item) => ({ ...item, kind: "comment", at: item.created_at }))
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  if (!events.length) {
    empty.classList.remove("hidden");
    return;
  }
  const reactionEmoji = { like:"👍", love:"❤️", care:"🤗", haha:"😂", wow:"😮", sad:"😢", angry:"😡" };
  events.forEach((event) => {
    const profile = getProfile(event.profile_slug);
    const item = makeElement("button", "flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-slate-100");
    item.type = "button";
    item.append(makeAvatar(profile, "h-11 w-11"));
    const copy = makeElement("span", "min-w-0 flex-1");
    copy.append(
      makeElement("span", "block text-sm", event.kind === "reaction"
        ? `${profile.full_name} reacted ${reactionEmoji[event.reaction_type] || "👍"} to your post`
        : `${profile.full_name} commented: ${event.body}`),
      makeElement("span", "block text-xs text-slate-500", formatTime(event.at))
    );
    item.append(copy);
    item.addEventListener("click", () => setView("home"));
    list.append(item);
  });
}

document.getElementById("enable-notifications").addEventListener("click", async () => {
  const status = document.getElementById("notifications-permission-status");
  if (typeof Notification === "undefined") {
    status.textContent = "This browser does not support phone notifications.";
    return;
  }
  try {
    const permission = Notification.permission === "default"
      ? await Notification.requestPermission()
      : Notification.permission;
    status.textContent = permission === "granted"
      ? "Phone notifications are enabled. Alerts arrive while the family app is open; message text stays inside the app."
      : "Notifications are blocked. Allow them in your browser or phone settings, then try again.";
  } catch (error) {
    status.textContent = getError(error, "Could not enable phone notifications.");
  }
});

function showLiveStatus(message, isError = false) {
  showLocalStatus(document.getElementById("live-status"), message, isError);
}

function encodedStoragePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function signMedia(path) {
  if (!path) return "";
  const { data, error } = await client.storage.from(mediaBucket).createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

async function removeMedia(path) {
  if (!path) return;
  const { error } = await client.storage.from(mediaBucket).remove([path]);
  if (error) throw error;
}

function validateMedia(file) {
  if (!file) return null;
  const info = mediaExtensions[file.type];
  if (!info) throw new Error("Choose a JPG, PNG, WebP, MP4, or WebM file.");
  const [kind] = info;
  if (file.size > mediaLimits[kind]) {
    throw new Error(kind === "image" ? "Photos must be 5 MB or smaller." : "Videos must be 15 MB or smaller.");
  }
  return { kind, extension: info[1] };
}

function updateTopProfile() {
  const profile = state.profile;
  const photo = document.getElementById("header-photo");
  const sidebarPhoto = document.getElementById("sidebar-photo");
  const name = profile.full_name || "Family member";
  document.getElementById("header-name").textContent = name;
  document.getElementById("menu-profile-name").textContent = name;
  document.getElementById("sidebar-name").textContent = name;
  document.getElementById("header-initial").textContent = initials(name);
  document.getElementById("sidebar-initial").textContent = initials(name);
  document.getElementById("composer-initial").textContent = initials(name);
  document.getElementById("public-profile-link").href = `profile.html?slug=${encodeURIComponent(slug)}`;
  [photo, sidebarPhoto, document.getElementById("composer-photo")].forEach((image) => {
    const fallback = image === photo
      ? document.getElementById("header-initial")
      : image === sidebarPhoto
        ? document.getElementById("sidebar-initial")
        : document.getElementById("composer-initial");
    if (profile.photo_url) {
      image.src = familyAssetUrl(profile.photo_url);
      image.alt = `${name}'s profile picture`;
      image.classList.remove("hidden");
      fallback.classList.add("hidden");
      image.onerror = () => {
        image.classList.add("hidden");
        fallback.classList.remove("hidden");
      };
    } else {
      image.removeAttribute("src");
      image.classList.add("hidden");
      fallback.classList.remove("hidden");
    }
  });
}

function renderPresence() {
  const memberList = document.getElementById("family-member-list");
  const mobileMemberList = document.getElementById("mobile-family-member-list");
  memberList.replaceChildren();
  mobileMemberList.replaceChildren();
  const onlineCount = [...state.onlineSlugs].filter((memberSlug) => memberSlug !== slug).length;
  document.getElementById("online-count").textContent = onlineCount ? `${onlineCount} online` : "No one else online";
  document.getElementById("mobile-online-count").textContent = onlineCount ? `${onlineCount} online` : "";

  const search = document.getElementById("family-search").value.trim().toLowerCase();
  const filtered = state.profiles.filter((profile) =>
    profile.slug !== slug
    && `${profile.full_name} ${profile.nickname || ""}`.toLowerCase().includes(search));

  if (!filtered.length) {
    memberList.append(makeElement("p", "px-2 py-3 text-sm text-slate-500", search ? "No family members match." : "No other active family profiles."));
    mobileMemberList.append(makeElement("p", "px-2 py-3 text-xs text-slate-500", search ? "No matches." : "No other members yet."));
    return;
  }

  filtered.forEach((profile) => {
    const online = state.onlineSlugs.has(profile.slug);
    const row = makeElement("div", "flex min-w-0 items-center gap-2 rounded-xl p-2 hover:bg-slate-50");
    row.tabIndex = 0;
    row.setAttribute("role", "link");
    row.setAttribute("aria-label", `Open ${profile.full_name}'s family homepage`);
    row.addEventListener("click", (event) => {
      if (event.target.closest("button")?.classList.contains("family-member-message")) return;
      window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`;
    });
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`;
      }
    });
    const profileAvatar = makeElement("button", "shrink-0 rounded-full");
    profileAvatar.type = "button";
    profileAvatar.append(makeAvatar(profile, "h-9 w-9"));
    profileAvatar.setAttribute("aria-label", `Open ${profile.full_name}'s family homepage`);
    profileAvatar.addEventListener("click", () => { window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`; });
    row.append(profileAvatar);
    const info = makeElement("div", "min-w-0 flex-1");
    const nameLink = makeElement("button", "block max-w-full truncate text-left text-sm font-semibold", profile.full_name);
    nameLink.type = "button";
    nameLink.addEventListener("click", () => { window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`; });
    info.append(nameLink, makeElement("p", `text-xs ${online ? "text-emerald-700" : "text-slate-500"}`, online ? "● Online now" : "Offline"));
    const message = makeElement("button", "min-h-9 rounded-full px-3 text-xs font-bold text-cyan-900 hover:bg-cyan-50", "Message");
    message.classList.add("family-member-message");
    message.type = "button";
    message.addEventListener("click", () => openDirectConversation(profile.slug).catch((error) => showStatus(getError(error, "Could not start a conversation."), true)));
    row.append(info, message);
    memberList.append(row);

    const mobileButton = makeElement("button", "flex w-20 shrink-0 flex-col items-center gap-1 rounded-xl p-2 text-center hover:bg-slate-50");
    mobileButton.type = "button";
    const mobileAvatar = makeAvatar(profile, "h-11 w-11");
    const presenceDot = makeElement("span", `presence-dot absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white ${online ? "bg-emerald-500" : "bg-slate-300"}`);
    mobileAvatar.classList.add("relative");
    mobileAvatar.append(presenceDot);
    mobileButton.append(mobileAvatar, makeElement("span", "w-full truncate text-[11px] font-semibold", profile.full_name));
    mobileButton.addEventListener("click", () => { window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`; });
    mobileMemberList.append(mobileButton);
  });
}

function renderMessengerActiveStrip() {
  const strip = document.getElementById("messenger-active-strip");
  if (!strip) return;
  strip.querySelectorAll("[data-messenger-profile]").forEach((element) => element.remove());
  const createButton = document.getElementById("create-note-button");
  const ownStory = state.storyBySlug.get(slug);
  const createStoryAvatar = document.getElementById("create-story-avatar");
  createStoryAvatar?.querySelectorAll("[data-story-preview]").forEach((element) => element.remove());
  if (ownStory?.media_path) {
    signMedia(ownStory.media_path).then((url) => {
      if (ownStory.media_type === "audio") {
        createStoryAvatar.append(makeElement("span", "relative z-10", "♪"));
        return;
      }
      const preview = ownStory.media_type === "video"
        ? makeElement("video", "absolute inset-0 h-full w-full rounded-full object-cover")
        : makeElement("img", "absolute inset-0 h-full w-full rounded-full object-cover");
      preview.dataset.storyPreview = "true";
      preview.src = url;
      if (ownStory.media_type === "video") {
        preview.muted = true;
        preview.playsInline = true;
        preview.play().catch(() => {});
      }
      createStoryAvatar.append(preview);
    }).catch(() => {});
  }
  const ownNote = state.notesBySlug.get(slug);
  createButton.querySelectorAll("[data-own-note]").forEach((element) => element.remove());
  const createNoteButton = document.getElementById("create-family-note-button");
  createNoteButton?.querySelectorAll("[data-own-note]").forEach((element) => element.remove());
  if (ownNote) {
    const ownNoteBubble = makeElement("span", "pointer-events-auto absolute -top-8 left-1/2 z-20 max-w-20 -translate-x-1/2 rounded-xl bg-white px-2 py-1 text-[10px] font-semibold leading-3 text-slate-700 shadow");
    ownNoteBubble.dataset.ownNote = "true";
    ownNoteBubble.textContent = ownNote.body;
    ownNoteBubble.addEventListener("click", (event) => {
      event.stopPropagation();
      updateNoteProfilePreview();
      openDialog("note-dialog");
    });
    if (createNoteButton) {
      createNoteButton.classList.add("relative", "pt-7");
      createNoteButton.append(ownNoteBubble);
    }
  } else {
    createNoteButton?.classList.remove("pt-7");
  }
  state.profiles.filter((profile) => profile.slug !== slug).forEach((profile) => {
    const story = state.storyBySlug.get(profile.slug);
    const note = state.notesBySlug.get(profile.slug);
    const item = makeElement("button", "flex w-16 shrink-0 flex-col items-center gap-1", "");
    item.type = "button";
    item.dataset.messengerProfile = "true";
    if (note) {
      const noteBubble = makeElement("span", "pointer-events-auto absolute -top-8 left-1/2 z-20 max-w-20 -translate-x-1/2 rounded-xl bg-white px-2 py-1 text-[10px] font-semibold leading-3 text-slate-700 shadow");
      noteBubble.textContent = note.body;
      noteBubble.title = note.body;
      noteBubble.addEventListener("click", async (event) => {
        event.stopPropagation();
        await openDirectConversation(profile.slug);
        window.setTimeout(() => {
          const field = document.getElementById("message-body");
          field.value = `Replying to ${profile.full_name}: ${note.body}\n`;
          field.focus();
          syncMessengerComposer();
        }, 100);
      });
      item.classList.add("relative", "pt-7");
      item.append(noteBubble);
    }
    const avatarWrap = makeElement("span", "relative");
    const avatar = makeAvatar(profile, "h-16 w-16");
    avatar.classList.add(story ? "ring-2" : "ring-1", "ring-blue-500", "ring-offset-2");
    if (story?.media_path) {
      signMedia(story.media_path).then((url) => {
        if (story.media_type === "audio") {
          avatar.setAttribute("title", "Audio story");
          avatar.append(makeElement("span", "absolute inset-0 flex items-center justify-center rounded-full bg-black/25 text-xl text-white", "♪"));
          return;
        }
        if (story.media_type === "video") {
          const preview = makeElement("video", "absolute inset-0 h-full w-full rounded-full object-cover");
          preview.src = url;
          preview.muted = true;
          preview.playsInline = true;
          preview.play().catch(() => {});
          avatar.append(preview);
          return;
        }
        const preview = makeElement("img", "absolute inset-0 h-full w-full rounded-full object-cover");
        preview.src = url;
        preview.alt = "";
        avatar.append(preview);
      }).catch(() => {});
    }
    avatarWrap.append(avatar);
    if (state.onlineSlugs.has(profile.slug)) {
      avatarWrap.append(makeElement("span", "presence-dot absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500"));
    }
    item.append(avatarWrap);
    item.append(makeElement("span", "w-full truncate text-xs font-semibold", profile.full_name.split(/\s+/)[0]));
    item.addEventListener("click", () => openDirectConversation(profile.slug).catch((error) => showStatus(getError(error, "Could not open conversation."), true)));
    strip.append(item);
  });
}

async function loadProfiles() {
  const { data, error } = await client.rpc("family_social_branch_profiles");
  if (error) throw error;
  state.profiles = data || [];
  state.profileBySlug = new Map(state.profiles.map((profile) => [profile.slug, profile]));
  if (!state.profileBySlug.has(slug)) state.profileBySlug.set(slug, state.profile);
  renderMessengerActiveStrip();
  renderPresence();
}

function getFriendship(profileSlug) {
  return state.friendships.find((friendship) =>
    (friendship.profile_a_slug === slug && friendship.profile_b_slug === profileSlug)
    || (friendship.profile_b_slug === slug && friendship.profile_a_slug === profileSlug)
  );
}

function otherFriendSlug(friendship) {
  return friendship.profile_a_slug === slug ? friendship.profile_b_slug : friendship.profile_a_slug;
}

function makeFriendActionButton(text, handler, className = "min-h-10 rounded-full border border-cyan-700/30 px-3 text-xs font-bold text-cyan-900 hover:bg-cyan-50") {
  const button = makeElement("button", className, text);
  button.type = "button";
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await handler();
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

async function updateFriendship(profileSlug, action) {
  const pair = [slug, profileSlug].sort();
  const match = getFriendship(profileSlug);
  let response;
  if (action === "request") {
    response = await client.from("family_friendships").insert({
      profile_a_slug: pair[0],
      profile_b_slug: pair[1],
      requested_by_slug: slug,
      status: "pending"
    });
  } else if (action === "accept") {
    response = await client.from("family_friendships")
      .update({ status: "accepted" })
      .eq("profile_a_slug", pair[0])
      .eq("profile_b_slug", pair[1])
      .eq("status", "pending")
      .select();
    if (!response.error && !response.data?.length) throw new Error("That friend request is no longer available.");
  } else {
    if (!match) return;
    if (action === "remove" && !window.confirm(`Remove ${getProfile(profileSlug).full_name} from your friends?`)) return;
    response = await client.from("family_friendships")
      .delete()
      .eq("profile_a_slug", pair[0])
      .eq("profile_b_slug", pair[1])
      .select();
    if (!response.error && !response.data?.length) throw new Error("That friend request or friendship is no longer available.");
  }
  if (response.error) throw response.error;
  await loadFriendships();
  showStatus(action === "request"
    ? "Friend request sent."
    : action === "accept"
      ? "Friend request accepted. You can now see each other's posts."
      : action === "remove" ? "Friend removed." : "Friend request removed.");
}

function renderFriendActions(profile, compact = false) {
  const actions = makeElement("div", "flex flex-wrap items-center gap-2");
  const friendship = getFriendship(profile.slug);
  if (!friendship) {
    actions.append(makeFriendActionButton("Add friend", () =>
      updateFriendship(profile.slug, "request").catch((error) =>
        showStatus(getError(error, "Could not send friend request."), true)
      )));
    return actions;
  }

  if (friendship.status === "accepted") {
    actions.append(makeElement("span", "rounded-full bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800", "Friends"));
    return actions;
  }

  if (friendship.requested_by_slug === slug) {
    actions.append(makeElement("span", "rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600", "Request sent"));
    actions.append(makeFriendActionButton("Cancel", () =>
      updateFriendship(profile.slug, "cancel").catch((error) =>
        showStatus(getError(error, "Could not cancel friend request."), true)
      ), "min-h-10 rounded-full px-3 text-xs font-bold text-slate-500 hover:bg-slate-100"));
    return actions;
  }

  actions.append(makeFriendActionButton("Accept", () =>
    updateFriendship(profile.slug, "accept").catch((error) =>
      showStatus(getError(error, "Could not accept friend request."), true)
    ), "min-h-10 rounded-full bg-cyan-800 px-3 text-xs font-bold text-white hover:bg-cyan-900"));
  actions.append(makeFriendActionButton(compact ? "Decline" : "Delete request", () =>
    updateFriendship(profile.slug, "decline").catch((error) =>
      showStatus(getError(error, "Could not remove friend request."), true)
    ), "min-h-10 rounded-full px-3 text-xs font-bold text-slate-500 hover:bg-slate-100"));
  return actions;
}

function renderFriendDirectoryRow(profile, friendship, context) {
  const row = makeElement("article", "flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3");
  row.append(makeAvatar(profile, "h-11 w-11"));
  const copy = makeElement("div", "min-w-0 flex-1");
  copy.append(makeElement("p", "truncate text-sm font-bold", profile.full_name));
  if (friendship?.status === "pending") {
    copy.append(makeElement("p", "text-xs text-slate-500", friendship.requested_by_slug === slug ? "Friend request sent" : "Wants to be your friend"));
  } else if (friendship?.status === "accepted") {
    copy.append(makeElement("p", "text-xs text-emerald-700", "Friend"));
  } else {
    copy.append(makeElement("p", "text-xs text-slate-500", state.onlineSlugs.has(profile.slug) ? "Active now" : "Family member"));
  }
  row.append(copy);
  if (context === "friend") {
    row.append(makeFriendActionButton("Message", () =>
      openDirectConversation(profile.slug).catch((error) =>
        showStatus(getError(error, "Could not open private chat."), true)
      ), "min-h-10 rounded-full bg-cyan-800 px-3 text-xs font-bold text-white hover:bg-cyan-900"));
    row.append(makeFriendActionButton("Remove", () =>
      updateFriendship(profile.slug, "remove").catch((error) =>
        showStatus(getError(error, "Could not remove friend."), true)
      ), "min-h-10 rounded-full px-3 text-xs font-bold text-red-700 hover:bg-red-50"));
  } else if (context === "request") {
    row.append(renderFriendActions(profile, true));
  } else {
    row.append(makeFriendActionButton("Message", () =>
      openDirectConversation(profile.slug).catch((error) =>
        showStatus(getError(error, "Could not open private chat."), true)
      ), "min-h-10 rounded-full border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"));
    row.append(renderFriendActions(profile));
  }
  return row;
}

function renderFriends() {
  const requestList = document.getElementById("friend-requests-list");
  const requestEmpty = document.getElementById("friend-requests-empty");
  const friendsList = document.getElementById("friends-list");
  const friendsEmpty = document.getElementById("friends-empty");
  const directoryList = document.getElementById("friend-directory-list");
  const directoryEmpty = document.getElementById("friend-directory-empty");
  if (!requestList || !friendsList || !directoryList) return;

  requestList.replaceChildren();
  friendsList.replaceChildren();
  directoryList.replaceChildren();
  const incoming = state.friendships.filter((friendship) =>
    friendship.status === "pending" && friendship.requested_by_slug !== slug
  );
  const accepted = state.friendships.filter((friendship) => friendship.status === "accepted");
  incoming.forEach((friendship) => {
    const profile = getProfile(otherFriendSlug(friendship));
    requestList.append(renderFriendDirectoryRow(profile, friendship, "request"));
  });
  accepted.forEach((friendship) => {
    const profile = getProfile(otherFriendSlug(friendship));
    friendsList.append(renderFriendDirectoryRow(profile, friendship, "friend"));
  });
  requestEmpty.classList.toggle("hidden", incoming.length > 0);
  friendsEmpty.classList.toggle("hidden", accepted.length > 0);

  const search = (document.getElementById("friend-search")?.value || "").trim().toLowerCase();
  const candidates = state.profiles
    .filter((profile) => profile.slug !== slug)
    .filter((profile) => `${profile.full_name} ${profile.nickname || ""}`.toLowerCase().includes(search));
  candidates.forEach((profile) => directoryList.append(
    renderFriendDirectoryRow(profile, getFriendship(profile.slug), "directory")
  ));
  directoryEmpty.classList.toggle("hidden", candidates.length > 0);
}

async function loadFriendships() {
  const { data, error } = await client
    .from("family_friendships")
    .select("profile_a_slug,profile_b_slug,requested_by_slug,status,created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  state.friendships = data || [];
  renderFriends();
}

function renderFamilyBranchTree() {
  const list = document.getElementById("family-tree-list");
  const title = document.getElementById("family-branch-title");
  const profiles = state.branchTreeProfiles;
  const profilesBySlug = new Map(profiles.map((profile) => [profile.slug, profile]));
  title.textContent = "All eight family branches";
  list.replaceChildren();

  familyRootBranches.forEach((root) => {
    const branchProfiles = profiles.filter((profile) => profile.family_root_slug === root.slug);
    const branchRelations = state.branchTreeRelations.filter((relation) =>
      profilesBySlug.get(relation.profile_slug)?.family_root_slug === root.slug
    );
    const generationBySlug = new Map([[root.slug, 0]]);

    for (let pass = 0; pass < branchProfiles.length; pass += 1) {
      let changed = false;
      branchRelations.forEach((relation) => {
        if (!relation.related_slug || relation.relation_type === "sibling") return;
        if (relation.relation_type === "child" && generationBySlug.has(relation.profile_slug)) {
          const generation = generationBySlug.get(relation.profile_slug) + 1;
          if (!generationBySlug.has(relation.related_slug) || generationBySlug.get(relation.related_slug) > generation) {
            generationBySlug.set(relation.related_slug, generation);
            changed = true;
          }
        } else if (relation.relation_type === "parent" && generationBySlug.has(relation.related_slug)) {
          const generation = generationBySlug.get(relation.related_slug) + 1;
          if (!generationBySlug.has(relation.profile_slug) || generationBySlug.get(relation.profile_slug) > generation) {
            generationBySlug.set(relation.profile_slug, generation);
            changed = true;
          }
        } else if (relation.relation_type === "spouse") {
          const spouseOwner = generationBySlug.has(relation.profile_slug)
            ? relation.profile_slug
            : generationBySlug.has(relation.related_slug) ? relation.related_slug : "";
          const spouseSlug = spouseOwner === relation.profile_slug ? relation.related_slug : relation.profile_slug;
          if (spouseOwner && !generationBySlug.has(spouseSlug)) {
            generationBySlug.set(spouseSlug, generationBySlug.get(spouseOwner));
            changed = true;
          } else if (spouseOwner && generationBySlug.get(spouseSlug) > generationBySlug.get(spouseOwner)) {
            generationBySlug.set(spouseSlug, generationBySlug.get(spouseOwner));
            changed = true;
          }
        }
      });
      if (!changed) break;
    }

    const section = makeElement("section", "rounded-xl border border-slate-200 bg-white p-3");
    const branchTitle = makeElement("h2", "font-bold text-slate-900", `${root.full_name} Family`);
    const branchGrid = makeElement("div", "mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4");
    section.append(branchTitle);

    const orderedProfiles = [...branchProfiles].sort((first, second) => {
      const firstGeneration = generationBySlug.get(first.slug) ?? Number.MAX_SAFE_INTEGER;
      const secondGeneration = generationBySlug.get(second.slug) ?? Number.MAX_SAFE_INTEGER;
      return firstGeneration - secondGeneration || first.full_name.localeCompare(second.full_name);
    });

    orderedProfiles.forEach((profile) => {
      const card = makeElement("article", "overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-3 text-center shadow-sm");
      const profileLink = makeElement("a", "group block");
      profileLink.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`;
      const imageWrap = makeElement("span", "relative mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-cyan-800 text-xl font-bold text-white");
      imageWrap.append(makeElement("span", "px-1", initials(profile.full_name)));
      if (profile.photo_url) {
        const image = makeElement("img", "absolute inset-0 h-full w-full object-cover");
        image.src = familyAssetUrl(profile.photo_url);
        image.alt = "";
        image.onerror = () => image.remove();
        imageWrap.append(image);
      }
      profileLink.append(imageWrap);
      profileLink.append(makeElement("span", "mt-2 block truncate text-sm font-bold text-slate-900 group-hover:text-cyan-800", profile.full_name));
      const generation = generationBySlug.get(profile.slug);
      const generationName = profile.slug === root.slug
        ? "Family head"
        : generation === undefined
          ? "Family member"
          : generation === 1
            ? "Child or spouse"
            : generation === 2
              ? "Grandchild"
              : `Generation ${generation}`;
      profileLink.append(makeElement("span", "block truncate pt-1 text-xs text-slate-500", profile.relationship || generationName));
      card.append(profileLink);

      const isCurrentMember = profile.slug === slug;
      const isDirectChild = branchRelations.some((relation) =>
        relation.profile_slug === slug
        && relation.related_slug === profile.slug
        && relation.relation_type === "child"
      );
      if (root.slug === state.branchRootSlug && (isCurrentMember || isDirectChild)) {
        const addRelative = makeElement("button", "mt-3 min-h-10 w-full rounded-lg border border-cyan-700/30 px-2 py-2 text-xs font-bold text-cyan-900 hover:bg-cyan-50", isCurrentMember ? "Add spouse or child" : "Add grandchild");
        addRelative.type = "button";
        addRelative.addEventListener("click", () => openBranchRelativeDialog(profile));
        card.append(addRelative);
      }

      const accountRelation = branchRelations.find((relation) =>
        relation.related_slug === profile.slug
        && (relation.relation_type === "child" || relation.relation_type === "spouse")
      );
      if (root.slug === state.branchRootSlug && !profile.has_login && accountRelation) {
        const createAccount = makeElement("button", "mt-2 min-h-10 w-full rounded-lg bg-cyan-800 px-2 py-2 text-xs font-bold text-white hover:bg-cyan-900", "Create login account");
        createAccount.type = "button";
        createAccount.addEventListener("click", () => createBranchFamilyAccount(profile, accountRelation, createAccount));
        card.append(createAccount);
      }
      branchGrid.append(card);
    });

    if (!branchProfiles.length) {
      branchGrid.append(makeElement("p", "col-span-full text-sm text-slate-500", "No active family profiles are available yet."));
    }
    section.append(branchGrid);
    list.append(section);
  });
}

function openBranchRelativeDialog(profile) {
  const isCurrentMember = profile.slug === slug;
  document.getElementById("branch-relative-title").textContent = isCurrentMember
    ? `Add to ${profile.full_name}'s family`
    : `Add a child under ${profile.full_name}`;
  document.getElementById("branch-relative-help").textContent = isCurrentMember
    ? "Add a spouse or child to your own family branch."
    : "Add a grandchild under your child. Other branches cannot be selected.";
  const spouseOption = document.querySelector("#branch-relative-type option[value='spouse']");
  spouseOption.disabled = !isCurrentMember;
  document.getElementById("branch-relative-type").value = isCurrentMember ? "child" : "child";
  document.getElementById("branch-relative-name").value = "";
  document.getElementById("branch-relative-status").classList.add("hidden");
  document.getElementById("branch-relative-submit").disabled = false;
  document.getElementById("branch-relative-submit").textContent = "Add to my family";
  state.pendingRelativeOwner = profile;
  openDialog("branch-relative-dialog");
  document.getElementById("branch-relative-name").focus();
}

async function createBranchFamilyAccount(profile, relation, button) {
  setBusy(button, true, "Creating login…");
  try {
    const { data, error } = await client.functions.invoke("family-account-invites", {
      body: {
        action: "create",
        relation_id: String(relation.id),
        relation_profile_slug: relation.profile_slug
      }
    });
    if (error) {
      let message = error.message || "Could not create the family login.";
      if (error.context instanceof Response) {
        const result = await error.context.clone().json().catch(() => null);
        if (result?.error) message = result.error;
      }
      throw new Error(message);
    }
    if (!data?.temporary_password || !data?.profile_slug) {
      throw new Error("The family account service returned an incomplete login setup.");
    }

    document.getElementById("branch-account-username").textContent = data.login_username || state.profile.full_name;
    document.getElementById("branch-account-name").textContent = data.profile_name || profile.full_name;
    document.getElementById("branch-account-password").textContent = data.temporary_password;
    document.getElementById("branch-account-copy-status").classList.add("hidden");
    openDialog("branch-account-created-dialog");
    await Promise.all([loadProfiles(), loadFamilyBranchTree()]);
    showStatus(`Created a login for ${data.profile_name}. Share the temporary password privately.`);
  } catch (error) {
    showStatus(getError(error, `Could not create a login for ${profile.full_name}.`), true);
  } finally {
    setBusy(button, false, "Creating login…");
  }
}

async function loadFamilyBranchTree() {
  if (!document.getElementById("family-tree-list")) return;
  const [
    { data: profiles, error: profilesError },
    { data: relations, error: relationsError }
  ] = await Promise.all([
    client.rpc("family_social_branch_tree"),
    client.rpc("family_social_branch_relationships")
  ]);
  if (profilesError) throw profilesError;
  if (relationsError) throw relationsError;
  state.branchTreeProfiles = profiles || [];
  state.branchTreeRelations = relations || [];
  renderFamilyBranchTree();
}

function showProfileGate(message) {
  accountSession?.clear();
  window.location.replace(`login.html?reason=${encodeURIComponent(message)}`);
}

async function initializeSession() {
  if (!config || !client || !slug || !accessToken || !refreshToken) {
    window.location.replace("login.html");
    return false;
  }
  const { data, error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (error) {
    const status = Number(error.status || 0);
    if (error.name === "AuthRetryableFetchError" || status === 0 || status >= 500) throw error;
    showProfileGate("session-expired");
    return false;
  }
  if (!data.session) {
    showProfileGate("session-expired");
    return false;
  }
  accountSession.updateTokens(data.session.access_token, data.session.refresh_token);
  client.auth.onAuthStateChange((_event, session) => {
    if (session) {
      accountSession.updateTokens(session.access_token, session.refresh_token);
      client.realtime.setAuth(session.access_token);
    }
  });

  const { data: profile, error: profileError } = await client
    .from("family_profiles")
    .select("slug,full_name,nickname,photo_url,role,account_status")
    .eq("slug", slug)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) {
    showStatus("No profile is linked to this login. Contact the Super Admin.", true);
    return false;
  }
  if (profile.role === "super_admin") {
    window.location.replace("super-admin.html");
    return false;
  }
  if (profile.account_status !== "active") {
    showProfileGate("account-disabled");
    return false;
  }
  const { data: invite, error: inviteError } = await client
    .from("family_account_invites")
    .select("status,must_change_password")
    .eq("profile_slug", slug)
    .maybeSingle();
  if (inviteError) throw inviteError;
  if (invite && (invite.status !== "approved" || invite.must_change_password)) {
    window.location.replace("member-account-setup.html");
    return false;
  }
  const { data: branchRootSlug, error: branchError } = await client.rpc("family_social_current_root_slug");
  if (branchError) throw branchError;
  if (!branchRootSlug) {
    showStatus("This family account is not assigned to a family branch yet. Contact the Super Admin.", true);
    return false;
  }
  state.branchRootSlug = branchRootSlug;
  state.profile = profile;
  updateTopProfile();
  return true;
}

function subscribePresence() {
  const channel = client.channel("family-presence", {
    config: { private: true, presence: { key: slug } }
  });
  channel.on("presence", { event: "sync" }, () => {
    const next = new Set(Object.keys(channel.presenceState()));
    state.onlineSlugs = next;
    renderPresence();
    renderFriends();
  });
  channel.subscribe(async (subscriptionStatus) => {
    if (subscriptionStatus === "SUBSCRIBED") {
      const { error } = await channel.track({
        slug,
        full_name: state.profile.full_name,
        photo_url: state.profile.photo_url,
        online_at: new Date().toISOString()
      });
      if (error) showStatus(getError(error, "Could not share your online status."), true);
    } else if (subscriptionStatus === "CHANNEL_ERROR" || subscriptionStatus === "TIMED_OUT") {
      showStatus("Family presence is temporarily unavailable. Refresh the page to reconnect.", true);
    }
  });
  state.presenceChannel = channel;
}

async function loadFeed() {
  const { data: posts, error } = await client
    .from("family_posts")
    .select("id,profile_slug,body,media_path,media_type,created_at,updated_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  const ids = (posts || []).map((post) => post.id);
  let reactions = [];
  if (ids.length) {
    const { data, error: reactionsError } = await client
      .from("family_post_reactions")
      .select("post_id,profile_slug,reaction_type,created_at")
      .in("post_id", ids);
    if (reactionsError) throw reactionsError;
    reactions = data || [];
  }
  const postsById = new Map((posts || []).map((post) => [post.id, post]));
  const nextReactionKeys = new Set();
  reactions.forEach((reaction) => {
    const key = `${reaction.post_id}:${reaction.profile_slug}:${reaction.reaction_type}:${reaction.created_at}`;
    nextReactionKeys.add(key);
    if (
      state.reactionSnapshotReady
      && !state.seenReactionKeys.has(key)
      && reaction.profile_slug !== slug
      && postsById.get(reaction.post_id)?.profile_slug === slug
    ) {
      const person = getProfile(reaction.profile_slug).full_name;
      showFamilyActivity({
        title: "New reaction",
        message: `${person} reacted to your family post.`,
        notificationBody: "Someone reacted to your family post.",
        tag: `family-reaction-${key}`,
        openView: "notifications"
      });
    }
  });
  state.seenReactionKeys = nextReactionKeys;
  state.reactionSnapshotReady = true;
  let comments = [];
  if (ids.length) {
    const { data, error: commentsError } = await client
      .from("family_post_comments")
      .select("id,post_id,profile_slug,body,created_at")
      .in("post_id", ids)
      .order("created_at", { ascending: true });
    if (commentsError) throw commentsError;
    comments = data || [];
  }
  const reactionsByPost = new Map();
  reactions.forEach((reaction) => {
    if (!reactionsByPost.has(reaction.post_id)) reactionsByPost.set(reaction.post_id, []);
    reactionsByPost.get(reaction.post_id).push(reaction);
  });
  const commentsByPost = new Map();
  comments.forEach((comment) => {
    if (!commentsByPost.has(comment.post_id)) commentsByPost.set(comment.post_id, []);
    commentsByPost.get(comment.post_id).push(comment);
  });
  renderFeed(posts || [], reactionsByPost, commentsByPost);
}

async function makePostMedia(path, mediaType) {
  const url = await signMedia(path);
  if (mediaType === "video") {
    const video = makeElement("video", "mt-3 max-h-[32rem] w-full rounded-xl bg-slate-950");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = url;
    return video;
  }
  const image = makeElement("img", "mt-3 max-h-[34rem] w-full rounded-xl bg-slate-100 object-contain");
  image.src = url;
  image.alt = "Family post attachment";
  image.loading = "lazy";
  return image;
}

function renderComposer(ownPost) {
  const disabled = Boolean(ownPost);
  const textarea = document.getElementById("post-body");
  const file = document.getElementById("post-media");
  const submit = document.getElementById("post-submit");
  textarea.disabled = disabled;
  file.disabled = disabled;
  submit.disabled = disabled;
  submit.classList.toggle("opacity-50", disabled);
  submit.textContent = disabled ? "Post already shared" : "Share";
  document.getElementById("post-limit").textContent = disabled
    ? "Delete your current post below to unlock another."
    : "One active post per person · 5 MB photo / 15 MB video";
  textarea.placeholder = disabled
    ? "Delete your current post to share something new."
    : "Share an update with your accepted friends.";
}

function renderFeed(posts, reactionsByPost, commentsByPost) {
  const feed = document.getElementById("family-feed");
  feed.replaceChildren();
  document.getElementById("feed-empty").classList.toggle("hidden", posts.length > 0);
  const ownPost = posts.find((post) => post.profile_slug === slug);
  renderComposer(ownPost);

  posts.forEach((post) => {
    const profile = getProfile(post.profile_slug);
    const reactions = reactionsByPost.get(post.id) || [];
    const ownReaction = reactions.find((reaction) => reaction.profile_slug === slug);
    const comments = commentsByPost.get(post.id) || [];
    const article = makeElement("article", "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm");
    article.dataset.postId = post.id;
    const header = makeElement("div", "flex items-start gap-3");
    header.append(makeAvatar(profile));
    const identity = makeElement("div", "min-w-0 flex-1");
    identity.append(
      makeElement("p", "truncate font-bold", profile.full_name),
      makeElement("p", "text-xs text-slate-500", formatTime(post.created_at))
    );
    header.append(identity);
    if (post.profile_slug === slug) {
      const actions = makeElement("div", "flex gap-1");
      const edit = makeElement("button", "min-h-9 rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100", "Edit");
      edit.type = "button";
      edit.addEventListener("click", () => editPost(post));
      const remove = makeElement("button", "min-h-9 rounded-lg px-3 text-xs font-semibold text-red-700 hover:bg-red-50", "Delete");
      remove.type = "button";
      remove.addEventListener("click", () => deletePost(post, remove));
      actions.append(edit, remove);
      header.append(actions);
    }
    article.append(header);
    if (post.body) article.append(makeElement("p", "mt-3 whitespace-pre-wrap break-words text-sm leading-6", post.body));
    if (post.media_path) {
      makePostMedia(post.media_path, post.media_type)
        .then((media) => article.append(media))
        .catch((error) => article.append(makeElement("p", "mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900", `The attachment could not be loaded: ${getError(error, "access denied")}`)));
    }
    const footer = makeElement("div", "mt-3 flex items-center justify-between border-t border-slate-100 pt-3");
    const reactionCount = reactions.length ? `${reactions.length} ${reactions.length === 1 ? "reaction" : "reactions"}` : "Be the first to react";
    footer.append(makeElement("span", "text-xs text-slate-500", reactionCount));
    const reactionLabels = { like:"👍 Like", love:"❤️ Love", care:"🤗 Care", haha:"😂 Haha", wow:"😮 Wow", sad:"😢 Sad", angry:"😡 Angry" };
    const react = makeElement("button", `reaction-trigger touch-none select-none min-h-10 rounded-full px-4 text-sm font-bold ${ownReaction ? "text-blue-700" : "text-slate-600"} hover:bg-slate-100`, ownReaction ? reactionLabels[ownReaction.reaction_type] || "👍 Like" : "👍 Like");
    react.dataset.postId = post.id;
    react.type = "button";
    let suppressNextClick = false;
    let reactionPressTimer = 0;
    react.addEventListener("click", (event) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        event.preventDefault();
        return;
      }
      toggleReaction(post, react, "like");
    });
    react.addEventListener("pointerdown", (event) => {
      suppressNextClick = false;
      reactionPressTimer = window.setTimeout(() => {
        suppressNextClick = true;
        showReactionPicker(post, react, event.currentTarget);
      }, 350);
    });
    react.addEventListener("pointerup", () => window.clearTimeout(reactionPressTimer));
    react.addEventListener("pointerleave", () => window.clearTimeout(reactionPressTimer));
    react.addEventListener("pointercancel", () => {
      window.clearTimeout(reactionPressTimer);
      suppressNextClick = false;
    });
    react.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      suppressNextClick = true;
      showReactionPicker(post, react, react);
    });
    const commentButton = makeElement("button", "min-h-10 rounded-full px-4 text-sm font-bold text-slate-600 hover:bg-slate-100", `Comment${comments.length ? ` (${comments.length})` : ""}`);
    commentButton.type = "button";
    commentButton.addEventListener("click", () => article.querySelector(".post-comment-input")?.focus());
    footer.append(react, commentButton);
    article.append(footer);
    const commentsBox = makeElement("div", "mt-3 grid gap-2");
    comments.forEach((comment) => {
      const commentRow = makeElement("div", "flex items-start gap-2");
      commentRow.append(makeAvatar(getProfile(comment.profile_slug), "h-8 w-8"));
      const bubble = makeElement("div", "max-w-[85%] rounded-2xl bg-slate-100 px-3 py-2");
      bubble.append(makeElement("p", "text-xs font-bold", getProfile(comment.profile_slug).full_name), makeElement("p", "text-sm whitespace-pre-wrap break-words", comment.body));
      commentRow.append(bubble);
      commentsBox.append(commentRow);
    });
    const commentForm = makeElement("form", "mt-2 flex items-end gap-2");
    const commentInput = makeElement("input", "post-comment-input min-h-10 min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-sm outline-none");
    commentInput.placeholder = "Write a comment…";
    commentInput.maxLength = 2000;
    const commentSend = makeElement("button", "min-h-10 rounded-full px-3 text-sm font-bold text-blue-700", "Send");
    commentSend.type = "submit";
    commentForm.append(commentInput, commentSend);
    commentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const body = commentInput.value.trim();
      if (!body) return;
      const { error } = await client.from("family_post_comments").insert({ post_id: post.id, profile_slug: slug, body });
      if (error) {
        showStatus(getError(error, "Could not add comment."), true);
        return;
      }
      commentInput.value = "";
      await loadFeed();
    });
    article.append(commentsBox, commentForm);
    feed.append(article);
  });
}

function showReactionPicker(post, button, anchor) {
  const picker = document.getElementById("reaction-picker");
  const rect = anchor.getBoundingClientRect();
  const pickerWidth = Math.min(352, window.innerWidth - 16);
  picker.style.width = `${pickerWidth}px`;
  picker.style.left = `${Math.max(8, Math.min(window.innerWidth - pickerWidth - 8, rect.left))}px`;
  picker.style.top = `${Math.max(8, rect.top - 58)}px`;
  picker.classList.remove("hidden");
  picker.classList.add("flex");
  picker.dataset.postId = post.id;
  window.setTimeout(() => {
    const hidePicker = (event) => {
      if (!picker.contains(event.target) && event.target !== button) {
        picker.classList.add("hidden");
        picker.classList.remove("flex");
        document.removeEventListener("pointerdown", hidePicker);
      }
    };
    document.addEventListener("pointerdown", hidePicker);
  }, 0);
}

document.querySelectorAll("[data-reaction]").forEach((choice) => {
  choice.addEventListener("click", async () => {
    const picker = document.getElementById("reaction-picker");
    const postId = picker.dataset.postId;
    if (!postId) return;
    picker.classList.add("hidden");
    picker.classList.remove("flex");
    await setPostReaction(postId, choice.dataset.reaction);
  });
});

async function setPostReaction(postId, reactionType) {
  const reactionLabels = { like:"👍 Like", love:"❤️ Love", care:"🤗 Care", haha:"😂 Haha", wow:"😮 Wow", sad:"😢 Sad", angry:"😡 Angry" };
  const liveReactionButton = document.querySelector(`.reaction-trigger[data-post-id="${CSS.escape(postId)}"]`);
  if (liveReactionButton) {
    liveReactionButton.textContent = reactionLabels[reactionType] || "👍 Like";
    liveReactionButton.classList.add("text-blue-700");
  }
  const { data: existing, error: lookupError } = await client
    .from("family_post_reactions")
    .select("post_id,reaction_type")
    .eq("post_id", postId)
    .eq("profile_slug", slug)
    .maybeSingle();
  if (lookupError) {
    showStatus(getError(lookupError, "Could not update reaction."), true);
    return;
  }
  let result;
  if (existing?.reaction_type === reactionType) {
    result = await client.from("family_post_reactions").delete().eq("post_id", postId).eq("profile_slug", slug);
  } else if (existing) {
    result = await client.from("family_post_reactions").update({ reaction_type: reactionType }).eq("post_id", postId).eq("profile_slug", slug);
  } else {
    result = await client.from("family_post_reactions").insert({ post_id: postId, profile_slug: slug, reaction_type: reactionType });
  }
  if (result.error) {
    showStatus(getError(result.error, "Could not update reaction."), true);
    return;
  }
  await loadFeed();
}

async function toggleReaction(post, button, reactionType = "like") {
  button.disabled = true;
  try {
    const { data: existing, error: lookupError } = await client
      .from("family_post_reactions")
      .select("post_id")
      .eq("post_id", post.id)
      .eq("profile_slug", slug)
      .maybeSingle();
    if (lookupError) throw lookupError;
    const result = existing
      ? await client.from("family_post_reactions").delete().eq("post_id", post.id).eq("profile_slug", slug)
      : await client.from("family_post_reactions").insert({ post_id: post.id, profile_slug: slug, reaction_type: reactionType });
    if (result.error) throw result.error;
    await loadFeed();
  } catch (error) {
    showStatus(getError(error, "Could not update your reaction."), true);
  } finally {
    button.disabled = false;
  }
}

async function uploadFile(file, folder) {
  const media = validateMedia(file);
  if (!media) return null;
  const path = `${slug}/${folder}-${crypto.randomUUID()}.${media.extension}`;
  const { error } = await client.storage.from(mediaBucket).upload(path, file, {
    contentType: file.type,
    cacheControl: "60",
    upsert: false
  });
  if (error) throw error;
  return { path, mediaType: media.kind };
}

document.getElementById("post-media").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  const label = document.getElementById("post-file-name");
  if (!file) {
    label.classList.add("hidden");
    return;
  }
  try {
    validateMedia(file);
    label.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    label.classList.remove("hidden");
  } catch (error) {
    event.currentTarget.value = "";
    label.classList.add("hidden");
    showStatus(error.message, true);
  }
});

document.getElementById("post-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("post-submit");
  const body = document.getElementById("post-body").value.trim();
  const file = document.getElementById("post-media").files[0];
  if (!body && !file) {
    showStatus("Write a message or add one photo or video.", true);
    return;
  }
  setBusy(button, true, "Sharing…");
  let uploadedMedia = null;
  try {
    if (file) uploadedMedia = await uploadFile(file, "post");
    const { error } = await client.from("family_posts").insert({
      profile_slug: slug,
      body,
      media_path: uploadedMedia?.path || null,
      media_type: uploadedMedia?.mediaType || null
    });
    if (error) throw error;
    document.getElementById("post-body").value = "";
    document.getElementById("post-media").value = "";
    document.getElementById("post-file-name").classList.add("hidden");
    await loadFeed();
    showStatus("Your update has been shared with the family.");
  } catch (error) {
    if (uploadedMedia) {
      try {
        await removeMedia(uploadedMedia.path);
      } catch (cleanupError) {
        showStatus(`${getError(error, "Could not share your update.")} The uploaded file also needs cleanup: ${getError(cleanupError, "removal failed")}`, true);
        return;
      }
    }
    showStatus(getError(error, "Could not share your update. If you already have a post, delete it before sharing again."), true);
  } finally {
    setBusy(button, false, "");
    renderComposer(null);
  }
});

async function deletePost(post, button) {
  if (!window.confirm("Delete this post and its uploaded file? This unlocks your next post.")) return;
  setBusy(button, true, "Deleting…");
  try {
    if (post.media_path) await removeMedia(post.media_path);
    const { error } = await client.from("family_posts").delete().eq("id", post.id).eq("profile_slug", slug);
    if (error) throw error;
    await loadFeed();
    showStatus("Your post was deleted. You can share another update now.");
  } catch (error) {
    showStatus(getError(error, "Could not delete the post. Your current post is still saved."), true);
  } finally {
    setBusy(button, false, "");
  }
}

async function editPost(post) {
  const body = window.prompt("Edit the text of your post:", post.body);
  if (body === null) return;
  const nextBody = body.trim();
  if (!nextBody && !post.media_path) {
    showStatus("A post must contain text or a photo/video.", true);
    return;
  }
  if (nextBody.length > 2000) {
    showStatus("A post can contain up to 2,000 characters.", true);
    return;
  }
  try {
    const { error } = await client.from("family_posts").update({ body: nextBody, updated_at: new Date().toISOString() }).eq("id", post.id).eq("profile_slug", slug);
    if (error) throw error;
    await loadFeed();
    showStatus("Your post was updated.");
  } catch (error) {
    showStatus(getError(error, "Could not edit your post."), true);
  }
}

async function loadStories() {
  const { data, error } = await client
    .from("family_stories")
    .select("profile_slug,body,media_path,media_type,created_at,expires_at")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw error;
  state.storyBySlug = new Map((data || []).map((story) => [story.profile_slug, story]));
  renderStories(data || []);
  renderMessengerActiveStrip();
}

async function loadNotes() {
  const { data, error } = await client
    .from("family_notes")
    .select("profile_slug,body,created_at,expires_at")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw error;
  state.notesBySlug = new Map((data || []).map((note) => [note.profile_slug, note]));
  renderMessengerActiveStrip();
}

function renderStories(stories) {
  const list = document.getElementById("stories-list");
  list.replaceChildren();
  const ownStory = stories.find((story) => story.profile_slug === slug);
  const addStoryButton = document.getElementById("add-story-button");
  addStoryButton.textContent = ownStory ? "Your story" : "＋ Add story";
  addStoryButton.setAttribute("aria-label", ownStory ? "View your story" : "Add a family story");
  addStoryButton.onclick = () => ownStory ? showStory(ownStory) : openDialog("story-dialog");
  const add = makeElement("button", "story-card flex min-h-32 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-cyan-300 bg-cyan-50 p-3 text-center text-xs font-bold text-cyan-900 hover:bg-cyan-100", ownStory ? "Your story" : "＋ Add story");
  add.type = "button";
  add.addEventListener("click", () => ownStory ? showStory(ownStory) : openDialog("story-dialog"));
  list.append(add);

  stories.filter((story) => story.profile_slug !== slug).forEach((story) => {
    const profile = getProfile(story.profile_slug);
    const card = makeElement("button", "story-card relative flex min-h-32 shrink-0 flex-col items-center justify-end overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-cyan-100 to-slate-100 p-3 text-center hover:brightness-95");
    card.type = "button";
    card.setAttribute("aria-label", `View ${profile.full_name}'s story`);
    if (story.media_path) {
      signMedia(story.media_path).then((url) => {
        if (story.media_type === "audio") {
          const audio = makeElement("audio", "absolute inset-x-3 bottom-12 w-[calc(100%-1.5rem)]");
          audio.src = url;
          audio.controls = true;
          card.prepend(audio);
          return;
        }
        const image = makeElement("img", "absolute inset-0 h-full w-full object-cover opacity-70");
        image.src = url;
        image.alt = "";
        image.onerror = () => image.remove();
        card.prepend(image);
      }).catch((error) => showStatus(getError(error, "Could not load a story attachment."), true));
    }
    const avatar = makeAvatar(profile, "h-11 w-11");
    avatar.classList.add("relative", "z-10", "ring-2", "ring-white");
    const name = makeElement("span", "relative z-10 mt-2 line-clamp-2 text-xs font-bold text-slate-900");
    name.textContent = profile.full_name;
    card.append(avatar, name);
    card.addEventListener("click", () => showStory(story));
    list.append(card);
  });
}

async function showStory(story) {
  const profile = getProfile(story.profile_slug);
  document.getElementById("story-viewer-name").textContent = profile.full_name;
  document.getElementById("story-viewer-time").textContent = formatRelativeTime(story.created_at);
  document.getElementById("story-viewer-body").textContent = story.body || "";
  document.getElementById("story-viewer-initial").textContent = initials(profile.full_name);
  const photo = document.getElementById("story-viewer-photo");
  if (profile.photo_url) {
    photo.src = familyAssetUrl(profile.photo_url);
    photo.classList.remove("hidden");
  } else {
    photo.classList.add("hidden");
  }
  const mediaBox = document.getElementById("story-viewer-media");
  mediaBox.replaceChildren();
  if (story.media_path) {
    try {
      const url = await signMedia(story.media_path);
      const media = story.media_type === "video"
        ? makeElement("video", "max-h-[65vh] w-full")
        : makeElement("img", "max-h-[65vh] w-full object-contain");
      media.src = url;
      if (story.media_type === "video") {
        media.controls = true;
        media.playsInline = true;
      } else if (story.media_type === "audio") {
        const audio = makeElement("audio", "max-h-[65vh] w-full");
        audio.src = url;
        audio.controls = true;
        mediaBox.append(audio);
        return;
      } else {
        media.alt = `${profile.full_name}'s story`;
      }
      mediaBox.append(media);
    } catch (error) {
      showStatus(getError(error, "Could not load this story."), true);
    }
  }
  const deleteButton = document.getElementById("story-delete-button");
  deleteButton.classList.toggle("hidden", story.profile_slug !== slug);
  deleteButton.onclick = () => deleteStory(story, deleteButton);
  openDialog("story-viewer");
}

async function deleteStory(story, button) {
  if (!window.confirm("Delete your story and its uploaded file?")) return;
  setBusy(button, true, "Deleting…");
  try {
    if (story.media_path) await removeMedia(story.media_path);
    const { error } = await client.from("family_stories").delete().eq("profile_slug", slug);
    if (error) throw error;
    closeDialog("story-viewer");
    await loadStories();
    showStatus("Your story was deleted.");
  } catch (error) {
    showStatus(getError(error, "Could not delete your story."), true);
  } finally {
    setBusy(button, false, "");
  }
}

document.getElementById("stories-list").addEventListener("click", (event) => {
  if (event.target.closest("button")?.textContent.includes("Add story")) openDialog("story-dialog");
});

document.getElementById("story-media").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  const label = document.getElementById("story-file-name");
  if (!file) {
    label.classList.add("hidden");
    return;
  }
  try {
    validateMedia(file);
    label.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    label.classList.remove("hidden");
  } catch (error) {
    event.currentTarget.value = "";
    label.classList.add("hidden");
    showLocalStatus(document.getElementById("story-form-status"), error.message, true);
  }
});

document.getElementById("story-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const body = document.getElementById("story-body").value.trim();
  const file = document.getElementById("story-media").files[0];
  const localStatus = document.getElementById("story-form-status");
  if (!body && !file) {
    showLocalStatus(localStatus, "Write a short update or add a photo/video.", true);
    return;
  }
  if (body.length > 300) {
    showLocalStatus(localStatus, "A story can contain up to 300 characters.", true);
    return;
  }
  setBusy(button, true, "Sharing…");
  let newMedia = null;
  try {
    const { data: oldStory, error: oldStoryError } = await client
      .from("family_stories")
      .select("media_path,expires_at")
      .eq("profile_slug", slug)
      .maybeSingle();
    if (oldStoryError) throw oldStoryError;
    if (oldStory && new Date(oldStory.expires_at) > new Date()) {
      throw new Error("Delete your current story before sharing another.");
    }
    if (file) newMedia = await uploadFile(file, "story");
    const createdAt = new Date();
    const { error } = await client.from("family_stories").upsert({
      profile_slug: slug,
      body,
      media_path: newMedia?.path || null,
      media_type: newMedia?.mediaType || null,
      created_at: createdAt.toISOString(),
      expires_at: new Date(createdAt.getTime() + 24 * 60 * 60 * 1000).toISOString()
    }, { onConflict: "profile_slug" });
    if (error) throw error;
    if (oldStory?.media_path) {
      try {
        await removeMedia(oldStory.media_path);
      } catch (cleanupError) {
        showStatus(`Story shared, but an older expired file could not be removed: ${getError(cleanupError, "removal failed")}`, true);
      }
    }
    form.reset();
    document.getElementById("story-file-name").classList.add("hidden");
    closeDialog("story-dialog");
    await loadStories();
    showStatus("Your family story is live for 24 hours.");
  } catch (error) {
    if (newMedia) {
      try {
        await removeMedia(newMedia.path);
      } catch (cleanupError) {
        showLocalStatus(localStatus, `${getError(error, "Could not share your story.")} The uploaded file needs cleanup: ${getError(cleanupError, "removal failed")}`, true);
        return;
      }
    }
    showLocalStatus(localStatus, getError(error, "Could not share your story."), true);
  } finally {
    setBusy(button, false, "");
  }
});

async function conversationMembers(conversationId) {
  const { data, error } = await client
    .from("family_conversation_members")
    .select("profile_slug")
    .eq("conversation_id", conversationId);
  if (error) throw error;
  return data || [];
}

function conversationName(conversation) {
  if (conversation.is_group) return conversation.title;
  const other = (conversation.memberSlugs || []).find((memberSlug) => memberSlug !== slug);
  return other ? getProfile(other).full_name : "Family conversation";
}

async function loadConversations() {
  const { data, error } = await client
    .from("family_conversations")
    .select("id,title,is_group,created_by,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const conversations = data || [];
  await Promise.all(conversations.map(async (conversation) => {
    const members = await conversationMembers(conversation.id);
    conversation.memberSlugs = members.map((member) => member.profile_slug);
  }));
  if (conversations.length) {
    const ids = conversations.map((conversation) => conversation.id);
    const { data: recentMessages, error: messagesError } = await client
      .from("family_messages")
      .select("id,conversation_id,body,created_at,sender_profile_slug")
      .in("conversation_id", ids)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (messagesError) throw messagesError;
    const previousMessageIds = new Set(state.recentUnreadMessages.map((message) => message.id));
    if (state.messageSnapshotReady) {
      (recentMessages || []).filter((message) =>
        message.sender_profile_slug !== slug && !previousMessageIds.has(message.id)
      ).forEach((message) => {
        const sender = getProfile(message.sender_profile_slug).full_name;
        const conversation = conversations.find((item) => item.id === message.conversation_id);
        showFamilyActivity({
          title: `Message from ${sender}`,
          message: message.body || "You received a family message.",
          notificationBody: "You received a new family message. Open the app to read it.",
          tag: `family-message-${message.id}`,
          openView: conversation?.is_group ? "groups" : "messages"
        });
      });
    }
    state.messageSnapshotReady = true;
    const lastMessageByConversation = new Map();
    (recentMessages || []).forEach((message) => {
      if (!lastMessageByConversation.has(message.conversation_id)) lastMessageByConversation.set(message.conversation_id, message);
    });
    conversations.forEach((conversation) => {
      conversation.lastMessage = lastMessageByConversation.get(conversation.id) || null;
    });
    state.recentUnreadMessages = recentMessages || [];
  } else {
    state.recentUnreadMessages = [];
    state.messageSnapshotReady = true;
  }
  state.conversations = conversations;
  const read = getReadState();
  const { data: serverReads, error: readError } = await client
    .from("family_conversation_reads")
    .select("conversation_id,last_read_at")
    .eq("profile_slug", slug);
  if (!readError) {
    (serverReads || []).forEach((receipt) => {
      if (!read[receipt.conversation_id] || new Date(receipt.last_read_at).getTime() > new Date(read[receipt.conversation_id]).getTime()) {
        read[receipt.conversation_id] = receipt.last_read_at;
      }
    });
  }
  saveReadState(read);
  const unreadState = getUnreadState();
  conversations.forEach((conversation) => {
    const lastRead = read[conversation.id] ? new Date(read[conversation.id]).getTime() : 0;
    const unreadCount = (state.recentUnreadMessages || []).filter((message) =>
      message.conversation_id === conversation.id
      && message.sender_profile_slug !== slug
      && new Date(message.created_at).getTime() > lastRead
    ).length;
    unreadState[conversation.id] = unreadCount;
  });
  saveUnreadState(unreadState);
  updateUnreadBadge();
  renderConversations();
}

function renderConversations() {
  const list = document.getElementById("conversation-list");
  const groupList = document.getElementById("group-list");
  list.replaceChildren();
  groupList.replaceChildren();
  const groupConversations = state.conversations.filter((conversation) => conversation.is_group);
  document.getElementById("groups-empty").classList.toggle("hidden", groupConversations.length > 0);
  const search = (document.getElementById("conversation-search")?.value || "").trim().toLowerCase();
  const activeTab = document.querySelector(".conversation-tab.font-bold")?.dataset.conversationTab || "all";
  state.conversations.filter((conversation) => {
    if (activeTab === "groups" && !conversation.is_group) return false;
    if (activeTab === "unread" && conversation.lastMessage?.sender_profile_slug === slug) return false;
    if (search && !conversationName(conversation).toLowerCase().includes(search)) return false;
    return true;
  }).forEach((conversation) => {
    const name = conversationName(conversation);
    const last = conversation.lastMessage;
    const unread = getUnreadState()[conversation.id] || 0;
    const button = makeElement("button", `flex min-h-[76px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left ${unread ? "bg-blue-50" : "hover:bg-slate-100"}`);
    button.type = "button";
    button.dataset.unreadCount = String(unread);
    const otherSlug = (conversation.memberSlugs || []).find((memberSlug) => memberSlug !== slug);
    const profile = conversation.is_group
      ? { full_name: initials(name), photo_url: "" }
      : getProfile(otherSlug);
    const avatarWrap = makeElement("span", "relative");
    avatarWrap.append(makeAvatar(profile, "h-14 w-14"));
    if (state.onlineSlugs.has(otherSlug)) avatarWrap.append(makeElement("span", "presence-dot absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500"));
    button.append(avatarWrap);
    const copy = makeElement("span", "min-w-0 flex-1");
    const preview = last
      ? `${last.sender_profile_slug === slug ? "You: " : ""}${last.body}`
      : "Start a conversation";
    copy.append(
      makeElement("span", "block truncate text-[17px] font-bold", name),
      makeElement("span", "block truncate text-sm text-slate-500", preview)
    );
    button.append(copy);
    if (unread) {
      button.append(makeElement("span", "flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[11px] font-bold text-white", unread > 99 ? "99+" : String(unread)));
    }
    if (last) button.append(makeElement("span", "w-14 shrink-0 self-start pt-2 text-right text-xs text-slate-400", formatRelativeTime(last.created_at)));
    button.addEventListener("click", () => {
      const unreadState = getUnreadState();
      unreadState[conversation.id] = 0;
      saveUnreadState(unreadState);
      updateUnreadBadge();
      openConversation(conversation).catch((error) => showStatus(getError(error, "Could not open this conversation."), true));
      renderConversations();
    });
    list.append(button);

    if (conversation.is_group) {
      const groupButton = makeElement("button", "flex min-h-16 items-center gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50");
      groupButton.type = "button";
      groupButton.append(makeAvatar(profile, "h-11 w-11"));
      const groupCopy = makeElement("span", "min-w-0 flex-1");
      groupCopy.append(
        makeElement("span", "block truncate font-bold", name),
        makeElement("span", "block text-xs text-slate-500", `${conversation.memberSlugs.length} family members`)
      );
      groupButton.append(groupCopy, makeElement("span", "text-cyan-800", "›"));
      groupButton.addEventListener("click", () => openConversation(conversation).catch((error) => showStatus(getError(error, "Could not open this group."), true)));
      groupList.append(groupButton);
    }
  });
}

async function createConversation({ title = null, isGroup = false, members }) {
  const id = crypto.randomUUID();
  const { error: conversationError } = await client.from("family_conversations").insert({
    id,
    created_by: slug,
    title,
    is_group: isGroup
  });
  if (conversationError) throw conversationError;
  const memberRows = [...new Set([slug, ...members])].map((profile_slug) => ({
    conversation_id: id,
    profile_slug
  }));
  const { error: memberError } = await client.from("family_conversation_members").insert(memberRows);
  if (memberError) {
    const { error: cleanupError } = await client.from("family_conversations").delete().eq("id", id).eq("created_by", slug);
    if (cleanupError) throw new Error(`${memberError.message} The empty conversation could not be cleaned up: ${cleanupError.message}`);
    throw memberError;
  }
  await loadConversations();
  const conversation = state.conversations.find((item) => item.id === id);
  if (!conversation) throw new Error("The conversation was created but could not be loaded.");
  return conversation;
}

async function openDirectConversation(otherSlug) {
  if (!otherSlug || otherSlug === slug) return;
  const existing = state.conversations.find((conversation) =>
    !conversation.is_group
    && conversation.memberSlugs?.length === 2
    && conversation.memberSlugs.includes(slug)
    && conversation.memberSlugs.includes(otherSlug));
  const conversation = existing || await createConversation({ members: [otherSlug] });
  setView("messages");
  await openConversation(conversation);
}

async function markConversationRead(conversationId) {
  if (!conversationId) return;
  const lastReadAt = new Date().toISOString();
  const read = getReadState();
  read[conversationId] = lastReadAt;
  saveReadState(read);
  const unreadState = getUnreadState();
  unreadState[conversationId] = 0;
  saveUnreadState(unreadState);
  const { error } = await client
    .from("family_conversation_reads")
    .upsert({ conversation_id: conversationId, profile_slug: slug, last_read_at: lastReadAt }, { onConflict: "conversation_id,profile_slug" });
  if (error && error.code !== "PGRST205") {
    console.warn("Could not save the server read status:", error.message);
  }
}

async function openConversation(conversation) {
  state.currentConversation = conversation;
  const unreadState = getUnreadState();
  unreadState[conversation.id] = 0;
  saveUnreadState(unreadState);
  await markConversationRead(conversation.id);
  updateUnreadBadge();
  document.getElementById("messages-view").classList.add("thread-open");
  document.getElementById("thread-empty").classList.add("hidden");
  document.getElementById("thread-panel").classList.remove("hidden");
  document.getElementById("thread-panel").classList.add("flex");
  const names = (conversation.memberSlugs || []).map((memberSlug) => getProfile(memberSlug).full_name);
  const otherSlug = (conversation.memberSlugs || []).find((memberSlug) => memberSlug !== slug);
  const otherProfile = conversation.is_group ? null : getProfile(otherSlug);
  document.getElementById("thread-title").textContent = conversation.is_group ? conversationName(conversation) : (otherProfile?.full_name || conversationName(conversation));
  document.getElementById("thread-members").textContent = conversation.is_group
    ? names.join(", ")
    : (state.onlineSlugs.has(otherSlug) ? "Active now" : "Offline");
  const threadAvatar = document.getElementById("thread-avatar");
  threadAvatar.replaceChildren();
  threadAvatar.className = "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-cyan-700 text-sm font-bold text-white";
  if (!conversation.is_group && otherProfile?.photo_url) {
    const photo = makeElement("img", "h-11 w-11 rounded-full object-cover");
    photo.src = familyAssetUrl(otherProfile.photo_url);
    photo.alt = otherProfile.full_name;
    photo.onerror = () => {
      photo.remove();
      threadAvatar.textContent = initials(otherProfile.full_name);
    };
    threadAvatar.append(photo);
  } else {
    threadAvatar.textContent = conversation.is_group ? initials(conversation.title) : initials(otherProfile?.full_name);
  }
  document.getElementById("video-call-button").classList.toggle("hidden", conversation.is_group || names.length !== 2);
  document.getElementById("voice-call-button").classList.toggle("hidden", conversation.is_group || names.length !== 2);
  await loadMessages();
  window.clearInterval(state.messagesTimer);
  state.messagesTimer = window.setInterval(() => {
    if (state.currentConversation?.id === conversation.id) {
      loadMessages().catch((error) => showStatus(getError(error, "Could not refresh messages."), true));
    }
  }, 4000);
}

async function renderMessageMedia(message) {
  const url = await signMedia(message.media_path);
  if (message.media_type === "image") {
    const image = makeElement("img", "mb-2 max-h-72 w-full rounded-xl object-cover");
    image.src = url;
    image.alt = "Shared photo";
    return image;
  }
  if (message.media_type === "video") {
    const video = makeElement("video", "mb-2 max-h-72 w-full rounded-xl");
    video.src = url;
    video.controls = true;
    video.playsInline = true;
    return video;
  }
  if (message.media_type === "audio") {
    const audio = makeElement("audio", "mb-2 w-56 max-w-full");
    audio.src = url;
    audio.controls = true;
    return audio;
  }
  const link = makeElement("a", "mb-2 block break-all rounded-lg bg-black/10 px-3 py-2 underline", "Open shared file");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

async function loadMessages() {
  const conversation = state.currentConversation;
  if (!conversation) return;
  await markConversationRead(conversation.id).catch(() => {});
  const { data, error } = await client
    .from("family_messages")
    .select("id,conversation_id,sender_profile_slug,body,media_path,media_type,created_at,edited_at")
    .eq("conversation_id", conversation.id)
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  const read = getReadState();
  read[conversation.id] = new Date().toISOString();
  saveReadState(read);
  const unreadState = getUnreadState();
  unreadState[conversation.id] = 0;
  saveUnreadState(unreadState);
  updateUnreadBadge();
  const list = document.getElementById("message-list");
  const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  list.replaceChildren();
  (data || []).forEach((message) => {
    const mine = message.sender_profile_slug === slug;
    if (message.body.startsWith("📹") || message.body.startsWith("☎")) {
      const callRow = makeElement("div", "flex justify-center");
      const callBubble = makeElement("div", "max-w-[88%] rounded-full border border-slate-200 bg-white px-4 py-2 text-center text-xs font-semibold text-slate-600");
      callBubble.append(makeElement("p", "", message.body));
      callBubble.append(makeElement("p", "mt-1 text-[10px] text-slate-400", formatTime(message.created_at)));
      callRow.append(callBubble);
      list.append(callRow);
      return;
    }
    const row = makeElement("div", `flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`);
    if (!mine) row.append(makeAvatar(getProfile(message.sender_profile_slug), "h-7 w-7"));
    const bubble = makeElement("article", `max-w-[78%] whitespace-pre-wrap break-words px-3 py-2 text-[15px] leading-5 ${mine ? "rounded-[18px] rounded-br-md bg-gradient-to-br from-[#aa00ff] to-[#0070f6] text-white" : "rounded-[18px] rounded-bl-md bg-[#e4e6eb] text-slate-900"}`);
    if (message.media_path) {
      renderMessageMedia(message).then((media) => bubble.append(media)).catch(() => bubble.append(makeElement("p", "", "Attachment unavailable")));
    }
    if (message.media_type === "location" && message.body.startsWith("📍 Location:")) {
      const url = message.body.replace("📍 Location: ", "");
      const locationLink = makeElement("a", "underline", "📍 Open shared location");
      locationLink.href = url;
      locationLink.target = "_blank";
      locationLink.rel = "noopener";
      bubble.append(locationLink);
    } else {
      bubble.append(makeElement("p", "", message.body));
    }
    bubble.append(makeElement("p", `mt-1 text-[9px] ${mine ? "text-blue-100" : "text-slate-500"}`, `${formatTime(message.created_at)}${message.edited_at ? " · edited" : ""}`));
    if (mine) {
      const controls = makeElement("div", "mt-1 flex justify-end gap-2");
      const edit = makeElement("button", `text-xs underline ${mine ? "text-cyan-100" : "text-slate-500"}`, "Edit");
      edit.type = "button";
      edit.addEventListener("click", () => editMessage(message));
      const remove = makeElement("button", `text-xs underline ${mine ? "text-cyan-100" : "text-slate-500"}`, "Delete");
      remove.type = "button";
      remove.addEventListener("click", () => deleteMessage(message));
      controls.append(edit, remove);
      bubble.append(controls);
    }
    row.append(bubble);
    list.append(row);
  });
  if (wasNearBottom || !data?.length) list.scrollTop = list.scrollHeight;
}

async function editMessage(message) {
  const next = window.prompt("Edit your message:", message.body);
  if (next === null) return;
  const body = next.trim();
  if (!body || body.length > 2000) {
    showStatus("A message must contain between 1 and 2,000 characters.", true);
    return;
  }
  const { error } = await client.from("family_messages")
    .update({ body, edited_at: new Date().toISOString() })
    .eq("id", message.id)
    .eq("sender_profile_slug", slug);
  if (error) {
    showStatus(getError(error, "Could not edit your message."), true);
    return;
  }
  await loadMessages();
  await loadConversations();
}

async function deleteMessage(message) {
  if (!window.confirm("Delete this message?")) return;
  const { error } = await client.from("family_messages")
    .delete()
    .eq("id", message.id)
    .eq("sender_profile_slug", slug);
  if (error) {
    showStatus(getError(error, "Could not delete your message."), true);
    return;
  }
  await loadMessages();
  await loadConversations();
}

document.getElementById("message-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const conversation = state.currentConversation;
  const field = document.getElementById("message-body");
  const body = field.value.trim();
  if (!conversation || !body) return;
  if (body.length > 2000) {
    showStatus("A message can contain up to 2,000 characters.", true);
    return;
  }
  const button = event.currentTarget.querySelector("button[type=submit]");
  setBusy(button, true, "Sending…");
  try {
    const { error } = await client.from("family_messages").insert({
      conversation_id: conversation.id,
      sender_profile_slug: slug,
      body
    });
    if (error) throw error;
    field.value = "";
    await loadMessages();
    await loadConversations();
  } catch (error) {
    showStatus(getError(error, "Could not send the message."), true);
  } finally {
    setBusy(button, false, "");
  }
});

async function sendMessageAttachment(file, mediaType, caption = "") {
  const conversation = state.currentConversation;
  if (!conversation || !file) return;
  if (file.size > 15 * 1024 * 1024) {
    showStatus("Attachments must be 15 MB or smaller.", true);
    return;
  }
  const extension = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "bin";
  const path = `${slug}/messages/${crypto.randomUUID()}.${extension}`;
  showStatus("Uploading attachment...");
  const { error: uploadError } = await client.storage.from(mediaBucket).upload(path, file, {
    contentType: file.type || "application/octet-stream",
    cacheControl: "60",
    upsert: false
  });
  if (uploadError) {
    showStatus(getError(uploadError, "Could not upload the attachment."), true);
    return;
  }
  const body = caption.trim() || ({
    image: "Photo",
    video: "Video",
    audio: "Voice message",
    file: file.name
  }[mediaType] || "Attachment");
  const { error } = await client.from("family_messages").insert({
    conversation_id: conversation.id,
    sender_profile_slug: slug,
    body,
    media_path: path,
    media_type: mediaType
  });
  if (error) {
    await removeMedia(path);
    showStatus(getError(error, "Could not send the attachment."), true);
    return;
  }
  hideStatus();
  await loadMessages();
  await loadConversations();
}

document.getElementById("message-plus").addEventListener("click", () => openDialog("composer-actions-dialog"));
document.getElementById("action-gallery").addEventListener("click", () => {
  closeDialog("composer-actions-dialog");
  document.getElementById("message-gallery-input").click();
});
document.getElementById("action-camera").addEventListener("click", () => {
  closeDialog("composer-actions-dialog");
  document.getElementById("message-camera-input").click();
});
document.getElementById("action-file").addEventListener("click", () => {
  closeDialog("composer-actions-dialog");
  document.getElementById("message-file-input").click();
});
document.getElementById("action-location").addEventListener("click", async () => {
  closeDialog("composer-actions-dialog");
  if (!navigator.geolocation) {
    showStatus("Location sharing is not supported by this browser.", true);
    return;
  }
  showStatus("Getting your location...");
  navigator.geolocation.getCurrentPosition(async (position) => {
    const { latitude, longitude } = position.coords;
    const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
    const body = `📍 Location: ${mapsUrl}`;
    const conversation = state.currentConversation;
    if (!conversation) return;
    const { error } = await client.from("family_messages").insert({
      conversation_id: conversation.id,
      sender_profile_slug: slug,
      body,
      media_type: "location"
    });
    if (error) showStatus(getError(error, "Could not share your location."), true);
    else {
      hideStatus();
      await loadMessages();
      await loadConversations();
    }
  }, (error) => {
    showStatus(`Could not get location: ${error.message}`, true);
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
});

document.getElementById("message-gallery-input").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  const mediaType = file.type.startsWith("video/") ? "video" : "image";
  sendMessageAttachment(file, mediaType).finally(() => { event.currentTarget.value = ""; });
});
document.getElementById("message-camera-input").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  sendMessageAttachment(file, "image").finally(() => { event.currentTarget.value = ""; });
});
document.getElementById("message-file-input").addEventListener("change", (event) => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  sendMessageAttachment(file, "file").finally(() => { event.currentTarget.value = ""; });
});
document.getElementById("message-camera").addEventListener("click", () => document.getElementById("message-gallery-input").click());

const micButton = document.getElementById("message-mic");
const voiceOverlay = document.getElementById("voice-recording-overlay");
const voiceTime = document.getElementById("voice-recording-time");
let voicePressTimer = 0;
let voiceStartedAt = 0;
let voiceTimer = 0;
let voiceStream = null;
let voiceShouldSend = false;

function updateVoiceRecordingTime() {
  const seconds = Math.max(0, Math.floor((Date.now() - voiceStartedAt) / 1000));
  voiceTime.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

async function startVoiceRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showStatus("Voice recording is not supported by this browser.", true);
    return;
  }
  try {
    if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") return;
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recordedChunks = [];
    const recorder = new MediaRecorder(voiceStream);
    state.mediaRecorder = recorder;
    recorder.ondataavailable = (dataEvent) => {
      if (dataEvent.data.size) state.recordedChunks.push(dataEvent.data);
    };
    recorder.onstop = async () => {
      voiceStream?.getTracks().forEach((track) => track.stop());
      voiceStream = null;
      const mimeType = recorder.mimeType || "audio/webm";
      const blob = new Blob(state.recordedChunks, { type: mimeType });
      const extension = mimeType.includes("ogg") ? "ogg" : "webm";
      if (voiceShouldSend && blob.size) {
        await sendMessageAttachment(new File([blob], `voice-message.${extension}`, { type: mimeType }), "audio");
      }
      state.mediaRecorder = null;
      voiceShouldSend = false;
    };
    recorder.start();
    voiceShouldSend = false;
    voiceStartedAt = Date.now();
    updateVoiceRecordingTime();
    voiceOverlay.classList.remove("hidden");
    voiceOverlay.classList.add("flex");
    micButton.classList.add("scale-110", "bg-violet-100");
    window.clearInterval(voiceTimer);
    voiceTimer = window.setInterval(updateVoiceRecordingTime, 250);
  } catch (error) {
    showStatus(getError(error, "Could not start voice recording."), true);
  }
}

function stopVoiceRecording(send) {
  window.clearTimeout(voicePressTimer);
  window.clearInterval(voiceTimer);
  voiceOverlay.classList.add("hidden");
  voiceOverlay.classList.remove("flex");
  micButton.classList.remove("scale-110", "bg-violet-100");
  if (!state.mediaRecorder || state.mediaRecorder.state === "inactive") {
    voiceStream?.getTracks().forEach((track) => track.stop());
    voiceStream = null;
    return;
  }
  voiceShouldSend = send;
  if (state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
}

micButton.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  micButton.setPointerCapture?.(event.pointerId);
  voicePressTimer = window.setTimeout(startVoiceRecording, 180);
});
micButton.addEventListener("pointerup", () => {
  if (!state.mediaRecorder || state.mediaRecorder.state === "inactive") {
    window.clearTimeout(voicePressTimer);
    showStatus("Hold the microphone button, then release to send.", true);
    return;
  }
  stopVoiceRecording(true);
});
micButton.addEventListener("pointercancel", () => stopVoiceRecording(false));
micButton.addEventListener("contextmenu", (event) => event.preventDefault());

function syncMessengerComposer() {
  const hasText = document.getElementById("message-body").value.trim().length > 0;
  document.getElementById("message-send").classList.toggle("hidden", !hasText);
  document.getElementById("message-send").classList.toggle("flex", hasText);
  document.getElementById("message-like").classList.toggle("hidden", hasText);
  document.getElementById("message-like").classList.toggle("flex", !hasText);
  document.getElementById("message-camera").classList.toggle("hidden", hasText);
  document.getElementById("message-mic").classList.toggle("hidden", hasText);
}

document.getElementById("message-body").addEventListener("input", syncMessengerComposer);
syncMessengerComposer();

document.getElementById("message-like").addEventListener("click", async () => {
  const conversation = state.currentConversation;
  if (!conversation) return;
  try {
    const { error } = await client.from("family_messages").insert({
      conversation_id: conversation.id,
      sender_profile_slug: slug,
      body: "👍"
    });
    if (error) throw error;
    await loadMessages();
    await loadConversations();
  } catch (error) {
    showStatus(getError(error, "Could not send the reaction."), true);
  }
});

document.getElementById("message-emoji").addEventListener("click", () => {
  openDialog("emoji-dialog");
});

const emojiChoices = ["😀","😂","🥰","😎","😭","👍","👏","❤️","🔥","🙏","😮","🎉","😍","😊","🤗","😄","😅","😢","😡","🤔","👋","🌹","⭐","✅"];
const emojiGrid = document.getElementById("emoji-grid");
emojiChoices.forEach((emoji) => {
  const button = makeElement("button", "flex h-10 items-center justify-center rounded-lg hover:bg-slate-100", emoji);
  button.type = "button";
  button.addEventListener("click", () => {
    const field = document.getElementById("message-body");
    field.value = `${field.value}${emoji}`;
    field.focus();
    syncMessengerComposer();
    closeDialog("emoji-dialog");
  });
  emojiGrid.append(button);
});

document.getElementById("thread-back").addEventListener("click", () => {
  window.clearInterval(state.messagesTimer);
  state.currentConversation = null;
  document.getElementById("messages-view").classList.remove("thread-open");
  document.getElementById("thread-panel").classList.add("hidden");
  document.getElementById("thread-empty").classList.remove("hidden");
});

function renderGroupChoices() {
  const list = document.getElementById("group-members-list");
  list.replaceChildren();
  state.profiles.filter((profile) => profile.slug !== slug).forEach((profile) => {
    const label = makeElement("label", "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-slate-50");
    const input = makeElement("input", "h-4 w-4 accent-cyan-800");
    input.type = "checkbox";
    input.name = "group-member";
    input.value = profile.slug;
    label.append(input, makeAvatar(profile, "h-8 w-8"), makeElement("span", "truncate text-sm", profile.full_name));
    list.append(label);
  });
  if (!list.children.length) list.append(makeElement("p", "p-3 text-sm text-slate-500", "No other active family members have accounts yet."));
}

function openGroupDialog() {
  renderGroupChoices();
  document.getElementById("group-form").reset();
  document.getElementById("group-form-status").classList.add("hidden");
  openDialog("group-dialog");
}

document.getElementById("new-group-button").addEventListener("click", openGroupDialog);
document.getElementById("groups-create-button").addEventListener("click", openGroupDialog);
document.getElementById("group-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const title = document.getElementById("group-title").value.trim();
  const members = [...form.querySelectorAll('input[name="group-member"]:checked')].map((input) => input.value);
  if (!title || title.length > 80 || members.length < 2) {
    showLocalStatus(document.getElementById("group-form-status"), "Choose a group name and at least two family members.", true);
    return;
  }
  setBusy(button, true, "Creating…");
  try {
    const conversation = await createConversation({ title, isGroup: true, members });
    closeDialog("group-dialog");
    setView("messages");
    await openConversation(conversation);
    showStatus(`${title} was created.`);
  } catch (error) {
    showLocalStatus(document.getElementById("group-form-status"), getError(error, "Could not create the group."), true);
  } finally {
    setBusy(button, false, "");
  }
});

async function subscribeChannel(channel) {
  return await new Promise((resolve, reject) => {
    let settled = false;
    channel.subscribe((subscriptionStatus) => {
      if (subscriptionStatus === "SUBSCRIBED" && !settled) {
        settled = true;
        resolve();
      } else if ((subscriptionStatus === "CHANNEL_ERROR" || subscriptionStatus === "TIMED_OUT") && !settled) {
        settled = true;
        reject(new Error("Could not connect to family real-time services."));
      }
    });
  });
}

async function sendBroadcast(channel, payload) {
  const result = await channel.send({ type: "broadcast", event: "signal", payload });
  if (result !== "ok") throw new Error("The live connection signal could not be sent.");
}

function setCallStatus(message) {
  const status = document.getElementById("call-status");
  status.textContent = message;
  status.classList.remove("hidden");
}

function closePeerConnection(call) {
  if (call?.peer) {
    call.peer.onicecandidate = null;
    call.peer.ontrack = null;
    call.peer.close();
    call.peer = null;
  }
  call?.localStream?.getTracks().forEach((track) => track.stop());
  if (call) call.localStream = null;
  document.getElementById("local-video").srcObject = null;
  document.getElementById("remote-video").srcObject = null;
}

async function sendCallSignal(kind, data = {}) {
  if (!state.call?.channel) return;
  await sendBroadcast(state.call.channel, { from: slug, kind, ...data });
}

async function setupCallPeer(call) {
  if (call.peer) return call.peer;
  const peer = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });
  call.peer = peer;
  call.pendingIce = call.pendingIce || [];
  call.localStream.getTracks().forEach((track) => peer.addTrack(track, call.localStream));
  peer.ontrack = (event) => {
    document.getElementById("remote-video").srcObject = event.streams[0];
  };
  peer.onicecandidate = (event) => {
    if (event.candidate) sendCallSignal("ice", { candidate: event.candidate.toJSON() })
      .catch((error) => setCallStatus(getError(error, "Could not send connection data.")));
  };
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "connected") setCallStatus("Connected securely peer-to-peer.");
    if (peer.connectionState === "failed") setCallStatus("This network could not establish a peer-to-peer call. End and try another network.");
  };
  return peer;
}

async function applyCallSignal(payload) {
  const call = state.call;
  if (!call || payload.from === slug) return;
  if (payload.kind === "hangup") {
    await finishVideoCall(false);
    return;
  }
  if (payload.kind === "offer" && call.role === "callee") {
    const peer = await setupCallPeer(call);
    await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
    for (const candidate of call.pendingIce.splice(0)) await peer.addIceCandidate(candidate);
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    await sendCallSignal("answer", { description: peer.localDescription });
    await client.from("family_video_calls").update({ status: "active" }).eq("id", call.id);
    setCallStatus("Connecting your video…");
    return;
  }
  if (payload.kind === "answer" && call.role === "caller" && call.peer) {
    await call.peer.setRemoteDescription(new RTCSessionDescription(payload.description));
    for (const candidate of call.pendingIce.splice(0)) await call.peer.addIceCandidate(candidate);
    await client.from("family_video_calls").update({ status: "active" }).eq("id", call.id);
    setCallStatus("Connecting your video…");
    return;
  }
  if (payload.kind === "ice" && payload.candidate) {
    const candidate = new RTCIceCandidate(payload.candidate);
    if (call.peer?.remoteDescription) await call.peer.addIceCandidate(candidate);
    else call.pendingIce.push(candidate);
  }
}

function attachCallChannel(call) {
  const channel = client.channel(`family-call:${call.id}`, { config: { private: true } });
  channel.on("broadcast", { event: "signal" }, ({ payload }) => {
    applyCallSignal(payload).catch((error) => setCallStatus(getError(error, "Could not connect the call.")));
  });
  call.channel = channel;
  return subscribeChannel(channel);
}

async function monitorCall(call) {
  window.clearInterval(call.monitor);
  call.monitor = window.setInterval(async () => {
    if (state.call !== call) return;
    const { data, error } = await client.from("family_video_calls").select("status,created_at").eq("id", call.id).maybeSingle();
    if (error) {
      setCallStatus(getError(error, "Could not check the call status."));
      return;
    }
    if (!data || data.status === "ended") {
      await finishVideoCall(false);
      return;
    }
    if (call.role === "caller" && data.status === "accepted" && !call.offerCreated) {
      call.offerCreated = true;
      try {
        const peer = await setupCallPeer(call);
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        await sendCallSignal("offer", { description: peer.localDescription });
        if (!call.startedAt) startCallDuration(call);
        if (!call.startedAtDb) {
          call.startedAtDb = true;
          await client.from("family_video_calls").update({ started_at: new Date().toISOString() }).eq("id", call.id);
        }
        setCallStatus("Calling your family member…");
      } catch (error) {
        setCallStatus(getError(error, "Could not start the video call."));
      }
    }
    if (call.role === "caller" && data.status === "ringing" && Date.now() - new Date(data.created_at).getTime() > 60000) {
      await finishVideoCall(true);
    }
  }, 1500);
}

async function prepareCall(callRow, role, stream) {
  const call = {
    id: callRow.id,
    conversationId: callRow.conversation_id,
    role,
    localStream: stream,
    peer: null,
    pendingIce: [],
    offerCreated: false,
    channel: null,
    monitor: 0,
    durationTimer: 0,
    durationSeconds: 0,
    startedAt: null,
    startedAtDb: false,
    callType: callRow.call_type || "video"
  };
  state.call = call;
  const voiceCall = call.callType === "voice";
  const dialog = document.getElementById("video-call-dialog");
  dialog.classList.toggle("voice-call", voiceCall);
  document.getElementById("call-switch-camera").classList.toggle("hidden", voiceCall);
  document.getElementById("voice-call-backdrop").classList.toggle("is-visible", voiceCall);
  const otherSlug = role === "caller" ? callRow.callee_profile_slug : callRow.caller_profile_slug;
  const otherProfile = getProfile(otherSlug);
  document.getElementById("voice-call-name").textContent = otherProfile.full_name;
  document.getElementById("call-voice-avatar").textContent = initials(otherProfile.full_name);
  document.getElementById("voice-call-status").textContent = role === "caller" ? "Calling…" : "Connecting…";
  document.getElementById("call-duration").textContent = "00:00";
  document.getElementById("call-duration").dateTime = "PT0S";
  document.getElementById("video-call-title").textContent = role === "caller"
    ? `Calling ${getProfile(callRow.callee_profile_slug).full_name}`
    : `Video call with ${getProfile(callRow.caller_profile_slug).full_name}`;
  document.getElementById("local-video").srcObject = stream;
  const remoteVideo = document.getElementById("remote-video");
  remoteVideo.srcObject = null;
  remoteVideo.muted = false;
  const speakerButton = document.getElementById("call-speaker");
  speakerButton.setAttribute("aria-pressed", "false");
  speakerButton.setAttribute("aria-label", "Mute call audio");
  speakerButton.querySelector("span:last-child").textContent = "Speaker";
  const muteButton = document.getElementById("call-mute");
  muteButton.setAttribute("aria-pressed", "false");
  muteButton.setAttribute("aria-label", "Mute microphone");
  muteButton.querySelector("span:last-child").textContent = "Mute";
  setCallStatus(role === "caller" ? "Waiting for them to answer…" : "Connecting…");
  openDialog("video-call-dialog");
  try {
    await attachCallChannel(call);
    if (role === "callee") {
      const startedAt = new Date().toISOString();
      const { error } = await client.from("family_video_calls").update({ status: "accepted", started_at: startedAt }).eq("id", call.id);
      if (error) throw error;
      startCallDuration(call);
    }
    monitorCall(call);
  } catch (error) {
    showStatus(getError(error, "Could not connect the video call."), true);
    await finishVideoCall(true);
  }
}

async function startVideoCall(callType = "video") {
  const conversation = state.currentConversation;
  const calleeSlug = conversation?.memberSlugs?.find((memberSlug) => memberSlug !== slug);
  if (!conversation || conversation.is_group || !calleeSlug) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: callType === "video", audio: true });
  } catch (error) {
    showStatus(`Camera and microphone access is required: ${getError(error, "permission denied")}`, true);
    return;
  }
  const { data: oldCall, error: oldCallError } = await client
    .from("family_video_calls")
    .select("id,status,created_at")
    .eq("conversation_id", conversation.id)
    .in("status", ["ringing", "accepted", "active"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (oldCallError) {
    stream.getTracks().forEach((track) => track.stop());
    showStatus(getError(oldCallError, "Could not check the call status."), true);
    return;
  }
  if (oldCall) {
    stream.getTracks().forEach((track) => track.stop());
    showStatus("A call is already ringing or active in this conversation.", true);
    return;
  }
  const callRow = {
    id: crypto.randomUUID(),
    conversation_id: conversation.id,
    caller_profile_slug: slug,
    callee_profile_slug: calleeSlug,
    status: "ringing",
    call_type: callType
  };
  const { error } = await client.from("family_video_calls").insert(callRow);
  if (error) {
    stream.getTracks().forEach((track) => track.stop());
    showStatus(getError(error, "Could not start the video call."), true);
    return;
  }
  await prepareCall(callRow, "caller", stream);
}

async function finishVideoCall(updateDatabase = true) {
  const call = state.call;
  if (!call) return;
  stopCallDuration(call);
  const durationSeconds = call.durationSeconds || 0;
  state.call = null;
  window.clearInterval(call.monitor);
  try {
    if (updateDatabase) {
      try {
        await sendCallSignal("hangup");
      } catch (error) {
        setCallStatus(getError(error, "The call ended, but the hang-up signal failed."));
      }
      const endedAt = new Date().toISOString();
      const { error } = await client.from("family_video_calls")
        .update({ status: "ended", ended_at: endedAt, duration_seconds: durationSeconds })
        .eq("id", call.id);
      if (error) showStatus(getError(error, "The call ended, but its status could not be saved."), true);
      if (!error && call.role === "caller") {
        const body = durationSeconds > 0
          ? `${call.callType === "voice" ? "☎ Voice" : "📹 Video"} call · ${formatCallDuration(durationSeconds)}`
          : `📹 ${call.callType === "voice" ? "Missed voice" : "Missed video"} call`;
        const { error: messageError } = await client.from("family_messages").insert({
          conversation_id: call.conversationId,
          sender_profile_slug: slug,
          body
        });
        if (messageError) showStatus(getError(messageError, "The call ended, but it could not be added to the conversation."), true);
        await loadMessages();
        await loadConversations();
      }
    } else if (call.role === "caller") {
      const body = durationSeconds > 0
        ? `${call.callType === "voice" ? "☎ Voice" : "📹 Video"} call · ${formatCallDuration(durationSeconds)}`
        : `📹 ${call.callType === "voice" ? "Missed voice" : "Missed video"} call`;
      await client.from("family_messages").insert({
        conversation_id: call.conversationId,
        sender_profile_slug: slug,
        body
      });
      await loadMessages();
      await loadConversations();
    }
  } finally {
    closePeerConnection(call);
    if (call.channel) await client.removeChannel(call.channel);
    closeDialog("video-call-dialog");
  }
}

async function pollIncomingCalls() {
  if (state.call) return;
  if (state.pendingCall) {
    const { data: pending, error: pendingError } = await client.from("family_video_calls")
      .select("status")
      .eq("id", state.pendingCall.id)
      .maybeSingle();
    if (pendingError) {
      showStatus(getError(pendingError, "Could not check the incoming call."), true);
      return;
    }
    if (pending?.status === "ringing") return;
    state.pendingCall = null;
    closeDialog("story-alert");
  }
  if (document.getElementById("story-alert").open) return;
  const { data, error } = await client.from("family_video_calls")
    .select("id,conversation_id,caller_profile_slug,callee_profile_slug,call_type,created_at")
    .eq("callee_profile_slug", slug)
    .eq("status", "ringing")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) {
    showStatus(getError(error, "Could not check for incoming calls."), true);
    return;
  }
  const call = data?.[0];
  if (!call || state.seenCalls.has(call.id)) return;
  state.seenCalls.add(call.id);
  state.pendingCall = call;
  const callerName = getProfile(call.caller_profile_slug).full_name;
  const callType = call.call_type === "voice" ? "voice" : "video";
  document.getElementById("incoming-call-label").textContent = `${callerName} is calling you by ${callType}.`;
  showFamilyActivity({
    title: "Incoming family call",
    message: `${callerName} is calling you by ${callType}.`,
    notificationBody: "A family member is calling you.",
    tag: `family-call-${call.id}`,
    openView: "messages"
  });
  openDialog("story-alert");
}

async function acceptIncomingCall() {
  const call = state.pendingCall;
  if (!call) return;
  document.getElementById("accept-call-button").disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: call.call_type !== "voice", audio: true });
    const { data: callRow, error } = await client.from("family_video_calls")
      .select("id,conversation_id,caller_profile_slug,callee_profile_slug,status,call_type")
      .eq("id", call.id)
      .maybeSingle();
    if (error) throw error;
    if (!callRow || callRow.status !== "ringing") throw new Error("This call is no longer available.");
    closeDialog("story-alert");
    state.pendingCall = null;
    const conversation = state.conversations.find((item) => item.id === call.conversation_id);
    if (conversation) {
      state.currentConversation = conversation;
      setView("messages");
    }
    await prepareCall(callRow, "callee", stream);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    showStatus(getError(error, "Could not answer the video call."), true);
  } finally {
    document.getElementById("accept-call-button").disabled = false;
  }
}

async function declineIncomingCall() {
  const call = state.pendingCall;
  state.pendingCall = null;
  closeDialog("story-alert");
  if (!call) return;
  const { error } = await client.from("family_video_calls")
    .update({ status: "ended", ended_at: new Date().toISOString() })
    .eq("id", call.id);
  if (error) showStatus(getError(error, "Could not decline the call."), true);
  const { error: deleteError } = await client.from("family_video_calls").delete().eq("id", call.id);
  if (deleteError) showStatus(`Call declined, but the call record could not be cleared: ${deleteError.message}`, true);
}

document.getElementById("video-call-button").addEventListener("click", () => startVideoCall("video"));
document.getElementById("voice-call-button").addEventListener("click", () => startVideoCall("voice"));
document.getElementById("end-video-call").addEventListener("click", () => finishVideoCall(true));
document.getElementById("call-back").addEventListener("click", () => finishVideoCall(true));
document.getElementById("call-mute").addEventListener("click", (event) => {
  const call = state.call;
  if (!call?.localStream) return;
  const tracks = call.localStream.getAudioTracks();
  if (!tracks.length) return;
  tracks.forEach((track) => { track.enabled = !track.enabled; });
  const muted = !tracks[0].enabled;
  event.currentTarget.setAttribute("aria-pressed", String(muted));
  event.currentTarget.setAttribute("aria-label", muted ? "Unmute microphone" : "Mute microphone");
  event.currentTarget.querySelector("span:last-child").textContent = muted ? "Unmute" : "Mute";
  setCallStatus(tracks[0].enabled ? "Microphone on" : "Microphone muted");
});
document.getElementById("call-switch-camera").addEventListener("click", async (event) => {
  const call = state.call;
  if (!call?.localStream || call.callType === "voice") return;
  const track = call.localStream.getVideoTracks()[0];
  const currentFacing = track?.getSettings().facingMode || "user";
  const nextFacing = currentFacing === "environment" ? "user" : "environment";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: nextFacing } },
      audio: false
    });
    const nextTrack = stream.getVideoTracks()[0];
    const sender = call.peer?.getSenders().find((item) => item.track?.kind === "video");
    if (sender) await sender.replaceTrack(nextTrack);
    call.localStream.removeTrack(track);
    track.stop();
    call.localStream.addTrack(nextTrack);
    document.getElementById("local-video").srcObject = call.localStream;
    event.currentTarget.setAttribute("aria-pressed", "true");
  } catch (error) {
    setCallStatus(getError(error, "Could not switch the camera."));
  }
});
document.getElementById("call-speaker").addEventListener("click", (event) => {
  const video = document.getElementById("remote-video");
  video.muted = !video.muted;
  event.currentTarget.setAttribute("aria-pressed", String(video.muted));
  event.currentTarget.setAttribute("aria-label", video.muted ? "Unmute call audio" : "Mute call audio");
  event.currentTarget.querySelector("span:last-child").textContent = video.muted ? "Unmute" : "Speaker";
  setCallStatus(video.muted ? "Call audio muted" : "Call audio on");
});
document.getElementById("accept-call-button").addEventListener("click", acceptIncomingCall);
document.getElementById("decline-call-button").addEventListener("click", declineIncomingCall);

function createLivePeer(live, remoteSlug) {
  const peer = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
  });
  live.peers.set(remoteSlug, peer);
  peer.onicecandidate = (event) => {
    if (event.candidate && live.channel) {
      sendBroadcast(live.channel, {
        from: slug,
        to: remoteSlug,
        kind: "ice",
        candidate: event.candidate.toJSON()
      }).catch((error) => showLiveStatus(getError(error, "Could not send live connection data."), true));
    }
  };
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") showLiveStatus("A family member could not connect from their network.", true);
  };
  return peer;
}

async function hostLiveSignal(live, payload) {
  if (payload.to && payload.to !== slug) return;
  const remoteSlug = payload.from;
  if (!remoteSlug || remoteSlug === slug) return;
  if (payload.kind === "join") {
    if (live.peers.has(remoteSlug)) return;
    const peer = createLivePeer(live, remoteSlug);
    live.stream.getTracks().forEach((track) => peer.addTrack(track, live.stream));
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendBroadcast(live.channel, {
      from: slug,
      to: remoteSlug,
      kind: "offer",
      description: peer.localDescription
    });
    return;
  }
  const peer = live.peers.get(remoteSlug);
  if (!peer) return;
  if (payload.kind === "answer") {
    await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
    for (const candidate of live.pendingIce.get(remoteSlug) || []) await peer.addIceCandidate(candidate);
    live.pendingIce.delete(remoteSlug);
  } else if (payload.kind === "ice" && payload.candidate) {
    const candidate = new RTCIceCandidate(payload.candidate);
    if (peer.remoteDescription) await peer.addIceCandidate(candidate);
    else {
      const queue = live.pendingIce.get(remoteSlug) || [];
      queue.push(candidate);
      live.pendingIce.set(remoteSlug, queue);
    }
  } else if (payload.kind === "leave") {
    peer.close();
    live.peers.delete(remoteSlug);
    live.pendingIce.delete(remoteSlug);
  }
}

async function viewerLiveSignal(live, payload) {
  if (payload.from !== live.hostSlug || (payload.to && payload.to !== slug)) return;
  if (payload.kind === "ended") {
    showLiveStatus("The family member ended this live session.");
    await leaveLive({ announce: false });
    return;
  }
  if (payload.kind === "offer") {
    const peer = createLivePeer(live, live.hostSlug);
    peer.ontrack = (event) => {
      document.getElementById("live-video").srcObject = event.streams[0];
      document.getElementById("live-player-status").textContent = "Connected to the family live stream.";
    };
    await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
    for (const candidate of live.pendingIce.splice(0)) await peer.addIceCandidate(candidate);
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    await sendBroadcast(live.channel, {
      from: slug,
      to: live.hostSlug,
      kind: "answer",
      description: peer.localDescription
    });
  } else if (payload.kind === "ice" && payload.candidate) {
    const candidate = new RTCIceCandidate(payload.candidate);
    if (live.peers.get(live.hostSlug)?.remoteDescription) await live.peers.get(live.hostSlug).addIceCandidate(candidate);
    else live.pendingIce.push(candidate);
  }
}

async function startLiveSession() {
  const own = state.ownLive;
  if (own) {
    showLiveStatus(own.status === "live"
      ? "You already have a live session. End or delete it before starting another."
      : "Delete your finished live session record before starting another.", true);
    return;
  }
  const title = window.prompt("What would you like to call this family live session?", `${state.profile.full_name} is live`);
  if (title === null) return;
  if (!title.trim() || title.trim().length > 100) {
    showLiveStatus("Choose a title between 1 and 100 characters.", true);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showLiveStatus("Live video requires a secure HTTPS connection and a supported browser.", true);
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    const row = { id: crypto.randomUUID(), profile_slug: slug, title: title.trim(), status: "live" };
    const { error } = await client.from("family_live_sessions").insert(row);
    if (error) throw error;
    await runHostLive(row, stream);
    await loadLiveSessions();
    showLiveStatus("You are live with your family. The stream is not recorded.");
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    showLiveStatus(getError(error, "Could not start the live session."), true);
  }
}

async function runHostLive(row, stream) {
  const live = { id: row.id, title: row.title, role: "host", stream, peers: new Map(), pendingIce: new Map(), channel: null };
  const channel = client.channel(`family-live:${row.id}`, { config: { private: true } });
  channel.on("broadcast", { event: "signal" }, ({ payload }) => {
    hostLiveSignal(live, payload).catch((error) => showLiveStatus(getError(error, "Could not connect a viewer."), true));
  });
  live.channel = channel;
  state.live = live;
  try {
    await subscribeChannel(channel);
    const video = document.getElementById("live-video");
    video.srcObject = stream;
    document.getElementById("live-player-title").textContent = row.title;
    document.getElementById("live-badge").textContent = "You are live";
    document.getElementById("live-player-status").textContent = "Waiting for family members to join…";
    document.getElementById("leave-live-button").textContent = "End live";
    openDialog("live-player");
    state.ownLive = row;
  } catch (error) {
    state.live = null;
    await client.removeChannel(channel);
    await client.from("family_live_sessions")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("profile_slug", slug);
    throw error;
  }
}

async function watchLive(row) {
  if (state.live) {
    showLiveStatus("Leave your current live connection before watching another.", true);
    return;
  }
  const live = {
    id: row.id,
    title: row.title,
    hostSlug: row.profile_slug,
    role: "viewer",
    peers: new Map(),
    pendingIce: [],
    channel: null
  };
  const channel = client.channel(`family-live:${row.id}`, { config: { private: true } });
  channel.on("broadcast", { event: "signal" }, ({ payload }) => {
    viewerLiveSignal(live, payload).catch((error) => showLocalStatus(document.getElementById("live-player-status"), getError(error, "Could not join the live session."), true));
  });
  live.channel = channel;
  state.live = live;
  try {
    await subscribeChannel(channel);
    document.getElementById("live-player-title").textContent = row.title;
    document.getElementById("live-badge").textContent = `${getProfile(row.profile_slug).full_name} is live`;
    document.getElementById("live-player-status").textContent = "Joining the live stream…";
    document.getElementById("leave-live-button").textContent = "Leave live";
    document.getElementById("live-video").srcObject = null;
    openDialog("live-player");
    await sendBroadcast(channel, { from: slug, to: row.profile_slug, kind: "join" });
  } catch (error) {
    state.live = null;
    await client.removeChannel(channel);
    showLiveStatus(getError(error, "Could not join this live session."), true);
  }
}

async function leaveLive({ endHost = false, announce = true } = {}) {
  const live = state.live;
  if (!live) return;
  state.live = null;
  try {
    if (live.role === "host") {
      if (endHost) {
        await sendBroadcast(live.channel, { from: slug, kind: "ended" });
        const { error } = await client.from("family_live_sessions")
          .update({ status: "ended", ended_at: new Date().toISOString() })
          .eq("id", live.id)
          .eq("profile_slug", slug);
        if (error) throw error;
      }
      live.peers.forEach((peer) => peer.close());
      live.stream.getTracks().forEach((track) => track.stop());
      if (endHost) state.ownLive = { ...state.ownLive, status: "ended", ended_at: new Date().toISOString() };
    } else {
      if (announce) await sendBroadcast(live.channel, { from: slug, to: live.hostSlug, kind: "leave" });
      live.peers.forEach((peer) => peer.close());
    }
  } catch (error) {
    showLiveStatus(getError(error, "The live connection ended but its status could not be updated."), true);
  } finally {
    document.getElementById("live-video").srcObject = null;
    closeDialog("live-player");
    if (live.channel) await client.removeChannel(live.channel);
    await loadLiveSessions().catch((error) => showLiveStatus(getError(error, "Could not refresh live sessions."), true));
  }
}

async function deleteFinishedLive() {
  const own = state.ownLive;
  if (!own || own.status !== "ended") return;
  if (!window.confirm("Delete the finished live-session record so you can start another live?")) return;
  const { error } = await client.from("family_live_sessions").delete().eq("id", own.id).eq("profile_slug", slug);
  if (error) {
    showLiveStatus(getError(error, "Could not delete the finished session."), true);
    return;
  }
  state.ownLive = null;
  await loadLiveSessions();
  showLiveStatus("Finished live session deleted. You can start a new one.");
}

async function loadLiveSessions() {
  const [{ data: own, error: ownError }, { data: liveRows, error: liveError }] = await Promise.all([
    client.from("family_live_sessions")
      .select("id,profile_slug,title,status,created_at,ended_at")
      .eq("profile_slug", slug)
      .maybeSingle(),
    client.from("family_live_sessions")
      .select("id,profile_slug,title,status,created_at")
      .eq("status", "live")
      .neq("profile_slug", slug)
      .order("created_at", { ascending: false })
  ]);
  if (ownError) throw ownError;
  if (liveError) throw liveError;
  state.ownLive = own || null;
  renderOwnLive();
  const list = document.getElementById("live-list");
  list.replaceChildren();
  const rows = liveRows || [];
  document.getElementById("live-empty").classList.toggle("hidden", rows.length > 0);
  rows.forEach((row) => {
    const card = makeElement("article", "flex items-center gap-3 rounded-xl border border-rose-100 bg-rose-50/50 p-4");
    card.append(makeAvatar(getProfile(row.profile_slug), "h-11 w-11"));
    const copy = makeElement("div", "min-w-0 flex-1");
    copy.append(
      makeElement("p", "truncate font-bold", row.title),
      makeElement("p", "text-xs text-slate-500", `${getProfile(row.profile_slug).full_name} · live now`)
    );
    const watch = makeElement("button", "min-h-10 rounded-full bg-rose-700 px-4 text-sm font-bold text-white hover:bg-rose-800", "Watch");
    watch.type = "button";
    watch.addEventListener("click", () => watchLive(row));
    card.append(copy, watch);
    list.append(card);
  });
}

function renderOwnLive() {
  const box = document.getElementById("own-live-session");
  const start = document.getElementById("start-live-button");
  box.replaceChildren();
  box.classList.toggle("hidden", !state.ownLive);
  start.disabled = Boolean(state.ownLive);
  start.classList.toggle("opacity-50", Boolean(state.ownLive));
  if (!state.ownLive) return;
  const live = state.ownLive;
  box.append(
    makeElement("p", "font-bold", live.status === "live" ? "Your live session is active" : "Your previous live session has ended"),
    makeElement("p", "mt-1 text-sm text-slate-500", `${live.title} · ${formatTime(live.created_at)}`)
  );
  if (live.status === "live" && state.live?.role === "host") {
    const returnButton = makeElement("button", "mt-3 min-h-10 rounded-full bg-rose-700 px-4 text-sm font-bold text-white", "Return to live");
    returnButton.type = "button";
    returnButton.addEventListener("click", () => openDialog("live-player"));
    box.append(returnButton);
  } else if (live.status === "live") {
    const endButton = makeElement("button", "mt-3 min-h-10 rounded-full bg-rose-700 px-4 text-sm font-bold text-white", "End disconnected live");
    endButton.type = "button";
    endButton.addEventListener("click", async () => {
      const { error } = await client.from("family_live_sessions")
        .update({ status: "ended", ended_at: new Date().toISOString() })
        .eq("id", live.id)
        .eq("profile_slug", slug);
      if (error) showLiveStatus(getError(error, "Could not end the live session."), true);
      else {
        await loadLiveSessions();
        showLiveStatus("Your disconnected live session was ended.");
      }
    });
    box.append(endButton);
  } else {
    const deleteButton = makeElement("button", "mt-3 min-h-10 rounded-full border border-red-200 px-4 text-sm font-bold text-red-700", "Delete finished session");
    deleteButton.type = "button";
    deleteButton.addEventListener("click", deleteFinishedLive);
    box.append(deleteButton);
  }
}

document.getElementById("start-live-button").addEventListener("click", startLiveSession);
document.getElementById("leave-live-button").addEventListener("click", () => {
  leaveLive({ endHost: state.live?.role === "host" });
});

document.getElementById("profile-menu-toggle").addEventListener("click", (event) => {
  event.stopPropagation();
  const menu = document.getElementById("profile-menu");
  const isOpen = !menu.classList.contains("hidden");
  menu.classList.toggle("hidden", isOpen);
  event.currentTarget.setAttribute("aria-expanded", String(!isOpen));
});

document.addEventListener("click", (event) => {
  const menu = document.getElementById("profile-menu");
  const toggle = document.getElementById("profile-menu-toggle");
  if (!menu.contains(event.target) && !toggle.contains(event.target)) {
    menu.classList.add("hidden");
    toggle.setAttribute("aria-expanded", "false");
  }
});

document.getElementById("logout-button").addEventListener("click", async () => {
  document.getElementById("profile-menu").classList.add("hidden");
  await finishVideoCall(true);
  if (state.live) await leaveLive({ endHost: state.live.role === "host" });
  await client.auth.signOut();
  accountSession.clear();
  window.location.replace("login.html");
});

document.getElementById("header-messages").addEventListener("click", () => setView("messages"));
document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
document.getElementById("conversation-search-button").addEventListener("click", () => {
  setView("messages");
  document.getElementById("conversation-search").focus();
});
document.getElementById("conversation-info-button").addEventListener("click", () => {
  const conversation = state.currentConversation;
  if (!conversation) return;

  const members = (conversation.memberSlugs || []).map(getProfile);
  document.getElementById("conversation-info-title").textContent = conversationName(conversation);
  document.getElementById("conversation-info-description").textContent = conversation.is_group
    ? `Group chat · ${members.length} members`
    : "Private family conversation";
  const memberList = document.getElementById("conversation-info-members");
  memberList.replaceChildren();
  members.forEach((profile) => {
    const row = makeElement("div", "flex items-center gap-3 rounded-lg bg-slate-50 p-2");
    row.append(makeAvatar(profile, "h-10 w-10"));
    row.append(makeElement("span", "min-w-0 flex-1 truncate text-sm font-semibold", profile.full_name));
    if (profile.slug === slug) row.append(makeElement("span", "text-xs text-slate-500", "You"));
    memberList.append(row);
  });
  openDialog("conversation-info-dialog");
});
function renderFamilySearchSuggestions() {
  const input = document.getElementById("family-search");
  const suggestions = document.getElementById("family-search-suggestions");
  const search = input.value.trim().toLowerCase();
  suggestions.replaceChildren();
  if (!search) {
    suggestions.classList.add("hidden");
    return;
  }
  const matches = state.profiles
    .filter((profile) => profile.slug !== slug)
    .filter((profile) => `${profile.full_name} ${profile.nickname || ""}`.toLowerCase().includes(search))
    .slice(0, 8);
  if (!matches.length) {
    suggestions.classList.add("hidden");
    return;
  }
  matches.forEach((profile) => {
    const button = makeElement("button", "flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-slate-100");
    button.type = "button";
    button.append(makeAvatar(profile, "h-10 w-10"));
    const copy = makeElement("span", "min-w-0");
    copy.append(makeElement("span", "block truncate font-semibold", profile.full_name), makeElement("span", "block text-xs text-slate-500", state.onlineSlugs.has(profile.slug) ? "Active now" : "Offline"));
    button.append(copy);
    button.addEventListener("click", () => {
      suggestions.classList.add("hidden");
      input.value = "";
      window.location.href = `profile.html?slug=${encodeURIComponent(profile.slug)}`;
    });
    suggestions.append(button);
  });
  suggestions.classList.remove("hidden");
}

document.getElementById("family-search").addEventListener("input", () => {
  renderPresence();
  renderFamilySearchSuggestions();
});
document.getElementById("family-search").addEventListener("blur", () => {
  window.setTimeout(() => document.getElementById("family-search-suggestions").classList.add("hidden"), 150);
});
document.getElementById("friend-search")?.addEventListener("input", renderFriends);
document.getElementById("conversation-search")?.addEventListener("input", renderConversations);
document.querySelectorAll("[data-conversation-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("[data-conversation-tab]").forEach((item) => {
      item.classList.remove("font-bold", "text-blue-600");
      item.classList.add("font-semibold", "text-slate-500");
    });
    tab.classList.add("font-bold", "text-blue-600");
    tab.classList.remove("font-semibold", "text-slate-500");
    renderConversations();
  });
});
const createStoryButton = document.getElementById("create-note-button");
createStoryButton?.addEventListener("click", () => openDialog("story-dialog"));
document.getElementById("create-family-note-button")?.addEventListener("click", () => {
  updateNoteProfilePreview();
  openDialog("note-dialog");
});
document.getElementById("note-body")?.addEventListener("input", (event) => {
  const share = document.getElementById("note-share");
  const hasText = event.currentTarget.value.trim().length > 0;
  share.disabled = !hasText;
  share.classList.toggle("text-slate-300", !hasText);
  share.classList.toggle("text-blue-600", hasText);
});

document.getElementById("note-dialog")?.addEventListener("close", () => {
  document.getElementById("note-body").value = "";
  const share = document.getElementById("note-share");
  share.disabled = true;
  share.classList.add("text-slate-300");
  share.classList.remove("text-blue-600");
});

function updateNoteProfilePreview() {
  const photo = document.getElementById("note-profile-photo");
  const fallback = document.getElementById("note-profile-fallback");
  if (state.profile?.photo_url) {
    photo.src = familyAssetUrl(state.profile.photo_url);
    photo.classList.remove("hidden");
    fallback.classList.add("hidden");
  } else {
    photo.classList.add("hidden");
    fallback.textContent = initials(state.profile?.full_name);
  }
}
updateNoteProfilePreview();
document.getElementById("note-share")?.addEventListener("click", async () => {
  const body = document.getElementById("note-body").value.trim();
  const status = document.getElementById("note-status");
  if (!body) {
    status.textContent = "Write a short note first.";
    status.classList.remove("hidden");
    return;
  }
  const createdAt = new Date();
  try {
    const { error } = await client.from("family_notes").upsert({
      profile_slug: slug,
      body,
      created_at: createdAt.toISOString(),
      expires_at: new Date(createdAt.getTime() + 24 * 60 * 60 * 1000).toISOString()
    }, { onConflict: "profile_slug" });
    if (error) throw error;
    document.getElementById("note-body").value = "";
    status.classList.add("hidden");
    closeDialog("note-dialog");
    await loadNotes();
    showStatus("Your family note was shared.");
  } catch (error) {
    status.textContent = getError(error, "Could not share the note.");
    status.classList.remove("hidden");
  }
});
document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => closeDialog(button.dataset.closeDialog));
});

document.getElementById("branch-relative-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const owner = state.pendingRelativeOwner;
  const nameInput = document.getElementById("branch-relative-name");
  const status = document.getElementById("branch-relative-status");
  const submitButton = document.getElementById("branch-relative-submit");
  if (!owner || !nameInput.value.trim()) return;

  setBusy(submitButton, true, "Adding…");
  status.classList.add("hidden");
  try {
    const { data, error } = await client.functions.invoke("family-account-invites", {
      body: {
        action: "add_relative",
        owner_name: owner.full_name,
        owner_slug: owner.slug,
        relation_type: document.getElementById("branch-relative-type").value,
        relative_name: nameInput.value.trim()
      }
    });
    if (error) {
      let message = error.message || "Could not add this family member.";
      if (error.context instanceof Response) {
        const result = await error.context.clone().json().catch(() => null);
        if (result?.error) message = result.error;
      }
      throw new Error(message);
    }

    closeDialog("branch-relative-dialog");
    state.pendingRelativeOwner = null;
    await loadFamilyBranchTree();
    showStatus(`${data.relative_name} was added to ${data.owner_name}'s family.`);
  } catch (error) {
    showLocalStatus(status, getError(error, "Could not add this family member."), true);
  } finally {
    setBusy(submitButton, false, "Adding…");
  }
});

document.getElementById("branch-account-copy").addEventListener("click", async () => {
  const password = document.getElementById("branch-account-password").textContent;
  const status = document.getElementById("branch-account-copy-status");
  try {
    await navigator.clipboard.writeText(password);
    showLocalStatus(status, "Temporary password copied. Share it privately.");
  } catch (error) {
    showLocalStatus(status, getError(error, "Could not copy the password. Select and copy it manually."), true);
  }
});

document.getElementById("branch-account-created-dialog").addEventListener("close", () => {
  document.getElementById("branch-account-password").textContent = "";
  document.getElementById("branch-account-copy-status").classList.add("hidden");
});

document.getElementById("story-viewer").addEventListener("close", () => {
  const media = document.querySelector("#story-viewer-media video");
  if (media) media.pause();
});

document.getElementById("live-player").addEventListener("cancel", (event) => {
  event.preventDefault();
  leaveLive({ endHost: state.live?.role === "host" });
});

window.addEventListener("beforeunload", () => {
  if (state.call) closePeerConnection(state.call);
  if (state.live?.role === "host") state.live.stream.getTracks().forEach((track) => track.stop());
});

const startupScreen = document.getElementById("startup-screen");
const startupItems = [...document.querySelectorAll("[data-startup-step]")];
const startupProgress = document.querySelector("#startup-screen [role='progressbar']");
const startupProgressBar = document.getElementById("startup-progress-bar");
const startupProgressCount = document.getElementById("startup-progress-count");
const startupSummary = document.getElementById("startup-summary");
const startupSpinner = document.getElementById("startup-spinner");
const startupRetry = document.getElementById("startup-retry");

function updateStartupStep(name, status, detail = "") {
  const item = startupItems.find((candidate) => candidate.dataset.startupStep === name);
  if (!item) throw new Error(`Unknown family home loading step: ${name}`);

  item.dataset.state = status;
  const stateLabel = item.querySelector("[data-startup-state]");
  const detailLabel = item.querySelector("[data-startup-detail]");
  const labels = {
    pending: "Waiting",
    loading: "Loading...",
    ready: "Ready",
    error: "Could not load"
  };
  stateLabel.textContent = labels[status];
  detailLabel.textContent = detail || detailLabel.textContent;
  stateLabel.className = status === "ready"
    ? "text-xs text-emerald-300"
    : status === "error"
      ? "text-xs text-red-300"
      : "text-xs text-slate-400";
  item.classList.toggle("border-emerald-500/40", status === "ready");
  item.classList.toggle("border-red-500/50", status === "error");
  item.classList.toggle("border-slate-700", status === "pending" || status === "loading");

  const readyCount = startupItems.filter((step) => step.dataset.state === "ready").length;
  const finishedCount = startupItems.filter((step) => ["ready", "error"].includes(step.dataset.state)).length;
  const errorCount = startupItems.filter((step) => step.dataset.state === "error").length;
  startupProgress.setAttribute("aria-valuenow", String(finishedCount));
  startupProgressBar.style.width = `${Math.round((finishedCount / startupItems.length) * 100)}%`;
  startupProgressCount.textContent = errorCount
    ? `${readyCount} ready, ${errorCount} need attention (${finishedCount} of ${startupItems.length} checked)`
    : `${readyCount} of ${startupItems.length} parts ready`;
}

async function runStartupStep(name, action) {
  updateStartupStep(name, "loading");
  try {
    await action();
    updateStartupStep(name, "ready");
    return null;
  } catch (error) {
    updateStartupStep(name, "error", error.message || "Check your connection and try again.");
    return error;
  }
}

document.getElementById("startup-retry").addEventListener("click", () => window.location.reload());

async function initializeFamilyHome() {
  const sessionError = await runStartupStep("session", async () => {
    const ready = await initializeSession();
    if (!ready) throw new Error("Your session could not be verified. Returning to sign in.");
  });
  if (sessionError) {
    startupSummary.textContent = "Sign-in could not be verified. Review the error above and try again.";
    startupSpinner.classList.add("hidden");
    startupRetry.classList.remove("hidden");
    return;
  }

  const profileError = await runStartupStep("profiles", loadProfiles);
  if (profileError) {
    startupSummary.textContent = "Some required data is missing. Check the failed item and retry.";
    startupSpinner.classList.add("hidden");
    startupRetry.classList.remove("hidden");
    return;
  }

  subscribePresence();
  const startupTasks = [
    ["friends", loadFriendships],
    ["feed", loadFeed],
    ["stories", loadStories],
    ["notes", loadNotes],
    ["conversations", loadConversations],
    ["live", loadLiveSessions]
  ];
  const errors = await Promise.all(startupTasks.map(([name, action]) => runStartupStep(name, action)));
  const failedSteps = startupTasks
    .map(([name], index) => errors[index] ? `${startupItems.find((item) => item.dataset.startupStep === name).querySelector("[data-startup-name]").textContent}: ${errors[index].message || "Could not load."}` : "")
    .filter(Boolean);

  if (failedSteps.length) {
    startupSummary.textContent = "Some family features could not load. The checklist shows what needs attention.";
    startupSpinner.classList.add("hidden");
    startupRetry.classList.remove("hidden");
    showStatus(failedSteps.join(" "), true);
    startupScreen.setAttribute("aria-busy", "false");
    return;
  }

  hideStatus();
  startupSummary.textContent = "Everything is ready. Opening your family home...";
  startupScreen.setAttribute("aria-busy", "false");
  startupScreen.classList.add("hidden");
  const requestedView = new URLSearchParams(window.location.search).get("open");
  if (["messages", "groups", "notifications"].includes(requestedView)) setView(requestedView);
  window.clearInterval(state.feedTimer);
  state.feedTimer = window.setInterval(() => {
    if (document.visibilityState === "visible") {
      loadFeed().catch((error) => showStatus(getError(error, "Could not refresh the family feed."), true));
      loadFriendships().catch((error) => showStatus(getError(error, "Could not refresh friends."), true));
      loadStories().catch((error) => showStatus(getError(error, "Could not refresh family stories."), true));
      loadNotes().catch((error) => showStatus(getError(error, "Could not refresh family notes."), true));
      loadConversations().catch((error) => showStatus(getError(error, "Could not refresh conversations."), true));
      loadLiveSessions().catch((error) => showLiveStatus(getError(error, "Could not refresh live sessions."), true));
    } else if (phoneNotificationsEnabled()) {
      loadFeed().catch((error) => console.warn("Could not check for new family reactions:", error));
      loadConversations().catch((error) => console.warn("Could not check for new family messages:", error));
    }
  }, 20000);
  window.clearInterval(state.incomingTimer);
  state.incomingTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" || phoneNotificationsEnabled()) pollIncomingCalls();
  }, 10000);
}

initializeFamilyHome();
