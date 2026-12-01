// Brightbits learning buddy: an SVG creature that evolves with your streak, plus confetti.
window.BB_BUDDY = (function () {
  "use strict";

  // Evolution stages, unlocked by streak length (days).
  var STAGES = [
    { id: 0, name: "Egg", days: 0, blurb: "Something is wiggling inside…" },
    { id: 1, name: "Hatchling", days: 1, blurb: "Fresh out of the shell and hungry for ideas." },
    { id: 2, name: "Sprout", days: 3, blurb: "A little leaf of wisdom is growing." },
    { id: 3, name: "Scholar", days: 7, blurb: "Glasses on. Cap on. Ready to learn." },
    { id: 4, name: "Explorer", days: 14, blurb: "Off to find ideas in faraway topics." },
    { id: 5, name: "Sage", days: 30, blurb: "Knows a thing or two. Glows a little." },
    { id: 6, name: "Legend", days: 100, blurb: "Crowned by 100 days of curiosity." }
  ];
  function stageFor(streakDays) {
    var s = 0;
    STAGES.forEach(function (st) { if (streakDays >= st.days) s = st.id; });
    return s;
  }

  // Body colours: [light, main, dark].
  var COLORS = {
    mango: { name: "Amber", c: ["#f3dcae", "#d9a656", "#a9772e"] },
    bubblegum: { name: "Rose", c: ["#f1d3d3", "#c98b8b", "#9a6060"] },
    mint: { name: "Sage", c: ["#d6e7dc", "#86b39a", "#5a8a70"] },
    sky: { name: "Ocean", c: ["#d3e2ee", "#6f9cc0", "#47718f"] },
    grape: { name: "Plum", c: ["#e0d6ea", "#9580b0", "#685783"], price: 60, level: 3 },
    coral: { name: "Clay", c: ["#efd5c8", "#c4876a", "#935d45"], price: 60, level: 4 },
    galaxy: { name: "Midnight", c: ["#a9b6c9", "#3e5470", "#243246"], price: 150, level: 6, stars: true },
    gold: { name: "Gold", c: ["#f5e6b5", "#d6b25a", "#a5832f"], price: 300, level: 10, shine: true }
  };

  // Cosmetics bought with sparks. slot: head (replaces stage headwear), neck, back.
  var ITEMS = [
    { id: "party", name: "Party hat", slot: "head", price: 30, level: 1, emoji: "🥳" },
    { id: "flower", name: "Daisy", slot: "head", price: 30, level: 1, emoji: "🌼" },
    { id: "bowtie", name: "Bow tie", slot: "neck", price: 35, level: 2, emoji: "🎀" },
    { id: "beanie", name: "Cozy beanie", slot: "head", price: 45, level: 2, emoji: "🧶" },
    { id: "headphones", name: "Headphones", slot: "head", price: 60, level: 3, emoji: "🎧" },
    { id: "cape", name: "Hero cape", slot: "back", price: 90, level: 4, emoji: "🦸" },
    { id: "cowboy", name: "Cowboy hat", slot: "head", price: 80, level: 5, emoji: "🤠" },
    { id: "halo", name: "Halo", slot: "head", price: 120, level: 7, emoji: "😇" }
  ];

  var uid = 0;

  function eyes(mood, ink) {
    var e = "";
    if (mood === "sleepy") {
      e = '<path d="M-31,-10 Q-22,-3 -13,-10 M13,-10 Q22,-3 31,-10" stroke="' + ink + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
    } else if (mood === "excited") {
      e = '<path d="M-31,-8 L-22,-18 L-13,-8 M13,-8 L22,-18 L31,-8" stroke="' + ink + '" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
    } else {
      var py = mood === "sad" ? -8 : -12;
      [-22, 22].forEach(function (x) {
        e += '<circle cx="' + x + '" cy="-12" r="12" fill="#fff"/>' +
          '<circle cx="' + (x + 1) + '" cy="' + py + '" r="7" fill="' + ink + '"/>' +
          '<circle cx="' + (x + 3.5) + '" cy="' + (py - 3) + '" r="2.6" fill="#fff"/>';
      });
      if (mood === "sad") e += '<path d="M-32,-30 L-14,-26 M32,-30 L14,-26" stroke="' + ink + '" stroke-width="3.5" stroke-linecap="round"/>';
    }
    return '<g class="bb-eyes">' + e + "</g>";
  }
  function mouth(mood, ink) {
    if (mood === "excited") return '<path d="M-13,8 Q0,30 13,8 Z" fill="' + ink + '"/><path d="M-6,17 Q0,24 6,17 Z" fill="#ff7b9c"/>';
    if (mood === "sleepy") return '<ellipse cx="0" cy="14" rx="4" ry="5" fill="' + ink + '"/>' +
      '<text x="34" y="-40" font-size="18" font-weight="800" fill="' + ink + '" opacity=".55" class="bb-zzz">z</text>';
    if (mood === "sad") return '<path d="M-9,17 Q0,8 9,17" stroke="' + ink + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
    return '<path d="M-11,8 Q0,20 11,8" stroke="' + ink + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
  }

  // Headwear, drawn relative to the top of the head (y ≈ -68).
  var HEAD = {
    shell: '<path d="M-42,-50 L-32,-60 L-22,-52 L-11,-64 L0,-54 L11,-64 L22,-52 L32,-60 L42,-50 C38,-78 -38,-78 -42,-50Z" fill="#fff8e7" stroke="#e9d9b8" stroke-width="2"/><circle cx="-16" cy="-66" r="3.5" fill="#f3cf8a"/><circle cx="14" cy="-70" r="2.5" fill="#f3cf8a"/>',
    sprout: '<path d="M0,-66 C-1,-78 2,-86 0,-96" stroke="#2b9a4a" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<path d="M0,-90 C-18,-104 -34,-92 -30,-82 C-20,-80 -8,-82 0,-90Z" fill="#41c463"/><path d="M1,-94 C16,-112 34,-102 30,-90 C20,-87 8,-88 1,-94Z" fill="#5ad47a"/>',
    gradcap: '<path d="M-30,-62 L30,-62 L30,-50 C14,-44 -14,-44 -30,-50Z" fill="#2a2440"/><path d="M0,-86 L50,-70 L0,-54 L-50,-70Z" fill="#3a3358"/>' +
      '<path d="M0,-70 L34,-62 L36,-40" stroke="#ffc928" stroke-width="3" fill="none"/><circle cx="36" cy="-38" r="5" fill="#ffc928"/>',
    safari: '<ellipse cx="0" cy="-56" rx="64" ry="12" fill="#c9a26b"/><path d="M-38,-58 C-38,-96 38,-96 38,-58Z" fill="#dcb67e"/><rect x="-38" y="-66" width="76" height="8" fill="#8a5a2b"/>',
    wizard: '<path d="M-46,-56 C-20,-66 20,-66 46,-56 L40,-50 C20,-58 -20,-58 -40,-50Z" fill="#5b3fd1"/><path d="M-34,-58 L4,-140 C10,-150 24,-146 30,-134 L18,-136 L34,-58Z" fill="#6d4ef0"/>' +
      '<path d="M-6,-92 l3,7 7,1 -5,5 1,7 -6,-3 -6,3 1,-7 -5,-5 7,-1Z" fill="#ffe27a"/><circle cx="16" cy="-72" r="3" fill="#ffe27a"/><circle cx="-18" cy="-70" r="2" fill="#ffe27a"/>',
    crown: '<path d="M-40,-58 L-44,-98 L-22,-76 L0,-108 L22,-76 L44,-98 L40,-58Z" fill="#ffcc2e" stroke="#e0a400" stroke-width="3" stroke-linejoin="round"/>' +
      '<circle cx="0" cy="-74" r="6" fill="#ff4f7b"/><circle cx="-24" cy="-66" r="4.5" fill="#3d9bff"/><circle cx="24" cy="-66" r="4.5" fill="#25cf9d"/>',
    party: '<path d="M-20,-62 L4,-124 L26,-60Z" fill="#ff5fa2"/><path d="M-12,-82 L18,-82 M-6,-98 L14,-98" stroke="#ffe27a" stroke-width="5"/><circle cx="4" cy="-126" r="8" fill="#ffe27a"/>',
    flower: '<g transform="translate(-30 -60)">' + [0, 72, 144, 216, 288].map(function (a) { return '<ellipse rx="7" ry="13" cy="-12" fill="#fff" transform="rotate(' + a + ')"/>'; }).join("") + '<circle r="7" fill="#ffc928"/></g>',
    beanie: '<path d="M-52,-46 C-52,-100 52,-100 52,-46Z" fill="#ff6a4d"/><rect x="-55" y="-54" width="110" height="16" rx="8" fill="#ffd0c2"/><circle cx="0" cy="-98" r="12" fill="#ffd0c2"/>' +
      '<path d="M-30,-60 L-30,-84 M-10,-60 L-10,-90 M10,-60 L10,-90 M30,-60 L30,-84" stroke="#d9472c" stroke-width="3" opacity=".5"/>',
    headphones: '<path d="M-62,-14 C-66,-90 66,-90 62,-14" stroke="#2a2440" stroke-width="9" fill="none"/><rect x="-74" y="-26" width="20" height="36" rx="9" fill="#ff5fa2"/><rect x="54" y="-26" width="20" height="36" rx="9" fill="#ff5fa2"/>',
    cowboy: '<ellipse cx="0" cy="-58" rx="76" ry="14" fill="#a86b32"/><path d="M-36,-60 C-40,-104 -8,-92 0,-100 C8,-92 40,-104 36,-60Z" fill="#c4803d"/><rect x="-37" y="-70" width="74" height="7" fill="#5a3415"/>',
    halo: '<ellipse cx="0" cy="-94" rx="34" ry="9" fill="none" stroke="#ffd84a" stroke-width="7" class="bb-halo"/>'
  };
  var STAGE_HEAD = { 1: "shell", 2: "sprout", 3: "gradcap", 4: "safari", 5: "wizard", 6: "crown" };

  /**
   * Render the buddy.
   * opts: { stage, color, hat, neck, back, mood: happy|excited|sleepy|sad, size, label }
   */
  function svg(opts) {
    opts = opts || {};
    var id = "bb" + (++uid);
    var stage = opts.stage || 0;
    var col = COLORS[opts.color] || COLORS.mango;
    var c = col.c, ink = "#2a2440";
    var size = opts.size || 120;
    var mood = opts.mood || "happy";
    var out = '<svg class="bb-buddy stage-' + stage + " mood-" + mood + '" width="' + size + '" height="' + size + '" viewBox="-100 -130 200 210" role="img" aria-label="' + (opts.label || "Your learning buddy") + '">' +
      "<defs>" +
      '<radialGradient id="' + id + 'g" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="' + c[0] + '"/><stop offset=".55" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></radialGradient>' +
      '<radialGradient id="' + id + 'a" r="50%"><stop offset="0" stop-color="' + (stage >= 6 ? "#ffe27a" : c[0]) + '" stop-opacity=".9"/><stop offset="1" stop-color="' + c[0] + '" stop-opacity="0"/></radialGradient>' +
      "</defs>";

    // Aura for the late stages.
    if (stage >= 5) out += '<circle cx="0" cy="-4" r="96" fill="url(#' + id + 'a)" class="bb-aura"/>';
    if (stage >= 6) {
      out += '<g class="bb-rays" opacity=".55">' + [0, 30, 60, 90, 120, 150].map(function (a) {
        return '<rect x="-3" y="-118" width="6" height="236" rx="3" fill="#ffd84a" transform="rotate(' + a + ')"/>';
      }).join("") + "</g>";
    }

    out += '<g class="bb-body">';
    if (stage === 0) {
      // The egg, with spots in the buddy's colour and eyes peeking through a crack.
      out += '<ellipse cx="0" cy="72" rx="48" ry="8" fill="' + ink + '" opacity=".12"/>' +
        '<path d="M0,-82 C42,-82 62,-12 62,18 C62,58 33,72 0,72 C-33,72 -62,58 -62,18 C-62,-12 -42,-82 0,-82Z" fill="#fff8e7" stroke="#eadcc0" stroke-width="3"/>' +
        '<circle cx="-30" cy="30" r="10" fill="' + c[1] + '" opacity=".75"/><circle cx="28" cy="42" r="7" fill="' + c[1] + '" opacity=".75"/><circle cx="20" cy="-46" r="8" fill="' + c[1] + '" opacity=".75"/><circle cx="-14" cy="-58" r="5" fill="' + c[1] + '" opacity=".75"/>' +
        '<path d="M-46,-6 L-30,-16 L-18,-4 L-4,-18 L10,-4 L24,-16 L36,-4 L48,-12" stroke="#cdb894" stroke-width="3" fill="none" stroke-linejoin="round"/>' +
        '<path d="M-44,-2 L-30,-12 L-18,0 L-4,-14 L10,0 L24,-12 L36,0 L46,-8 L46,8 L-44,8Z" fill="' + ink + '"/>' +
        (mood === "sleepy" ? "" : '<g class="bb-eyes"><circle cx="-16" cy="3" r="4.5" fill="#fff"/><circle cx="16" cy="3" r="4.5" fill="#fff"/></g>');
    } else {
      var sc = stage === 1 ? 0.8 : stage === 2 ? 0.9 : 1;
      out += '<g transform="translate(0 ' + (1 - sc) * 60 + ") scale(" + sc + ')">';
      if (opts.back === "cape") out += '<path d="M-46,-24 C-96,26 -92,76 -50,80 L50,80 C92,76 96,26 46,-24Z" fill="#e63950"/><path d="M-46,-24 C-70,20 -66,60 -44,74" stroke="#b81f37" stroke-width="4" fill="none"/>';
      out += '<ellipse cx="0" cy="70" rx="54" ry="8" fill="' + ink + '" opacity=".12"/>' +
        '<ellipse cx="-26" cy="62" rx="17" ry="9" fill="' + c[2] + '"/><ellipse cx="26" cy="62" rx="17" ry="9" fill="' + c[2] + '"/>' +
        '<ellipse cx="-62" cy="16" rx="11" ry="17" fill="' + c[1] + '" transform="rotate(25 -62 16)" class="bb-arm-l"/>' +
        '<ellipse cx="62" cy="16" rx="11" ry="17" fill="' + c[1] + '" transform="rotate(-25 62 16)" class="bb-arm-r"/>' +
        '<path d="M-64,8 C-64,-50 -34,-72 0,-72 C34,-72 64,-50 64,8 C64,52 36,66 0,66 C-36,66 -64,52 -64,8Z" fill="url(#' + id + 'g)"/>' +
        '<ellipse cx="0" cy="28" rx="36" ry="28" fill="#fff" opacity=".32"/>';
      if (col.stars) out += '<circle cx="-30" cy="-40" r="2" fill="#fff"/><circle cx="34" cy="-30" r="1.5" fill="#fff"/><circle cx="-10" cy="44" r="1.5" fill="#fff"/><circle cx="40" cy="30" r="2" fill="#fff"/>';
      if (col.shine) out += '<path d="M-40,-44 Q-30,-60 -12,-62" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none" opacity=".7"/>';
      out += '<ellipse cx="-40" cy="8" rx="9" ry="6" fill="#ff7b9c" opacity=".55"/><ellipse cx="40" cy="8" rx="9" ry="6" fill="#ff7b9c" opacity=".55"/>';
      out += eyes(mood, ink) + mouth(mood, ink);
      // Scholar glasses from stage 3 on.
      if (stage >= 3 && mood !== "sleepy") out += '<g fill="none" stroke="' + ink + '" stroke-width="3.5"><circle cx="-22" cy="-12" r="16"/><circle cx="22" cy="-12" r="16"/><path d="M-6,-14 Q0,-19 6,-14"/></g>';
      // Explorer scarf from stage 4 on (unless a bow tie is worn).
      if (opts.neck === "bowtie") out += '<path d="M0,38 L-20,28 L-20,48Z M0,38 L20,28 L20,48Z" fill="#ff5fa2"/><circle cx="0" cy="38" r="6" fill="#d8357c"/>';
      else if (stage >= 4) out += '<path d="M-44,34 C-20,46 20,46 44,34 L44,46 C20,58 -20,58 -44,46Z" fill="#ff4f5e"/><path d="M24,46 L32,78 L18,76 L14,48Z" fill="#ff4f5e"/><path d="M-30,40 L-30,52 M-10,44 L-10,56 M10,44 L10,56 M30,40 L30,52" stroke="#fff" stroke-width="3" opacity=".6"/>';
      var head = opts.hat && HEAD[opts.hat] ? opts.hat : STAGE_HEAD[stage];
      if (head) out += HEAD[head];
      out += "</g>";
    }
    out += "</g>";

    if (stage >= 5) out += '<g class="bb-sparkles"><path d="M-74,-60 l3,8 8,3 -8,3 -3,8 -3,-8 -8,-3 8,-3Z" fill="#ffe27a"/><path d="M76,-20 l2,6 6,2 -6,2 -2,6 -2,-6 -6,-2 6,-2Z" fill="#ffe27a"/></g>';
    return out + "</svg>";
  }

  // ---------- Confetti ----------
  var CONFETTI = ["#1f6f6a", "#d9a656", "#86b39a", "#6f9cc0", "#c4876a"];
  function confetti(amount) {
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var cv = document.createElement("canvas");
    cv.className = "bb-confetti";
    var dpr = window.devicePixelRatio || 1, W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    document.body.appendChild(cv);
    var ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    var parts = [];
    for (var i = 0; i < Math.round((amount || 140) * 0.55); i++) {
      parts.push({
        x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35,
        vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4,
        r: Math.random() * 6 + 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        c: CONFETTI[i % CONFETTI.length], round: Math.random() < 0.35
      });
    }
    var start = performance.now();
    (function frame(t) {
      var el = t - start;
      ctx.clearRect(0, 0, W, H);
      parts.forEach(function (p) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, 1 - el / 2600);
        ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.r / 2, 0, 7); ctx.fill(); } else ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
        ctx.restore();
      });
      if (el < 2600) requestAnimationFrame(frame); else cv.remove();
    })(start);
  }

  return { STAGES: STAGES, COLORS: COLORS, ITEMS: ITEMS, stageFor: stageFor, svg: svg, confetti: confetti };
})();
