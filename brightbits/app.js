(function () {
  "use strict";

  var D = window.BB_DATA;
  var API = window.BB_API;
  var KEY = "brightbits.v1";
  var SYNC_KEYS = ["onboarded", "profile", "stashes", "liked", "history", "journeys", "badges", "theme", "look", "buddy", "xp", "sparks", "levelSeen", "freezes", "frozenDays", "daily"];
  var FREE_STASH_LIMIT = 3;
  var FREE_SAVE_LIMIT = 25;
  var FREE_HISTORY_DAYS = 3;
  var $app = document.getElementById("app");
  var $tabbar = document.getElementById("tabbar");
  var $modal = document.getElementById("modal-root");
  var $toast = document.getElementById("toast");

  // ---------- State ----------
  function defaultState() {
    return {
      onboarded: false,
      profile: { name: "", age: "", goals: [], topics: [], challenge: "", minutes: 10, answers: {}, styles: [], picture: "", energy: "", reasons: [], books: {} },
      stashes: [
        { id: "st-fav", name: "Favourites", emoji: "⭐", ideaIds: [] },
        { id: "st-later", name: "Read later", emoji: "🔖", ideaIds: [] }
      ],
      liked: [],
      history: {}, // "YYYY-MM-DD" -> [ideaId]
      custom: [],
      following: [],
      journeys: {}, // journeyId -> { done: [dayIndex] }
      badges: [],
      pro: null, // { plan, since, trialEnds }
      theme: "auto",
      look: "auto", // auto | calm | bright (auto follows the age group)
      // Game layer
      buddy: { name: "Bit", color: "mango", stage: 0, hat: null, neck: null, back: null, owned: [] },
      xp: 0,
      sparks: 30, // welcome gift
      levelSeen: 1,
      freezes: 0,
      frozenDays: [],
      daily: { date: "", counts: {}, claimed: [] }
    };
  }
  var state = load();
  // Server mode only: the signed-in account, and shared community data.
  var account = null; // { user, subscription }
  var community = { ideas: [], users: {}, followers: {} };

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = Object.assign(defaultState(), JSON.parse(raw));
        s.profile = Object.assign(defaultState().profile, s.profile);
        s.buddy = Object.assign(defaultState().buddy, s.buddy);
        return s;
      }
    } catch (e) { /* storage unavailable */ }
    return defaultState();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
    if (API.online && account) API.saveState(syncable(state));
  }
  function syncable(s) {
    var out = {};
    SYNC_KEYS.forEach(function (k) { out[k] = s[k]; });
    return out;
  }
  // Server responses are the source of truth for progress, follows and Pro status.
  function applyServer(me) {
    account = { user: me.user, subscription: me.subscription };
    var theme = state.theme;
    state = Object.assign(defaultState(), me.state || {});
    state.profile = Object.assign(defaultState().profile, state.profile);
    state.buddy = Object.assign(defaultState().buddy, state.buddy);
    if (!me.state || !me.state.theme) state.theme = theme;
    state.following = me.following || [];
    state.custom = [];
    var sub = me.subscription;
    state.pro = me.pro ? { plan: sub.plan, since: 0, trialEnds: sub.trialEnd || sub.currentPeriodEnd, provider: sub.provider, status: sub.status, cancelAtPeriodEnd: sub.cancelAtPeriodEnd } : null;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }
  function refreshMe() {
    return API.me().then(function (me) { applyServer(me); return me; });
  }
  function loadCommunity() {
    if (!API.online) return Promise.resolve();
    return API.ideas().then(function (r) { community = r; }).catch(function () { /* keep what we have */ });
  }
  API.onSyncError(function (e) {
    toast(e.status === 402 ? "🔒 " + e.message + " — go Pro for unlimited" : "Couldn't sync: " + e.message);
    if (e.status === 402 || e.status === 400) refreshMe().then(rerenderKeepScroll, function () {});
  });

  // ---------- Helpers ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function byId(list, id) { return list.find(function (x) { return x.id === id; }); }
  function topic(id) { return byId(D.topics, id) || { id: id, name: id, emoji: "✨", color: "#ff6b3d" }; }
  function source(id) { return byId(D.sources, id); }
  function journey(id) { return byId(D.journeys, id); }
  function allIdeas() { return D.ideas.concat(API.online ? community.ideas : state.custom); }
  function idea(id) { return byId(allIdeas(), id); }
  function myId() { return account ? account.user.id : "me"; }
  function myIdeas() { return allIdeas().filter(function (i) { return i.curator === "me" || (account && i.curator === account.user.id); }); }
  function me() {
    var u = account && account.user;
    var n = (u && u.name) || state.profile.name || "You";
    return { id: "me", name: n, handle: (u && u.handle) || n.toLowerCase().replace(/[^a-z0-9]/g, "") || "you", bio: (u && u.bio) || "Growing a little every day.", color: "var(--accent)", followers: u ? u.followers : 0 };
  }
  var USER_COLORS = ["#ef476f", "#3a86ff", "#ff7b00", "#2ec27e", "#9b5de5", "#17c3b2"];
  function curator(id) {
    if (id === "me" || (account && id === account.user.id)) return me();
    var seed = byId(D.curators, id);
    if (seed) return seed;
    var u = community.users[id];
    return u ? Object.assign({ color: USER_COLORS[hash(id) % USER_COLORS.length] }, u, { followers: 0 }) : null;
  }
  // Seed curators have a baseline audience; real follows from the server (or this device) add to it.
  function followerCount(c) {
    if (c.id === "me") return c.followers;
    var real = API.online ? (community.followers[c.id] || 0) : (state.following.indexOf(c.id) >= 0 ? 1 : 0);
    return (c.followers || 0) + real;
  }
  function ideaCurator(i) {
    if (i.curator) return curator(i.curator);
    var s = source(i.source);
    return s ? curator(s.curator) : null;
  }
  function isPro() { return !!state.pro; }
  function compact(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k" : String(n); }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function isMine(i) { return i.curator === "me" || (!!account && i.curator === account.user.id); }
  function saveCount(i) { return (isMine(i) || !byId(D.ideas, i.id) ? 0 : 120 + (hash(i.id) % 4700)) + (isStashed(i.id) ? 1 : 0); }
  function likeCount(i) { return (isMine(i) || !byId(D.ideas, i.id) ? 0 : 40 + (hash(i.id + "l") % 1900)) + (state.liked.indexOf(i.id) >= 0 ? 1 : 0); }

  function readSet() {
    var s = {};
    Object.keys(state.history).forEach(function (k) { state.history[k].forEach(function (id) { s[id] = true; }); });
    return s;
  }
  function dailyGoal() { return Math.max(3, Math.round(state.profile.minutes / 2)); }
  function todayCount() { return (state.history[dayKey()] || []).length; }
  function hitGoal(key) { return (state.history[key] || []).length >= dailyGoal(); }
  // A day keeps the streak alive if the goal was hit or a streak freeze covered it.
  function dayOk(key) { return hitGoal(key) || (state.frozenDays || []).indexOf(key) >= 0; }
  function streak() {
    var n = 0, d = new Date();
    if (!dayOk(dayKey(d))) d = addDays(d, -1); // today still in progress
    while (dayOk(dayKey(d))) { if (hitGoal(dayKey(d))) n++; d = addDays(d, -1); }
    return n;
  }
  function stashedTotal() { return state.stashes.reduce(function (a, s) { return a + s.ideaIds.length; }, 0); }
  function isStashed(id) { return state.stashes.some(function (s) { return s.ideaIds.indexOf(id) >= 0; }); }

  // Deterministic shuffle so picks are stable for a given day.
  function seeded(seed) {
    var h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
  }
  function myTopics() { return state.profile.topics.length ? state.profile.topics : D.topics.map(function (t) { return t.id; }); }
  function todaysPicks() {
    var topics = myTopics();
    var today = state.history[dayKey()] || [];
    var read = readSet();
    var rnd = seeded(dayKey() + topics.join());
    var pool = D.ideas.filter(function (i) { return topics.indexOf(i.topic) >= 0; })
      .map(function (i) { return [rnd(), i]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
    var picks = today.map(idea).filter(Boolean).slice(0, dailyGoal());
    var fresh = pool.filter(function (i) { return !read[i.id]; });
    var rest = fresh.length ? fresh : pool;
    for (var k = 0; picks.length < dailyGoal() && k < rest.length; k++) {
      if (picks.indexOf(rest[k]) < 0) picks.push(rest[k]);
    }
    return picks;
  }
  // "For you" ranking: your topics first, everything else mixed in lower.
  function forYou() {
    var topics = myTopics(), rnd = seeded("fy" + dayKey() + topics.join()), read = readSet();
    return allIdeas().map(function (i) {
      var score = rnd() * (topics.indexOf(i.topic) >= 0 ? 1 : 0.4) * (read[i.id] ? 0.5 : 1) * ((state.profile.books || {})[i.source] ? 1.4 : 1);
      return [score, i];
    }).sort(function (a, b) { return b[0] - a[0]; }).map(function (x) { return x[1]; });
  }
  function followingFeed() {
    return allIdeas().filter(function (i) { var c = ideaCurator(i); return c && state.following.indexOf(c.id) >= 0; })
      .sort(function (a, b) { return hash(b.id + dayKey()) - hash(a.id + dayKey()); });
  }

  function markRead(id) {
    var k = dayKey();
    state.history[k] = state.history[k] || [];
    if (state.history[k].indexOf(id) >= 0) return false;
    var before = hitGoal(k);
    state.history[k].push(id);
    bump("read");
    var it = idea(id);
    if (it && myTopics().indexOf(it.topic) < 0) bump("newtopic");
    gain(10, 2);
    if (!before && hitGoal(k)) {
      gain(50, 10, false);
      celebrate({ kicker: "Daily goal", title: streak() + "-day streak! 🔥", text: state.buddy.name + " did a happy dance. +50 XP, +10 💎", mood: "excited" });
      checkEvolution();
    }
    save();
    checkBadges();
    return true;
  }
  function toggleLike(id) {
    var i = state.liked.indexOf(id);
    if (i >= 0) state.liked.splice(i, 1); else { state.liked.push(id); bump("like"); gain(2, 0, false); }
    save(); checkBadges();
    return i < 0;
  }
  function toggleFollow(cid) {
    var i = state.following.indexOf(cid), on = i < 0;
    if (on) { state.following.push(cid); bump("follow"); }
    else state.following.splice(i, 1);
    if (API.online && account) {
      community.followers[cid] = Math.max(0, (community.followers[cid] || 0) + (on ? 1 : -1));
      API.follow(cid, on).catch(function (e) {
        toast("Couldn't update follow: " + e.message);
        refreshMe().then(loadCommunity).then(rerenderKeepScroll, function () {});
      });
    }
    save(); checkBadges();
    return on;
  }

  // ---------- Badges ----------
  var BADGES = [
    { id: "first", emoji: "🌱", name: "First idea", desc: "Read your first idea", test: function () { return Object.keys(readSet()).length >= 1; } },
    { id: "goal", emoji: "🎯", name: "Goal getter", desc: "Hit your daily goal", test: function () { return Object.keys(state.history).some(hitGoal); } },
    { id: "streak3", emoji: "🔥", name: "On fire", desc: "3-day streak", test: function () { return streak() >= 3; } },
    { id: "streak7", emoji: "⚡", name: "Unstoppable", desc: "7-day streak", test: function () { return streak() >= 7; } },
    { id: "reader50", emoji: "📚", name: "Bookworm", desc: "Read 50 ideas", test: function () { return Object.keys(readSet()).length >= 50; } },
    { id: "collector", emoji: "📌", name: "Collector", desc: "Stash 10 ideas", test: function () { return stashedTotal() >= 10; } },
    { id: "social", emoji: "🤝", name: "Networker", desc: "Follow 3 curators", test: function () { return state.following.length >= 3; } },
    { id: "creator", emoji: "✍️", name: "Creator", desc: "Publish an idea", test: function () { return myIdeas().length >= 1; } },
    { id: "journey", emoji: "🏁", name: "Finisher", desc: "Complete a journey", test: function () { return D.journeys.some(function (j) { return journeyDone(j) === j.days.length; }); } }
  ];
  function checkBadges() {
    BADGES.forEach(function (b) {
      if (state.badges.indexOf(b.id) < 0 && b.test()) {
        state.badges.push(b.id); save();
        setTimeout(function () { toast(b.emoji + " Badge unlocked: " + b.name); }, 900);
      }
    });
  }

  // ---------- Game: XP, sparks, quests, buddy ----------
  var BB = window.BB_BUDDY;
  function levelFor(xp) { return Math.floor(Math.sqrt(xp / 25)) + 1; }
  function xpAt(lvl) { return 25 * (lvl - 1) * (lvl - 1); }
  function level() { return levelFor(state.xp); }
  function daily() {
    if (!state.daily || state.daily.date !== dayKey()) state.daily = { date: dayKey(), counts: {}, claimed: [] };
    return state.daily;
  }
  function bump(key, n) { var d = daily(); d.counts[key] = (d.counts[key] || 0) + (n || 1); }

  var QUESTS = [
    { id: "read", icon: "📖", tint: "#ffe9a8", reward: 20, key: "read", target: function () { return dailyGoal(); }, text: function (n) { return "Read " + n + " ideas"; } },
    { id: "stash", icon: "📌", tint: "#ffd6e6", reward: 10, key: "stash", target: function () { return 1; }, text: function () { return "Stash an idea you love"; } },
    { id: "like", icon: "❤️", tint: "#ffdcc9", reward: 10, key: "like", target: function () { return 2; }, text: function (n) { return "Like " + n + " ideas"; } },
    { id: "journey", icon: "🧭", tint: "#cde6ff", reward: 25, key: "journey", target: function () { return 1; }, text: function () { return "Finish a journey day"; } },
    { id: "quiz", icon: "🧠", tint: "#e5dbff", reward: 20, key: "quiz", target: function () { return 1; }, text: function () { return "Ace a recall quiz"; } },
    { id: "follow", icon: "🤝", tint: "#c8f5e5", reward: 10, key: "follow", target: function () { return 1; }, text: function () { return "Follow a curator"; } },
    { id: "newtopic", icon: "🌍", tint: "#c8f5e5", reward: 15, key: "newtopic", target: function () { return 1; }, text: function () { return "Read outside your topics"; } }
  ];
  // Reading is always a quest; two more rotate daily.
  function todaysQuests() {
    var rnd = seeded("q" + dayKey()), rest = QUESTS.slice(1);
    if (state.following.length >= D.curators.length) rest = rest.filter(function (q) { return q.id !== "follow"; });
    rest = rest.map(function (q) { return [rnd(), q]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
    return [QUESTS[0], rest[0], rest[1]];
  }
  function questState(q) {
    var d = daily(), target = q.target(), have = Math.min(target, d.counts[q.key] || 0);
    return { have: have, target: target, done: have >= target, claimed: d.claimed.indexOf(q.id) >= 0 };
  }

  var popOffset = 0;
  function xpPop(text) {
    var el = document.createElement("div");
    el.className = "xp-pop";
    el.textContent = text;
    el.style.left = "50%";
    el.style.top = (reader ? 68 : 58) - popOffset * 6 + "%";
    popOffset = (popOffset + 1) % 3;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 1200);
  }
  function gain(xp, sparks, pop) {
    state.xp += xp;
    state.sparks += sparks || 0;
    if (pop !== false) xpPop("+" + xp + " XP" + (sparks ? "  +" + sparks + " 💎" : ""));
    checkLevel();
  }

  function buddyStage() { return state.buddy.stage || 0; }
  function buddySvg(size, mood, extra) {
    var b = state.buddy;
    return BB.svg(Object.assign({ stage: buddyStage(), color: b.color, hat: b.hat, neck: b.neck, back: b.back, mood: mood || buddyMood(), size: size, label: b.name }, extra || {}));
  }
  function buddyMood() {
    var done = todayCount(), h = new Date().getHours();
    if (done >= dailyGoal()) return "excited";
    if (done > 0) return "happy";
    if (Object.keys(state.history).length && !dayOk(dayKey(addDays(new Date(), -1))) && buddyStage() > 0) return "sad";
    return h >= 21 || h < 6 ? "sleepy" : "happy";
  }
  function nextStage() { return BB.STAGES[buddyStage() + 1] || null; }
  function pick(arr, seed) { return arr[Math.abs(hash(String(seed))) % arr.length]; }
  function buddyLine(random) {
    var n = state.buddy.name, done = todayCount(), goal = dailyGoal(), left = goal - done, st = streak(), nx = nextStage(), mood = buddyMood();
    var seed = random ? Math.random() : dayKey() + done;
    if (random) {
      return pick([
        "Fun fact: your brain remembers more when you explain things out loud. Tell someone one idea today!",
        "Hehe, that tickles! 😆",
        "Did you know? Spacing out learning beats cramming. That's why we do a few ideas a day.",
        "I'm saving up for the " + pick(["cowboy hat", "hero cape", "headphones", "halo"], dayKey()) + ". Hint, hint 👀",
        "Every idea you read is a snack for my brain 🍪",
        "If we keep going, I'll be a " + (nx ? nx.name : "legend forever") + " soon!",
        "Boop! Ready for one more idea?"
      ], seed);
    }
    if (buddyStage() === 0) return done ? "I felt that! " + left + " more idea" + (left === 1 ? "" : "s") + " and I'll hatch 🥚✨" : "Hi, I'm " + n + "! I'm still in my shell. Hit today's goal and I'll hatch 🥚";
    if (mood === "excited") return pick(["We did it! Daily goal smashed 🎉", "Day " + st + " of our streak! I can feel myself growing…", "Goal done! Want to try a quiz for bonus 💎?", "You're on fire. Literally, look at that streak 🔥"], seed);
    if (mood === "sad") return pick(["I missed you yesterday… shall we start a fresh streak today?", "Our streak slipped. One idea and I'll be smiling again 🥺"], seed);
    if (mood === "sleepy") return pick(["*yawn* … one tiny idea before bed?", "Zzz… oh! Just " + left + " ideas and we keep the streak 😴"], seed);
    if (done) return pick(["Ooh, " + left + " more to go. I'm cheering!", "Keep going! " + left + " left and the streak lives on 🔥", "That last one was good. " + left + " to go!"], seed);
    if (nx && st > 0) return "Only " + (nx.days - st) + " more streak day" + (nx.days - st === 1 ? "" : "s") + " until I become a " + nx.name + "!";
    return pick(["Morning! Today's ideas look juicy 🍊", "Ready when you are. " + goal + " ideas today?", "Let's grow a little today 🌱"], seed);
  }

  var celebrations = [];
  function celebrate(c) {
    celebrations.push(c);
    if (celebrations.length === 1) setTimeout(showCelebration, 350);
  }
  function showCelebration() {
    var c = celebrations[0];
    if (!c || document.getElementById("celebrate")) return;
    var root = document.createElement("div");
    root.className = "celebrate-root";
    root.id = "celebrate";
    root.innerHTML = '<div class="celebrate-card" role="dialog" aria-modal="true" aria-label="' + esc(c.title) + '"><span class="kicker">' + esc(c.kicker) + "</span>" +
      (c.art || buddySvg(190, c.mood || "excited")) + "<h2>" + esc(c.title) + "</h2><p>" + esc(c.text) + "</p>" +
      (c.unlocks && c.unlocks.length ? '<div class="unlocks">' + c.unlocks.map(function (u) { return "<span>" + esc(u) + "</span>"; }).join("") + "</div>" : "") +
      '<button class="btn" data-act="celebrate-ok">' + esc(c.cta || "Yay!") + "</button></div>";
    document.body.appendChild(root);
    root.querySelector("button").focus();
    BB.confetti();
  }
  function checkLevel() {
    var L = level(), from = state.levelSeen || 1;
    if (L <= from) return;
    state.levelSeen = L;
    var bonus = 20 * (L - from);
    state.sparks += bonus;
    var unlocks = BB.ITEMS.filter(function (it) { return it.level > from && it.level <= L; }).map(function (it) { return it.emoji + " " + it.name; })
      .concat(Object.keys(BB.COLORS).filter(function (k) { var c = BB.COLORS[k]; return c.level > from && c.level <= L; }).map(function (k) { return "🎨 " + BB.COLORS[k].name; }));
    celebrate({ kicker: "Level up!", title: "Level " + L, text: state.buddy.name + " learned something new. +" + bonus + " 💎" + (unlocks.length ? " and new stuff in the shop:" : ""), unlocks: unlocks, mood: "excited" });
  }
  function checkEvolution() {
    var st = BB.stageFor(streak()), from = buddyStage();
    if (st <= from) return;
    state.buddy.stage = st;
    var to = BB.STAGES[st];
    var b = state.buddy;
    var art = '<div class="evo">' + BB.svg({ stage: from, color: b.color, size: 110, mood: "happy" }).replace('class="bb-buddy', 'class="from bb-buddy') +
      '<span style="font-size:28px">➜</span>' + BB.svg({ stage: st, color: b.color, hat: b.hat, neck: b.neck, back: b.back, size: 170, mood: "excited" }) + "</div>";
    celebrate({ kicker: from === 0 ? "It's hatching!" : "Evolution!", title: b.name + " is now a " + to.name + "!", text: to.blurb, art: art, cta: "Amazing!" });
    save();
  }
  // Spend streak freezes automatically to cover missed days right before an active streak.
  function applyFreezes() {
    if (!state.freezes) return;
    var y = addDays(new Date(), -1), missed = [];
    while (!dayOk(dayKey(y)) && missed.length <= state.freezes) { missed.push(dayKey(y)); y = addDays(y, -1); }
    if (!missed.length || missed.length > state.freezes || !hitGoal(dayKey(y))) return;
    state.frozenDays = state.frozenDays.concat(missed).slice(-400);
    state.freezes -= missed.length;
    save();
    celebrate({ kicker: "Streak saved!", title: "❄️ Freeze used", text: state.buddy.name + " kept your " + streak() + "-day streak alive while you were away.", mood: "happy", cta: "Phew, thanks!" });
  }

  function buddyHero() {
    var L = level(), lo = xpAt(L), hi = xpAt(L + 1);
    return '<div class="buddy-hero"><button class="buddy-btn" data-act="buddy-tap" aria-label="Pat ' + esc(state.buddy.name) + '">' + buddySvg(104) + "</button>" +
      '<div class="bubble" id="buddy-bubble">' + esc(buddyLine()) + "</div>" +
      '<div class="stats"><span class="chip-stat">🔥 ' + streak() + '</span><span class="chip-stat">⚡ Lv ' + L + '</span><span class="chip-stat">💎 ' + state.sparks + "</span>" +
      (state.freezes ? '<span class="chip-stat">❄️ ' + state.freezes + "</span>" : "") + "</div>" +
      '<div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="' + (hi - lo) + '" aria-valuenow="' + (state.xp - lo) + '"><i style="width:' + ((state.xp - lo) / (hi - lo)) * 100 + '%"></i></div>' +
      '<div class="xp-label"><span>' + esc(state.buddy.name) + " · " + BB.STAGES[buddyStage()].name + "</span><span>" + (state.xp - lo) + " / " + (hi - lo) + " XP</span></div></div>";
  }
  function questsCard() {
    var qs = todaysQuests(), claimedAll = qs.every(function (q) { return questState(q).claimed; });
    return '<div class="quests"><div class="quests-head"><h2>Daily quests</h2><span class="small muted">' + (claimedAll ? "All done! 🎉" : "Resets at midnight") + "</span></div>" +
      qs.map(function (q) {
        var st = questState(q);
        return '<div class="quest ' + (st.done ? "done " : "") + (st.claimed ? "claimed" : "") + '"><span class="q-icon" style="--q:' + q.tint + '">' + (st.claimed ? "✅" : q.icon) + "</span>" +
          "<div><b>" + esc(q.text(st.target)) + '</b><div class="qbar"><i style="width:' + (st.have / st.target) * 100 + '%"></i></div></div>' +
          (st.done && !st.claimed ? '<button class="btn small sun claim" data-act="claim-quest" data-id="' + q.id + '">Claim 💎' + q.reward + "</button>"
            : '<span class="reward">' + (st.claimed ? "Claimed" : st.have + "/" + st.target + " · 💎" + q.reward) + "</span>") + "</div>";
      }).join("") + "</div>";
  }

  // ---------- Journeys ----------
  function journeyDone(j) { return ((state.journeys[j.id] || {}).done || []).length; }
  function journeyLocked(j) { return j.pro && !isPro(); }
  function activeJourney() {
    return D.journeys.find(function (j) { var n = journeyDone(j); return state.journeys[j.id] && n < j.days.length; });
  }
  function completeJourneyDay(jid, idx) {
    var js = state.journeys[jid] = state.journeys[jid] || { done: [] };
    if (js.done.indexOf(idx) < 0) { js.done.push(idx); bump("journey"); gain(30, 8); }
    save(); checkBadges();
  }

  // ---------- UI helpers ----------
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { $toast.classList.remove("show"); }, 2200);
  }
  function ring(pct, size, stroke) {
    var r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--surface-2)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="' + stroke +
      '" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + c * (1 - Math.min(1, pct)) + '" style="transition:stroke-dashoffset .4s"/></svg>';
  }
  function avatar(c, size) {
    size = size || 32;
    return '<span class="av" style="width:' + size + "px;height:" + size + "px;font-size:" + Math.round(size * 0.42) + "px;background:" + c.color + '">' + esc(c.name.charAt(0).toUpperCase()) + "</span>";
  }
  function proTag() { return '<span class="pro-tag">PRO</span>'; }
  function applyTheme() {
    if (state.theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", state.theme);
    document.documentElement.setAttribute("data-look", resolvedLook());
  }
  // Bright for 18–34, calm for 35+, unless the person picks one in Settings.
  var YOUNG_AGES = ["18–24", "25–34"];
  function resolvedLook() {
    if (state.look === "calm" || state.look === "bright") return state.look;
    var age = (!state.onboarded && ob && ob.draft && ob.draft.age) || state.profile.age;
    return YOUNG_AGES.indexOf(age) >= 0 ? "bright" : "calm";
  }
  function requirePro(reason) {
    if (isPro()) return true;
    paywallReason = reason || "";
    location.hash = "#/pro";
    return false;
  }

  // ---------- Audio (Pro): browser text-to-speech ----------
  var speaking = null;
  function canSpeak() { return "speechSynthesis" in window; }
  function speak(i, onEnd) {
    stopSpeak();
    if (!canSpeak()) { toast("Audio isn't supported in this browser"); return; }
    var u = new SpeechSynthesisUtterance(i.title + ". " + i.body);
    u.rate = 1;
    u.onend = function () { speaking = null; if (onEnd) onEnd(); };
    speaking = i.id;
    speechSynthesis.speak(u);
  }
  function stopSpeak() { speaking = null; if (canSpeak()) speechSynthesis.cancel(); }

  // ---------- Onboarding (growth-plan quiz) ----------
  // A sectioned funnel: Profile → Personality → Personalize, with feedback cards after answers
  // and short buddy screens between sections.
  var ob = { step: 0, draft: null, bookIdx: 0, pause: null };
  var SECTIONS = ["Profile", "Personality", "Personalize"];
  var STEPS = [
    { id: "welcome" },
    { id: "age", section: 0 },
    { id: "hello", section: 0, inter: true },
    { id: "goals", section: 0 },
    { id: "topics", section: 0 },
    { id: "topicsYay", section: 0, inter: true },
    { id: "frustration", section: 1 },
    { id: "s_unfinished", section: 1, statement: "unfinished" },
    { id: "styles", section: 1 },
    { id: "stylesYay", section: 1, inter: true },
    { id: "s_scroll", section: 1, statement: "scroll" },
    { id: "picture", section: 1 },
    { id: "s_decide", section: 1, statement: "decide" },
    { id: "energy", section: 1 },
    { id: "books", section: 2 },
    { id: "booksYay", section: 2, inter: true },
    { id: "reasons", section: 2 },
    { id: "minutes", section: 2 },
    { id: "name", section: 2 },
    { id: "craft" },
    { id: "ready" },
    { id: "signup" }
  ];
  function stepIdx(id) { for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return i; return 0; }
  function curStep() { return typeof ob.step === "number" ? STEPS[ob.step] : { id: ob.step }; }

  var AGES = ["18–24", "25–34", "35–44", "45–54", "55+"];
  var STATEMENTS = {
    unfinished: { text: "I often start things but struggle to finish them.",
      yes: { t: "You're in good company.", d: "Most people feel this way sometimes. Small daily wins are how we'll change it.", e: "🤝" },
      no: { t: "Great follow-through.", d: "We'll keep sessions short so finishing stays easy.", e: "💪" } },
    scroll: { text: "I spend more time scrolling than I'd like to.",
      yes: { t: "Let's swap the scroll.", d: "Your daily ideas take less time than a coffee break and leave you with something worth keeping.", e: "☕" },
      no: { t: "Nice discipline.", d: "We'll make the minutes you do spend count.", e: "🎯" } },
    decide: { text: "I often find it hard to make decisions quickly.",
      yes: { t: "Decision paralysis is real.", d: "We'll introduce frameworks that make choices clearer and faster.", e: "🧭" },
      no: { t: "Decisive minds, welcome.", d: "We'll add ideas on judgement and bias to keep your calls sharp.", e: "⚖️" } }
  };
  var FRUSTRATIONS = [
    { id: "overwhelm", emoji: "🌊", label: "Information overload", fb: { t: "Less, but better.", d: "Each day you get a handful of ideas, not a firehose.", e: "🌿" } },
    { id: "focus", emoji: "📱", label: "Notifications and distraction", fb: { t: "Calm by design.", d: "Short, focused sessions with nothing to scroll past.", e: "🔕" } },
    { id: "time", emoji: "⏰", label: "No time for long content", fb: { t: "Made for busy days.", d: "Each idea takes about a minute to read.", e: "⏱️" } },
    { id: "forget", emoji: "🧠", label: "Forgetting what I read", fb: { t: "We'll help it stick.", d: "Quick recall quizzes and stashes bring ideas back when it matters.", e: "📌" } },
    { id: "unclear", emoji: "🧭", label: "Unclear what to learn next", fb: { t: "We'll guide you.", d: "Guided journeys give you a clear next step every day.", e: "🗺️" } },
    { id: "boring", emoji: "📚", label: "Books feel long and slow", fb: { t: "The best parts, first.", d: "Key ideas from whole books in a few minutes.", e: "✨" } }
  ];
  var STYLES = [
    { id: "summaries", emoji: "📝", label: "Quick text summaries" },
    { id: "audio", emoji: "🎧", label: "Listening on the go" },
    { id: "practical", emoji: "✅", label: "Practical, step-by-step" },
    { id: "stories", emoji: "📖", label: "Stories and examples" },
    { id: "visual", emoji: "👁️", label: "Visual explanations" },
    { id: "bites", emoji: "🧩", label: "Bite-sized chunks" }
  ];
  var PICTURE = [
    { id: "big", emoji: "🔭", label: "Big-picture", fb: { t: "You like to connect the dots.", d: "We'll show how ideas from psychology apply to work, money and family life.", e: "🔗" } },
    { id: "detail", emoji: "🔍", label: "Detail-oriented", fb: { t: "You like to go deep.", d: "We'll favour practical ideas you can use straight away.", e: "🛠️" } }
  ];
  var ENERGY = [
    { id: "morning", emoji: "☕", label: "Morning coffee", fb: { t: "Morning minds are fresh minds.", d: "We'll have an idea ready to set the tone for your day.", e: "🌅" } },
    { id: "commute", emoji: "🚆", label: "During my commute", fb: { t: "Travel time, well spent.", d: "One-minute reads and audio fit any journey.", e: "🎧" } },
    { id: "lunch", emoji: "🥪", label: "Lunch break", fb: { t: "A midday reset.", d: "A few ideas over lunch beats another scroll.", e: "🍃" } },
    { id: "evening", emoji: "🛋️", label: "In the evening", fb: { t: "Wind down with ideas.", d: "Calm, reflective reads to end the day.", e: "🌙" } }
  ];
  var REASONS = [
    { id: "promotion", emoji: "📈", label: "Getting a promotion" },
    { id: "business", emoji: "🚀", label: "Starting or growing a business" },
    { id: "leading", emoji: "🧭", label: "Leading a team" },
    { id: "relationships", emoji: "❤️", label: "Stronger relationships" },
    { id: "parenting", emoji: "👨‍👩‍👧", label: "Parenting" },
    { id: "health", emoji: "🌿", label: "Health and energy" },
    { id: "money", emoji: "💰", label: "A financial milestone" },
    { id: "retirement", emoji: "🏖️", label: "Planning for retirement" },
    { id: "change", emoji: "🔄", label: "A major life change" },
    { id: "studies", emoji: "🎓", label: "Doing well in studies or exams" },
    { id: "firstjob", emoji: "💼", label: "Landing my first job" },
    { id: "sidehustle", emoji: "🛠️", label: "A side project or hustle" },
    { id: "confidence", emoji: "🦁", label: "Building confidence" }
  ];
  var MINUTES = [
    { v: 5, label: "5 min / day", sub: "Casual" },
    { v: 10, label: "10 min / day", sub: "Regular" },
    { v: 15, label: "15 min / day", sub: "Serious" },
    { v: 20, label: "20+ min / day", sub: "Intense" }
  ];
  var TOPIC_YAY = {
    productivity: "Productivity is where small changes add up fastest. We'll start with habits you can try today.",
    mindfulness: "A calmer mind makes everything else easier. We'll mix in short, practical tools for stress.",
    psychology: "Understanding how your mind works pays off everywhere. Expect a few eye-openers.",
    money: "Money habits compound like interest. We'll keep it jargon-free and practical.",
    communication: "Better conversations improve work and home. We'll focus on what you can use this week.",
    health: "Energy is the foundation for everything else. We'll keep it simple and doable.",
    leadership: "Good leaders keep learning. We'll bring ideas you can use with your team.",
    creativity: "Creativity is a skill, not a gift. We'll help you practise it a little each day."
  };

  function choiceList(kind, items, selected, multi) {
    return '<div class="options">' + items.map(function (o) {
      var sel = multi ? selected.indexOf(o.id) >= 0 : selected === o.id;
      return optBtn(kind, o.id, o.emoji, o.label, sel, multi);
    }).join("") + "</div>";
  }
  function feedbackCard(fb) {
    return fb ? '<div class="feedback-card" role="status"><b>' + esc(fb.t) + '</b><span class="emo">' + fb.e + "</span><p>" + esc(fb.d) + "</p></div>" : "";
  }
  function cta(label, enabled) {
    return '<div class="spacer"></div><div class="ob-cta"><button class="btn block" data-act="ob-next"' + (enabled === false ? " disabled" : "") + ">" + (label || "Continue") + "</button></div>";
  }
  function obHeader(step) {
    var back = ob.step > 0 && step.id !== "craft" ? '<button class="back" data-act="ob-back">← Back</button>' : "<span></span>";
    var h = '<div class="ob-head">' + back + '<span class="brand"><span class="dot">✦</span>Brightbits</span><span></span></div>';
    if (step.section === undefined) return h;
    var segs = SECTIONS.map(function (name, si) {
      var idxs = STEPS.map(function (x, i) { return x.section === si ? i : -1; }).filter(function (i) { return i >= 0; });
      var first = idxs[0], last = idxs[idxs.length - 1];
      var frac = ob.step > last ? 1 : ob.step < first ? 0 : (ob.step - first) / (last - first + 1);
      return '<div class="seg ' + (ob.step > last ? "done" : si === step.section ? "active" : "") + '"><i style="width:' + Math.round(frac * 100) + '%"></i></div>';
    }).join("");
    return h + '<div class="seg-progress" aria-label="Section ' + (step.section + 1) + " of 3: " + SECTIONS[step.section] + '">' + segs + '</div><div class="ob-label">' + SECTIONS[step.section] + "</div>";
  }
  function obBooks(p) {
    var mine = p.topics.length ? p.topics : ["productivity", "psychology"];
    var list = D.sources.filter(function (s) { return mine.indexOf(s.topic) >= 0; });
    D.sources.forEach(function (s) { if (list.length < 4 && list.indexOf(s) < 0) list.push(s); });
    return list.slice(0, 4);
  }

  function renderOnboarding() {
    if (!ob.draft) {
      ob.draft = JSON.parse(JSON.stringify(state.profile));
      ["styles", "reasons"].forEach(function (k) { if (!Array.isArray(ob.draft[k])) ob.draft[k] = []; });
      if (!ob.draft.books || typeof ob.draft.books !== "object") ob.draft.books = {};
    }
    var p = ob.draft, step = curStep(), id = step.id, html = "";
    var body = function (inner) { return '<div class="ob-step ob-body">' + inner + "</div>"; };

    if (id === "welcome") {
      html = '<div class="ob-step ob-body welcome"><div class="ob-head"><span></span><span class="brand"><span class="dot">✦</span>Brightbits</span><span></span></div>' +
        '<h1 style="margin-top:18px">Swap <s>scrolling</s><br>for <span class="hl">learning</span></h1>' +
        '<p class="muted" style="text-align:center">Key ideas from the best books, articles and podcasts, in one-minute reads, arranged into a plan around your goals.</p>' +
        '<div class="welcome-buddies">' + BB.svg({ stage: 1, color: "mint", size: 84 }) + BB.svg({ stage: 3, color: "sky", size: 120, mood: "excited" }) + BB.svg({ stage: 5, color: "mango", size: 96 }) + "</div>" +
        '<p class="quote">“Ten minutes a day, and a buddy that grows with you.”</p>' +
        '<div class="spacer"></div><div class="ob-cta"><button class="btn block accent" data-act="ob-next">Build my growth plan</button>' +
        (API.online ? '<p style="text-align:center;margin:8px 0 0"><button class="link-btn" data-act="show-login">I already have an account</button></p>' : "") + "</div></div>";
      $app.innerHTML = html;
      return;
    }
    if (id === "age") {
      html = body('<h1>What\'s your age group?</h1><p class="lead">We pick ideas that fit your stage of life.</p><div class="tile-grid">' +
        AGES.map(function (a, i) {
          return '<button class="age-tile ' + (p.age === a ? "sel" : "") + '" data-act="pick" data-kind="age" data-id="' + a + '"' + (i === 4 ? ' style="grid-column:1/-1;min-height:96px"' : "") + ">" +
            (i < 4 ? BB.svg({ stage: i + 1, color: ["mint", "sky", "mango", "grape"][i], size: 66 }) : "") + "<span>Age " + a + "</span></button>";
        }).join("") + "</div>");
    } else if (step.inter) {
      var t = "", d = "", mood = "excited", st = 2, extra = "";
      if (id === "hello") { t = "Glad you're here!"; d = "I'm your learning buddy. A few quick questions and I'll build a plan around you."; st = 1; mood = "happy"; }
      if (id === "topicsYay") { t = "Smart choice!"; d = TOPIC_YAY[p.topics[0]] || "We'll build your plan around what matters to you."; st = 3; }
      if (id === "stylesYay") { t = "We'll match your style."; d = "Quick summaries, stories or audio: every idea takes about a minute. No marathon sessions required."; st = 3; mood = "happy"; }
      if (id === "booksYay") {
        var liked = obBooks(p).filter(function (b) { return p.books[b.id]; });
        t = liked.length ? "Great taste!" : "Noted!";
        d = liked.length ? "We'll start you with ideas from " + liked.map(function (b) { return "“" + b.title + "”"; }).slice(0, 2).join(" and ") + ", then widen your horizons." : "We'll show you a wider mix until we learn what you enjoy.";
        st = 4;
      }
      html = body('<div class="interstitial">' + BB.svg({ stage: st, color: state.buddy.color, size: 190, mood: mood }) + "<h1>" + esc(t) + "</h1><p>" + esc(d) + "</p></div>" + extra + cta("Continue"));
    } else if (id === "goals") {
      html = body("<h1>What do you want to work on?</h1><p class=\"lead\">Pick all that apply.</p>" +
        choiceList("goal", D.goals, p.goals, true) + cta("Continue", p.goals.length > 0));
    } else if (id === "topics") {
      if (!p.topics.length) p.goals.forEach(function (gid) { byId(D.goals, gid).topics.forEach(function (tp) { if (p.topics.indexOf(tp) < 0) p.topics.push(tp); }); });
      html = body('<h1>Choose the topics you\'d like to grow in</h1><p class="lead">Pick at least two. You can change them any time.</p><div class="options grid2">' +
        D.topics.map(function (tp) { return optBtn("topic", tp.id, tp.emoji, tp.name, p.topics.indexOf(tp.id) >= 0, true); }).join("") + "</div>" + cta("Continue", p.topics.length >= 2));
    } else if (id === "frustration") {
      var fr = byId(FRUSTRATIONS, p.challenge);
      html = body("<h1>What frustrates you most about learning today?</h1>" + choiceList("frustration", FRUSTRATIONS, p.challenge, false) + feedbackCard(fr && fr.fb) + cta("Continue", !!fr));
    } else if (step.statement) {
      var sd = STATEMENTS[step.statement], val = p.answers[step.statement];
      html = body('<p class="lead" style="margin-bottom:4px">Do you agree with this statement?</p><h1>“' + esc(sd.text) + '”</h1><div class="spacer"></div>' +
        (val ? feedbackCard(val >= 4 ? sd.yes : sd.no) : "") +
        '<div class="scale">' + [1, 2, 3, 4, 5].map(function (n) {
          return '<button data-act="answer" data-id="' + step.statement + '" data-v="' + n + '" class="' + (val === n ? "sel" : "") + '" aria-label="' + n + ' of 5">' + n + "</button>";
        }).join("") + '</div><div class="scale-legend"><span>Don\'t agree</span><span>Agree</span></div>' +
        '<div class="ob-cta"><button class="btn block" data-act="ob-next"' + (val ? "" : " disabled") + ">Continue</button></div>");
    } else if (id === "styles") {
      html = body("<h1>What learning styles work best for you?</h1><p class=\"lead\">Choose as many as you like.</p>" + choiceList("style", STYLES, p.styles, true) + cta("Continue", p.styles.length > 0));
    } else if (id === "picture") {
      var pc = byId(PICTURE, p.picture);
      html = body("<h1>Are you a big-picture or detail-oriented person?</h1>" + feedbackCard(pc && pc.fb) + choiceList("picture", PICTURE, p.picture, false) + cta("Continue", !!pc));
    } else if (id === "energy") {
      var en = byId(ENERGY, p.energy);
      html = body("<h1>When do you have the most energy for learning?</h1>" + feedbackCard(en && en.fb) + choiceList("energy", ENERGY, p.energy, false) + cta("Continue", !!en));
    } else if (id === "books") {
      var bk = obBooks(p)[ob.bookIdx], tpc = topic(bk.topic);
      html = body('<h1>Does this one sound interesting?</h1><p class="lead">' + (ob.bookIdx + 1) + " of 4</p>" +
        '<div class="book-card"><div class="book-cover" style="--topic:' + tpc.color + '"><small>' + tpc.emoji + " " + bk.type + "</small><b>" + esc(bk.title) + "</b><small>" + bk.minutes + ' min read</small></div>' +
        '<p class="muted">' + esc(D.ideas.filter(function (x) { return x.source === bk.id; })[0].title) + " and " + (D.ideas.filter(function (x) { return x.source === bk.id; }).length - 1) + " more ideas</p></div>" +
        '<div class="spacer"></div><div class="yesno"><button data-act="book" data-id="' + bk.id + '" data-v="0"><span class="x">✕</span>No</button><button data-act="book" data-id="' + bk.id + '" data-v="1"><span class="v">✓</span>Yes</button></div>');
    } else if (id === "reasons") {
      html = body("<h1>Is there a specific reason you want to grow right now?</h1><p class=\"lead\">Optional. Pick any that apply.</p>" + choiceList("reason", REASONS, p.reasons, true) + cta(p.reasons.length ? "Continue" : "Skip"));
    } else if (id === "minutes") {
      html = body("<h1>How much time can you give it each day?</h1><p class=\"lead\">Each idea takes about a minute. You can change this later.</p><div class=\"options\">" +
        MINUTES.map(function (m) {
          return '<button class="opt ' + (p.minutes === m.v ? "sel" : "") + '" data-act="minutes" data-v="' + m.v + '"><span class="emo">⏱️</span><span><b>' + m.label + '</b><br><span class="small muted">' + m.sub + " · " + Math.max(3, Math.round(m.v / 2)) + ' ideas a day</span></span><span class="check">' + (p.minutes === m.v ? "✓" : "") + "</span></button>";
        }).join("") + "</div>");
    } else if (id === "name") {
      var bd = state.buddy;
      html = body('<h1>Last thing: what should we call you?</h1>' +
        '<input class="text-input" id="ob-name" maxlength="30" placeholder="Your first name" value="' + esc(p.name) + '" autocomplete="given-name">' +
        '<div class="buddy-pick"><h2>Meet your learning buddy</h2><p class="small muted">It hatches when you hit your first daily goal, then grows as your streak grows.</p>' +
        BB.svg({ stage: 1, color: bd.color, size: 120, mood: "excited" }) +
        '<div class="swatches" role="radiogroup" aria-label="Buddy colour">' + ["mango", "bubblegum", "mint", "sky"].map(function (k) {
          var c = BB.COLORS[k];
          return '<button class="swatch ' + (bd.color === k ? "sel" : "") + '" role="radio" aria-checked="' + (bd.color === k) + '" aria-label="' + c.name + '" title="' + c.name + '" data-act="ob-color" data-id="' + k + '" style="background:radial-gradient(circle at 35% 30%,' + c.c[0] + "," + c.c[1] + " 60%," + c.c[2] + ')"></button>';
        }).join("") + "</div>" +
        '<input class="text-input" id="ob-buddy" maxlength="16" placeholder="Name your buddy" value="' + esc(bd.name) + '" aria-label="Buddy name"></div>' +
        cta("Create my plan"));
    } else if (id === "craft") {
      html = body('<div class="craft"><h1>We\'re crafting<span>your growth plan…</span></h1><div id="craft-rows">' +
        ["Goals", "Topics", "Content"].map(function (r, i) {
          return '<div class="craft-row" id="craft-' + i + '"><div class="top"><span>' + r + '</span><span class="pct">0%</span></div><div class="bar"><i></i></div></div>';
        }).join("") + '</div><div class="craft-tip">' + BB.svg({ stage: 0, color: state.buddy.color, size: 54 }) + '<span id="craft-tip">' + esc(state.buddy.name) + " is getting comfy in its shell…</span></div></div>");
    } else if (id === "ready") {
      html = renderPlan(p, true);
    } else if (id === "signup") {
      html = obHeader(step) + '<div class="ob-step"><h1>Create your account to save your plan</h1>' +
        '<p class="lead">🔒 Keep your plan, streak and buddy on every device. We never share your email.</p>' +
        '<form id="auth-form" data-mode="signup" novalidate>' +
        '<input class="text-input" name="name" maxlength="30" placeholder="First name" autocomplete="given-name" value="' + esc(p.name) + '">' +
        '<input class="text-input" name="email" type="email" required placeholder="Email" autocomplete="email">' +
        '<input class="text-input" name="password" type="password" required minlength="8" placeholder="Password (8+ characters)" autocomplete="new-password">' +
        '<p class="form-error" id="auth-err" role="alert"></p>' +
        '<button class="btn block" type="submit">Continue with email</button></form>' +
        '<p style="text-align:center"><button class="link-btn" data-act="show-login">I already have an account</button></p></div>';
      $app.innerHTML = html;
      document.getElementById("auth-form").addEventListener("submit", submitAuth);
      return;
    } else if (id === "login") {
      html = '<div class="ob-step"><div class="ob-head"><button class="back" data-act="ob-restart">← Back</button><span class="brand"><span class="dot">✦</span>Brightbits</span><span></span></div><h1>Welcome back</h1><p class="lead">Log in to pick up where you left off.</p>' +
        '<form id="auth-form" data-mode="login" novalidate>' +
        '<input class="text-input" name="email" type="email" required placeholder="Email" autocomplete="email">' +
        '<input class="text-input" name="password" type="password" required placeholder="Password" autocomplete="current-password">' +
        '<p class="form-error" id="auth-err" role="alert"></p>' +
        '<button class="btn block" type="submit">Log in</button></form>' +
        '<p style="text-align:center"><button class="link-btn" data-act="ob-restart">New here? Build your growth plan</button></p></div>';
      $app.innerHTML = html;
      document.getElementById("auth-form").addEventListener("submit", submitAuth);
      return;
    }
    $app.innerHTML = obHeader(step) + html;
    if (id === "name") { var n = document.getElementById("ob-name"); n.addEventListener("keydown", function (e) { if (e.key === "Enter") act("ob-next"); }); }
    if (id === "craft") runCraft();
  }

  function submitAuth(e) {
    e.preventDefault();
    var f = e.target, mode = f.dataset.mode, err = document.getElementById("auth-err"), btn = f.querySelector("button[type=submit]");
    var email = f.email.value.trim(), password = f.password.value;
    err.textContent = "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter a valid email."; return; }
    if (mode === "signup" && password.length < 8) { err.textContent = "Password must be at least 8 characters."; return; }
    btn.disabled = true;
    var offlineIdeas = state.custom.slice();
    var req;
    if (mode === "signup") {
      var p = Object.assign({}, ob.draft || state.profile, { name: f.name.value.trim() || (ob.draft || state.profile).name });
      req = API.signup({ email: email, password: password, name: p.name, state: syncable(Object.assign({}, state, { profile: p, onboarded: true })) });
    } else {
      req = API.login(email, password);
    }
    req.then(function (meRes) {
      applyServer(meRes);
      // Carry over ideas written before the account existed.
      return Promise.all(mode === "signup" ? offlineIdeas.map(function (i) {
        return API.createIdea({ title: i.title, body: i.body, topic: i.topic, source: i.source }).catch(function () {});
      }) : []).then(loadCommunity);
    }).then(function () {
      checkBadges();
      if (!state.onboarded) { ob = { step: stepIdx("age"), draft: null, bookIdx: 0, pause: null }; render(); return; }
      ob = { step: 0, draft: null, bookIdx: 0, pause: null };
      if (mode === "signup" && !isPro()) { paywallFromQuiz = true; paywallReason = ""; location.hash = "#/pro"; }
      else { toast(mode === "login" ? "Welcome back" + (state.profile.name ? ", " + state.profile.name : "") + " 👋" : "Account created 🎉"); location.hash = "#/home"; }
      render(); window.scrollTo(0, 0);
    }, function (ex) {
      btn.disabled = false;
      err.textContent = ex.message;
    });
  }

  function captureNameStep() {
    var n = document.getElementById("ob-name"), b = document.getElementById("ob-buddy");
    if (n) ob.draft.name = n.value.trim();
    if (b) state.buddy.name = b.value.trim().slice(0, 16) || "Bit";
  }

  function optBtn(kind, id, emoji, label, sel, multi) {
    return '<button class="opt ' + (sel ? "sel" : "") + '" data-act="pick" data-kind="' + kind + '" data-id="' + esc(id) + '" aria-pressed="' + sel + '">' +
      '<span class="emo">' + emoji + "</span><span>" + esc(label) + "</span>" + (multi || sel ? '<span class="check">' + (sel ? "✓" : "") + "</span>" : "") + "</button>";
  }

  // Three progress rows; two of them pause for a quick yes/no question, like a real plan builder.
  var PAUSES = [
    { row: 0, at: 45, key: "reflect", q: "Do you take time to reflect on what you learn?" },
    { row: 1, at: 55, key: "persist", q: "Do you tend to give up when things get hard?" }
  ];
  var CRAFT_TIPS = [
    "Spacing learning over days beats cramming. That's why your plan is daily.",
    "Explaining an idea to someone else is one of the best ways to remember it.",
    "Small habits stack. Ten minutes a day is about 60 hours a year."
  ];
  function runCraft() {
    var row = 0, pct = 0, tip = 0, asked = {};
    var iv = setInterval(function () {
      var rowEl = document.getElementById("craft-" + row);
      if (!rowEl) return clearInterval(iv);
      if (ob.pause) return;
      var pause = PAUSES.filter(function (x) { return x.row === row && pct >= x.at && !asked[x.key]; })[0];
      if (pause) { asked[pause.key] = true; showPause(pause); return; }
      pct = Math.min(100, pct + 2);
      rowEl.querySelector(".bar i").style.width = pct + "%";
      rowEl.querySelector(".pct").textContent = pct + "%";
      if (pct % 34 === 0) { var t = document.getElementById("craft-tip"); if (t) t.textContent = CRAFT_TIPS[tip++ % CRAFT_TIPS.length]; }
      if (pct >= 100) {
        rowEl.querySelector(".pct").outerHTML = '<span class="tick">✓</span>';
        row++; pct = 0;
        if (row > 2) { clearInterval(iv); setTimeout(function () { ob.step = stepIdx("ready"); renderOnboarding(); window.scrollTo(0, 0); }, 500); }
      }
    }, 40);
  }
  function showPause(pause) {
    ob.pause = pause;
    var m = document.createElement("div");
    m.className = "pause-modal";
    m.id = "pause-modal";
    m.innerHTML = '<div class="pause-card" role="dialog" aria-modal="true"><div class="small">To move forward, tell us</div><h3>' + esc(pause.q) + '</h3>' +
      '<div class="dialog-actions"><button class="btn ghost" data-act="pause-answer" data-v="no">No</button><button class="btn ghost" data-act="pause-answer" data-v="yes">Yes</button></div></div>';
    document.body.appendChild(m);
  }

  function planWeeks(p) {
    var ts = p.topics.map(topic);
    var chal = { time: "Micro-sessions that fit between meetings", focus: "Attention training to beat distraction", overwhelm: "Fewer, better ideas, no information overload", forget: "Recall quizzes so ideas stick", unclear: "A guided journey with a clear next step each day", boring: "Key ideas first, no long chapters" }[p.challenge] || "Build the daily habit";
    return [
      { t: "Foundations", d: chal + "." },
      { t: ts[0] ? ts[0].emoji + " " + ts[0].name + " essentials" : "Core ideas", d: "The most-stashed ideas in your top topic." },
      { t: ts[1] ? ts[1].emoji + " " + ts[1].name + " in practice" : "Putting it to work", d: "Turning ideas into small daily actions." },
      { t: "Make it stick", d: "Review your stashes and lock in the habits that worked." }
    ];
  }

  function renderPlan(p, fromQuiz) {
    var goal = Math.max(3, Math.round(p.minutes / 2));
    var name = p.name ? esc(p.name) + ", your" : "Your";
    var pts = [], W = 300, H = 120;
    for (var x = 0; x <= 28; x++) pts.push([(x / 28) * W, H - 10 - (1 - Math.exp(-x / 11)) * (H - 25)]);
    var path = "M" + pts.map(function (q) { return q[0].toFixed(1) + " " + q[1].toFixed(1); }).join(" L");
    var today = new Date(), end = addDays(today, 28);
    var fmt = function (d) { return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }); };

    var en = byId(ENERGY, p.energy), reasons = (p.reasons || []).map(function (r) { return byId(REASONS, r); }).filter(Boolean);
    return '<div class="ob-step">' +
      (fromQuiz ? '<h1 style="text-align:center">Your growth plan<br><span style="color:var(--accent)">is ready!</span></h1><div class="ready-list">' +
        ["Goals", "Topics", "Content"].map(function (r) { return "<div><span>" + r + '</span><span class="tick">✓</span></div>'; }).join("") + "</div>" : "") +
      '<h2 style="text-align:center">' + name + " 4-week plan</h2>" +
      '<p class="muted" style="text-align:center">Focused on ' + p.topics.map(function (t) { return topic(t).name; }).join(", ") +
      (en ? ". Best time: " + en.label.toLowerCase() : "") + (reasons.length ? ". Working towards: " + reasons.map(function (r) { return r.label.toLowerCase(); }).join(", ") : "") + ".</p>" +
      '<div class="plan-card"><div class="stat-row">' +
      '<div class="stat"><b>' + goal + "</b><span>ideas / day</span></div>" +
      '<div class="stat"><b>' + p.minutes + "</b><span>min / day</span></div>" +
      '<div class="stat"><b>' + goal * 28 + "</b><span>ideas total</span></div></div>" +
      '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Projected growth over 4 weeks">' +
      '<path d="' + path + " L" + W + " " + H + " L0 " + H + ' Z" fill="var(--accent-soft)"/>' +
      '<path d="' + path + '" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="' + pts[28][0] + '" cy="' + pts[28][1] + '" r="5" fill="var(--accent)"/></svg>' +
      '<div class="small muted" style="display:flex;justify-content:space-between"><span>Today · ' + fmt(today) + "</span><span>Goal · " + fmt(end) + "</span></div></div>" +
      '<div class="buddy-mini-card" style="margin-bottom:16px">' + BB.svg({ stage: 0, color: state.buddy.color, size: 70 }) + '<span class="grow"><b>' + esc(state.buddy.name) + ' is waiting to hatch</b><br><span class="small">Hit your first daily goal and your buddy pops out. A 7-day streak turns it into a Scholar 🎓</span></span></div>' +
      '<div class="plan-card"><h2>Your roadmap</h2><div class="weeks">' +
      planWeeks(p).map(function (w, i) { return '<div class="week"><div class="num">W' + (i + 1) + "</div><div><b>" + esc(w.t) + '</b><div class="small muted">' + esc(w.d) + "</div></div></div>"; }).join("") +
      "</div></div>" +
      (fromQuiz ? '<div class="sticky-cta"><button class="btn block" data-act="ob-finish">Continue →</button></div>' : "") + "</div>";
  }

  // ---------- Paywall ----------
  var paywallReason = "", selectedPlan = "annual", paywallFromQuiz = false, countdownEnd = 0;
  function viewPro() {
    if (!countdownEnd) countdownEnd = Date.now() + 10 * 60 * 1000;
    if (isPro()) {
      var plan = byId(D.plans, state.pro.plan) || D.plans[0];
      return '<div class="header-row"><a class="icon-btn" href="#/me" aria-label="Back" style="text-decoration:none">←</a><span></span></div>' +
        '<div class="hero" style="padding-top:2vh"><div class="logo">👑</div><h1>You\'re Pro</h1><p class="muted">' + plan.label + " plan · " + proStatusText() + "</p></div>" +
        proBenefits() + '<button class="btn block ghost" data-act="cancel-pro">' + (state.pro.provider === "stripe" ? "Manage billing" : "Cancel subscription") + "</button>";
    }
    return '<div class="header-row"><button class="icon-btn" data-act="skip-pro" aria-label="Close">✕</button>' +
      '<span class="timer" id="pw-timer">⏳ Offer reserved for <b>10:00</b></span></div>' +
      '<div class="pw-hero"><div class="logo">🚀</div><h1>' + (paywallReason ? esc(paywallReason) : (state.profile.name ? esc(state.profile.name) + ", unlock" : "Unlock") + " your full growth plan") + "</h1>" +
      '<p class="muted">People who stick to a plan read 3× more ideas in their first month.</p></div>' +
      proBenefits() +
      '<div class="plans">' + D.plans.map(function (pl) {
        return '<button class="plan ' + (selectedPlan === pl.id ? "sel" : "") + '" data-act="pick-plan" data-id="' + pl.id + '">' +
          (pl.badge ? '<span class="plan-badge">' + pl.badge + "</span>" : "") +
          '<span class="radio"></span><span class="grow"><b>' + pl.label + '</b><br><span class="small muted"><s>' + pl.was + "</s> " + pl.price + '</span></span><span class="per">' + pl.per + "</span></button>";
      }).join("") + "</div>" +
      '<button class="btn block" data-act="start-trial"' + (API.online && API.billing === "off" ? " disabled" : "") + ">Start 7-day free trial</button>" +
      '<p class="small muted" style="text-align:center;margin-top:10px">Cancel anytime before the trial ends.<br>' + paywallNote() + "</p>" +
      '<p style="text-align:center"><button class="link-btn" data-act="skip-pro">Continue with the free plan</button></p>';
  }
  function proStatusText() {
    var pr = state.pro, when = pr.trialEnds ? new Date(pr.trialEnds).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
    if (pr.cancelAtPeriodEnd) return "cancels " + when;
    if (pr.status === "active") return "renews " + when;
    return "trial ends " + when;
  }
  function paywallNote() {
    if (!API.online) return "<b>Demo build:</b> no payment is taken — this just unlocks Pro on this device.";
    if (API.billing === "stripe") return "Secure checkout by Stripe. You won't be charged until the trial ends.";
    if (API.billing === "demo") return "<b>Demo billing:</b> no payment is taken — Pro is granted on the server for testing.";
    return "Subscriptions aren't available yet.";
  }
  function proBenefits() {
    return '<ul class="benefits">' +
      ["🎧 Listen to every idea with audio", "📚 Unlimited stashes and saves", "🧭 All guided journeys", "🗓️ Full reading history, by day", "🚫 No limits, no ads"]
        .map(function (b) { return "<li>" + b + "</li>"; }).join("") + "</ul>";
  }
  function tickCountdown() {
    var el = document.getElementById("pw-timer");
    if (!el) return;
    var s = Math.max(0, Math.round((countdownEnd - Date.now()) / 1000));
    el.innerHTML = s ? "⏳ Offer reserved for <b>" + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "</b>" : "⏳ Offer expires soon";
  }
  setInterval(tickCountdown, 1000);

  // ---------- Cards ----------
  function ideaCard(i, opts) {
    opts = opts || {};
    var t = topic(i.topic), src = source(i.source), c = ideaCurator(i), read = readSet()[i.id];
    var liked = state.liked.indexOf(i.id) >= 0, stashed = isStashed(i.id);
    var head = c ? '<div class="card-head"><button class="who" data-act="open-user" data-id="' + c.id + '">' + avatar(c, 32) +
      '<span><b>' + esc(c.name) + '</b><span class="small muted"> @' + esc(c.handle) + "</span></span></button>" +
      (c.id !== "me" && state.following.indexOf(c.id) < 0 ? '<button class="follow-btn" data-act="follow" data-id="' + c.id + '">Follow</button>' : "") + "</div>" : "";
    return '<article class="idea ' + (opts.feed ? "feed" : "") + (read && opts.dimRead ? " read" : "") + '" style="--topic:' + t.color + '" data-act="open-idea" data-id="' + i.id + '">' +
      (read && opts.dimRead ? '<span class="done-badge">✓ Read</span>' : "") + head +
      (src ? '<button class="src-row" data-act="open-source" data-id="' + src.id + '"><span class="cover" style="--topic:' + t.color + '">' + t.emoji + '</span><span><b>' + esc(src.title) + '</b><br><span class="small muted">' + src.type + " · " + t.name + "</span></span></button>"
        : '<div class="meta"><span class="tag">' + t.emoji + " " + esc(t.name) + "</span></div>") +
      "<h3>" + esc(i.title) + "</h3><p" + (opts.feed ? ' class="full"' : "") + ">" + esc(i.body) + "</p>" +
      '<div class="idea-actions">' +
      '<button class="act ' + (stashed ? "on" : "") + '" data-act="stash" data-id="' + i.id + '" aria-label="Stash">' + (stashed ? "📌" : "➕") + " <span>" + compact(saveCount(i)) + "</span></button>" +
      '<button class="act ' + (liked ? "on" : "") + '" data-act="like" data-id="' + i.id + '" aria-label="Like">' + (liked ? "❤️" : "🤍") + " <span>" + compact(likeCount(i)) + "</span></button>" +
      '<button class="act" data-act="listen" data-id="' + i.id + '" aria-label="Listen">' + (speaking === i.id ? "⏸" : "🎧") + "</button>" +
      '<button class="act" data-act="share" data-id="' + i.id + '" aria-label="Share">↗</button>' +
      "</div></article>";
  }

  function goalCard() {
    var goal = dailyGoal(), done = Math.min(goal, todayCount()), days = [];
    var start = addDays(new Date(), -((new Date().getDay() + 6) % 7)); // Monday
    for (var d = 0; d < 7; d++) {
      var k = dayKey(addDays(start, d));
      days.push('<i class="' + (hitGoal(k) ? "hit " : state.frozenDays.indexOf(k) >= 0 ? "frozen " : "") + (k === dayKey() ? "today" : "") + '">' + (state.frozenDays.indexOf(k) >= 0 ? "❄" : "MTWTFSS"[d]) + "</i>");
    }
    return '<div class="goal-card" id="goal-card"><div class="mini-ring">' + ring(done / goal, 72, 8) + "<b>" + done + "/" + goal + "</b></div>" +
      '<div class="grow"><b>' + (done >= goal ? "Daily goal complete! 🎉" : "Today's plan: " + goal + " ideas") + '</b><div class="small muted">' +
      (done >= goal ? "Keep reading or come back tomorrow." : "About " + (goal - done) + " min left today") + '</div><div class="week-dots">' + days.join("") + "</div></div>" +
      '<button class="btn small" data-act="read-today">' + (done >= goal ? "Review" : done ? "Continue" : "Start") + "</button></div>";
  }

  // ---------- Views ----------
  var feed = { tab: "foryou", shown: 8 };
  function viewHome() {
    var hour = new Date().getHours();
    var hi = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    var aj = activeJourney();
    var list = feed.tab === "foryou" ? forYou() : followingFeed();
    var html = '<div class="header-row"><div><div class="small muted">' + hi + (state.profile.name ? ", " + esc(state.profile.name) : "") + "</div><h1>Let's grow today</h1></div>" +
      (isPro() ? "" : '<a class="go-pro" href="#/pro">Go Pro</a>') + "</div>" + buddyHero() + goalCard() + questsCard();
    if (aj) {
      var n = journeyDone(aj);
      html += '<button class="journey-strip" data-act="open-journey" data-id="' + aj.id + '"><span class="emo">' + aj.emoji + '</span><span class="grow"><span class="small muted">Continue journey · Day ' + (n + 1) + "/" + aj.days.length + "</span><br><b>" + esc(aj.days[n].title) + '</b></span><span>→</span></button>';
    }
    html += '<div class="tabs"><button class="' + (feed.tab === "foryou" ? "sel" : "") + '" data-act="feed-tab" data-id="foryou">For you</button>' +
      '<button class="' + (feed.tab === "following" ? "sel" : "") + '" data-act="feed-tab" data-id="following">Following</button></div>';
    if (!list.length) {
      html += '<div class="empty"><span class="big">👥</span>Follow curators to see what they stash.<br><br>' +
        '<div class="curator-row">' + D.curators.slice(0, 4).map(curatorChip).join("") + "</div></div>";
    } else {
      html += '<div class="idea-list">' + list.slice(0, feed.shown).map(function (i) { return ideaCard(i, { feed: true, dimRead: true }); }).join("") + "</div>" +
        (feed.shown < list.length ? '<div id="feed-more" class="empty small">Loading more ideas…</div>' : '<div class="empty small">🎉 You\'re all caught up</div>');
    }
    return html;
  }
  function curatorChip(c) {
    var on = state.following.indexOf(c.id) >= 0;
    return '<div class="curator-chip"><button class="who col" data-act="open-user" data-id="' + c.id + '">' + avatar(c, 48) + "<b>" + esc(c.name.split(" ")[0]) + '</b><span class="small muted">' + compact(followerCount(c)) + ' followers</span></button>' +
      '<button class="follow-btn ' + (on ? "on" : "") + '" data-act="follow" data-id="' + c.id + '">' + (on ? "Following" : "Follow") + "</button></div>";
  }

  var exploreState = { q: "", topic: "all" };
  function viewExplore() {
    var q = exploreState.q.trim().toLowerCase(), tp = exploreState.topic;
    var chips = '<div class="chips"><button class="chip ' + (tp === "all" ? "sel" : "") + '" data-act="ex-topic" data-id="all">All</button>' +
      D.topics.map(function (t) { return '<button class="chip ' + (tp === t.id ? "sel" : "") + '" data-act="ex-topic" data-id="' + t.id + '">' + t.emoji + " " + t.name + "</button>"; }).join("") + "</div>";
    var body;
    if (q) {
      var hits = allIdeas().filter(function (i) {
        var src = source(i.source);
        return (tp === "all" || i.topic === tp) && (i.title + " " + i.body + " " + (src ? src.title : "")).toLowerCase().indexOf(q) >= 0;
      });
      var people = D.curators.filter(function (c) { return (c.name + " " + c.handle).toLowerCase().indexOf(q) >= 0; });
      body = (people.length ? '<div class="section-title"><h2>People</h2></div><div class="curator-row">' + people.map(curatorChip).join("") + "</div>" : "") +
        '<div class="section-title"><h2>Ideas</h2><span class="small muted">' + hits.length + "</span></div>" +
        (hits.length ? '<div class="idea-list">' + hits.map(function (i) { return ideaCard(i); }).join("") + "</div>" : '<div class="empty"><span class="big">🔎</span>No ideas match “' + esc(exploreState.q) + "”.</div>");
    } else {
      var srcs = D.sources.filter(function (s) { return tp === "all" || s.topic === tp; });
      var js = D.journeys.filter(function (j) { return tp === "all" || j.topic === tp; });
      var top = allIdeas().filter(function (i) { return tp === "all" || i.topic === tp; })
        .sort(function (a, b) { return saveCount(b) - saveCount(a); }).slice(0, 4);
      body = (js.length ? '<div class="section-title"><h2>Journeys</h2><span class="small muted">Guided, day by day</span></div><div class="h-scroll">' + js.map(journeyCard).join("") + "</div>" : "") +
        (tp === "all" ? '<div class="section-title"><h2>Curators to follow</h2></div><div class="curator-row">' + D.curators.map(curatorChip).join("") + "</div>" : "") +
        '<div class="section-title"><h2>Sources</h2><span class="small muted">' + srcs.length + "</span></div>" +
        '<div class="source-grid">' + srcs.map(function (s) {
          var t = topic(s.topic), n = D.ideas.filter(function (i) { return i.source === s.id; }).length;
          return '<button class="source" style="--topic:' + t.color + '" data-act="open-source" data-id="' + s.id + '"><span class="type">' + t.emoji + " " + s.type + "</span><div><b>" + esc(s.title) + "</b><br><small>" + n + " ideas · " + s.minutes + " min</small></div></button>";
        }).join("") + "</div>" +
        '<div class="section-title"><h2>Most stashed</h2></div><div class="idea-list">' + top.map(function (i) { return ideaCard(i); }).join("") + "</div>";
    }
    return "<h1>Explore</h1>" +
      '<div class="search"><input class="text-input" id="ex-q" type="search" placeholder="Search ideas, sources, people" value="' + esc(exploreState.q) + '"></div>' + chips + body;
  }
  function journeyCard(j) {
    var t = topic(j.topic), n = journeyDone(j);
    return '<button class="journey-card" style="--topic:' + t.color + '" data-act="open-journey" data-id="' + j.id + '">' +
      '<span class="emo">' + j.emoji + "</span>" + (journeyLocked(j) ? proTag() : "") +
      "<b>" + esc(j.title) + '</b><span class="small">' + j.days.length + " days" + (n ? " · " + n + " done" : "") + "</span></button>";
  }

  function viewJourney(id) {
    var j = journey(id);
    if (!j) return viewNotFound();
    var t = topic(j.topic), n = journeyDone(j), locked = journeyLocked(j);
    return '<div class="header-row"><a class="icon-btn" href="#/explore" aria-label="Back" style="text-decoration:none">←</a><span></span></div>' +
      '<div class="source" style="--topic:' + t.color + ';min-height:170px;cursor:default;margin-bottom:18px"><span class="type">' + t.emoji + " Journey · " + j.days.length + ' days</span><div><b style="font-size:24px">' + j.emoji + " " + esc(j.title) + "</b><br><small>" + esc(j.desc) + "</small></div></div>" +
      '<div class="progress" style="margin-bottom:6px"><i style="width:' + (n / j.days.length) * 100 + '%"></i></div><p class="small muted">' + n + " of " + j.days.length + " days complete</p>" +
      '<div class="days">' + j.days.map(function (d, k) {
        var done = ((state.journeys[j.id] || {}).done || []).indexOf(k) >= 0;
        var open = !locked && (k === 0 || ((state.journeys[j.id] || {}).done || []).indexOf(k - 1) >= 0);
        return '<button class="day ' + (done ? "done" : "") + '" data-act="journey-day" data-id="' + j.id + '" data-day="' + k + '"' + (open || done ? "" : " aria-disabled=true") + ">" +
          '<span class="num">' + (done ? "✓" : k + 1) + '</span><span class="grow"><b>Day ' + (k + 1) + ": " + esc(d.title) + '</b><br><span class="small muted">' + d.ideas.length + " ideas · ~" + d.ideas.length + " min</span></span>" +
          "<span>" + (done ? "↻" : open ? "▶" : "🔒") + "</span></button>";
      }).join("") + "</div>" +
      (locked ? '<button class="btn block" data-act="go-pro" data-reason="Unlock every journey">Unlock with Pro</button>' : "");
  }

  function viewSource(id) {
    var s = source(id);
    if (!s) return viewNotFound();
    var t = topic(s.topic), c = curator(s.curator), list = D.ideas.filter(function (i) { return i.source === id; });
    return '<div class="header-row"><button class="icon-btn" data-act="back" aria-label="Back">←</button><span></span></div>' +
      '<div class="source" style="--topic:' + t.color + ';min-height:180px;cursor:default;margin-bottom:14px"><span class="type">' + t.emoji + " " + t.name + " · " + s.type + '</span><div><b style="font-size:24px">' + esc(s.title) + "</b><br><small>" + esc(s.author) + " · " + list.length + " ideas · " + s.minutes + " min read</small></div></div>" +
      (c ? '<div class="card-head" style="margin-bottom:14px"><button class="who" data-act="open-user" data-id="' + c.id + '">' + avatar(c, 32) + '<span class="small">Stashed by <b>' + esc(c.name) + "</b></span></button></div>" : "") +
      '<div style="display:flex;gap:10px"><button class="btn grow" data-act="read-source" data-id="' + id + '">Read all ' + list.length + ' ideas</button><button class="btn ghost" data-act="stash-all" data-id="' + id + '">➕ Stash all</button></div>' +
      '<div class="section-title"><h2>Ideas</h2></div><div class="idea-list">' + list.map(function (i) { return ideaCard(i, { dimRead: true }); }).join("") + "</div>";
  }

  var userCache = {};
  function viewUser(id) {
    var c = curator(id);
    if (!c && API.online && /^u\d+$/.test(id)) {
      // Someone with no ideas in the community feed yet: fetch their profile.
      if (!userCache[id]) {
        userCache[id] = API.user(id).then(function (r) {
          community.users[id] = r.user;
          r.ideas.forEach(function (i) { if (!byId(community.ideas, i.id)) community.ideas.push(i); });
          render();
        }, function () { userCache[id] = "missing"; render(); });
      }
      return userCache[id] === "missing" ? viewNotFound() : '<div class="empty">Loading profile…</div>';
    }
    if (!c) return viewNotFound();
    var list = allIdeas().filter(function (i) { var x = ideaCurator(i); return x && x.id === c.id; });
    var on = state.following.indexOf(c.id) >= 0;
    return '<div class="header-row"><button class="icon-btn" data-act="back" aria-label="Back">←</button><span></span></div>' +
      '<div class="profile-head">' + avatar(c, 72) + '<div class="grow"><h1>' + esc(c.name) + '</h1><div class="small muted">@' + esc(c.handle) + "</div></div></div>" +
      "<p>" + esc(c.bio) + "</p>" +
      '<div class="stat-row"><div class="stat"><b>' + list.length + '</b><span>ideas</span></div><div class="stat"><b>' + compact(followerCount(c)) + '</b><span>followers</span></div><div class="stat"><b>' + (c.id === "me" ? state.following.length : byId(D.curators, c.id) ? 40 + hash(c.id) % 300 : (c.following || 0)) + "</b><span>following</span></div></div>" +
      (c.id === "me" ? "" : '<button class="btn block ' + (on ? "ghost" : "") + '" data-act="follow" data-id="' + c.id + '">' + (on ? "Following ✓" : "Follow") + "</button>") +
      '<div class="section-title"><h2>Stashed ideas</h2></div><div class="idea-list">' + list.map(function (i) { return ideaCard(i); }).join("") + "</div>";
  }

  var libTab = "stashes";
  function viewLibrary() {
    var tabs = '<div class="tabs">' + [["stashes", "Stashes"], ["history", "History"], ["liked", "Liked"]].map(function (x) {
      return '<button class="' + (libTab === x[0] ? "sel" : "") + '" data-act="lib-tab" data-id="' + x[0] + '">' + x[1] + "</button>";
    }).join("") + "</div>";
    var body = "";
    if (libTab === "stashes") {
      body = (isPro() ? "" : '<p class="small muted">Free plan: ' + state.stashes.length + "/" + FREE_STASH_LIMIT + " stashes · " + stashedTotal() + "/" + FREE_SAVE_LIMIT + ' saves. <a href="#/pro">Go unlimited</a></p>') +
        '<div class="stash-grid">' + state.stashes.map(function (s) {
          return '<button class="stash" data-act="open-stash" data-id="' + s.id + '"><span class="emo">' + s.emoji + "</span><b>" + esc(s.name) + '</b><span class="small muted">' + s.ideaIds.length + " ideas</span></button>";
        }).join("") + '<button class="stash new" data-act="new-stash">＋ New stash</button></div>';
    } else if (libTab === "history") {
      var days = Object.keys(state.history).filter(function (k) { return state.history[k].length; }).sort().reverse();
      var cutoff = dayKey(addDays(new Date(), -(FREE_HISTORY_DAYS - 1)));
      var visible = isPro() ? days : days.filter(function (k) { return k >= cutoff; });
      body = !days.length ? '<div class="empty"><span class="big">🗓️</span>Ideas you read will show up here, day by day.</div>' :
        visible.map(function (k) {
          var d = new Date(k + "T00:00:00");
          var label = k === dayKey() ? "Today" : k === dayKey(addDays(new Date(), -1)) ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
          return '<div class="section-title"><h3>' + label + '</h3><span class="small muted">' + state.history[k].length + " ideas</span></div>" +
            '<div class="idea-list">' + state.history[k].map(idea).filter(Boolean).map(function (i) { return ideaCard(i); }).join("") + "</div>";
        }).join("") +
        (visible.length < days.length ? '<button class="lock-card" data-act="go-pro" data-reason="See your full reading history">🔒 ' + (days.length - visible.length) + " earlier days · Unlock full history with Pro</button>" : "");
    } else {
      var liked = state.liked.map(idea).filter(Boolean);
      body = liked.length ? '<div class="idea-list">' + liked.map(function (i) { return ideaCard(i); }).join("") + "</div>" : '<div class="empty"><span class="big">🤍</span>Ideas you like will appear here.</div>';
    }
    return "<h1>Library</h1>" + tabs + body;
  }

  function viewStash(id) {
    var s = byId(state.stashes, id);
    if (!s) return viewNotFound();
    var list = s.ideaIds.map(idea).filter(Boolean);
    return '<div class="header-row"><a class="icon-btn" href="#/library" aria-label="Back" style="text-decoration:none">←</a>' +
      '<div style="display:flex;gap:8px"><button class="btn small ghost" data-act="rename-stash" data-id="' + id + '">Rename</button>' +
      '<button class="btn small ghost" data-act="delete-stash" data-id="' + id + '">Delete</button></div></div>' +
      "<h1>" + s.emoji + " " + esc(s.name) + '</h1><p class="muted">' + list.length + " ideas</p>" +
      (list.length ? '<button class="btn block" data-act="read-stash" data-id="' + id + '">Review this stash →</button><div class="idea-list" style="margin-top:18px">' + list.map(function (i) { return ideaCard(i); }).join("") + "</div>"
        : '<div class="empty"><span class="big">📭</span>Nothing here yet. Tap ➕ on any idea to stash it.</div>');
  }

  function viewCreate() {
    var mine = myIdeas().slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var srcOpts = '<option value="">No source (my own thought)</option>' + D.sources.map(function (s) { return '<option value="' + s.id + '">' + esc(s.title) + " (" + s.type + ")</option>"; }).join("");
    return "<h1>Create an idea</h1><p class=\"muted\">Found something worth keeping? Put it in your own words and share it with your followers.</p>" +
      '<form id="create-form">' +
      '<input class="text-input" name="title" maxlength="80" required placeholder="Idea title (e.g. The 5-second rule)">' +
      '<textarea class="text-input" name="body" maxlength="600" required placeholder="Explain it in a few sentences…"></textarea>' +
      '<select class="text-input" name="topic">' + D.topics.map(function (t) { return '<option value="' + t.id + '">' + t.emoji + " " + t.name + "</option>"; }).join("") + "</select>" +
      '<select class="text-input" name="source">' + srcOpts + "</select>" +
      '<button class="btn block" type="submit">Publish idea</button></form>' +
      (mine.length ? '<div class="section-title"><h2>Your ideas</h2><span class="small muted">' + mine.length + '</span></div><div class="idea-list">' + mine.map(function (i) { return ideaCard(i); }).join("") + "</div>" : "");
  }

  function viewMe() {
    var p = state.profile, m = me(), read = Object.keys(readSet()).length;
    var bars = [], max = 1;
    for (var d = 6; d >= 0; d--) {
      var dd = addDays(new Date(), -d), n = (state.history[dayKey(dd)] || []).length;
      max = Math.max(max, n);
      bars.push({ n: n, l: dd.toLocaleDateString(undefined, { weekday: "narrow" }) });
    }
    return '<div class="profile-head">' + avatar(m, 64) + '<div class="grow"><h1>' + esc(m.name) + (isPro() ? " " + proTag() : "") + '</h1><div class="small muted">@' + esc(m.handle) + " · " + state.following.length + " following · " +
      p.topics.map(function (t) { return topic(t).emoji; }).join(" ") + "</div></div></div>" +
      '<a class="buddy-mini-card" href="#/buddy">' + buddySvg(64) + '<span class="grow"><b>' + esc(state.buddy.name) + " · " + BB.STAGES[buddyStage()].name + '</b><br><span class="small">Level ' + level() + " · 💎 " + state.sparks + " · wardrobe &amp; evolution</span></span><span>→</span></a>" +
      (isPro() ? "" : '<a class="pro-banner" href="#/pro"><span>🚀</span><span class="grow"><b>Try Pro free for 7 days</b><br><span class="small">Audio, all journeys, unlimited stashes</span></span><span>→</span></a>') +
      '<div class="stat-row"><div class="stat"><b>🔥 ' + streak() + '</b><span>day streak</span></div><div class="stat"><b>' + read + '</b><span>ideas read</span></div><div class="stat"><b>' + stashedTotal() + "</b><span>stashed</span></div></div>" +
      '<div class="plan-card"><h3>Last 7 days</h3><div class="bars">' + bars.map(function (b) { return "<div>" + (b.n || "") + '<span style="height:' + (b.n / max) * 80 + '%"></span>' + b.l + "</div>"; }).join("") + "</div></div>" +
      '<div class="section-title"><h2>Badges</h2><span class="small muted">' + state.badges.length + "/" + BADGES.length + '</span></div><div class="badges">' +
      BADGES.map(function (b) { var got = state.badges.indexOf(b.id) >= 0; return '<div class="badge ' + (got ? "got" : "") + '" title="' + esc(b.desc) + '"><span>' + b.emoji + "</span><b>" + b.name + '</b><small class="muted">' + b.desc + "</small></div>"; }).join("") + "</div>" +
      '<h2 style="margin-top:22px">Settings</h2><div class="list">' +
      '<div class="list-row"><span class="grow">Daily time</span><div class="seg">' + [5, 10, 15, 20].map(function (x) { return '<button class="' + (p.minutes === x ? "sel" : "") + '" data-act="set-min" data-v="' + x + '">' + x + "m</button>"; }).join("") + "</div></div>" +
      '<div class="list-row"><span class="grow">Look</span><div class="seg">' + ["auto", "calm", "bright"].map(function (x) { return '<button class="' + (state.look === x ? "sel" : "") + '" data-act="set-look" data-v="' + x + '">' + x + "</button>"; }).join("") + "</div></div>" +
      '<div class="list-row"><span class="grow">Theme</span><div class="seg">' + ["auto", "light", "dark"].map(function (x) { return '<button class="' + (state.theme === x ? "sel" : "") + '" data-act="set-theme" data-v="' + x + '">' + x + "</button>"; }).join("") + "</div></div>" +
      '<div class="list-row"><span class="grow">Topics</span><button class="btn small ghost" data-act="edit-topics">Edit</button></div>' +
      '<div class="list-row"><span class="grow">Growth plan</span><button class="btn small ghost" data-act="view-plan">View</button></div>' +
      '<div class="list-row"><span class="grow">Subscription</span><a class="btn small ghost" href="#/pro">' + (isPro() ? "Manage" : "Go Pro") + "</a></div>" +
      '<div class="list-row"><span class="grow">Public profile</span><button class="btn small ghost" data-act="open-user" data-id="me">View</button></div>' +
      "</div>" +
      (API.online && account
        ? '<div class="list"><div class="list-row"><span class="grow">Signed in as <b>' + esc(account.user.email) + '</b></span><button class="btn small ghost" data-act="logout">Log out</button></div></div>'
        : '<p class="small muted">Offline mode: your data is saved on this device only.</p>') +
      '<div class="list"><div class="list-row"><span class="grow">Retake the quiz</span><button class="btn small ghost" data-act="retake">Retake</button></div>' +
      '<div class="list-row"><span class="grow">Reset all data</span><button class="btn small ghost" data-act="reset">Reset</button></div></div>' +
      '<p class="small muted" style="text-align:center">Brightbits' + (API.online ? "" : " · your data stays on this device") + "</p>";
  }

  function viewBuddy() {
    var b = state.buddy, st = buddyStage(), nx = nextStage(), sk = streak(), L = level(), shownStage = Math.max(1, st);
    var owned = function (id) { return b.owned.indexOf(id) >= 0; };
    var html = '<div class="header-row"><button class="icon-btn" data-act="back" aria-label="Back">←</button><span class="chip-stat gem">💎 ' + state.sparks + "</span></div>" +
      '<div class="buddy-stage"><button class="buddy-btn" data-act="buddy-tap" aria-label="Pat ' + esc(b.name) + '">' + buddySvg(200) + "</button>" +
      "<h1>" + esc(b.name) + '<button class="rename" data-act="rename-buddy">Rename</button></h1><span class="stage-name">' + BB.STAGES[st].name + " · Level " + L + '</span><br><div class="bubble" id="buddy-bubble">' + esc(buddyLine()) + "</div></div>";
    html += '<div class="next-evo">' + (nx
      ? "<b>Next form: " + nx.name + '</b> <span class="small muted">at a ' + nx.days + "-day streak</span>" +
        '<div class="qbar" style="margin:8px 0 4px"><i style="width:' + Math.min(100, (sk / nx.days) * 100) + '%"></i></div><span class="small muted">You\'re on day ' + sk + ". Forms you reach are yours to keep.</span>"
      : "<b>Final form reached 👑</b><br><span class=\"small muted\">" + esc(b.name) + " is a Legend. Keep the streak glowing.</span>") + "</div>";
    html += '<div class="section-title"><h2>Evolution path</h2></div><div class="evo-path">' + BB.STAGES.map(function (s) {
      var locked = s.id > st;
      return '<div class="evo-step ' + (s.id === st ? "current " : "") + (locked ? "locked" : "") + '">' + BB.svg({ stage: s.id, color: b.color, size: 76, mood: locked ? "happy" : "happy" }) +
        "<b>" + s.name + "</b><small>" + (s.days ? "Day " + s.days : "Start") + "</small></div>";
    }).join("") + "</div>";
    html += '<div class="section-title"><h2>Colours</h2></div><div class="swatches">' + Object.keys(BB.COLORS).map(function (k) {
      var c = BB.COLORS[k], free = !c.price, have = free || owned(k), lockedLvl = c.level && L < c.level;
      return '<button class="swatch ' + (b.color === k ? "sel " : "") + (!have ? "locked" : "") + '" aria-label="' + c.name + (have ? "" : lockedLvl ? ", unlocks at level " + c.level : ", " + c.price + " sparks") + '" title="' + c.name + '" data-act="ward-color" data-id="' + k + '" style="background:radial-gradient(circle at 35% 30%,' + c.c[0] + "," + c.c[1] + " 60%," + c.c[2] + ')">' + (have ? "" : lockedLvl ? "Lv" + c.level : "💎") + "</button>";
    }).join("") + "</div>";
    html += '<div class="section-title"><h2>Wardrobe</h2><span class="small muted">Tap to wear</span></div><div class="wardrobe">' + BB.ITEMS.map(function (it) {
      var have = owned(it.id), on = b.hat === it.id || b.neck === it.id || b.back === it.id, lockedLvl = L < it.level;
      var o = { stage: shownStage, color: b.color, size: 76, mood: "happy" };
      o[it.slot === "head" ? "hat" : it.slot] = it.id;
      return '<button class="ward-item ' + (on ? "equipped " : "") + (lockedLvl ? "locked" : "") + '" data-act="ward-item" data-id="' + it.id + '">' + BB.svg(o) + "<span>" + it.name + '</span><span class="price">' + (on ? "Wearing" : have ? "Wear" : lockedLvl ? "🔒 Lv " + it.level : "💎 " + it.price) + "</span></button>";
    }).join("") + "</div>";
    html += '<div class="freeze-card"><span class="ice">❄️</span><span class="grow"><b>Streak freeze</b><br><span class="small">Covers a missed day automatically. You have ' + state.freezes + '/2.</span></span><button class="btn small mint" data-act="buy-freeze"' + (state.freezes >= 2 ? " disabled" : "") + ">💎 50</button></div>";
    return html;
  }

  function viewNotFound() {
    return '<div class="empty"><span class="big">🤷</span>That page doesn\'t exist.<br><br><a class="btn" href="#/home">Go home</a></div>';
  }

  // ---------- Reader ----------
  var reader = null;
  function openReader(list, opts) {
    if (!list.length) return;
    opts = opts || {};
    var start = 0;
    if (opts.resume) {
      var todays = state.history[dayKey()] || [];
      for (var i = 0; i < list.length; i++) { if (todays.indexOf(list[i].id) < 0) { start = i; break; } }
    }
    reader = { list: list, i: start, finished: false, onFinish: opts.onFinish, autoplay: false, xp0: state.xp, sparks0: state.sparks, quiz: null };
    renderReader();
  }
  function closeReader() { stopSpeak(); reader = null; var el = document.querySelector(".reader"); if (el) el.remove(); render(); }
  function renderReader() {
    var el = document.querySelector(".reader");
    if (!el) { el = document.createElement("div"); el.className = "reader"; document.body.appendChild(el); }
    var r = reader, bars = r.list.map(function (_, k) { return '<i class="' + (k <= r.i || r.finished ? "on" : "") + '"></i>'; }).join("");
    var top = '<div class="reader-top"><button class="icon-btn" data-act="reader-close" aria-label="Close">✕</button><div class="reader-bars">' + bars + "</div>" +
      '<span class="mini-buddy">' + buddySvg(40, r.finished ? "excited" : "happy") + '</span><span class="xp-now">⚡' + (state.xp - r.xp0) + "</span></div>";
    if (r.quiz) { renderQuiz(el, top); return; }
    if (r.finished) {
      var goalDone = todayCount() >= dailyGoal();
      el.innerHTML = top + '<div class="reader-stage"><div class="reader-card celebrate">' + buddySvg(150, "excited") + "<h2>" +
        (r.doneMsg || (goalDone ? "Daily goal reached!" : "Session complete")) + '</h2><div class="session-rewards"><span class="chip-stat lvl">+' + (state.xp - r.xp0) + ' XP</span><span class="chip-stat gem">+' + (state.sparks - r.sparks0) + ' 💎</span><span class="chip-stat flame">🔥 ' + streak() + '</span></div><p class="body muted">' +
        (goalDone ? state.buddy.name + " says: small steps, every day. That's how it compounds." : "You read " + r.list.length + " ideas. " + Math.max(0, dailyGoal() - todayCount()) + " more to hit today's goal.") +
        "</p></div></div>" +
        '<div class="reader-bottom">' + (r.list.length >= 2 && !r.quizDone ? '<button class="btn sun" data-act="quiz-start">🧠 Quick quiz</button>' : "") + '<button class="btn' + (r.list.length >= 2 && !r.quizDone ? " ghost" : "") + '" data-act="reader-close">Done</button></div>';
      return;
    }
    var it = r.list[r.i], t = topic(it.topic), src = source(it.source), c = ideaCurator(it);
    markRead(it.id);
    el.innerHTML = top + '<div class="reader-stage"><div class="reader-card" style="--topic:' + t.color + '" id="rcard"><div class="tag">' + t.emoji + " " + esc(t.name) +
      " · " + (r.i + 1) + "/" + r.list.length + "</div><h2>" + esc(it.title) + '</h2><div class="body">' + esc(it.body) + "</div>" +
      '<div class="src">' + (src ? "From <b>" + esc(src.title) + "</b> · " + esc(src.type) : "An original idea") + (c ? " · stashed by " + esc(c.name) : "") + "</div></div></div>" +
      '<div class="reader-bottom">' +
      '<button class="icon-btn" data-act="reader-prev" aria-label="Previous"' + (r.i === 0 ? " disabled" : "") + ">‹</button>" +
      '<button class="icon-btn ' + (r.autoplay ? "on" : "") + '" data-act="reader-listen" aria-label="Listen">' + (r.autoplay ? "⏸" : "🎧") + "</button>" +
      '<button class="icon-btn ' + (state.liked.indexOf(it.id) >= 0 ? "on" : "") + '" data-act="like" data-id="' + it.id + '" aria-label="Like">' + (state.liked.indexOf(it.id) >= 0 ? "❤️" : "🤍") + "</button>" +
      '<button class="icon-btn ' + (isStashed(it.id) ? "on" : "") + '" data-act="stash" data-id="' + it.id + '" aria-label="Stash">' + (isStashed(it.id) ? "📌" : "➕") + "</button>" +
      '<button class="btn" data-act="reader-next">' + (r.i === r.list.length - 1 ? "Finish" : "Next") + " →</button></div>";
    swipe(document.getElementById("rcard"));
    if (r.autoplay) speak(it, function () { if (reader && reader.autoplay) readerStep(1); });
  }
  // Recall quiz: which idea said this?
  function startQuiz() {
    var pool = reader.list.slice();
    var q = pool[Math.floor(Math.random() * pool.length)];
    var others = pool.filter(function (x) { return x.id !== q.id; });
    var extra = D.ideas.filter(function (x) { return x.id !== q.id && others.indexOf(x) < 0; });
    while (others.length < 2) others.push(extra.splice(Math.floor(Math.random() * extra.length), 1)[0]);
    var opts = [q].concat(others.sort(function () { return Math.random() - 0.5; }).slice(0, 2)).sort(function () { return Math.random() - 0.5; });
    var firstSentence = (q.body.match(/^.*?[.!?](\s|$)/) || [q.body])[0].trim();
    reader.quiz = { q: q, opts: opts, quote: firstSentence, answer: null };
    renderReader();
  }
  function renderQuiz(el, top) {
    var z = reader.quiz, answered = !!z.answer, right = z.answer === z.q.id;
    var line = !answered ? "Which idea said this? 🤔" : right ? "Yes! You really remembered it! +15 XP, +10 💎" : "Close! It was “" + z.q.title + "”. You'll get the next one.";
    el.innerHTML = top + '<div class="reader-stage"><div class="reader-card" style="--topic:' + topic(z.q.topic).color + '">' +
      '<div style="display:flex;gap:10px;align-items:center">' + buddySvg(70, answered ? (right ? "excited" : "sad") : "happy") + '<div class="bubble" style="flex:1">' + esc(line) + "</div></div>" +
      '<div class="quiz-q">“' + esc(z.quote) + '”</div><div class="quiz-opts">' + z.opts.map(function (o) {
        var cls = answered ? (o.id === z.q.id ? "right" : o.id === z.answer ? "wrong" : "") : "";
        return '<button class="quiz-opt ' + cls + '" data-act="quiz-answer" data-id="' + o.id + '"' + (answered ? " disabled" : "") + ">" + esc(o.title) + "</button>";
      }).join("") + "</div></div></div>" +
      '<div class="reader-bottom">' + (answered ? '<button class="btn" data-act="quiz-done">Continue</button>' : '<button class="btn ghost" data-act="quiz-done">Skip</button>') + "</div>";
  }
  function readerStep(d) {
    if (!reader) return;
    if (d > 0 && reader.i === reader.list.length - 1) {
      reader.finished = true; reader.autoplay = false; stopSpeak();
      if (reader.onFinish) reader.doneMsg = reader.onFinish();
    } else {
      reader.i = Math.max(0, Math.min(reader.list.length - 1, reader.i + d));
      if (!reader.autoplay) stopSpeak();
    }
    renderReader();
  }
  function swipe(el) {
    var x0 = null;
    el.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener("touchend", function (e) {
      if (x0 == null) return;
      var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 60) readerStep(dx < 0 ? 1 : -1);
    });
  }

  // ---------- Sheets ----------
  function sheet(html) {
    $modal.innerHTML = '<div class="backdrop" data-act="sheet-close"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + "</div></div>";
  }
  function closeSheet() { $modal.innerHTML = ""; sheetAction = null; }
  var sheetAction = null;
  function askConfirm(title, message, yesLabel, onYes) {
    sheet("<h2>" + esc(title) + '</h2><p class="muted">' + esc(message) + "</p>" +
      '<div class="dialog-actions"><button class="btn ghost" data-act="sheet-close-btn">Keep it</button><button class="btn danger" data-act="sheet-yes">' + esc(yesLabel) + "</button></div>");
    sheetAction = onYes;
  }
  function askText(title, value, placeholder, saveLabel, onSave) {
    sheet("<h2>" + esc(title) + '</h2><form id="ask-form"><input class="text-input" id="ask-input" maxlength="40" required placeholder="' + esc(placeholder) + '" value="' + esc(value || "") + '">' +
      '<div class="dialog-actions"><button class="btn ghost" type="button" data-act="sheet-close-btn">Cancel</button><button class="btn" type="submit">' + esc(saveLabel) + "</button></div></form>");
    var input = document.getElementById("ask-input");
    input.focus(); input.select();
    document.getElementById("ask-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = input.value.trim();
      if (!v) return;
      closeSheet();
      onSave(v.slice(0, 40));
    });
  }
  function stashSheet(id) {
    sheet("<h2>Save to stash</h2>" + state.stashes.map(function (s) {
      var on = s.ideaIds.indexOf(id) >= 0;
      return '<button class="sheet-row" data-act="toggle-stash" data-stash="' + s.id + '" data-id="' + id + '"><span style="font-size:24px">' + s.emoji + "</span><span><b>" + esc(s.name) + '</b><br><span class="small muted">' + s.ideaIds.length + ' ideas</span></span><span class="check">' + (on ? "✅" : "⬜") + "</span></button>";
    }).join("") + '<button class="sheet-row" data-act="new-stash" data-id="' + id + '"><span style="font-size:24px">＋</span><b>New stash</b>' + (!isPro() && state.stashes.length >= FREE_STASH_LIMIT ? " " + proTag() : "") + "</button>");
  }
  function ideaSheet(id) {
    var i = idea(id); if (!i) return;
    var t = topic(i.topic), src = source(i.source);
    sheet('<div class="tag small" style="color:' + t.color + ';font-weight:800;text-transform:uppercase">' + t.emoji + " " + t.name + "</div><h2>" + esc(i.title) + '</h2><p style="font-size:18px">' + esc(i.body) + "</p>" +
      (src ? '<p class="small muted">From <a href="#/source/' + src.id + '" data-act="sheet-link">' + esc(src.title) + "</a> · " + src.type + "</p>" : "") +
      '<div class="idea-actions"><button class="btn" data-act="stash" data-id="' + id + '">' + (isStashed(id) ? "📌 Stashed" : "➕ Stash") + '</button><button class="btn ghost" data-act="like" data-id="' + id + '">' + (state.liked.indexOf(id) >= 0 ? "❤️" : "🤍") + '</button><button class="btn ghost" data-act="listen" data-id="' + id + '">🎧</button><button class="btn ghost" data-act="share" data-id="' + id + '">↗</button></div>' +
      (isMine(i) ? '<p style="text-align:center;margin-top:14px"><button class="link-btn" data-act="delete-idea" data-id="' + id + '">Delete this idea</button></p>' : ""));
    markRead(id);
  }
  function topicsSheet() {
    sheet("<h2>Your topics</h2><p class=\"muted small\">Your feed and daily plan are drawn from these.</p><div class=\"options grid2\">" +
      D.topics.map(function (t) { return optBtn("ptopic", t.id, t.emoji, t.name, state.profile.topics.indexOf(t.id) >= 0, true); }).join("") +
      '</div><button class="btn block" data-act="sheet-close-btn">Done</button>');
  }
  function planSheet() { sheet(renderPlan(state.profile, false) + '<button class="btn block" data-act="sheet-close-btn">Close</button>'); }

  // ---------- Router ----------
  function route() { return (location.hash.replace(/^#\/?/, "") || "home").split("/"); }
  var observer = null, readTimers = {};
  function render() {
    applyTheme();
    if (observer) { observer.disconnect(); observer = null; }
    Object.keys(readTimers).forEach(function (k) { clearTimeout(readTimers[k]); });
    readTimers = {};
    if (!state.onboarded || (API.online && !account)) {
      if (state.onboarded && ob.step === 0) ob.step = stepIdx("signup"); // offline progress: offer to save it
      $tabbar.hidden = true;
      $app.classList.add("no-tabs");
      renderOnboarding();
      return;
    }
    var r = route(), html;
    var full = r[0] === "pro";
    $tabbar.hidden = full;
    $app.classList.toggle("no-tabs", full);
    switch (r[0]) {
      case "home": case "today": html = viewHome(); break;
      case "explore": html = viewExplore(); break;
      case "source": html = viewSource(r[1]); break;
      case "journey": html = viewJourney(r[1]); break;
      case "u": html = viewUser(r[1]); break;
      case "library": case "stashes": html = viewLibrary(); break;
      case "stash": html = viewStash(r[1]); break;
      case "create": html = viewCreate(); break;
      case "me": case "profile": html = viewMe(); break;
      case "pro": html = viewPro(); break;
      case "buddy": html = viewBuddy(); break;
      default: html = viewNotFound();
    }
    $app.innerHTML = html;
    var tab = { today: "home", source: "explore", journey: "explore", stash: "library", stashes: "library", profile: "me", u: "explore", buddy: "me" }[r[0]] || r[0];
    updateTabBuddy();
    $tabbar.querySelectorAll("a").forEach(function (a) { a.classList.toggle("active", a.dataset.tab === tab); });
    bindView(r[0]);
    if (r[0] === "pro") tickCountdown();
  }
  // The Me tab shows a tiny version of your buddy.
  var tabBuddySig = "";
  function updateTabBuddy() {
    var b = state.buddy, sig = [buddyStage(), b.color, b.hat, b.neck, b.back].join("|");
    if (sig === tabBuddySig) return;
    tabBuddySig = sig;
    var span = $tabbar.querySelector('[data-tab="me"] span');
    if (span) { span.className = "tab-buddy"; span.innerHTML = buddySvg(34, "happy"); }
  }
  function rerenderKeepScroll() {
    var y = window.scrollY;
    if (reader) renderReader();
    render();
    window.scrollTo(0, y);
  }

  function bindView(name) {
    if (name === "explore") {
      var q = document.getElementById("ex-q");
      q.addEventListener("input", function () {
        exploreState.q = q.value;
        var pos = q.selectionStart;
        render();
        var n = document.getElementById("ex-q"); n.focus(); n.setSelectionRange(pos, pos);
      });
    }
    if (name === "create") {
      document.getElementById("create-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var f = e.target, title = f.title.value.trim(), body = f.body.value.trim();
        if (!title || !body) return;
        var draft = { title: title, body: body, topic: f.topic.value, source: f.source.value || undefined };
        if (API.online) {
          var btn = f.querySelector("button[type=submit]");
          btn.disabled = true;
          API.createIdea(draft).then(function (r) {
            community.ideas.unshift(r.idea);
            checkBadges(); toast("Idea published ✨"); render();
          }, function (err) { btn.disabled = false; toast(err.message); });
          return;
        }
        state.custom.push(Object.assign({ id: "c" + Date.now(), curator: "me" }, draft));
        save(); checkBadges(); toast("Idea published ✨"); render();
      });
    }
    if ((name === "home" || name === "today") && "IntersectionObserver" in window) {
      // Infinite scroll + count an idea as read once it's been on screen for a moment.
      var timers = readTimers;
      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          var el = en.target;
          if (el.id === "feed-more") {
            if (en.isIntersecting) { feed.shown += 8; rerenderKeepScroll(); }
            return;
          }
          var id = el.dataset.id;
          if (en.isIntersecting) {
            timers[id] = setTimeout(function () {
              if (markRead(id)) {
                el.classList.add("read");
                var gc = document.getElementById("goal-card");
                if (gc) gc.outerHTML = goalCard();
              }
            }, 2500);
          } else clearTimeout(timers[id]);
        });
      }, { threshold: 0.6 });
      document.querySelectorAll(".idea.feed").forEach(function (el) { observer.observe(el); });
      var more = document.getElementById("feed-more");
      if (more) observer.observe(more);
    }
  }

  // ---------- Actions ----------
  function act(name, el) {
    var id = el && el.dataset.id, p = ob.draft;
    switch (name) {
      case "ob-next": {
        var cur = curStep().id;
        if (cur === "name") { captureNameStep(); save(); }
        if (cur === "ready") { act("ob-finish"); return; }
        ob.step++; renderOnboarding(); window.scrollTo(0, 0); break;
      }
      case "ob-back": {
        var bid = curStep().id;
        if (bid === "books" && ob.bookIdx > 0) ob.bookIdx--;
        else if (bid === "ready") ob.step = stepIdx("name");
        else if (bid === "login") ob = { step: 0, draft: null, bookIdx: 0, pause: null };
        else ob.step = Math.max(0, ob.step - 1);
        if (curStep().id === "books") ob.bookIdx = Math.min(ob.bookIdx, 3);
        renderOnboarding(); break;
      }
      case "book":
        p.books[id] = el.dataset.v === "1";
        if (ob.bookIdx < 3) ob.bookIdx++; else { ob.bookIdx = 3; ob.step++; }
        renderOnboarding(); break;
      case "pause-answer": {
        var pm = document.getElementById("pause-modal");
        if (pm) pm.remove();
        if (ob.pause) p.answers[ob.pause.key] = el.dataset.v;
        ob.pause = null; break;
      }
      case "ob-color": captureNameStep(); state.buddy.color = id; renderOnboarding(); break;
      case "show-login": ob.step = "login"; renderOnboarding(); window.scrollTo(0, 0); break;
      case "ob-restart": ob = { step: 0, draft: null, bookIdx: 0, pause: null }; renderOnboarding(); break;
      case "pick": {
        var kind = el.dataset.kind;
        if (kind === "goal") { toggleIn(p.goals, id); p.topics = []; }
        else if (kind === "topic") toggleIn(p.topics, id);
        else if (kind === "age") { p.age = id; applyTheme(); renderOnboarding(); setTimeout(function () { act("ob-next"); }, 250); return; }
        else if (kind === "frustration") p.challenge = id;
        else if (kind === "picture") p.picture = id;
        else if (kind === "energy") p.energy = id;
        else if (kind === "style") toggleIn(p.styles, id);
        else if (kind === "reason") toggleIn(p.reasons, id);
        else if (kind === "ptopic") {
          toggleIn(state.profile.topics, id);
          if (!state.profile.topics.length) state.profile.topics.push(id);
          save(); topicsSheet(); return;
        }
        renderOnboarding(); break;
      }
      case "answer":
        p.answers[id] = +el.dataset.v; renderOnboarding(); break;
      case "minutes":
        p.minutes = +el.dataset.v; renderOnboarding();
        setTimeout(function () { act("ob-next"); }, 220); break;
      case "ob-finish":
        if (API.online && !account) { ob.step = stepIdx("signup"); renderOnboarding(); window.scrollTo(0, 0); break; }
        state.profile = p; state.onboarded = true; ob = { step: 0, draft: null, bookIdx: 0, pause: null };
        save(); paywallReason = ""; paywallFromQuiz = true; location.hash = "#/pro"; render(); window.scrollTo(0, 0); break;

      case "pick-plan": selectedPlan = id; render(); break;
      case "start-trial":
        if (API.online) {
          el.disabled = true;
          API.checkout(selectedPlan).then(function (r) {
            if (r.url) { location.href = r.url; return; } // Stripe Checkout
            return refreshMe().then(function () { toast("👑 Pro unlocked — enjoy!"); paywallFromQuiz = false; location.hash = "#/home"; });
          }).catch(function (e) { el.disabled = false; toast(e.message); });
          break;
        }
        state.pro = { plan: selectedPlan, since: Date.now(), trialEnds: addDays(new Date(), 7).getTime() };
        save(); toast("👑 Pro unlocked — enjoy!"); paywallFromQuiz = false; location.hash = "#/home"; break;
      case "skip-pro":
        if (paywallFromQuiz) { paywallFromQuiz = false; location.hash = "#/home"; } else history.length > 1 ? history.back() : (location.hash = "#/home");
        break;
      case "cancel-pro":
        if (API.online && state.pro && state.pro.provider === "stripe") {
          el.disabled = true;
          API.portal().then(function (r) { location.href = r.url; }, function (e) { el.disabled = false; toast(e.message); });
          break;
        }
        askConfirm("Cancel Pro?", "You'll go back to the free plan.", "Cancel Pro", function () {
          if (API.online) { API.cancel().then(refreshMe).then(function () { location.hash = "#/me"; render(); }, function (e) { toast(e.message); }); return; }
          state.pro = null; save(); location.hash = "#/me"; render();
        });
        break;
      case "logout":
        API.flush().then(API.logout).catch(function () {}).then(function () {
          try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
          location.hash = "";
          location.reload();
        });
        break;
      case "go-pro": closeSheet(); requirePro(el.dataset.reason); break;

      case "feed-tab": feed.tab = id; feed.shown = 8; render(); break;
      case "lib-tab": libTab = id; render(); break;
      case "back": history.length > 1 ? history.back() : (location.hash = "#/home"); break;

      case "read-today": openReader(todaysPicks(), { resume: true }); break;
      case "read-source": openReader(D.ideas.filter(function (i) { return i.source === id; })); break;
      case "read-stash": {
        var st = byId(state.stashes, id);
        openReader(st.ideaIds.map(idea).filter(Boolean)); break;
      }
      case "journey-day": {
        var j = journey(id), k = +el.dataset.day;
        if (journeyLocked(j)) { requirePro("Unlock every journey"); return; }
        if (el.getAttribute("aria-disabled")) { toast("Finish day " + k + " first"); return; }
        state.journeys[j.id] = state.journeys[j.id] || { done: [] }; save();
        openReader(j.days[k].ideas.map(idea).filter(Boolean), {
          onFinish: function () { completeJourneyDay(j.id, k); return k === j.days.length - 1 ? "Journey complete!" : "Day " + (k + 1) + " complete!"; }
        });
        break;
      }
      case "reader-next": readerStep(1); break;
      case "quiz-start": startQuiz(); break;
      case "quiz-answer": {
        var z = reader.quiz;
        if (!z || z.answer) break;
        z.answer = id;
        if (id === z.q.id) { bump("quiz"); gain(15, 10); BB.confetti(60); } else gain(5, 0);
        save(); renderReader(); break;
      }
      case "quiz-done": reader.quiz = null; reader.quizDone = true; renderReader(); break;
      case "celebrate-ok": {
        var cr = document.getElementById("celebrate");
        if (cr) cr.remove();
        celebrations.shift();
        if (celebrations.length) setTimeout(showCelebration, 200); else if (!reader) rerenderKeepScroll();
        break;
      }
      case "claim-quest": {
        var q = byId(QUESTS, id), qs = questState(q);
        if (!qs.done || qs.claimed) break;
        daily().claimed.push(id);
        state.sparks += q.reward;
        gain(10, 0, false);
        xpPop("+" + q.reward + " 💎");
        BB.confetti(70);
        if (todaysQuests().every(function (x) { return questState(x).claimed; })) {
          state.sparks += 30;
          celebrate({ kicker: "Quests complete", title: "All 3 quests done!", text: state.buddy.name + " found a bonus chest: +30 💎", mood: "excited", cta: "Collect" });
        }
        save(); rerenderKeepScroll(); break;
      }
      case "buddy-tap": {
        var btn = el;
        btn.classList.remove("wiggle"); void btn.offsetWidth; btn.classList.add("wiggle");
        var bub = document.getElementById("buddy-bubble");
        if (bub) { bub.textContent = buddyLine(true); bub.style.animation = "none"; void bub.offsetWidth; bub.style.animation = ""; }
        break;
      }
      case "rename-buddy":
        askText("Rename your buddy", state.buddy.name, "Buddy name", "Save", function (v) { state.buddy.name = v.slice(0, 16); save(); render(); });
        break;
      case "ward-color": {
        var c = BB.COLORS[id], have = !c.price || state.buddy.owned.indexOf(id) >= 0;
        if (!have) {
          if (c.level && level() < c.level) { toast("🔒 " + c.name + " unlocks at level " + c.level); break; }
          if (state.sparks < c.price) { toast("You need " + (c.price - state.sparks) + " more 💎"); break; }
          state.sparks -= c.price; state.buddy.owned.push(id); BB.confetti(60); toast("Unlocked " + c.name + "!");
        }
        state.buddy.color = id; tabBuddySig = ""; save(); rerenderKeepScroll(); break;
      }
      case "ward-item": {
        var it = byId(BB.ITEMS, id), slot = it.slot === "head" ? "hat" : it.slot;
        if (state.buddy.owned.indexOf(id) < 0) {
          if (level() < it.level) { toast("🔒 " + it.name + " unlocks at level " + it.level); break; }
          if (state.sparks < it.price) { toast("You need " + (it.price - state.sparks) + " more 💎"); break; }
          state.sparks -= it.price; state.buddy.owned.push(id); BB.confetti(60); toast(it.emoji + " " + it.name + " is yours!");
          state.buddy[slot] = id;
        } else state.buddy[slot] = state.buddy[slot] === id ? null : id;
        tabBuddySig = ""; save(); rerenderKeepScroll(); break;
      }
      case "buy-freeze":
        if (state.freezes >= 2) break;
        if (state.sparks < 50) { toast("You need " + (50 - state.sparks) + " more 💎"); break; }
        state.sparks -= 50; state.freezes++; save(); toast("❄️ Streak freeze ready"); rerenderKeepScroll(); break;
      case "reader-prev": readerStep(-1); break;
      case "reader-close": closeReader(); break;
      case "reader-listen":
        if (!requirePro("Listen to every idea")) { closeReader(); return; }
        reader.autoplay = !reader.autoplay;
        if (!reader.autoplay) stopSpeak();
        renderReader(); break;

      case "open-idea": ideaSheet(id); break;
      case "open-source": location.hash = "#/source/" + id; break;
      case "open-user": closeSheet(); location.hash = "#/u/" + id; break;
      case "open-journey": location.hash = "#/journey/" + id; break;
      case "open-stash": location.hash = "#/stash/" + id; break;
      case "ex-topic": exploreState.topic = id; render(); break;

      case "follow": {
        var c = curator(id);
        toast(toggleFollow(id) ? "Following " + c.name : "Unfollowed " + c.name);
        rerenderKeepScroll(); break;
      }
      case "like": toast(toggleLike(id) ? "Liked ❤️" : "Removed like"); refreshSheetOrView(id); break;
      case "listen": {
        if (!requirePro("Listen to every idea")) { closeSheet(); return; }
        var li = idea(id);
        if (speaking === id) stopSpeak(); else speak(li, function () { rerenderKeepScroll(); });
        rerenderKeepScroll(); break;
      }
      case "stash": stashSheet(id); break;
      case "toggle-stash": {
        var s = byId(state.stashes, el.dataset.stash);
        var k2 = s.ideaIds.indexOf(id);
        if (k2 < 0 && !isPro() && stashedTotal() >= FREE_SAVE_LIMIT) { closeSheet(); requirePro("Save unlimited ideas"); return; }
        if (k2 >= 0) s.ideaIds.splice(k2, 1); else { s.ideaIds.push(id); bump("stash"); gain(5, 1); }
        save(); checkBadges(); toast(k2 >= 0 ? "Removed from " + s.name : "Saved to " + s.name);
        stashSheet(id); rerenderKeepScroll(); break;
      }
      case "stash-all": {
        var ids = D.ideas.filter(function (i) { return i.source === id; }).map(function (i) { return i.id; });
        var fav = state.stashes[0];
        if (!fav) return;
        var add = ids.filter(function (x) { return fav.ideaIds.indexOf(x) < 0; });
        if (!isPro() && stashedTotal() + add.length > FREE_SAVE_LIMIT) { requirePro("Save unlimited ideas"); return; }
        fav.ideaIds = fav.ideaIds.concat(add); save(); checkBadges();
        toast("Saved " + add.length + " ideas to " + fav.name); render(); break;
      }
      case "new-stash": {
        if (!isPro() && state.stashes.length >= FREE_STASH_LIMIT) { closeSheet(); requirePro("Create unlimited stashes"); return; }
        askText("New stash", "", "e.g. Morning routine", "Create", function (nm) {
          var emojis = ["📘", "🧠", "💡", "🌱", "🎯", "🚀", "🧩", "🌙"];
          var ns = { id: "st" + Date.now(), name: nm, emoji: emojis[state.stashes.length % emojis.length], ideaIds: id ? [id] : [] };
          state.stashes.push(ns); save(); checkBadges();
          toast(id ? "Saved to " + ns.name : "Created " + ns.name);
          if (id) stashSheet(id);
          rerenderKeepScroll();
        });
        break;
      }
      case "rename-stash": {
        var rs = byId(state.stashes, id);
        askText("Rename stash", rs.name, "Stash name", "Save", function (nn) { rs.name = nn; save(); render(); });
        break;
      }
      case "delete-stash":
        askConfirm("Delete this stash?", "The ideas in it stay available everywhere else.", "Delete stash", function () {
          state.stashes = state.stashes.filter(function (x) { return x.id !== id; });
          save(); location.hash = "#/library";
        });
        break;
      case "share": shareIdea(id); break;
      case "delete-idea": {
        askConfirm("Delete this idea?", "It will be removed from your profile and everyone's feed.", "Delete idea", function () {
          var drop = function () {
            community.ideas = community.ideas.filter(function (x) { return x.id !== id; });
            state.custom = state.custom.filter(function (x) { return x.id !== id; });
            save(); toast("Idea deleted"); rerenderKeepScroll();
          };
          if (API.online && account) API.deleteIdea(id).then(drop, function (e) { toast(e.message); });
          else drop();
        });
        break;
      }

      case "set-min": state.profile.minutes = +el.dataset.v; save(); render(); break;
      case "set-theme": state.theme = el.dataset.v; save(); render(); break;
      case "set-look": state.look = el.dataset.v; save(); render(); break;
      case "edit-topics": topicsSheet(); break;
      case "view-plan": planSheet(); break;
      case "retake": state.onboarded = false; ob = { step: stepIdx("age"), draft: null, bookIdx: 0, pause: null }; save(); render(); break;
      case "reset":
        askConfirm("Reset everything?", "This erases your plan, stashes, badges and reading history.", "Erase my data", function () {
          var keepPro = state.pro;
          state = defaultState(); ob = { step: 0, draft: null, bookIdx: 0, pause: null };
          if (API.online) state.pro = keepPro; // a real subscription isn't part of the reset
          save(); location.hash = ""; render();
        });
        break;

      case "sheet-close": if (el.classList.contains("backdrop")) { closeSheet(); rerenderKeepScroll(); } break;
      case "sheet-close-btn": closeSheet(); rerenderKeepScroll(); break;
      case "sheet-yes": { var fn = sheetAction; closeSheet(); if (fn) fn(); break; }
      case "sheet-link": closeSheet(); break;
    }
  }
  function refreshSheetOrView(id) {
    if ($modal.querySelector(".sheet") && !$modal.querySelector("[data-act=toggle-stash]") && !$modal.querySelector("[data-kind=ptopic]")) ideaSheet(id);
    rerenderKeepScroll();
  }
  function toggleIn(arr, v) { var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }
  function shareIdea(id) {
    var i = idea(id); if (!i) return;
    var text = i.title + " — " + i.body + "\n\nvia Brightbits";
    var copy = function () {
      if (!navigator.clipboard) { toast("Sharing isn't available here"); return; }
      navigator.clipboard.writeText(text).then(function () { toast("Copied to clipboard"); }, function () { toast("Couldn't copy"); });
    };
    // Fall back to copying when the share sheet is unavailable or refused (but not when the user just closed it).
    if (navigator.share) navigator.share({ title: i.title, text: text }).catch(function (e) { if (!e || e.name !== "AbortError") copy(); });
    else copy();
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var name = el.dataset.act;
    // Clicks inside a sheet (not on an action) shouldn't close it.
    if (name === "sheet-close" && e.target !== el) return;
    if (el.disabled) return;
    e.stopPropagation();
    act(name, el);
  });
  document.addEventListener("keydown", function (e) {
    if (document.getElementById("celebrate")) {
      if (e.key === "Escape") act("celebrate-ok");
      return;
    }
    if (reader && reader.quiz) return;
    if (reader) {
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); readerStep(1); }
      else if (e.key === "ArrowLeft") readerStep(-1);
      else if (e.key === "Escape") closeReader();
    } else if (e.key === "Escape" && $modal.innerHTML) { closeSheet(); rerenderKeepScroll(); }
  });
  window.addEventListener("hashchange", function () { closeSheet(); stopSpeak(); render(); window.scrollTo(0, 0); });

  function handleCheckoutReturn() {
    var params = new URLSearchParams(location.search), result = params.get("checkout");
    if (!result) return;
    history.replaceState(null, "", location.pathname + location.hash);
    if (result === "cancel") { toast("Checkout cancelled"); return; }
    // The webhook can land a moment after the redirect, so poll briefly.
    toast("Finishing up your subscription…");
    var tries = 0;
    (function poll() {
      refreshMe().then(function () {
        if (isPro()) { toast("👑 Welcome to Pro!"); render(); }
        else if (++tries < 8) setTimeout(poll, 1500);
        else toast("Payment received — Pro will unlock shortly");
      }, function () {});
    })();
  }

  $app.innerHTML = '<div class="empty">Loading…</div>';
  API.init().then(function (online) {
    if (!online) return;
    return API.me().then(applyServer, function () { account = null; }).then(loadCommunity);
  }).then(function () {
    if (account) handleCheckoutReturn();
    checkBadges();
    if (state.onboarded) { daily(); applyFreezes(); checkEvolution(); checkLevel(); }
    render();
  });
})();
