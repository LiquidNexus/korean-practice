"use strict";
/* 한글 Practice — a small offline-capable study app.
 * Content: Korean Wiki Project (koreanwikiproject.com), CC BY-NC-SA 3.0. */

const $view = document.getElementById("view");
const $title = document.getElementById("title");
const $back = document.getElementById("back");
let H = null; // hangul data {letters, words}
let V = null; // vocab categories [{id,name,words}]

/* ---------------- utilities ---------------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
const store = {
  get(k, d) { try { const v = localStorage.getItem("kp:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem("kp:" + k, JSON.stringify(v)); },
};
function toast(msg, ms = 2200) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
/** Parse an HTML snippet and return its first element. */
function h(html) { const d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstElementChild; }

/* ---------------- audio ---------------- */
const player = new Audio();
player.preload = "auto";
const blobs = new Map();
let unlocked = false;
document.addEventListener("touchend", unlock, { once: true });
document.addEventListener("click", unlock, { once: true });
/* iOS only lets audio play after a user gesture; play a silent clip on the first tap. */
function unlock() {
  if (unlocked) return; unlocked = true;
  player.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
  player.play().catch(() => {});
}
/* Recordings are played from blob URLs: Safari's media element does range requests,
 * which service-worker cached responses don't answer well. */
function loadAudio(url) {
  if (blobs.has(url)) return blobs.get(url);
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
    .then((b) => URL.createObjectURL(b));
  blobs.set(url, p);
  p.catch(() => blobs.delete(url));
  return p;
}
function preload(urls) { (urls || []).forEach((u) => loadAudio(u).catch(() => {})); }
async function playUrl(url) {
  try {
    if (window.speechSynthesis) speechSynthesis.cancel();
    player.pause();
    player.src = await loadAudio(url);
    await player.play();
  } catch (e) { toast("Couldn't play audio (offline?)"); }
}
let koVoice = null;
function findVoice() {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  koVoice = vs.find((v) => /^ko/i.test(v.lang) && /yuna|siri/i.test(v.name)) || vs.find((v) => /^ko/i.test(v.lang)) || null;
}
if (window.speechSynthesis) { findVoice(); speechSynthesis.onvoiceschanged = findVoice; }
function speak(text) {
  if (!window.speechSynthesis) return toast("Speech isn't supported here");
  player.pause();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ko-KR"; u.rate = store.get("rate", 0.8);
  if (koVoice) u.voice = koVoice;
  speechSynthesis.speak(u);
}
/** Play a recording if we have one, else use the device's Korean voice. */
function say(text, audio, which = 0) { if (audio && audio.length) playUrl(audio[Math.min(which, audio.length - 1)]); else speak(text); }

/* ---------------- navigation ---------------- */
let stack = [];
function show(title, render, push = true) {
  if (push) stack.push({ title, render });
  $title.textContent = title;
  $back.hidden = stack.length <= 1;
  $view.innerHTML = "";
  window.scrollTo(0, 0);
  render($view);
}
function back() { if (stack.length > 1) { stack.pop(); const s = stack[stack.length - 1]; show(s.title, s.render, false); } }
$back.onclick = back;
function tab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  ({ hangul: hangulHome, vocab: vocabHome, more: moreHome })[name]();
}
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => tab(b.dataset.tab)));

function menuItem(ico, title, sub, right, onclick) {
  const b = document.createElement("button");
  b.className = "item";
  b.innerHTML = `<span class="ico">${ico}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span><span class="right">${esc(right ?? "")}</span>`;
  b.onclick = onclick;
  return b;
}
function playBtn(onclick, label = "▶", cls = "") {
  const b = document.createElement("button");
  b.className = "play " + cls; b.textContent = label; b.onclick = onclick;
  b.setAttribute("aria-label", "Play audio");
  return b;
}
function wordRow(ko, en, onplay, extra = "") {
  const r = document.createElement("div"); r.className = "wordrow";
  r.appendChild(playBtn(onplay, "▶", "sm"));
  r.appendChild(h(`<div><div class="ko">${esc(ko)}</div><div class="en">${esc(en)}</div></div>`));
  if (extra) r.appendChild(h(`<span class="lvl">${esc(extra)}</span>`));
  return r;
}

/* ---------------- stats (per-item right/wrong) ---------------- */
const stats = store.get("stats", {});
function record(key, ok) {
  const s = stats[key] || (stats[key] = { r: 0, w: 0 });
  ok ? s.r++ : s.w++;
  store.set("stats", stats);
}
/* Unseen and often-missed items are picked more often. */
function weight(key) {
  const s = stats[key];
  if (!s) return 2.5;
  return 1 + (4 * (s.w + 1)) / (s.r + s.w + 2);
}
function weightedSample(items, keyFn, n) {
  const pool = items.slice(), out = [];
  while (out.length < n && pool.length) {
    const ws = pool.map((it) => weight(keyFn(it)));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0), i = 0;
    while ((r -= ws[i]) > 0 && i < ws.length - 1) i++;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

/* ---------------- generic multiple-choice quiz ---------------- */
/**
 * cfg: { title, items, n, key(it), prompt(it, el), label(it), distractors(it, all),
 *        textChoices, after(it, ok, el), reviewRow(it) }
 */
function runQuiz(cfg) {
  const qs = weightedSample(cfg.items, cfg.key, Math.min(cfg.n || 10, cfg.items.length));
  let i = 0, score = 0;
  const missed = [];
  show(cfg.title, function render(el) {
    if (i >= qs.length) return results(el);
    const it = qs[i];
    const seen = new Set([cfg.label(it)]);
    const others = shuffle(cfg.distractors(it, cfg.items)).filter((o) => !seen.has(cfg.label(o)) && seen.add(cfg.label(o))).slice(0, 3);
    const opts = shuffle([it, ...others]);
    el.innerHTML = `<div class="bar"><span>${i + 1} / ${qs.length}</span><span>✓ ${score}</span></div>
      <div class="progress"><div style="width:${(i / qs.length) * 100}%"></div></div>
      <div class="card" id="q"></div><div class="choices" id="ch"></div><div id="after"></div>`;
    cfg.prompt(it, el.querySelector("#q"));
    const ch = el.querySelector("#ch");
    let answered = false;
    opts.forEach((o) => {
      const b = document.createElement("button");
      b.className = "choice" + (cfg.textChoices ? " text" : "");
      b.textContent = cfg.label(o);
      b.onclick = () => {
        if (answered) return; answered = true;
        const ok = o === it;
        record(cfg.key(it), ok);
        if (ok) score++; else missed.push(it);
        b.classList.add(ok ? "right" : "wrong");
        [...ch.children].forEach((c, k) => { if (opts[k] === it) c.classList.add("right"); });
        const after = el.querySelector("#after");
        if (cfg.after) cfg.after(it, ok, after);
        const next = document.createElement("button");
        next.className = "btn primary wide"; next.style.marginTop = "14px";
        next.textContent = i + 1 < qs.length ? "Next" : "See results";
        next.onclick = () => { i++; render(el); };
        after.appendChild(next);
        if (ok && store.get("autoNext", true)) setTimeout(() => { if (el.contains(next)) next.click(); }, 1100);
      };
      ch.appendChild(b);
    });
  });
  function results(el) {
    el.innerHTML = `<div class="card"><div class="big">${score} / ${qs.length}</div>
      <p class="muted">${score === qs.length ? "Perfect! 🎉" : score >= qs.length * 0.7 ? "Nice work!" : "Keep going — missed items come up more often."}</p></div>`;
    if (missed.length) {
      el.appendChild(h(`<h2>Review these</h2>`));
      const list = document.createElement("div"); list.className = "list";
      missed.forEach((m) => list.appendChild(cfg.reviewRow(m)));
      el.appendChild(list);
    }
    const row = document.createElement("div"); row.className = "row";
    const again = document.createElement("button"); again.className = "btn primary"; again.textContent = "Another round";
    again.onclick = () => { stack.pop(); runQuiz(cfg); };
    const done = document.createElement("button"); done.className = "btn"; done.textContent = "Done";
    done.onclick = back;
    row.append(again, done); el.appendChild(row);
  }
}

/* ---------------- Hangul ---------------- */
const letterAudio = (l) => (l.audio.length ? l.audio : l.nameAudio);
function hangulHome() {
  stack = [];
  show("한글 Hangul", (el) => {
    const m = document.createElement("div"); m.className = "menu";
    const listenable = H.letters.filter((l) => letterAudio(l).length);
    m.append(
      menuItem("ㄱ", "Letters", "All 40 letters with sounds & notes", `${H.letters.length}`, lettersView),
      menuItem("가", "Syllable builder", "Combine letters and hear the result", "", builderView),
    );
    el.appendChild(m);
    el.appendChild(h("<h2>Quizzes</h2>"));
    const q = document.createElement("div"); q.className = "menu";
    q.append(
      menuItem("👁", "Letter → sound", "See a letter, pick its romanization", "", () => quizLetterSound()),
      menuItem("👂", "Listen → letter", "Hear it, pick the letter", `${listenable.length}`, () => quizListenLetter(listenable)),
      menuItem("🎧", "Listen → word", "Hear a syllable or word, pick it", `${H.words.length}`, () => quizListenWord()),
      menuItem("📖", "Reading practice", "Read a word aloud, then check yourself", `${H.words.length}`, () => readingCards()),
    );
    el.appendChild(q);
    el.appendChild(h(`<p class="note" style="margin-top:20px">Recordings by native speakers from the Korean Wiki Project. A red border in the letter grid means you've been missing that letter.</p>`));
  });
}

function lettersView() {
  show("Letters", (el) => {
    for (const g of ["consonants", "vowels", "double consonants", "compound vowels"]) {
      el.appendChild(h(`<h2>${g}</h2>`));
      const grid = document.createElement("div"); grid.className = "grid";
      H.letters.filter((l) => l.group === g).forEach((l) => {
        const s = stats["L:" + l.ch];
        const weak = s && s.w > 0 && s.w / (s.r + s.w) > 0.3;
        const t = document.createElement("button");
        t.className = "tile" + (weak ? " weak" : "");
        t.innerHTML = `<span class="g">${l.ch}</span><span class="r">${esc(l.rr)}</span>`;
        t.onclick = () => letterDetail(l);
        grid.appendChild(t);
      });
      el.appendChild(grid);
    }
  });
}

function letterDetail(l) {
  preload(l.audio.concat(l.nameAudio));
  show(l.ch, (el) => {
    const c = h(`<div class="card"><div class="muted small">${l.kind} · lesson ${l.step - 1}</div>
      <div class="huge">${l.ch}</div><div class="mid">${esc(l.rr)}</div>
      ${l.name ? `<div class="muted" style="margin-top:6px">name: <b>${esc(l.name)}</b></div>` : ""}
      <div class="row" id="pb"></div>
      ${l.img ? `<div style="margin-top:14px"><img src="${l.img}" alt="How to write ${l.ch}"></div>` : ""}
      <div class="desc">${l.desc}</div></div>`);
    const pb = c.querySelector("#pb");
    if (l.audio[0]) pb.appendChild(playBtn(() => playUrl(l.audio[0]), "♂"));
    if (l.audio[1]) pb.appendChild(playBtn(() => playUrl(l.audio[1]), "♀", "alt"));
    if (l.name) {
      const b = document.createElement("button"); b.className = "btn"; b.textContent = `▶ name ${l.name}`;
      b.onclick = () => say(l.name, l.nameAudio);
      pb.appendChild(b);
    }
    el.appendChild(c);
    const ex = H.words.filter((w) => [...w.ko].some((s) => decompose(s).includes(l.ch))).slice(0, 8);
    if (ex.length) {
      el.appendChild(h(`<h2>Examples</h2>`));
      const list = document.createElement("div"); list.className = "list";
      ex.forEach((w) => list.appendChild(wordRow(w.ko, w.en, () => playUrl(pick(w.audio)))));
      el.appendChild(list);
    }
  });
}

function letterSummary(l) { return `${l.ch} = ${l.rr}${l.name ? " · " + l.name : ""}`; }

function quizLetterSound() {
  runQuiz({
    title: "Letter → sound", items: H.letters, n: 10, key: (l) => "L:" + l.ch, textChoices: true,
    prompt: (l, q) => { q.innerHTML = `<div class="muted small">${l.kind}</div><div class="huge">${l.ch}</div>`; preload(letterAudio(l)); },
    label: (l) => l.rr,
    distractors: (l, all) => all.filter((o) => o !== l && o.kind === l.kind),
    after: (l, ok, a) => { a.appendChild(h(`<p class="muted" style="text-align:center">${esc(letterSummary(l))}</p>`)); say(l.name || l.ch, letterAudio(l)); },
    reviewRow: (l) => wordRow(l.ch, `${l.rr}${l.name ? " · " + l.name : ""}`, () => say(l.name || l.ch, letterAudio(l))),
  });
}

function quizListenLetter(items) {
  runQuiz({
    title: "Listen → letter", items, n: 10, key: (l) => "L:" + l.ch,
    prompt: (l, q) => {
      const a = letterAudio(l), url = pick(a);
      q.appendChild(h(`<div class="muted small">${l.audio.length ? "Which vowel is this?" : "Which consonant's name is this?"}</div>`));
      const b = playBtn(() => playUrl(url));
      b.style.margin = "16px auto 4px"; b.style.display = "block";
      q.appendChild(b);
      playUrl(url);
    },
    label: (l) => l.ch,
    distractors: (l, all) => all.filter((o) => o !== l && o.kind === l.kind),
    after: (l, ok, a) => a.appendChild(h(`<p class="muted" style="text-align:center">${esc(letterSummary(l))}</p>`)),
    reviewRow: (l) => wordRow(l.ch, `${l.rr}${l.name ? " · " + l.name : ""}`, () => playUrl(letterAudio(l)[0])),
  });
}

function quizListenWord() {
  runQuiz({
    title: "Listen → word", items: H.words, n: 10, key: (w) => "W:" + w.ko,
    prompt: (w, q) => {
      const url = pick(w.audio);
      q.appendChild(h(`<div class="muted small">What did you hear?</div>`));
      const b = playBtn(() => playUrl(url)); b.style.margin = "16px auto 4px"; b.style.display = "block";
      q.appendChild(b);
      playUrl(url);
    },
    label: (w) => w.ko,
    distractors: (w, all) => {
      const sameLen = all.filter((o) => o !== w && o.ko.length === w.ko.length);
      const close = sameLen.filter((o) => sharesJamo(o.ko, w.ko));
      return close.length >= 3 ? close : sameLen.length >= 3 ? sameLen : all.filter((o) => o !== w);
    },
    after: (w, ok, a) => { if (w.en || w.pron) a.appendChild(h(`<p class="muted" style="text-align:center">${esc(w.ko)}${w.pron ? ` (said ${esc(w.pron)})` : ""}${w.en ? " — " + esc(w.en) : ""}</p>`)); },
    reviewRow: (w) => wordRow(w.ko, w.en || w.pron, () => playUrl(pick(w.audio))),
  });
}

/* Hangul syllable maths (Unicode: 0xAC00 + (initial*21 + vowel)*28 + final) */
const INIT = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const MED = [..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"];
const FIN = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
const RR_I = { ㄱ: "g", ㄲ: "kk", ㄴ: "n", ㄷ: "d", ㄸ: "tt", ㄹ: "r", ㅁ: "m", ㅂ: "b", ㅃ: "pp", ㅅ: "s", ㅆ: "ss", ㅇ: "", ㅈ: "j", ㅉ: "jj", ㅊ: "ch", ㅋ: "k", ㅌ: "t", ㅍ: "p", ㅎ: "h" };
const RR_V = { ㅏ: "a", ㅐ: "ae", ㅑ: "ya", ㅒ: "yae", ㅓ: "eo", ㅔ: "e", ㅕ: "yeo", ㅖ: "ye", ㅗ: "o", ㅘ: "wa", ㅙ: "wae", ㅚ: "oe", ㅛ: "yo", ㅜ: "u", ㅝ: "wo", ㅞ: "we", ㅟ: "wi", ㅠ: "yu", ㅡ: "eu", ㅢ: "ui", ㅣ: "i" };
const RR_F = { "": "", ㄱ: "k", ㄲ: "k", ㅋ: "k", ㄴ: "n", ㄷ: "t", ㅅ: "t", ㅆ: "t", ㅈ: "t", ㅊ: "t", ㅌ: "t", ㅎ: "t", ㄹ: "l", ㅁ: "m", ㅂ: "p", ㅍ: "p", ㅇ: "ng" };
function compose(i, v, f) { return String.fromCharCode(0xac00 + (INIT.indexOf(i) * 21 + MED.indexOf(v)) * 28 + FIN.indexOf(f)); }
function decompose(s) {
  const c = s.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return [s];
  return [INIT[Math.floor(c / 588)], MED[Math.floor((c % 588) / 28)], FIN[c % 28]].filter(Boolean);
}
function sharesJamo(a, b) { const da = [...a].flatMap(decompose), db = new Set([...b].flatMap(decompose)); return da.filter((x) => db.has(x)).length >= 2; }

function builderView() {
  const st = store.get("builder", { i: "ㄱ", v: "ㅏ", f: "" });
  const finals = ["", ..."ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㄲㅆ"];
  show("Syllable builder", (el) => {
    el.innerHTML = `<div class="builder">
      <div class="card sticky"><div class="huge" id="syl"></div><div class="mid" id="rr"></div>
        <div class="muted small" id="parts" style="margin-top:4px"></div><div class="row" id="pb"></div>
        <div class="note" id="src" style="margin-top:10px"></div></div>
      <div><h2>First consonant</h2><div class="picker" id="pi"></div></div>
      <div><h2>Vowel</h2><div class="picker" id="pv"></div></div>
      <div><h2>Final consonant (받침)</h2><div class="picker" id="pf"></div></div>
      <button class="btn wide" id="rand">🎲 Random syllable</button></div>`;
    const make = (id, arr, key) => {
      const p = el.querySelector(id);
      arr.forEach((x) => {
        const b = document.createElement("button");
        b.textContent = x || "—"; b.onclick = () => { st[key] = x; update(true); };
        b.dataset.v = x; p.appendChild(b);
      });
    };
    make("#pi", INIT, "i"); make("#pv", MED, "v"); make("#pf", finals, "f");
    el.querySelector("#rand").onclick = () => { st.i = pick(INIT); st.v = pick(MED); st.f = Math.random() < 0.5 ? "" : pick(finals); update(true); };
    let current = null;
    el.querySelector("#pb").appendChild(playBtn(() => current && current()));
    function update(play) {
      store.set("builder", st);
      const s = compose(st.i, st.v, st.f);
      const rec = H.words.find((w) => w.ko === s);
      el.querySelector("#syl").textContent = s;
      el.querySelector("#rr").textContent = RR_I[st.i] + RR_V[st.v] + RR_F[st.f];
      const notes = [];
      if (st.i === "ㅇ") notes.push("ㅇ is silent at the start");
      if (st.f && RR_F[st.f] !== RR_I[st.f] && st.f !== "ㅇ") notes.push(`final ${st.f} sounds like “${RR_F[st.f]}”`);
      el.querySelector("#parts").textContent = [st.i, st.v, st.f].filter(Boolean).join(" + ") + (notes.length ? `  ·  ${notes.join(", ")}` : "");
      el.querySelector("#src").textContent = rec ? "Native speaker recording" + (rec.en ? ` · means “${rec.en}”` : "") : "Spoken by your device's Korean voice";
      current = () => (rec ? playUrl(pick(rec.audio)) : speak(s));
      for (const [id, key] of [["#pi", "i"], ["#pv", "v"], ["#pf", "f"]]) {
        el.querySelectorAll(id + " button").forEach((b) => {
          const on = b.dataset.v === st[key];
          b.classList.toggle("on", on);
          if (on) { const p = b.parentElement; p.scrollTo({ left: b.offsetLeft - p.offsetLeft - (p.clientWidth - b.offsetWidth) / 2, behavior: play === "init" ? "auto" : "smooth" }); }
        });
      }
      if (play === true) current();
    }
    update("init");
    window.scrollTo(0, 0);
  });
}

/* ---------------- spaced-repetition flashcards (Leitner boxes) ---------------- */
const INTERVALS = [0, 1, 3, 7, 14, 30]; // days until next review, per box
function srsLoad(ns) { return store.get("srs:" + ns, {}); }
function srsCounts(ns, keys) {
  const s = srsLoad(ns), t = today();
  let due = 0, fresh = 0, learned = 0;
  keys.forEach((k) => { const c = s[k]; if (!c) fresh++; else { if (c.due <= t) due++; if (c.box >= 2) learned++; } });
  return { due, fresh, learned };
}
/** cfg: { ns, title, items, key(it), front(it, el), backSide(it, el) } */
function runCards(cfg) {
  const s = srsLoad(cfg.ns), t = today();
  const newKey = `new:${cfg.ns}:${t}`;
  const due = shuffle(cfg.items.filter((it) => s[cfg.key(it)] && s[cfg.key(it)].due <= t));
  const fresh = cfg.items.filter((it) => !s[cfg.key(it)]).slice(0, Math.max(0, store.get("newPerDay", 10) - store.get(newKey, 0)));
  const queue = due.concat(fresh);
  if (!queue.length) {
    show(cfg.title, (el) => { el.innerHTML = `<div class="card"><div class="big">✓</div><p>Nothing due right now.</p><p class="muted small">Come back tomorrow, or raise “new cards per day” under More.</p></div>`; });
    return;
  }
  let done = 0;
  const total = queue.length;
  show(cfg.title, function render(el) {
    if (!queue.length) {
      el.innerHTML = `<div class="card"><div class="big">🎉</div><p>Session complete — ${done} cards.</p></div>`;
      const b = document.createElement("button"); b.className = "btn primary wide"; b.style.marginTop = "14px"; b.textContent = "Done"; b.onclick = back;
      el.appendChild(b); return;
    }
    const it = queue[0];
    el.innerHTML = `<div class="bar"><span>${queue.length} left</span><span>${s[cfg.key(it)] ? "review" : "new"}</span></div>
      <div class="progress"><div style="width:${(Math.min(done, total) / total) * 100}%"></div></div>
      <div class="card flip" id="c"></div><div id="act"></div>`;
    const c = el.querySelector("#c"), act = el.querySelector("#act");
    cfg.front(it, c);
    const reveal = document.createElement("button"); reveal.className = "btn primary wide"; reveal.style.marginTop = "14px"; reveal.textContent = "Show answer";
    reveal.onclick = () => {
      c.appendChild(h(`<hr style="border:0;border-top:1px solid var(--line);margin:16px 0;width:100%">`));
      cfg.backSide(it, c);
      act.innerHTML = `<div class="row"><button class="btn bad" style="flex:1">Again</button><button class="btn good" style="flex:1">Got it</button></div>`;
      const [again, good] = act.querySelectorAll("button");
      again.onclick = () => grade(false); good.onclick = () => grade(true);
    };
    act.appendChild(reveal);
    function grade(ok) {
      const k = cfg.key(it), isNew = !s[k];
      const card = s[k] || { box: 0, due: t };
      queue.shift();
      if (ok) { card.box = Math.min(card.box + 1, INTERVALS.length - 1); card.due = t + INTERVALS[card.box]; done++; }
      else { card.box = 0; card.due = t; queue.splice(Math.min(3, queue.length), 0, it); }
      s[k] = card; store.set("srs:" + cfg.ns, s);
      if (isNew) store.set(newKey, store.get(newKey, 0) + 1);
      record(k, ok);
      render(el);
    }
  });
}

function readingCards() {
  runCards({
    ns: "read", title: "Reading practice", items: H.words, key: (w) => "W:" + w.ko,
    front: (w, c) => { c.innerHTML = `<div class="muted small">Read it aloud</div><div class="big">${esc(w.ko)}</div>`; preload(w.audio); },
    backSide: (w, c) => {
      const r = document.createElement("div"); r.className = "row";
      w.audio.forEach((a, i) => r.appendChild(playBtn(() => playUrl(a), i ? "♀" : "♂", i ? "alt" : "")));
      c.appendChild(r);
      if (w.pron) c.appendChild(h(`<p class="muted">pronounced <b>${esc(w.pron)}</b></p>`));
      if (w.en) c.appendChild(h(`<p>${esc(w.en)}</p>`));
      playUrl(w.audio[0]);
    },
  });
}

/* ---------------- Vocabulary ---------------- */
function vocabFilter() { return store.get("vfilter", { cats: [], level: "Beginner", core: false, dir: "ko-en" }); }
function vocabItems(f) {
  const out = [];
  V.forEach((c) => {
    if (f.cats.length && !f.cats.includes(c.id)) return;
    c.words.forEach((w) => {
      if (f.level !== "All" && w.level !== f.level) return;
      if (f.core && !w.core) return;
      out.push(Object.assign({ cat: c.name }, w));
    });
  });
  return out;
}
function vocabHome() {
  stack = [];
  show("단어 Vocabulary", (el) => {
    const f = vocabFilter();
    const items = vocabItems(f);
    const cnt = srsCounts("vocab", items.map((w) => "V:" + w.ko));
    el.appendChild(h(`<div class="stat"><div><b>${cnt.due}</b><span>due</span></div><div><b>${cnt.fresh}</b><span>new</span></div><div><b>${cnt.learned}</b><span>learned</span></div></div>`));
    const m = document.createElement("div"); m.className = "menu"; m.style.marginTop = "12px";
    m.append(
      menuItem("🃏", "Study flashcards", f.dir === "ko-en" ? "Korean → English" : "English → Korean", `${items.length} words`, () => vocabCards(items, f)),
      menuItem("✅", "Quiz: Korean → English", "10 multiple-choice questions", "", () => vocabQuiz(items, "ko-en")),
      menuItem("✍️", "Quiz: English → Korean", "10 multiple-choice questions", "", () => vocabQuiz(items, "en-ko")),
      menuItem("🔎", "Browse & listen", "Search the word list", "", () => vocabBrowse(items)),
    );
    el.appendChild(m);
    const save = () => { store.set("vfilter", f); vocabHome(); };
    el.appendChild(h("<h2>Level</h2>"));
    el.appendChild(chips(["Beginner", "Intermediate", "All"], [f.level], (v) => { f.level = v; save(); }));
    el.appendChild(h("<h2>Options</h2>"));
    const CORE = "Core words only", ENG = "Flashcards: English first";
    el.appendChild(chips([CORE, ENG], [f.core && CORE, f.dir === "en-ko" && ENG].filter(Boolean),
      (v) => { if (v === CORE) f.core = !f.core; else f.dir = f.dir === "ko-en" ? "en-ko" : "ko-en"; save(); }));
    el.appendChild(h(`<h2>Topics ${f.cats.length ? "" : '<span class="small">(all)</span>'}</h2>`));
    el.appendChild(chips(V.map((c) => c.name), V.filter((c) => f.cats.includes(c.id)).map((c) => c.name), (v) => {
      const id = V.find((c) => c.name === v).id;
      f.cats = f.cats.includes(id) ? f.cats.filter((x) => x !== id) : f.cats.concat(id);
      save();
    }));
    el.appendChild(h(`<p class="note" style="margin-top:18px">Vocabulary is spoken by your iPhone's Korean voice. If you hear English instead, add a Korean voice in Settings → Accessibility → Spoken Content → Voices.</p>`));
  });
}
function chips(options, on, onclick) {
  const d = document.createElement("div"); d.className = "chips";
  options.forEach((o) => {
    const b = document.createElement("button"); b.className = "chip" + (on.includes(o) ? " on" : ""); b.textContent = o;
    b.onclick = () => onclick(o); d.appendChild(b);
  });
  return d;
}
function speakRow(text) { const r = document.createElement("div"); r.className = "row"; r.appendChild(playBtn(() => speak(text), "▶", "sm")); return r; }
function vocabCards(items, f) {
  runCards({
    ns: "vocab", title: "Flashcards", items, key: (w) => "V:" + w.ko,
    front: (w, c) => {
      if (f.dir === "ko-en") { c.innerHTML = `<div class="muted small">${esc(w.cat)}</div><div class="big">${esc(w.ko)}</div>`; c.appendChild(speakRow(w.ko)); }
      else c.innerHTML = `<div class="muted small">${esc(w.cat)} · ${esc(w.type)}</div><div class="mid">${esc(w.en)}</div>`;
    },
    backSide: (w, c) => {
      if (f.dir === "ko-en") { c.appendChild(h(`<div class="mid">${esc(w.en)}</div>`)); c.appendChild(h(`<div class="muted small">${esc(w.type)} · ${esc(w.level)}</div>`)); }
      else { c.appendChild(h(`<div class="big">${esc(w.ko)}</div>`)); c.appendChild(speakRow(w.ko)); }
      speak(w.ko);
    },
  });
}
function vocabQuiz(items, dir) {
  if (items.length < 4) return toast("Pick more topics — need at least 4 words");
  runQuiz({
    title: dir === "ko-en" ? "Korean → English" : "English → Korean", items, n: 10, key: (w) => "V:" + w.ko, textChoices: true,
    prompt: (w, q) => {
      if (dir === "ko-en") { q.innerHTML = `<div class="muted small">${esc(w.cat)}</div><div class="big">${esc(w.ko)}</div>`; q.appendChild(speakRow(w.ko)); }
      else q.innerHTML = `<div class="muted small">${esc(w.cat)} · ${esc(w.type)}</div><div class="mid">${esc(w.en)}</div>`;
    },
    label: (w) => (dir === "ko-en" ? w.en : w.ko),
    distractors: (w, all) => {
      const pool = all.filter((o) => o !== w && o.en !== w.en && o.ko !== w.ko);
      const same = pool.filter((o) => o.cat === w.cat && o.type === w.type);
      return same.length >= 3 ? same : pool;
    },
    after: (w) => speak(w.ko),
    reviewRow: (w) => wordRow(w.ko, w.en, () => speak(w.ko), w.cat),
  });
}
function vocabBrowse(items) {
  show("Browse", (el) => {
    const s = document.createElement("input"); s.type = "search"; s.placeholder = "Search Korean or English…";
    const list = document.createElement("div"); list.className = "list";
    const draw = () => {
      const q = s.value.trim().toLowerCase();
      list.innerHTML = "";
      items.filter((w) => !q || w.ko.includes(q) || w.en.toLowerCase().includes(q)).slice(0, 200)
        .forEach((w) => list.appendChild(wordRow(w.ko, w.en, () => speak(w.ko), w.level)));
    };
    s.oninput = draw; el.append(s, list); draw();
  });
}

/* ---------------- More ---------------- */
function moreHome() {
  stack = [];
  show("More", (el) => {
    const rate = store.get("rate", 0.8);
    el.innerHTML = `<h2>Settings</h2><div class="menu" id="m"></div>
      <h2>Offline</h2><div class="menu" id="o"></div>
      <h2>About</h2><p class="note">Letter notes, recordings, practice words and vocabulary lists come from the
      <a href="https://www.koreanwikiproject.com/wiki/Learn_hangeul">Korean Wiki Project</a> and are used under
      <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/">CC BY-NC-SA 3.0</a>. This is a personal, non-commercial study app,
      not affiliated with the Korean Wiki Project. Progress is saved only on this device.</p>`;
    el.querySelector("#m").append(
      menuItem("🔢", "New flashcards per day", "For vocab and reading practice", store.get("newPerDay", 10), () => {
        const v = prompt("New cards per day (0–100):", store.get("newPerDay", 10));
        if (v !== null && v.trim() !== "" && !isNaN(+v)) { store.set("newPerDay", Math.max(0, Math.min(100, Math.round(+v)))); moreHome(); }
      }),
      menuItem("🗣", "Speech speed", "For the device's Korean voice", rate < 0.75 ? "slow" : rate > 0.9 ? "normal" : "relaxed", () => {
        store.set("rate", rate < 0.75 ? 0.8 : rate > 0.9 ? 0.65 : 1.0); speak("안녕하세요"); moreHome();
      }),
      menuItem("⏭", "Auto-advance when correct", "Skip the Next button when you're right", store.get("autoNext", true) ? "on" : "off", () => { store.set("autoNext", !store.get("autoNext", true)); moreHome(); }),
      menuItem("🔊", "Test Korean voice", `Voice: ${koVoice ? koVoice.name : "default"}`, "", () => speak("안녕하세요. 한국어 공부를 해요.")),
    );
    el.querySelector("#o").append(
      menuItem("⬇️", "Download all recordings", "About 14 MB, so everything works offline", store.get("allAudio", false) ? "done" : "", async function () {
        const urls = [...new Set(H.letters.flatMap((l) => l.audio.concat(l.nameAudio, l.img ? [l.img] : [])).concat(H.words.flatMap((w) => w.audio)))];
        const right = this.querySelector(".right");
        let n = 0, fail = 0;
        const cache = await caches.open("kp-media");
        for (let i = 0; i < urls.length; i += 8) {
          await Promise.all(urls.slice(i, i + 8).map(async (u) => {
            try { if (!(await cache.match(u))) { const r = await fetch(u); if (!r.ok) throw new Error(r.status); await cache.put(u, r); } } catch { fail++; }
            n++; right.textContent = `${Math.round((n / urls.length) * 100)}%`;
          }));
        }
        if (!fail) store.set("allAudio", true);
        right.textContent = fail ? `${fail} failed` : "done";
      }),
      menuItem("♻️", "Reset all progress", "Clears scores and flashcard schedules", "", () => {
        if (confirm("Reset all progress on this device?")) { Object.keys(localStorage).filter((k) => k.startsWith("kp:")).forEach((k) => localStorage.removeItem(k)); location.reload(); }
      }),
    );
  });
}

/* ---------------- boot ---------------- */
(async function boot() {
  $view.innerHTML = `<p class="muted" style="text-align:center;margin-top:40px">Loading…</p>`;
  try {
    [H, V] = await Promise.all([fetch("data/hangul.json").then((r) => r.json()), fetch("data/vocab.json").then((r) => r.json())]);
  } catch (e) {
    $view.innerHTML = `<p style="text-align:center;margin-top:40px">Couldn't load lesson data. Check your connection and reopen the app.</p>`;
    return;
  }
  tab("hangul");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
