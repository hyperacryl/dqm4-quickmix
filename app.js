'use strict';
// 保存・計算と、「仲間」「データ」の画面。「作る」の画面は make.js

let db = Store.empty();
let tab = 'make';
let dataTab = 'monsters';
let stockTab = 'met';
let planState = { result: null, rounds: [], busy: false, stale: false, error: null, how: 'steady' }; // stale は、db を変えてから計算し直すまでの間
const filters = { met: '', onlyPlan: false, stock: '', monsters: '', family: '*', rank: '', order: 'kana', skills: '' };
// 作る側の画面（データの登録・編集・表の貼り付け）は、index.html?dev で開いたときだけ出す
const DEV = new URLSearchParams(location.search).has('dev');

const $view = document.getElementById('view');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

// ---- 小さな道具 ----------------------------------------------------------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const button = (label, title, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, title, onclick }, label);
const iconButton = (sign, title, onclick) => h('button', { type: 'button', class: 'icon', title, 'aria-label': title, onclick }, sign);

const monsterOf = (id) => db.monsters.find((m) => m.id === id);
const skillOf = (id) => db.skills.find((s) => s.id === id) || { name: '（不明なスキル）', from: [] };
const skillName = (id) => skillOf(id).name;
const skillNames = (ids) => ids.map(skillName).join('・');
const slotText = ({ family, rank, exact }) => `${family}のどれか${rank === 'X' && !exact ? '' : `（${rank}ランク${exact ? '' : '以下'}）`}`;
function monsterName(id) {
  if (Engine.isAny(id)) return slotText(Engine.parseAny(id));
  if (Engine.isPair(id)) return `「${Engine.pairParents(id).map(monsterName).join(' × ')}」の子`;
  return (monsterOf(id) || { name: '（不明なモンスター）' }).name;
}
const settings = () => ({ ...Engine.DEFAULT_SETTINGS, ...db.settings });
// 配信・プレゼントコードでしか手に入らないモンスター。「除く」（はじめの設定）の間は、一覧にも手順にも出さない。目標にしたものと、いま持っているものは出す
let limited = { of: null, ids: [] };
const limitedIds = () => { if (limited.of !== db.monsters) limited = { of: db.monsters, ids: db.monsters.filter((m) => typeof m.scout !== 'number' && /プレゼントコード|配信/.test(m.note || '')).map((m) => m.id) }; return limited.ids; };
const isHidden = (id) => !settings().limited && limitedIds().includes(id) && ![...db.targets, ...db.stock].some((x) => x.monster === id);
const listed = () => db.monsters.filter((m) => !isHidden(m.id));
const usable = (r) => !r.parents.some(isHidden);
const recipesOf = (id) => db.recipes.filter((r) => r.child === id && usable(r));
const { byName } = Store;
// 検索。よみがなでも、名前の一部でも見つかる
const wordCache = new Map();
const wordsOf = (name) => { if (!wordCache.has(name)) wordCache.set(name, Store.wordsOf(name)); return wordCache.get(name); };
const matchOf = (x, typed) => Store.match(wordsOf(x.name), typed);
// 変換が決まる前の「かみs」のような、打ちかけのローマ字は除く
const typedIn = (e) => (e && e.isComposing ? e.target.value.replace(/[a-zａ-ｚ]+$/i, '') : e.target.value);

// ---- 保存・元に戻す・計算 ---------------------------------------------------

// how: 何が変わったか。steady = 手順のとおりに1つ進めた、stock = 手持ちを手で直した、met = 仲間にしたことがあると分かった、
//      rebase = 目標や登録や場所を変えた（手順そのものが変わる）
// more は、通知に足すボタン [文字, 説明, 押したとき]。time は、通知を出しておく長さ（続けて押すものは短く）
let lastStep = null; // 直前の操作 { text, undo }。次の操作をするまで、「作る」の見出しの横から戻せる
function commit(patch, message, how = patch.stock ? 'stock' : 'rebase', redraw = true, more = null, time = 8000) {
  const before = drafted ? { ...db, ...drafted } : db;
  const made = drafted ? madeIds : [];
  [drafted, madeIds] = [null, []];
  const undo = () => { lastStep = null; db = { ...before, look: db.look }; persist(); planState.stale = true; render(); if (onSheet) onSheet(); recalc('undo'); };
  lastStep = message ? { text: message, undo } : null;
  db = { ...db, ...patch };
  // 名前を打って登録したあとで外したもの（どこからも使われていないもの）は、登録に残さない
  if (made.length) {
    const used = JSON.stringify([db.targets, db.stock, db.met, db.recipes, db.monsters.map((m) => [m.skills, m.maybe]), db.skills.map((s) => s.from)]);
    const idle = made.filter((id) => !used.includes(`"${id}"`));
    db.monsters = db.monsters.filter((m) => !idle.includes(m.id) || (m.skills || []).length || (m.maybe || []).length);
    db.skills = db.skills.filter((s) => !idle.includes(s.id));
  }
  // 手持ちに入ったモンスターは、仲間にしたことがある
  if (patch.stock) {
    const mine = patch.stock.map((e) => e.monster).filter(monsterOf);
    db.met = [...new Set([...db.met, ...mine])];
  }
  if (!('start' in patch)) db.start = Engine.tally(before, db, how === 'steady');
  persist();
  planState.stale = true;
  if (redraw) render();
  if (onSheet) onSheet();
  recalc(how);
  $toast.hidden = true; // 前の「元に戻す」を残すと、今の変更まで巻き戻してしまう
  if (message) toast(message, undo, more, time);
}

let saving = Promise.resolve();
const PANE = Math.random().toString(36).slice(2, 9); // この窓の名前
let stamp = ''; // 最後に保存した（読み込んだ）ものの印。ほかの窓が保存すると変わる
async function catchUp() {
  await saving;
  const seen = stamp;
  try {
    const kept = await Store.load();
    // 読んでいる間にこの窓で押した分を、ほかの窓の変更と取り違えない
    if (!kept.stamp || kept.stamp === seen || kept.stamp.startsWith(PANE) || drafted) return;
    const late = stamp !== seen;
    [db, stamp, lastStep] = [kept, kept.stamp, null];
    if (late) persist(); // 押した分が先に保存されているので、読んだものを書き戻す
    planState.stale = true;
    render();
    if (onSheet) onSheet();
    recalc('steady');
    toast(`ほかの画面での変更を読み込みました${late ? '。いまの操作を、もう一度行ってください' : ''}`);
  } catch { /* 読めなければ、いまのまま続ける */ }
}
addEventListener('focus', catchUp);
function persist() {
  stamp = `${PANE}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const snapshot = { ...db, ...drafted, stamp }; // 決まる前の名前は保存しない
  saving = saving.then(() => Store.save(snapshot)).catch((e) => { console.error(e); toast('保存できませんでした。端末の空き容量が足りないかもしれません'); });
}

let toastTimer;
function toast(message, undo, more, time = 4000) {
  clearTimeout(toastTimer);
  const dialogs = [...document.querySelectorAll('dialog[open]')];
  if (!dialogs.length && matchMedia('(max-width: 859px)').matches && [...document.querySelectorAll('.back')].some((b) => b.offsetParent)) undo = null;
  $toast.replaceChildren(h('span', null, message),
    more ? button(more[0], more[1], () => { $toast.hidden = true; more[2](); }, '') : '',
    undo ? button('元に戻す', '直前の操作を取り消す', () => { $toast.hidden = true; undo(); }, 'undo') : '');
  // 重ね画面の上にも出るように、いちばん手前の画面の中に置く
  (dialogs.at(-1) || document.body).append($toast);
  $toast.hidden = false;
  toastTimer = setTimeout(() => { $toast.hidden = true; }, time);
}

// 閉じた画面の中に残さない。下にまだ開いている画面（詳細）があれば、その中へ
document.addEventListener('close', (e) => { if (e.target.contains($toast)) ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append($toast); }, true);

// 計算は裏（Worker）で動かし、画面を止めない。使えないときは、画面側でそのまま計算する
let worker = null;
let requestId = 0;
let working = 0;     // 裏の計算を始めた時刻。していなければ 0
let waiting = null;  // その間に来た、次の計算。最後の1つだけを残す
// ファイルを直接開いたときは worker.js を読み込めないので、同じ中身をその場で作る
const newWorker = () => new Worker(location.protocol === 'file:'
  ? URL.createObjectURL(new Blob([Engine.source(), '\nEngine.serve(self);'], { type: 'text/javascript' })) : 'worker.js');
function startWorker() {
  try {
    worker = newWorker();
    worker.onmessage = ({ data }) => {
      working = 0;
      if (waiting) askWorker(waiting);
      receive(data);
    };
    worker.onerror = () => { worker = null; recalc(planState.how); };
  } catch { worker = null; }
}
function askWorker(message) {
  waiting = working ? message : null;
  // 前の計算が長引いていれば、終わるのを待たずにやめて、新しいほうを始める
  if (working && Date.now() - working > 300) { worker.terminate(); startWorker(); working = 0; waiting = null; }
  if (working) return;
  working = Date.now();
  worker.postMessage(message);
}
// 画面に出ている手順とは別に、1回だけ計算する
function planAside(input) {
  return new Promise((resolve, reject) => {
    const direct = () => setTimeout(() => { try { resolve(Engine.plan(input)); } catch (e) { reject(e); } }, 30);
    if (!worker) { direct(); return; }
    const own = newWorker();
    own.onmessage = ({ data }) => { own.terminate(); if (data.error) reject(new Error(data.error)); else resolve(data.result); };
    own.onerror = () => { own.terminate(); direct(); };
    own.postMessage({ id: 0, input });
  });
}
function receive({ id, result, error }) {
  if (id !== requestId) return;
  planState = { ...planState, result: result || null, busy: false, stale: false, error: error || null };
  if (error) console.error(error);
  if (result) {
    planState.cond = asking.cond;
    plans.delete(asking.scene);
    plans.set(asking.scene, result.trees);
    if (plans.size > 40) plans.delete(plans.keys().next().value);
  }
  planState.rounds = result ? remember(result, planState.how) : [];
  if (db.choose) settleChoose();
  renderResult();
}
// いまの手順と、どの段まで進んだかを覚えておく（開き直しても続きから始められる）。戻り値は、残りの段
function remember(r, how) {
  const key = JSON.stringify(db.targets);
  const same = db.start && db.start.key === key;
  // 目標を別のモンスターに替えたら、いまの手持ちが新しい「はじめ」になる。スキルや数を替えただけなら、そのまま
  const kept = db.start && JSON.parse(db.start.key).some((t) => db.targets.some((x) => x.monster === t.monster)) ? db.start : null;
  // 前の版のデータには覚えがないので、作ったモンスターは全部進めた分とみなす
  const { own, got } = !kept ? { own: db.stock, got: [] } : kept.own ? kept : { own: [], got: [] };
  const { rounds, batch, over } = Engine.follow(r, { batch: same ? db.batch : null, stock: db.stock, steady: how === 'steady' || how === 'undo' });
  const log = ((kept && kept.log) || []).map((x) => (same ? x : { ...x, no: 0 })); // スキルや数を替えたら、段の番号は付け直しになる
  const start = { key, round: ((same && db.start.round) || 0) + (over ? 1 : 0), own, got, log, small: true }; // small は、目標を小さい順に決める版の手順
  if (JSON.stringify([start, batch, r.trees]) !== JSON.stringify([db.start, db.batch, db.trees])) {
    db = { ...db, start, batch, trees: r.trees, ...(!same && { picks: [] }) };
    persist();
  }
  return rounds;
}
// 条件（行ける場所・モグダンジョン・仲間のチェックなど）ごとの、出した手順。条件を元に戻したら、同じ手順に戻す（この窓を開いている間だけ）
const plans = new Map();
let asking = null; // いま計算している条件 { cond, scene }
let firstGoal; // 次の計算で、手持ちを先に使わせる目標（「もういる」を押した木）
function recalc(how) {
  const id = ++requestId;
  const { monsters, recipes, skills, stock, targets, closed, trees } = db;
  const met = db.met.filter((x) => !isHidden(x));
  if (planState.busy && planState.how !== 'steady') how = planState.how; // 前の変更をまだ計算していなければ、そちらに合わせる
  const cond = JSON.stringify([[...closed].sort(), settings()]);
  const scene = JSON.stringify([cond, targets, [...met].sort(), stock]);
  // 手順は、手間が同じなら前のものを続ける。行ける場所などを変えたときに続けると、戻しても前の素材に戻らないので、選び直す
  let prev = trees;
  if (how !== 'steady' && how !== 'undo' && firstGoal === undefined) prev = plans.get(scene) || (planState.cond && planState.cond !== cond ? [] : trees);
  asking = { cond, scene };
  const input = { monsters, recipes, skills, stock, targets, met, closed, settings: db.settings, prev, batch: db.start && db.start.key === JSON.stringify(targets) ? db.batch : null, steady: how === 'steady' || how === 'undo', regroup: Boolean(db.start) && !db.start.small, first: firstGoal };
  firstGoal = undefined;
  planState = { ...planState, busy: true, how };
  setTimeout(() => { if (id === requestId && planState.busy) renderResult(); }, 250);
  if (worker) {
    askWorker({ id, input });
  } else {
    setTimeout(() => {
      if (id !== requestId) return;
      try { receive({ id, result: Engine.plan(input) }); } catch (e) { receive({ id, error: e.message }); }
    }, 0);
  }
}

// ---- 名前で選ぶ入力欄 ------------------------------------------------------

const PICKS = 40; // 候補に出す数
let pickers = 0;
// マウスを押している間に画面が変わると、押そうとしていたボタンがずれる。離すまで待つ
let pressing = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
['pointerup', 'pointercancel'].forEach((name) => addEventListener(name, () => { pressing = false; }, true));
function afterPress(run) {
  if (!pressing) { run(); return; }
  const go = () => { removeEventListener('pointerup', go, true); removeEventListener('pointercancel', go, true); run(); };
  addEventListener('pointerup', go, true);
  addEventListener('pointercancel', go, true);
}
// wanted を渡すと、その候補を印付きで上に出す。() => Map(id → { word 右に出す言葉, why 説明 })
function picker({ items, placeholder, onPick, onCreate, onLeave, wanted, value = '', clear = true, autofocus = false }) {
  let options = [];
  let active = 0;
  const id = `pick${++pickers}`;
  // 押しても入力欄から出ない（候補の右の、上下に動かす棒をつかんだときも閉じない）
  const list = h('ul', { class: 'options', role: 'listbox', id, tabindex: '-1', 'aria-label': placeholder, hidden: true, onmousedown: (e) => e.preventDefault() });
  const input = h('input', {
    type: 'text', class: 'input', placeholder, title: '名前の一部でも、ひらがなでも探せる', 'aria-label': placeholder, autocomplete: 'off',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, value,
    oninput: (e) => show(false, typedIn(e)), onfocus: () => { input.select(); show(true); },
    onkeydown: (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.hidden) { show(true); return; }
        active = Math.max(0, Math.min(options.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
        paint();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!list.hidden && options[active]) choose(options[active]);
      } else if (e.key === 'Escape' && !list.hidden) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    onblur: () => afterPress(() => {
      if (!input.isConnected) return;
      const typed = Store.fold(input.value);
      const sure = typed ? items().filter((x) => matchOf(x, typed) === 0) : [];
      const same = sure.find((x) => Store.fold(x.name) === typed) || (sure.length === 1 && sure[0]);
      close();
      if (same && input.value !== value) choose({ item: same });
      else if (!same) input.value = clear ? '' : value;
      if (!same && onLeave) onLeave();
    }),
  });
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const choose = (o) => {
    close();
    const name = o.item ? o.item.name : o.create;
    value = clear ? '' : name;
    input.value = value;
    if (o.item) onPick(o.item.id); else onCreate(o.create);
  };
  // モンスターには、系統の印とランクを付ける（スキルと場所は、名前だけ）
  const face = (x, want) => (x.skills ? [badge(x.id), h('span', { class: 'grow' }, x.name), h('span', { class: 'sub' }, x.family)]
    : want ? [h('span', { class: 'grow' }, x.name), h('span', { class: 'why' }, want.word)] : x.name);
  const paint = () => {
    options.forEach((o, i) => { list.children[i].classList.toggle('on', i === active); list.children[i].setAttribute('aria-selected', String(i === active)); });
    if (!options[active]) return;
    list.children[active].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', list.children[active].id);
  };
  const show = (all, text = input.value) => {
    const typed = text.trim();
    const key = all && !clear ? '' : typed;
    const every = items().map((x) => ({ item: x, hit: matchOf(x, key) }));
    const wants = wanted ? wanted() : new Map();
    const order = [...wants.keys()];
    const rank = (x) => (key && x.hit === 0 ? -1 : wants.has(x.item.id) ? order.indexOf(x.item.id) : order.length); // 名前を全部打ったものは、いつも先頭
    const found = every.filter((x) => x.hit >= 0)
      .sort((a, b) => rank(a) - rank(b) || a.hit - b.hit || byName(a.item, b.item));
    options = found.slice(0, PICKS);
    if (key && onCreate && !every.some((x) => x.hit === 0)) options.push({ create: typed });
    active = Math.max(0, options.findIndex((o) => o.item && o.item.name === value));
    const wantOf = (o) => o.item && wants.get(o.item.id);
    list.classList.toggle('has-want', options.some(wantOf));
    list.replaceChildren(...options.map((o, i) => h('li', { id: `${id}-${i}`, role: 'option', class: o.create ? 'new' : wantOf(o) ? 'want' : '', title: wantOf(o) && wantOf(o).why, onclick: () => choose(o) }, o.create ? `「${o.create}」を新しく登録` : face(o.item, wantOf(o)))),
      found.length > PICKS ? h('li', { class: 'rest', role: 'presentation' }, `ほか ${found.length - PICKS}件。名前を入れると絞れる`) : '',
      key && !options.length ? h('li', { class: 'rest', role: 'presentation' }, `「${typed}」は見つからない`) : '');
    // 下が狭ければ上に開く（スマホの文字盤やタブに隠れないように）
    const place = input.getBoundingClientRect();
    const height = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const below = height - place.bottom - ($sheet.open ? 12 : 84);
    const above = place.top - ($sheet.open ? $sheet.getBoundingClientRect().top : 0) - 12;
    const up = below < 200 && above > below;
    list.classList.toggle('up', up);
    list.style.maxHeight = `${Math.max(120, Math.min(264, up ? above : below))}px`;
    list.hidden = !options.length && !key;
    if ($sheet.open) list.scrollIntoView({ block: 'nearest' }); // 重ね画面の下にはみ出した分も見えるように
    paint();
    input.setAttribute('aria-expanded', String(!list.hidden));
  };
  if (autofocus) setTimeout(() => input.focus(), 0);
  return h('div', { class: 'picker' }, input, list);
}

// 目標に付けたいスキルと、その材料。もう持っているもの（have）と、その材料は除く。目標に近い順
function wantedSkills(have) {
  const wants = new Map();
  let next = db.targets.flatMap((t) => t.skills.map((id) => [id, { word: '目標', why: `${monsterName(t.monster)}に付けたいスキル` }]));
  while (next.length) {
    const below = [];
    for (const [id, note] of next) {
      if (have.includes(id) || wants.has(id)) continue;
      wants.set(id, note);
      (skillOf(id).from || []).forEach((x) => below.push([x, { word: '材料', why: `目標に付けたい ${skillName(id)} の材料` }]));
    }
    next = below;
  }
  return wants;
}

// スキルの札と「＋ スキル」（what を変えれば、モンスターの札にも使う）。wish は、目標に付けたいスキルを候補の上に出すか
function skillChips({ ids, onChange, wish = false, limit = Infinity, items = () => db.skills, create = DEV && createSkill, names = skillName, what = 'スキル' }) {
  const box = h('div', { class: 'chips' });
  const draw = (adding) => {
    box.replaceChildren(
      ...ids.map((id) => h('span', { class: what === 'スキル' ? 'chip' : 'chip plain' }, names(id),
        h('button', { type: 'button', title: `${names(id)} を外す`, 'aria-label': `${names(id)} を外す`, onclick: () => change(ids.filter((x) => x !== id)) }, '×'))),
      adding
        ? picker({
          items: () => items().filter((s) => !ids.includes(s.id)), placeholder: `${what}名`, autofocus: true, wanted: wish && (() => wantedSkills(ids)),
          onPick: (id) => change([...ids, id]), onCreate: create && ((name) => change([...ids, create(name)])), onLeave: () => draw(false),
        })
        : ids.length < limit
          ? h('button', { type: 'button', class: 'add-skill', title: `${what}を足す`, onclick: () => draw(true) }, `＋ ${what}`)
          : '');
  };
  const change = (next) => {
    const here = box.contains(document.activeElement);
    ids = next;
    draw(false);
    // 押したボタンは消えるので、先に隣へ移しておく（画面を描き直しても、そこから続けられる）
    const on = here && box.querySelector('.add-skill, button');
    if (on) on.focus({ preventScroll: true });
    onChange(next);
  };
  draw(false);
  return box;
}

const stepper = (value, title, onChange, min = 0) => h('span', { class: 'stepper' },
  iconButton('−', `${title}を1減らす`, () => { if (value > min) onChange(value - 1); }),
  h('b', null, String(value)),
  iconButton('＋', `${title}を1増やす`, () => { if (value < 99) onChange(value + 1); }));

// 名前を打って新しく登録したもの。決まる（commit）前にやめたら、登録する前の一覧に戻す
let drafted = null;
let madeIds = [];
const draftNow = () => { drafted = drafted || { monsters: db.monsters, skills: db.skills }; };
function dropDraft() { if (drafted) { db = { ...db, ...drafted }; [drafted, madeIds] = [null, []]; } }
function createSkill(name) {
  draftNow();
  const id = Store.newId('s', db.skills);
  db = { ...db, skills: [...db.skills, { id, name, from: [] }] };
  madeIds.push(id);
  return id;
}
function createMonster(name) {
  draftNow();
  const id = Store.newId('m', db.monsters);
  db = { ...db, monsters: [...db.monsters, { id, name, skills: [] }] };
  madeIds.push(id);
  return id;
}

// ---- 「仲間」「データ」の画面で使う部品 ----------------------------------------

// 画面の中の切り替え
const views = (now, list, pick) => h('div', { class: 'seg views' }, list.map(([key, label, title]) => h('button', {
  type: 'button', title: title || `${label}を開く`, 'aria-pressed': String(now === key), onclick: () => { pick(key); render(); window.scrollTo(0, 0); },
}, label)));

// 切り替え・検索・絞り込みは上に貼り付けて、一覧だけが動く。tools は切り替えの右、sub はその下の行
const page = (switcher, { tools, sub, body }) => [h('div', { class: 'column page' },
  h('div', { class: 'bar' },
    h('div', { class: 'bar-top' }, switcher, tools && h('div', { class: 'tools' }, tools)),
    sub && h('div', { class: 'bar-sub' }, sub)),
  body)];

const searchBox = (key, label, onchange) => h('input', {
  type: 'search', class: 'input search', placeholder: label, 'aria-label': label, title: '名前の一部でも、ひらがなでも探せる', value: filters[key],
  oninput: (e) => { const fresh = !filters[key].trim(); filters[key] = typedIn(e); onchange(fresh); },
});
const checkFilter = (key, title, onchange, ...label) => h('label', { class: 'check', title },
  h('input', { type: 'checkbox', class: 'box', checked: filters[key], onchange: (e) => { filters[key] = e.target.checked; onchange(); } }), label);
const notFound = (word) => `「${word.trim()}」は見つからない`;

// 保存した記録のファイルを選んで、いまの記録と置き換える
function loadRecord() {
  // 画面に置いておかないと、選んだことが伝わらないブラウザがある（iPhone の Safari）
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.oncancel = () => file.remove();
  file.onchange = async () => {
    file.remove();
    if (!file.files[0]) return;
    try {
      const data = tidied(Store.checkFile(await file.files[0].text()));
      if (!data.monsters.length) throw new Error('モンスターのデータが入っていないファイルです');
      commit(data, '記録を読み込んだ');
    } catch (e) { toast(e.message); }
  };
  document.body.append(file);
  file.click();
}
// データを同梱していない版を、はじめて開いたとき。どの一覧からでも、記録を読み込める
const noData = () => h('div', { class: 'no-data' }, h('p', null, 'モンスターのデータなし'), button('記録を読み込む', '保存した記録のファイルを選ぶ', loadRecord, 'btn primary'));
const ALL = '*'; // 系統の切り替えの「すべて」
const familyList = () => [...new Set([...FAMILIES, ...db.monsters.map((m) => m.family), ...db.recipes.flatMap((r) => r.families || [])])].filter(Boolean);
const familyName = (family) => family || '系統不明';
const familyColor = (family) => { const i = FAMILIES.indexOf(family); return i < 0 ? '' : `fam${i}`; };
// 系統の切り替え。paint(選んでいる系統, 系統ごとの数を返すもの) で塗り直す。数が空なら押せない
function familyTabs(pick) {
  const has = new Set(db.monsters.map((m) => m.family || ''));
  const tabs = [ALL, ...familyList(), ''].filter((family) => family === ALL || has.has(family)).map((family) => {
    const name = family === ALL ? 'すべて' : familyName(family);
    const el = h('button', { type: 'button', class: familyColor(family), title: `${family === ALL ? 'すべての系統' : name}を出す`, 'aria-label': name, onclick: () => pick(family) });
    if (family !== ALL) el.innerHTML = familyColor(family) ? iconSvg(FAMILY_ICONS[FAMILIES.indexOf(family)]) : '<b>?</b>';
    const count = h('span', { class: 'count' });
    el.append(h('span', { class: 'fam-name' }, name), count);
    return { family, el, count };
  });
  return {
    box: h('div', { class: 'fam-tabs' }, tabs.map((t) => t.el)),
    paint: (now, count) => tabs.forEach(({ family, el, count: n }) => {
      const text = count(family);
      n.textContent = text || '0';
      el.disabled = !text && family !== ALL && family !== now;
      el.setAttribute('aria-pressed', String(family === now));
    }),
  };
}

// 長い一覧。見えている所の少し先まで描き、下へ動かしたら続きを足す
const STEP = 60;
const reached = {}; // 描いた数。編集して画面を作り直しても、見ていた所に戻れるように
function longList(key, row) {
  const list = h('ul', { class: 'list' });
  const end = h('div');
  let items = [];
  const fill = (to) => {
    list.append(...items.slice(list.childElementCount, to).map(row));
    reached[key] = to;
    end.hidden = to >= items.length;
    watch.unobserve(end); // 見張り直すと、足したあともまだ近ければ、もう一度呼ばれる
    watch.observe(end);
  };
  const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) fill(reached[key] + STEP); }, { rootMargin: '900px' });
  return {
    parts: [list, end],
    show: (next, keep) => { items = next; list.replaceChildren(); fill(keep && reached[key] ? reached[key] : STEP); },
  };
}

// ---- 仲間 ----------------------------------------------------------------

function viewParty() {
  return page(views(stockTab, [['met', '仲間にした', '仲間にしたことのあるモンスターの一覧'], ['stock', '作ったモンスター', '捕まえた・配合したモンスター。配合の材料に使える']], (key) => { stockTab = key; }),
    stockTab === 'met' ? viewMet() : viewStock());
}

let metFamily = null; // 開いている系統（ALL ならすべて）。null なら、数を見て決める
let onPlan = null;    // 計算が終わったら呼ぶもの（一覧を出している間だけ）
let onWidth = null;   // 窓の幅が変わったら呼ぶもの（同じ）
window.addEventListener('resize', () => { if (onWidth) onWidth(); });

// 見出しの付いた組 [{ items }] を、cols 本の列に詰める。戻り値は、列ごとの [{ group, items, next 続きか }]。
// 窓に収まる高さ（view 行）までの間で、列をまたぐ組がいちばん少なく、低いもの。収まらなければ、いちばん低いもの
function pack(groups, cols, view) {
  const HEAD = 1.7; // 見出しは、何行分か
  const fill = (tall, all) => {
    const out = [[]];
    let left = tall;
    for (const group of groups) {
      const split = all || HEAD + group.items.length > tall; // 1列に入りきらない組は、いつも分ける
      for (let from = 0; from < group.items.length;) {
        const rest = group.items.length - from;
        const room = Math.floor(left - HEAD + .01); // 足し引きの端数で1行減らないように
        const take = room >= rest ? rest : split ? Math.min(room, rest - 2) : 0;
        if (take < Math.min(3, rest)) { out.push([]); left = tall; continue; }
        out.at(-1).push({ group, items: group.items.slice(from, from + take), next: from > 0 });
        left -= HEAD + take;
        from += take;
      }
    }
    return out;
  };
  let best = null;
  for (let tall = Math.max(7, groups.reduce((n, g) => n + HEAD + g.items.length, 0) / cols); !best || tall <= view; tall += .5) {
    for (const all of [false, true]) {
      const out = fill(tall, all);
      const cuts = out.flat().filter((x) => x.next).length;
      if (out.length <= cols && (!best || cuts < best.cuts)) best = { out, cuts };
    }
  }
  return best.out;
}

// いまの手順に出てくるモンスター
function inPlan() {
  const { result: r } = planState;
  return new Set((r ? [...r.collect, ...r.unregistered, ...r.steps.flatMap((s) => [{ monster: s.child }, ...s.parents])] : []).map((x) => x.monster).filter(monsterOf));
}
// 手順の大きさと中身。前と比べて、何が変わったかを言うため
function planShape() {
  const { result: r, rounds } = planState;
  if (!r || !db.targets.length) return null;
  const flat = (list) => list.map((x) => JSON.stringify(x)).sort().join();
  return {
    size: r.problems.length ? '作れない' : `${r.collectCount}体・${r.fusionCount}回・${rounds.length}段`,
    steps: flat(r.steps.map((s) => [s.parents.map((p) => p.monster).sort(), s.child, s.count])),
    places: flat(r.collect.map((c) => [c.monster, c.place, c.mog, c.count])),
  };
}

// 仲間にしたことのあるモンスターのチェック一覧。押すたびに保存する（画面は作り直さず、数と四角だけを直す）
//   出し方は3つ: 絞って少なくなったら、系統ごとの箱を全部 ／ 系統を選んだら、その中をランクごとの箱 ／ 多いまま「すべて」なら、系統とランクの表
function viewMet() {
  const canPlan = settings().mog && db.targets.length > 0;
  const isWide = () => window.innerWidth >= 700;
  // 系統（ランク）の箱を並べる列の数。印を出すときは、その分を広く
  const colsFor = (icon) => (isWide() ? Math.floor((Math.min(window.innerWidth, 1760) - 44) / (icon ? 225 : 190)) : 1);
  const list = h('div');
  const plan = h('p', { class: 'plan', role: 'status' });
  const scope = h('div', { class: 'scope' });
  const planCount = h('span', { class: 'count' });
  // まだいないものは強いほうに多いので、ランクの高い順
  const level = (m) => Engine.RANKS.indexOf(m.rank);
  const all = listed().sort((a, b) => level(b) - level(a) || byName(a, b));
  const ranks = [...[...Engine.RANKS].reverse(), ''];
  const rankOf = (m) => (level(m) < 0 ? '' : m.rank);
  const rankName = (rank) => (rank ? `${rank}ランク` : 'ランク不明');
  let used = inPlan(), last = planShape();
  let marked = null;         // 押す前の、仲間にしたことのあるモンスター。計算が終わったら、どう変わったかを出す
  const touched = new Set(); // 絞っている間に押したものは、条件から外れても一覧に残す
  let within = null;         // 絞っている間に選んだ系統
  let shown = [], by = new Map(), now = ALL, cut = false; // 出しているもの・系統ごとの中身・選んでいる系統・絞っているか
  let heads = []; // 数の付いた見出し { items, draw(付いている数, 全部の数) }

  const tabs = familyTabs((family) => { if (cut) within = family; else metFamily = family; draw(); });
  // 押したあと: 一覧は作り直さず、四角と数だけを合わせる
  const sync = () => {
    const met = new Set(db.met);
    const count = (items) => items.reduce((n, m) => n + met.has(m.id), 0);
    heads.forEach((x) => x.draw(count(x.items), x.items.length));
    list.querySelectorAll('.cell').forEach((el) => { el.firstChild.checked = met.has(el.dataset.id); });
    tabs.paint(now, (family) => { const items = family === ALL ? shown : by.get(family) || []; return items.length ? (cut ? String(items.length) : `${count(items)}/${items.length}`) : ''; });
    planCount.textContent = String(used.size);
  };
  // 1種ずつなら、結果は下の「いまの手順」に出る。まとめてのときは、元に戻せるように通知も出す
  const mark = (items, on, what) => {
    const ids = items.map((m) => m.id);
    const fresh = ids.filter((id) => isMet(id) !== on);
    marked = marked || new Set(db.met);
    ids.forEach((id) => touched.add(id));
    if (!what) setMet(ids, on, false);
    else {
      const patch = { ...Engine.markMet(db, ids, on), asked: [...new Set([...db.asked, ...ids])] };
      commit(patch, `${what} ${fresh.length}種を${on ? '付けた' : '外した'}${patch.stock ? '（作ったモンスターからも外した）' : ''}`, 'met', false);
    }
    sync();
  };
  // 見出しの部品。数・まとめて付ける四角（一部だけなら「−」）・「すべて付ける」「すべて外す」
  const tally = (items) => { const el = h('span', { class: 'count' }); heads.push({ items, draw: (n, of) => { el.textContent = `${n} / ${of}`; } }); return el; };
  const allBox = (items, what) => {
    const el = h('input', { type: 'checkbox', class: 'box', 'aria-label': `${what}をまとめて`, onchange: (e) => mark(items, e.target.checked, what) });
    heads.push({ items, draw: (n, of) => { el.checked = n === of; el.indeterminate = n > 0 && n < of; el.title = `${what}を全部${n === of ? '外す' : '付ける'}`; } });
    return el;
  };
  const allLinks = (items, what) => {
    const [put, off] = [['すべて付ける', true], ['すべて外す', false]].map(([text, on]) => button(text, `${what}を全部${on ? '付ける' : '外す'}`, () => mark(items, on, what), 'link'));
    heads.push({ items, draw: (n, of) => { put.disabled = n === of; off.disabled = !n; } });
    return [put, off];
  };

  // 押した結果。いまの手順がどう変わったか、変わらないなら理由
  const tell = () => {
    const next = planShape();
    if (!next) { plan.textContent = ''; return; }
    const head = h('span', { class: 'sub' }, 'いまの手順');
    const met = new Set(db.met);
    const [put, off] = marked ? [db.met.filter((id) => !marked.has(id)), [...marked].filter((id) => !met.has(id))] : [[], []];
    const ids = [...put, ...off];
    marked = null;
    if (!ids.length || !last) { plan.replaceChildren(head, h('b', null, next.size)); last = next; return; }
    const say = (list, verb) => list.length > 0 && `${list.length > 1 ? `${list.length}種` : monsterName(list[0])} を${verb}`;
    const what = [say(put, '付けた'), say(off, '外した')].filter(Boolean).join('・');
    const same = next.steps === last.steps && next.places === last.places;
    const result = next.size !== last.size ? [last.size, ' → ', h('b', null, next.size)]
      : [h('b', null, next.size), h('span', null, !same ? (next.steps === last.steps ? '捕まえる場所だけ変わった' : '作り方が変わった') : ids.some((id) => used.has(id)) ? '変わらない' : 'いまの手順では使わないので、変わらない')];
    plan.replaceChildren(head, h('span', null, what), h('span', null, result));
    last = next;
  };

  const cellTitle = (on) => `仲間にしたことがあれば付ける${on ? '（いまの手順で使う）' : ''}`;
  const cell = (m, icon) => h('label', { class: `cell ${used.has(m.id) ? 'in-plan' : ''}`, 'data-id': m.id, title: cellTitle(used.has(m.id)) },
    h('input', { type: 'checkbox', class: 'box', onchange: (e) => mark([m], e.target.checked) }), icon && badge(m.id), h('span', null, m.name));
  // 箱の並び。groups は [{ name 見出し, what まとめて付けるものの呼び名, family, items }]
  const boxes = (groups, icon) => {
    const cols = colsFor(icon);
    list.style.setProperty('--cols', cols);
    // 1行の高さは CSS の .cell と同じ
    const line = icon ? Math.min(Math.max(38, window.innerHeight * .054), 50) : Math.min(Math.max(30, window.innerHeight * .042), 40);
    return pack(groups, cols, (window.innerHeight - 225) / line).map((col) => h('div', { class: 'col' }, col.map(({ group: { name, what, family, items: whole }, items, next }) => h('div', { class: `family ${familyColor(family)} ${next ? 'is-next' : ''}` },
      h('h3', null, next ? h('span', { class: 'sub' }, `${name} 続き`) : [h('label', { class: 'check' }, allBox(whole, what), name), tally(whole)]),
      items.map((m) => cell(m, icon))))));
  };
  const everyFamily = (families) => boxes(families.map((f) => ({ name: familyName(f), what: familyName(f), family: f, items: by.get(f) })), true);
  const oneFamily = () => boxes(ranks.map((rank) => ({ name: rankName(rank), what: `${familyName(now)}の${rankName(rank)}`, family: now, items: by.get(now).filter((m) => rankOf(m) === rank) })).filter((g) => g.items.length), false);
  // 系統とランクの表。数を押すと、その系統を開く。見出しの四角は、そのランクを全部の系統で
  const table = (families) => {
    const cols = ranks.filter((rank) => shown.some((m) => rankOf(m) === rank));
    const open = (family, rank) => { metFamily = family; if (cut) within = family; draw(); const box = [...list.querySelectorAll('h3 input')].find((x) => x.getAttribute('aria-label').startsWith(`${familyName(family)}の${rankName(rank)}を`)); if (box) { box.focus(); box.scrollIntoView({ block: 'center' }); } };
    return h('table', { class: 'board' },
      h('thead', null, h('tr', null, h('td'), cols.map((rank) => h('th', { scope: 'col' }, h('label', { class: 'check' }, allBox(shown.filter((m) => rankOf(m) === rank), rankName(rank)), rank || '？'))))),
      h('tbody', null, families.map((f) => h('tr', { class: familyColor(f) },
        h('th', { scope: 'row' }, h('label', { class: 'check' }, allBox(by.get(f), familyName(f)), familyName(f))),
        cols.map((rank) => {
          const items = by.get(f).filter((m) => rankOf(m) === rank);
          if (!items.length) return h('td');
          const [n, of, bar] = [h('b'), h('span', { class: 'sub' }), h('i')];
          heads.push({ items, draw: (k, total) => { n.textContent = String(k); of.textContent = `/${total}`; bar.style.width = `${100 * k / total}%`; } });
          return h('td', null, h('button', { type: 'button', title: `${familyName(f)}の${rankName(rank)}を開く`, onclick: () => open(f, rank) }, h('span', null, n, of), h('span', { class: 'bar-line' }, bar)));
        })))));
  };

  const draw = () => {
    const word = filters.met.trim();
    const met = new Set(db.met);
    const planOnly = filters.onlyPlan && canPlan;
    cut = Boolean(word) || planOnly;
    shown = all.filter((m) => matchOf(m, word) >= 0 && (touched.has(m.id) || !(planOnly && !used.has(m.id))));
    by = new Map();
    shown.forEach((m) => { const f = m.family || ''; if (!by.has(f)) by.set(f, []); by.get(f).push(m); });
    const families = [...familyList(), ''].filter((f) => by.has(f));
    // 選んでいなければ、全部（多ければ表）。絞っても多いときは、まだいないものがある系統から
    const room = isWide() ? 90 : 40;
    now = cut ? within : metFamily;
    if (now !== ALL && !by.has(now)) {
      now = !cut || shown.length <= room ? ALL : families.find((f) => by.get(f).some((m) => !met.has(m.id))) ?? families[0];
      if (now !== ALL) within = now;
    }
    heads = [];
    const many = now === ALL && shown.length > room;
    list.className = many ? '' : `families ${now === ALL ? '' : 'by-rank'}`;
    scope.replaceChildren(...(now === ALL ? [] : [h('b', { class: familyColor(now) }, familyName(now)), tally(by.get(now)), ...allLinks(by.get(now), familyName(now))]));
    list.replaceChildren(...(many ? [table(families)] : !shown.length ? [!all.length ? noData() : h('p', { class: 'note' },
      word ? notFound(filters.met) : 'いまの手順で使うモンスターはいない')]
      : now === ALL ? everyFamily(families) : oneFamily()));
    sync();
  };
  const refilter = () => { within = null; touched.clear(); draw(); };
  onPlan = () => {
    if (planState.busy) { if (planState.how !== 'steady') plan.replaceChildren(h('span', { class: 'sub' }, 'いまの手順'), h('span', { role: 'status' }, '計算中…')); return; }
    tell(); // 「使わない」は、押す前の手順で見る
    used = inPlan();
    if (filters.onlyPlan && canPlan) keepFocus(list, draw);
    else {
      planCount.textContent = String(used.size);
      list.querySelectorAll('.cell').forEach((el) => {
        const on = used.has(el.dataset.id);
        el.classList.toggle('in-plan', on);
        el.title = cellTitle(on);
      });
    }
  };
  let cols = colsFor(false);
  onWidth = () => { if (cols !== colsFor(false)) { cols = colsFor(false); keepFocus(list, draw); } };
  draw();
  tell();
  return {
    tools: [searchBox('met', 'モンスターを検索', refilter),
      canPlan && checkFilter('onlyPlan', 'いまの手順で使うモンスターだけを出す', refilter, h('span', { class: 'plan-mark' }, '手順で使う'), planCount)],
    sub: [tabs.box, h('div', { class: 'status' }, scope, settings().mog && plan,
      !settings().mog && h('p', { class: 'bad' }, 'モグダンジョンを使わない設定なので、手順には反映されない'))],
    body: h('section', { class: 'card met', 'aria-label': '仲間にしたことのあるモンスター' }, list),
  };
}

// 手持ちのうち n 体のスキルを直す。戻り値は commit に渡すもの
const giveSkills = (e, skills, n = 1) => Array.from({ length: n }).reduce((d) => ({ ...d, ...Engine.changeSkills(d, e.monster, e.skills || [], skills) }), { stock: db.stock, batch: db.batch, start: db.start });

function viewStock() {
  const list = h('ul', { class: 'list mine-list' });
  const empty = h('p', { class: 'note' });
  const rows = db.stock.map((e) => ({ e, name: monsterName(e.monster) })).sort(byName);
  const draw = () => {
    const found = rows.filter((x) => matchOf(x, filters.stock) >= 0);
    empty.textContent = found.length ? '' : db.stock.length ? notFound(filters.stock) : 'まだいない。「作る」で捕まえた・配合した印を付けると、ここに入る';
    list.replaceChildren(...found.map(({ e, name }) => h('li', null, badge(e.monster),
      h('div', { class: 'mine-name' }, button(name, '作り方や場所を見る', () => openMonster(e.monster), 'name opens'), e.count > 1 && h('span', { class: 'times' }, `×${e.count}`)),
      skillChips({ wish: true, ids: e.skills || [], limit: skillRoom(e.monster), onChange: (skills) => commit(giveSkills(e, skills, e.count), `${name}${e.count > 1 ? ` ${e.count}体とも、` : ' の'}スキルを直した`) }),
      iconButton('×', `${name}を一覧から外す`, () => commit({ stock: db.stock.filter((x) => x !== e) }, `${name} を一覧から外した`)))));
  };
  const few = db.stock.length <= 8; // 少なければ、検索欄は出さない
  if (few) filters.stock = '';
  draw();
  const add = (id) => commit({ stock: Engine.addStock(db.stock, id, (monsterOf(id).skills) || []) }, `${monsterName(id)} を足した`);
  return {
    tools: [picker({ items: listed, placeholder: 'モンスターを追加', onPick: add }),
      !few && searchBox('stock', '作ったモンスターを検索', draw),
      h('span', { class: 'total' }, `${db.stock.reduce((n, e) => n + e.count, 0)}体`)],
    sub: h('p', { class: 'note' }, '捕まえた・配合したモンスター。次の手順の材料に使い、配合に使うと一覧から消える'),
    body: h('section', { class: 'card', 'aria-label': '作ったモンスター' }, empty, list),
  };
}

// ---- データ --------------------------------------------------------------

const SCOUTS = [['', '情報なし'], ['1', 'すぐ捕まる'], ['3', '少し手間'], ['10', '手間がかかる'], ['none', '野生に出ない']];
const scoutValue = (m) => (m.scout === null ? 'none' : typeof m.scout === 'number' ? String(m.scout) : '');
const scoutLabel = (m) => {
  const found = SCOUTS.find(([v]) => v === scoutValue(m));
  return found ? found[1] : `手間 ${m.scout}`;
};
// 一覧では項目名がないので、それだけで分かる言葉にする
const scoutText = (m) => ({ '': '入手方法の情報なし', 3: '捕まえるのに少し手間', 10: '捕まえるのに手間がかかる' })[scoutValue(m)] || scoutLabel(m);

function viewData() {
  return page(views(dataTab, [['monsters', 'モンスター'], ['skills', 'スキル'], ['settings', '設定'], ...(DEV ? [['paste', '表の貼り付け']] : [])], (key) => { dataTab = key; }),
    { monsters: dataMonsters, skills: dataSkills, settings: dataSettings, paste: dataPaste }[dataTab]());
}

function dataMonsters() {
  const level = (m) => Engine.RANKS.indexOf(m.rank);
  const all = listed().sort(filters.order === 'rank' ? (a, b) => level(b) - level(a) || byName(a, b) : byName);
  const ways = new Map(); // 作り方の数
  db.recipes.filter(usable).forEach((r) => ways.set(r.child, (ways.get(r.child) || 0) + 1));
  const noWay = (m) => typeof m.scout !== 'number' && !ways.has(m.id);
  const list = longList('monsters', (m) => h('li', null, h('button', { type: 'button', class: 'line', title: '作り方や場所を見る', onclick: () => openMonster(m.id) },
    badge(m.id), h('b', null, m.name),
    h('span', { class: 'sub' }, [familyName(m.family), m.size === 'L' && 'Lサイズ', noWay(m) && m.note ? m.note : scoutText(m)].filter(Boolean).join('・')),
    h('span', { class: 'sub ways-n' }, '作り方 ', ways.has(m.id) ? h('b', null, String(ways.get(m.id))) : 'なし'))));
  const empty = h('div', { class: 'note' });
  const tabs = familyTabs((family) => { filters.family = family; draw(); });
  const ranks = [['', 'すべて', 'すべてのランクを出す'], ...[...Engine.RANKS].reverse().filter((r) => all.some((m) => m.rank === r)).map((r) => [r, r, `${r}ランクだけを出す`])].map(([rank, label, title]) => h('button', {
    type: 'button', title, 'data-rank': rank, onclick: () => { filters.rank = rank; draw(); },
  }, label));
  const draw = (keep) => {
    const word = filters.monsters.trim();
    const found = all.filter((m) => matchOf(m, word) >= 0 && (!filters.rank || m.rank === filters.rank));
    const of = (family) => (family === ALL ? found : found.filter((m) => (m.family || '') === family));
    const shown = of(filters.family);
    tabs.paint(filters.family, (family) => (of(family).length ? String(of(family).length) : ''));
    ranks.forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.rank === filters.rank)));
    list.show(shown, keep);
    // 絞りすぎて1種もないときは、なぜないかと、戻す手段を出す
    const narrow = [filters.family !== ALL && familyName(filters.family), filters.rank && `${filters.rank}ランク`].filter(Boolean).join('・');
    empty.replaceChildren(...(shown.length ? [] : !all.length ? [noData()] : [h('p', null, word ? `${narrow && `${narrow} に`}${notFound(filters.monsters)}` : `${narrow} のモンスターはいない`),
      narrow && button('絞り込みを外す', '系統とランクの絞り込みを外す', () => { Object.assign(filters, { family: ALL, rank: '' }); render(); }, 'link')].filter(Boolean)));
  };
  draw(true);
  return {
    // 探し始めたら、全部の系統とランクから
    tools: [searchBox('monsters', 'モンスターを検索', (fresh) => { if (fresh) Object.assign(filters, { family: ALL, rank: '' }); draw(); }),
      h('div', { class: 'seg order' }, [['kana', '五十音順'], ['rank', 'ランク順']].map(([key, label]) => h('button', { type: 'button', title: `${label}に並べる`, 'aria-pressed': String(filters.order === key), onclick: () => { filters.order = key; render(); } }, label))),
      DEV && button('登録する', 'モンスターを新しく登録する', () => editMonster(null), 'btn primary enter')],
    sub: [tabs.box, h('div', { class: 'seg ranks-seg' }, ranks)],
    body: h('section', { class: 'card', 'aria-label': 'モンスターの一覧' }, list.parts, empty),
  };
}

function dataSkills() {
  const all = [...db.skills].sort(byName);
  // 持ち主。もとから持つものと、ランダムで付くもの
  const holders = { skills: new Map(), maybe: new Map() };
  for (const [key, map] of Object.entries(holders)) listed().forEach((m) => (m[key] || []).forEach((id) => map.set(id, [...(map.get(id) || []), m.name])));
  const names = (label, list) => list && `${label}${list.length > 3 ? `（${list.length}種）` : ''} ${list.slice(0, 3).join('・')}${list.length > 3 ? ' など' : ''}`;
  const list = longList('skills', (k) => {
    const about = [k.from.length > 0 && `材料 ${k.from.map(skillName).join('＋')}`, names('もとから', holders.skills.get(k.id)), names('ランダム', holders.maybe.get(k.id))].filter(Boolean);
    return h('li', null, h('button', { type: 'button', class: 'line', title: ['持っているモンスターや材料を見る', ...about].join('\n'), onclick: () => openSkill(k.id) },
      h('b', null, k.name), h('span', { class: 'sub' }, about.join('　') || '情報なし'), k.max ? h('span', { class: 'sub ways-n' }, '最大 ', h('b', null, String(k.max))) : ''));
  });
  const empty = h('div', { class: 'note' });
  const total = h('span', { class: 'total' });
  const draw = (keep) => {
    const word = filters.skills.trim();
    const shown = all.filter((k) => matchOf(k, word) >= 0);
    empty.replaceChildren(...(shown.length ? [] : [all.length ? notFound(filters.skills) : noData()]));
    total.textContent = `${shown.length}個`;
    list.show(shown, keep);
  };
  draw(true);
  return {
    tools: [searchBox('skills', 'スキルを検索', () => draw()), total,
      DEV && button('登録する', 'スキルを新しく登録する', () => editSkill(null), 'btn primary enter')],
    body: h('section', { class: 'card', 'aria-label': 'スキルの一覧' }, list.parts, empty),
  };
}

const PASTE = {
  monsters: ['モンスター', '名前・系統・ランク・入手・もとから持つスキル・場所・条件・ランダムで付くスキル・サイズ', '入手は「すぐ」「面倒」「大変」「不可」。スキルと場所が複数なら「、」で区切る。空欄は今の内容を残す。'],
  recipes: ['配合', '子・親1・親2', '4体配合は、親3・親4も。系統配合は「子・系統・系統・ランク」、片方だけ系統なら「子・親・系統」。知らない名前は、モンスターとして一緒に登録する。'],
  skills: ['スキル', '名前・材料・最大ポイント', '材料は、上位スキルの元になるスキル。複数なら「、」で区切る。なければ空欄。'],
};
let pasteKind = 'monsters';
let pasteText = ''; // 貼り付けかけの表。種類を切り替えたり、直して取り込み直したりしても消さない

function dataPaste() {
  const [, columns, hint] = PASTE[pasteKind];
  const area = h('textarea', { class: 'input', 'aria-label': '表の貼り付け', title: '表計算ソフトでコピーした表か、「,」で区切った表を貼り付ける', placeholder: columns.split('・').join('　'), value: pasteText, oninput: (e) => { pasteText = e.target.value; } });
  const errors = h('div', { class: 'bad', id: 'paste-errors' });
  const run = () => {
    if (!area.value.trim()) { toast('表を貼り付けてください'); return; }
    const r = Store.paste(db, pasteKind, area.value);
    if (!r.errors.length) pasteText = '';
    if (r.added || r.updated) commit({ monsters: r.db.monsters, recipes: r.db.recipes, skills: r.db.skills }, `追加 ${r.added}件・${pasteKind === 'recipes' ? 'すでにある' : '書き換え'} ${r.updated}件`);
    if (r.errors.length) {
      // commit で画面が作り直されるので、今ある欄を探して出す
      const box = document.getElementById('paste-errors');
      box.replaceChildren(h('p', null, '読めなかった行。直して、もう一度取り込む。'), ...r.errors.slice(0, 20).map((e) => h('p', null, e)), r.errors.length > 20 ? h('p', null, `ほか ${r.errors.length - 20}行`) : '');
    }
  };

  return {
    body: h('div', { class: 'column' },
      h('section', { class: 'card' },
        h('h2', null, '表の貼り付け'),
        h('div', { class: 'seg' }, Object.entries(PASTE).map(([key, [label]]) => h('button', {
          type: 'button', title: `${label}の表を貼り付ける`, 'aria-pressed': String(pasteKind === key), onclick: () => { pasteKind = key; render(); },
        }, label))),
        h('dl', { class: 'paste-help' }, h('dt', null, '列の順番'), h('dd', null, columns), h('dt', null, '書き方'), h('dd', { class: 'sub' }, hint)),
        area, errors,
        h('div', { class: 'actions' }, button('取り込む', '貼り付けた表を登録する', run, 'btn primary')))),
  };
}

// 行ける場所と、限定モンスターの切り替え。「設定」と「目標と条件」と、はじめの画面で使う。onchange({ closed, settings })
function placeToggles(onchange) {
  let { closed, settings: own } = db;
  const set = (patch) => { ({ closed, own } = { closed, own, ...patch }); onchange({ closed, settings: own }); };
  return h('div', { class: 'chips' },
    REGIONS.map((name) => toggle(name, !closed.includes(name), `${name}に行けるならオン`, (on) => set({ closed: on ? closed.filter((x) => x !== name) : [...closed, name] }))),
    toggle('モグダンジョン', settings().mog, '追憶のモグダンジョンを使えるならオン', (on) => set({ own: { ...own, mog: on } })),
    toggle('配信・プレゼント限定を除く', !settings().limited, '配信やプレゼントコードでしか手に入らないモンスターを、一覧と手順に出さない', (on) => set({ own: { ...own, limited: !on } })));
}

function dataSettings() {
  const save = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' })), download: `dqm4-quickmix-${new Date().toLocaleDateString('sv')}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const act = (name, about, label, onclick, cls) => h('li', null, h('div', null, h('b', null, name), h('div', { class: 'sub' }, about)), button(label, name, onclick, cls));
  const wipe = () => openSheet(sheetForm({
    title: '記録をすべて消す', body: h('p', null, '目標・仲間にしたモンスター・作ったモンスターを消して、はじめの状態に戻す'), submit: ['消す', 'はじめの状態に戻す'],
    onSave: () => { const { targets, stock, met, asked, closed, trees, batch, start, choose } = Store.empty(); commit({ targets, stock, met, asked, closed, trees, batch, start, choose, picks: [], settings: { mog: true } }, '記録をすべて消した'); return ''; },
  }));
  return {
    body: h('div', { class: 'column settings' },
      h('section', { class: 'card' }, h('h2', null, '行ける場所・条件'),
        h('p', { class: 'note' }, 'オフにした場所のモンスターは、配合で作る手順になる'),
        placeToggles((now) => commit(now))),
      h('section', { class: 'card' }, h('h2', null, '記録'),
        h('ul', { class: 'acts' },
          act('記録を保存する', 'ファイルに保存する。ほかの端末に移すときにも使う', '保存', save),
          act('記録を読み込む', 'いまの記録は、ファイルの内容に置き換わる', '読み込む', loadRecord),
          act('記録をすべて消す', 'はじめの状態に戻す', '消す', wipe, 'btn danger')))),
  };
}

// ---- 登録・編集 ------------------------------------------------------------

let onSheet = null; // 開いている間、データが変わったら呼ぶもの
let comeBack = null; // 編集が終わったら戻る先 { trail, always 保存しても戻るか }
function openSheet(form, onChange = null) {
  comeBack = null;
  onSheet = onChange;
  $sheet.replaceChildren(form, ...($sheet.contains($toast) ? [$toast] : [])); // 出ている通知は残す
  $sheet.scrollTop = 0;
  if (!$sheet.open) $sheet.showModal();
}
// 1体の画面から、編集などに移る
function detour(open, always = true) {
  const from = [...trail];
  open();
  if ($sheet.querySelector('form')) comeBack = { trail: from, always };
}
function closeSheet() {
  dropDraft();
  if (comeBack) { const from = comeBack.trail; comeBack = null; reopenOne(from); } else $sheet.close();
}
let downOn = null; // 押し始めた所。中で押し始めて外で離したときは、閉じない
document.addEventListener('pointerdown', (e) => { downOn = e.target; }, true);
$sheet.addEventListener('click', (e) => { if (e.target === $sheet && downOn === $sheet && !$sheet.querySelector('form')) closeSheet(); });
$sheet.addEventListener('cancel', (e) => { if (e.target === $sheet && comeBack) { e.preventDefault(); closeSheet(); } });
$sheet.addEventListener('close', () => { dropDraft(); [onSheet, comeBack] = [null, null]; });
// Enter を押し続けても、1回しか押したことにしない
document.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter' && e.target.matches('button')) e.preventDefault(); }, true);

function sheetForm({ title, body, onSave, onDelete, submit = ['保存', '保存して閉じる'] }) {
  const error = h('p', { class: 'bad', role: 'alert' });
  const form = h('form', {
    novalidate: true,
    onsubmit: (e) => { e.preventDefault(); const why = onSave(); if (why) { error.textContent = why; error.scrollIntoView({ block: 'nearest' }); return; } if (comeBack && !comeBack.always) comeBack = null; closeSheet(); },
  },
  h('h2', null, title), body, error,
  h('div', { class: 'foot' },
    onDelete && button('削除', '登録を消す（元に戻せる）', () => { onDelete(); closeSheet(); }, 'btn danger'),
    button('キャンセル', '保存せずに閉じる', closeSheet),
    h('button', { type: 'submit', class: 'btn primary', title: submit[1] }, submit[0])));
  return form;
}
// 項目名。hint は書き方の補足
const label = (name, hint) => h('span', { class: 'label' }, name, hint && h('span', { class: 'hint' }, hint));
const textField = (name, value, set, extra, hint) => h('label', { class: 'field' }, label(name, hint),
  h('input', { type: 'text', class: 'input', value: value || '', autocomplete: 'off', oninput: (e) => set(e.target.value), ...extra }));

function editMonster(id) {
  if (id && Engine.isPair(id)) return;
  const old = id ? monsterOf(id) : null;
  if (id && !old) return;
  const draft = { id: id || Store.newId('m', db.monsters), name: '', family: '', rank: '', skills: [], ...old };
  const recipes = (old ? db.recipes.filter((r) => r.child === id) : []).map((r) => ({ ...r, parents: [...r.parents], families: [...(r.families || ['', ''])], rank: r.rank || '' }));
  // 編集中に新しく書いた名前は、保存したときに登録する
  const newMonsters = [];
  const newSkills = [];
  const monsters = () => [...db.monsters.filter((m) => m.id !== draft.id), ...newMonsters, { ...draft, name: draft.name || '（このモンスター）' }];
  const skills = () => [...db.skills, ...newSkills];
  const nameOf = (mid) => (monsters().find((m) => m.id === mid) || { name: '' }).name;

  const choice = (name, value, items, set, empty = '') => h('select', { class: 'input', title: name, 'aria-label': name, onchange: (e) => set(e.target.value) },
    [['', empty || name], ...items.map((x) => (Array.isArray(x) ? x : [x, x]))].map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
  const KINDS = [['pair', '2体の配合'], ['quad', '4体配合（組み合わせは自由）'], ['family', '系統配合'], ['half', 'モンスター × 系統']];
  const recipeBox = h('div');
  const spare = new Map(); // 配合の種類を替えて、いまは出していない親
  const drawRecipes = () => recipeBox.replaceChildren(
    ...recipes.map((r, i) => h('div', { class: 'recipe' },
      h('div', { class: 'row' },
        h('select', { class: 'input grow', title: '配合の種類', 'aria-label': '配合の種類', onchange: (e) => {
          r.type = e.target.value;
          const kept = [...r.parents, ...(spare.get(r) || []).slice(r.parents.length)];
          spare.set(r, kept);
          r.parents = Array.from({ length: { pair: 2, quad: 4, family: 0, half: 1 }[r.type] }, (_, n) => kept[n] || null);
          if (r.families.length < 2) r.families = [r.families[0] || '', ''];
          drawRecipes();
        } }, KINDS.map(([v, text]) => h('option', { value: v, selected: v === r.type }, text))),
        iconButton('×', 'この作り方を消す', () => { recipes.splice(i, 1); drawRecipes(); })),
      r.type === 'family' && h('div', { class: 'pairs' },
        r.families.map((f, n) => choice(`系統${n + 1}`, f, familyList(), (v) => { r.families[n] = v; })),
        choice('どちらかのランク', r.rank, Engine.RANKS, (v) => { r.rank = v; }),
        h('p', { class: 'note' }, 'もう片方のランクは問わない')),
      h('div', { class: 'pairs' }, r.parents.map((p, n) => picker({
        items: monsters, placeholder: `親${n + 1}`, value: p ? nameOf(p) : '', clear: false,
        onPick: (mid) => { r.parents[n] = mid; },
        onCreate: (name) => {
          const m = { id: Store.newId('m', [...db.monsters, ...newMonsters]), name, skills: [] };
          newMonsters.push(m);
          r.parents[n] = m.id;
        },
      })), r.type === 'half' && choice('相手の系統（ランクは問わない）', r.families[0], familyList(), (v) => { r.families[0] = v; })))),
    h('button', { type: 'button', class: 'add-skill', title: 'このモンスターができる配合を登録する', onclick: () => {
      recipes.push({ id: Store.newId('r', [...db.recipes, ...recipes]), type: 'pair', parents: [null, null], families: ['', ''], rank: '', child: draft.id });
      drawRecipes();
    } }, '＋ 作り方'));
  drawRecipes();

  const scouts = SCOUTS.some(([v]) => v === scoutValue(draft)) ? SCOUTS : [...SCOUTS, [scoutValue(draft), scoutLabel(draft)]];
  const body = h('div', { class: 'column' },
    textField('名前', draft.name, (v) => { draft.name = v; }, { required: true }),
    h('div', { class: 'pairs' },
      h('label', { class: 'field' }, label('系統'), choice('系統', draft.family || '', familyList(), (v) => { draft.family = v; }, '未入力')),
      h('label', { class: 'field' }, label('ランク'), choice('ランク', draft.rank || '', Engine.RANKS, (v) => { draft.rank = v; }, '未入力'))),
    h('div', { class: 'pairs' },
      h('label', { class: 'field' }, label('サイズ'), choice('サイズ', draft.size || '', ['L'], (v) => { draft.size = v; }, 'S')),
      h('label', { class: 'field' }, label('野生での入手'),
        h('select', { class: 'input', title: '手間が少ないほうを優先して計算する', onchange: (e) => {
          const v = e.target.value;
          draft.scout = v === '' ? undefined : v === 'none' ? null : Number(v);
        } }, scouts.map(([v, text]) => h('option', { value: v, selected: v === scoutValue(draft) }, text))))),
    h('label', { class: 'field' }, label('捕まる場所', '1行に1つ'), h('textarea', { class: 'input lines', rows: String(Math.max(1, (draft.places || []).length)), placeholder: 'タイジュ地方 リョクオー平野（夜）', value: (draft.places || []).join('\n'), oninput: (e) => { draft.places = Store.splitPlaces(e.target.value); } })),
    textField('条件', draft.note, (v) => { draft.note = v.trim(); }, { placeholder: 'クリア後 など' }),
    [['skills', 'もとから持つスキル'], ['maybe', 'ランダムで付くスキル', '捕まえた個体によって違う']].map(([key, name, hint]) => h('div', { class: 'field' }, label(name, hint),
      skillChips({
        ids: draft[key] || [], items: skills, names: (sid) => (skills().find((s) => s.id === sid) || { name: '（消えたスキル）' }).name,
        create: (name) => { const s = { id: Store.newId('s', skills()), name, from: [] }; newSkills.push(s); return s.id; },
        onChange: (v) => { draft[key] = v; },
      }))),
    h('div', { class: 'field' }, label('作り方'), recipeBox));

  openSheet(sheetForm({
    title: old ? 'モンスターの編集' : 'モンスターの登録', body,
    onSave: () => {
      draft.name = draft.name.trim();
      if (!draft.name) return '名前を入れてください。';
      if (db.monsters.some((m) => m.id !== draft.id && Store.fold(m.name) === Store.fold(draft.name))) return '同じ名前のモンスターがいます。';
      const parts = (r) => (r.type === 'family' ? [...r.families, r.rank] : r.type === 'half' ? [...r.parents, r.families[0]] : r.parents);
      const filled = recipes.filter((r) => parts(r).some(Boolean));
      if (filled.some((r) => !parts(r).every(Boolean))) return '作り方が、最後まで入力されていません。';
      const used = new Set(filled.flatMap((r) => r.parents));
      const seen = new Set();
      const unique = filled.map((r) => (r.type === 'half' ? { ...r, families: [r.families[0]] } : r)).filter((r) => { const k = Store.recipeKey(r); return seen.has(k) ? false : seen.add(k); });
      const list = old ? db.monsters.map((m) => (m.id === id ? draft : m)) : [...db.monsters, draft];
      commit({
        monsters: [...list, ...newMonsters.filter((m) => used.has(m.id))],
        skills: [...db.skills, ...newSkills.filter((s) => [...draft.skills, ...(draft.maybe || [])].includes(s.id))],
        recipes: [...db.recipes.filter((r) => r.child !== draft.id), ...unique],
      }, `${draft.name} を保存した`);
      return '';
    },
    onDelete: old && (() => {
      const near = (x) => x === id || (Engine.isPair(x) && Engine.pairParents(x).includes(id));
      const recipesLeft = db.recipes.filter((r) => r.child !== id && !r.parents.includes(id));
      const n = db.recipes.length - recipesLeft.length;
      commit({
        monsters: db.monsters.filter((m) => m.id !== id), recipes: recipesLeft,
        stock: db.stock.filter((e) => !near(e.monster)), met: db.met.filter((x) => x !== id), targets: db.targets.filter((t) => t.monster !== id),
      }, `${old.name} を消した${n ? `（関係する配合 ${n} 件も）` : ''}`);
    }),
  }));
}

function editSkill(id) {
  const old = id ? db.skills.find((s) => s.id === id) : null;
  const draft = { id: id || Store.newId('s', db.skills), name: '', from: [], ...old };
  const newSkills = [];
  const skills = () => [...db.skills, ...newSkills].filter((s) => s.id !== draft.id);
  // 持ち主。モンスターのほうの登録（skills・maybe）を、保存のときに書き換える
  const newMonsters = [];
  const monsters = () => [...db.monsters, ...newMonsters];
  const holders = Object.fromEntries(['skills', 'maybe'].map((key) => [key, db.monsters.filter((m) => (m[key] || []).includes(draft.id)).map((m) => m.id)]));
  const holderField = (key, name, hint) => h('div', { class: 'field' }, label(name, hint), skillChips({
    ids: holders[key], items: monsters, what: 'モンスター', names: (mid) => (monsters().find((m) => m.id === mid) || { name: '' }).name,
    create: (name) => { const m = { id: Store.newId('m', monsters()), name, skills: [] }; newMonsters.push(m); return m.id; },
    onChange: (v) => { holders[key] = v; },
  }));
  const body = h('div', { class: 'column' },
    textField('名前', draft.name, (v) => { draft.name = v; }, { required: true }),
    holderField('skills', 'もとから持つモンスター'),
    holderField('maybe', 'ランダムで付くモンスター', '捕まえた個体によって違う'),
    textField('最大ポイント', draft.max, (v) => { draft.max = v; }, { inputMode: 'numeric', placeholder: '150 など' }, '分からなければ空欄'),
    settings().hasSkillFrom && h('div', { class: 'field' }, label('材料のスキル', '上位スキルのときだけ'),
      skillChips({
        ids: draft.from, items: skills, names: (sid) => (skills().find((s) => s.id === sid) || { name: '' }).name,
        create: (name) => { const s = { id: Store.newId('s', skills()), name, from: [] }; newSkills.push(s); return s.id; },
        onChange: (v) => { draft.from = v; },
      })));
  openSheet(sheetForm({
    title: old ? 'スキルの編集' : 'スキルの登録', body,
    onSave: () => {
      draft.name = draft.name.trim();
      if (!draft.name) return '名前を入れてください。';
      if (db.skills.some((s) => s.id !== draft.id && Store.fold(s.name) === Store.fold(draft.name))) return '同じ名前のスキルがあります。';
      const max = String(draft.max || '').normalize('NFKC').trim();
      if (max && !/^[1-9]\d*$/.test(max)) return '最大ポイントは数字で入れてください。';
      draft.max = max ? Number(max) : undefined;
      const mark = (m, key) => {
        const now = m[key] || [];
        const want = holders[key].includes(m.id);
        return want === now.includes(draft.id) ? now : want ? [...now, draft.id] : now.filter((x) => x !== draft.id);
      };
      const used = (m) => holders.skills.includes(m.id) || holders.maybe.includes(m.id);
      commit({
        monsters: [...db.monsters, ...newMonsters.filter(used)].map((m) => ({ ...m, skills: mark(m, 'skills'), maybe: mark(m, 'maybe') })),
        skills: [...(old ? db.skills.map((s) => (s.id === id ? draft : s)) : [...db.skills, draft]), ...newSkills.filter((s) => draft.from.includes(s.id))],
      }, `${draft.name} を保存した`);
      return '';
    },
    onDelete: old && (() => {
      const drop = (x) => ({ ...x, skills: (x.skills || []).filter((s) => s !== id), ...(x.maybe && { maybe: x.maybe.filter((s) => s !== id) }) });
      commit({
        skills: db.skills.filter((s) => s.id !== id).map((s) => ({ ...s, from: s.from.filter((f) => f !== id) })),
        monsters: db.monsters.map(drop), stock: db.stock.map(drop), targets: db.targets.map(drop),
      }, `${old.name} を消した`);
    }),
  }));
}

// 前の版にあった見本（架空のモンスター）を取り除く
function withoutSample(old) {
  const real = (id) => !id.includes('sample');
  const clean = (x) => ({ ...x, skills: (x.skills || []).filter(real) });
  return {
    ...old,
    monsters: old.monsters.filter((m) => real(m.id)).map(clean),
    skills: old.skills.filter((s) => real(s.id)).map((s) => ({ ...s, from: s.from.filter(real) })),
    recipes: old.recipes.filter((r) => real(r.child) && r.parents.every(real)),
    stock: old.stock.filter((e) => real(e.monster)).map(clean),
    targets: old.targets.filter((t) => real(t.monster)).map(clean),
  };
}

// ---- 起動 ----------------------------------------------------------------

// 描き直しても、押していたボタンからキーボードで続けられるようにする。同じ名前のボタンに戻し、なければ同じ役割の次のもの
const labelOf = (el) => el.getAttribute('aria-label') || el.title || el.textContent;
function keepFocus(box, draw) {
  const old = document.activeElement;
  const kept = box.contains(old) && old.matches('button, input[type="checkbox"]');
  const all = (role) => [...box.querySelectorAll(role)];
  const role = kept && old.localName + (old.classList[0] ? `.${old.classList[0]}` : ':not([class])');
  const same = () => all(role).filter((x) => labelOf(x) === labelOf(old));
  const at = kept && [same().indexOf(old), all(role).indexOf(old)];
  draw();
  if (!kept || document.activeElement !== document.body) return;
  const next = [same()[at[0]], ...all(role).slice(at[1]), ...all(role), ...all('.did'), ...all('.split .tick, .split-now .tick'), ...all('.now button'), ...all('button')]
    .find((el) => el && !el.disabled && el.offsetParent);
  if (next) next.focus({ preventScroll: true });
}

function render() {
  document.body.dataset.tab = tab;
  [onPlan, onWidth] = [null, null];
  document.querySelectorAll('.tabs button').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  keepFocus($view, () => {
    $view.replaceChildren(...{ make: viewMake, stock: viewParty, data: viewData }[tab]().filter(Boolean));
    if (tab === 'make') renderResult();
  });
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  render();
  window.scrollTo(0, 0);
}));

// 前の版で、よみがなで空のまま登録されたものと、場所ごとの「行けない」を片付ける
function tidied(data) {
  const next = Store.mergeBlank(data);
  const closed = next.closed.filter((x) => REGIONS.includes(x));
  return closed.length < next.closed.length ? { ...next, closed } : next;
}

if (new URLSearchParams(location.search).has('test')) document.querySelector('.top h1').append(h('span', { class: 'tag' }, 'テスト用'));

(async () => {
  startWorker();
  let how = 'steady'; // 開き直しただけなら、同じ手順の続きから
  try {
    db = await Store.load();
    stamp = db.stamp || '';
    // 同梱のデータ（自分用の local-data.js）があって、まだ入れていなければ足す
    if (typeof SEED !== 'undefined' && (db.seeded !== SEED.id || !db.monsters.length)) {
      const { monsters } = db;
      db = Engine.fillOwn(monsters, Store.addSeed(withoutSample(db), SEED));
      if (!db.trees.length) how = 'rebase'; // データが増えただけなら、進めている手順は変えない
      persist();
    }
    const tidy = tidied(db);
    if (tidy !== db) {
      if (!tidy.trees.length || tidy.closed.length < db.closed.length) how = 'rebase';
      db = tidy;
      persist();
    }
  } catch (e) { console.error(e); toast('保存した記録を読み込めませんでした。ページを開き直してください'); }
  render();
  recalc(how);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
