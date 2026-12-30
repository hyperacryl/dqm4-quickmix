'use strict';
// 「作る」の画面。目標の帯 → いまやること（1段分。集める｜配合）と、全体の手順。詳細（配合図・捕まえる一覧・スキル）は重ね画面。
// 小さな道具（h・button・picker など）と、保存・計算は app.js にある

// ---- モンスターの印（系統の色と絵、ランク） --------------------------------------

const FAMILIES = ['スライム系', 'ドラゴン系', '自然系', '魔獣系', '物質系', '悪魔系', 'ゾンビ系', '？？？系'];
const FAMILY_ICONS = [
  'M12 3.2C13.8 8 20 9.8 20 15c0 3.4-3.6 5.4-8 5.4S4 18.4 4 15C4 9.8 10.2 8 12 3.2z', // しずく
  'M1.6 8.3L4.8 5.6C5.6 4.9 6.4 4.7 7.2 4.7L10.4 2C10.4 3.7 10 4.8 9.2 5.7C10.4 6.8 10.9 8.2 10.7 10.2C11.4 6.4 13.4 3.4 17.4 1.4C17.1 3.1 17.3 4.4 18 5.4C19.4 4.7 20.9 4.5 22.6 4.9C21.3 6 20.8 7.2 20.9 8.5C21.8 8.8 22.5 9.5 23 10.5C20.3 10.2 18.1 10.6 16.3 11.9C18.3 13.3 19 15.2 18.4 17.5C19.8 17.3 20.6 16.5 20.8 15.2L19.6 15.4L21.6 12.4L23.4 15.5L22.4 15.3C22.2 19 19.8 21.6 16 21.6H6.6L8.7 19.8C6.8 18 6.1 15.8 6.6 13.2L7.2 10.4L3 11ZM6 7.1L7.7 6.6L7.2 7.9Z', // 翼のあるドラゴン
  'M20 4C11 3.6 4.8 7.8 4.8 14c0 1.3.3 2.4.8 3.3L3.5 20l1.5 1.2 2.2-2.6C14.5 21 20.5 15.5 20 4z', // 葉
  'M12 11.5c-2.9 0-5.5 2.6-5.5 5.2 0 3 2.9 2.3 5.5 2.3s5.5.7 5.5-2.3c0-2.6-2.6-5.2-5.5-5.2zM5 8.3a1.8 2.3 0 1 0 .01 0zM9.2 4.3a1.8 2.4 0 1 0 .01 0zM14.8 4.3a1.8 2.4 0 1 0 .01 0zM19 8.3a1.8 2.3 0 1 0 .01 0z', // 肉球
  'M12 2.8l8 4.3-8 4.3-8-4.3zM3.5 8.6l7.7 4.1v8.5l-7.7-4.2zM20.5 8.6l-7.7 4.1v8.5l7.7-4.2z', // 箱
  'M12 2.5l2.2 3.7H13v5.6c1.9-.3 2.9-1.5 2.9-3.7V7.5h-1.2l2-3.3 2 3.3h-1.1v.6c0 3.4-1.7 5.3-4.6 5.6v7.8h-2v-7.8c-2.9-.3-4.6-2.2-4.6-5.6v-.6H5.3l2-3.3 2 3.3H8.1v.6c0 2.2 1 3.4 2.9 3.7V6.2H9.8z', // 三つ又
  'M12 3a8 8 0 0 0-8 8c0 2.6 1.2 4.5 3 5.7V20h10v-3.3c1.8-1.2 3-3.1 3-5.7a8 8 0 0 0-8-8zM8.8 9.3a1.9 1.9 0 1 1-.01 0zM15.2 9.3a1.9 1.9 0 1 1-.01 0z', // どくろ
  'M2.8 7.6l4.9 3.7L12 4l4.3 7.3 4.9-3.7-1.9 9.2H4.7zM4.9 18.4h14.2v2.1H4.9z', // 冠
];
const PAIR_ICON = 'M12 2.4c4.1 0 7.4 6.2 7.4 11.2a7.4 7.9 0 0 1-14.8 0C4.6 8.6 7.9 2.4 12 2.4zM6.3 11.6v2.5l2.9 2.3 2.8-2.5 2.8 2.5 2.9-2.3v-2.5l-2.9 2.3-2.8-2.5-2.8 2.5z'; // タマゴ

const iconSvg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${d}"/></svg>`;
const infoOf = (id) => (Engine.isAny(id) ? Engine.parseAny(id) : monsterOf(id)) || {};
const kindText = (id) => { if (Engine.isAny(id)) return slotNote(id); const m = infoOf(id); return [m.family, m.rank && `${m.rank}ランク`, m.size === 'L' && 'Lサイズ'].filter(Boolean).join('・'); };
function badge(id, size = '') {
  const m = infoOf(id);
  const pair = Engine.isPair(id);
  const i = FAMILIES.indexOf(m.family);
  const el = h('span', {
    class: `badge ${size} ${i < 0 ? '' : `fam${i}`} ${Engine.isAny(id) || pair ? 'open' : ''}`,
    title: pair ? '4体配合の途中で生まれる子。種族は自由' : kindText(id) || '系統・ランク不明',
  });
  el.innerHTML = pair || i >= 0 ? iconSvg(pair ? PAIR_ICON : FAMILY_ICONS[i]) : '<b>?</b>';
  if (m.rank && !(m.rank === 'X' && m.exact === false)) el.append(h('i', null, m.rank)); // ランクを問わない枠には付けない
  return el;
}

const pairText = (id) => Engine.pairParents(id).map(monsterName).join(' × '); // 途中の子が、何から生まれたか
const nameText = (id) => (Engine.isPair(id) ? '途中の子' : Engine.isAny(id) ? slotNote(id) : monsterName(id));
// 狭い札で折れるとき、「ン」が行の頭に来ないようにする
const splitName = (name) => name.split(/([^ンん][ンん])/).map((s) => (/.[ンん]/.test(s) ? h('span', { class: 'unbroken' }, s) : s));
const skillTag = (id) => h('span', { class: 'skill' }, skillName(id));
const isMet = (id) => db.met.includes(id);
const skillRoom = (id) => settings()[infoOf(id).size === 'L' ? 'skillSlotsLarge' : 'skillSlots']; // 持てるスキルの数

// ---- 目標 ------------------------------------------------------------------

const REGIONS = ['カレキ地方', 'マルタ地方', 'タイボク地方', 'ジュヒョウ地方', 'タイジュ地方', '魔界'];

// 目標の名前の横のチェック。モグダンジョンを使わないなら、手順は変わらないので出さない
const metCheck = (id) => settings().mog && h('label', { class: 'check met-check', title: 'オンなら、モグダンジョンで捕まえる。オフなら、配合で作る手順になる' },
  h('input', { type: 'checkbox', checked: isMet(id), 'aria-label': `${monsterName(id)}を仲間にしたことがある`, onchange: (e) => setMet([id], e.target.checked) }), h('span', null, '仲間にした', h('span', { class: 'wide-only' }, 'ことがある')));

function viewMake() {
  if (!db.targets.length) return viewStart();
  if (db.choose) return viewChoose();
  const goal = (t) => h('li', { class: 'row' },
    badge(t.monster, 'huge'),
    h('div', { class: 'grow' },
      h('div', { class: 'goal-line' },
        button([monsterName(t.monster), t.count > 1 && ` ×${t.count}`], '作り方や場所を見る', () => openMonster(t.monster), 'name goal-name opens'), metCheck(t.monster)),
      h('div', { class: 'sub goal-how' }),
      t.skills.length > 0 && h('div', { class: 'tags' }, t.skills.map((id) => button(skillName(id), 'どのモンスターから、どう引き継ぐかを見る', () => (hasDetail() ? openDetail('skill', id) : editGoal()), 'skill')))));
  return [
    h('section', { class: 'card goal' },
      h('span', { class: 'label' }, '目標'),
      h('ul', { class: 'goals', 'data-count': String(db.targets.length) }, db.targets.map(goal)),
      h('div', { id: 'now-line', hidden: true }),
      h('div', { id: 'way' }),
      h('div', { class: 'goal-buttons' },
        db.targets.length > 1 && lookSeg(),
        againButton('btn small wide-only'),
        h('button', { type: 'button', id: 'to-detail', class: 'btn small', title: '配合図・捕まえる一覧・スキルの引き継ぎを見る', hidden: true, onclick: () => openDetail('map') }, '配合図', h('span', { class: 'wide-only' }, '・一覧')),
        h('button', { type: 'button', class: 'btn small', title: '目標・スキル・行ける場所を変更', onclick: () => editGoal() }, h('span', { class: 'wide-only' }, '目標と条件'), h('span', { class: 'narrow-only' }, '変更')),
        h('button', { type: 'button', id: 'to-start', class: 'btn small plain', title: '1段目からやり直す', disabled: !Engine.canRestart(db), onclick: askRestart }, '最初から'))),
    h('div', { id: 'result' }),
  ];
}

// ---- はじめの画面: 作りたいモンスターを選ぶ ----------------------------------------

const seek = { word: '', family: '*' }; // 探している言葉と系統
const SAMPLE = 'だいおうイカ'; // 見本に出すモンスター。素材が全部野生で捕まり、大きすぎないもの
const wildPlace = (id) => { const m = infoOf(id); return typeof m.scout === 'number' && (m.places || [])[0]; };
// 見本の配合図。押せない
function sampleTree(id, depth = 0) {
  const place = depth && wildPlace(id);
  const [recipe] = place || depth > 6 ? [] : recipesOf(id).filter((r) => r.type === 'pair');
  return [h('div', { class: `node ${place ? 'wild' : ''}` }, badge(id), h('span', null, h('b', null, monsterName(id)), h('span', { class: 'sub' }, place ? Engine.placeName(place) : depth ? '配合' : '目標'))),
    recipe && h('ul', null, recipe.parents.map((p) => h('li', null, sampleTree(p, depth + 1))))];
}
function pickGoal(id) {
  Object.assign(seek, { word: '', family: ALL });
  commit({ targets: [{ monster: id, count: 1, skills: [] }], ...askOwned() });
  window.scrollTo(0, 0);
}
function viewStart() {
  const sample = db.monsters.find((m) => m.name === SAMPLE);
  const list = h('div', { class: 'tiers' });
  const level = (m) => Engine.RANKS.indexOf(m.rank);
  let all = listed().sort(byName);
  const draw = () => {
    const found = all.filter((m) => matchOf(m, seek.word) >= 0);
    const of = (family) => (family === ALL ? found : found.filter((m) => (m.family || '') === family));
    tabs.paint(seek.family, (family) => (of(family).length ? String(of(family).length) : ''));
    const shown = of(seek.family);
    const tiers = [...[...Engine.RANKS].reverse(), ''].map((rank) => [rank, shown.filter((m) => (level(m) < 0 ? '' : m.rank) === rank)]).filter(([, items]) => items.length);
    list.replaceChildren(...(tiers.length ? tiers.map(([rank, items]) => h('section', { class: 'tier' }, h('h3', null, rank || '？', h('span', { class: 'count' }, `${items.length}種`)),
      h('ul', null, items.map((m) => h('li', null, h('button', { type: 'button', class: 'pick-cell', title: `${m.name}の手順を出す`, onclick: () => pickGoal(m.id) }, badge(m.id), h('span', null, m.name)))))))
      : [all.length ? h('p', { class: 'note' }, notFound(seek.word)) : noData()]));
    list.scrollTop = 0;
  };
  const tabs = familyTabs((family) => { seek.family = family; draw(); });
  const search = h('input', { type: 'search', class: 'input search', placeholder: 'モンスターを検索', 'aria-label': 'モンスターを検索', title: '名前の一部でも、ひらがなでも探せる', value: seek.word,
    oninput: (e) => { if (!seek.word.trim()) seek.family = ALL; seek.word = typedIn(e); draw(); },
    onkeydown: (e) => { if (e.key !== 'Enter' || e.isComposing || !seek.word.trim()) return; const hits = [...list.querySelectorAll('.pick-cell')]; const hit = hits.length === 1 ? hits[0] : hits.find((x) => x.lastChild.textContent === seek.word.trim()); if (hit) hit.click(); } });
  draw();
  return [h('div', { class: 'start' },
    h('section', { class: 'card start-about' },
      h('div', null, h('h2', null, '作りたいモンスターを選ぶ'), h('p', { class: 'sub' }, '集めるモンスターと場所、配合の順番が出る')),
      h('div', { class: 'start-places' }, h('h3', null, '行ける場所・条件'), placeToggles((now) => { db = { ...db, ...now }; all = listed().sort(byName); persist(); draw(); })),
      sample && h('div', { class: 'sample' }, h('h3', null, `例: ${SAMPLE}の作り方`), sampleTree(sample.id))),
    h('section', { class: 'card start-pick', 'aria-label': 'モンスターを選ぶ' }, db.monsters.length > 0 && h('div', { class: 'start-tools' }, search, lastStep && backButton(), tabs.box), list))];
}

// ---- 目標を決めたあと: 仲間にしたことがあるモンスターを選ぶ -----------------------------

// commit に足すもの。モグダンジョンを使わないなら、仲間にしたことがあっても手順は変わらないので聞かない
const askOwned = (mog = settings().mog) => {
  const { targets, batch, start, trees, picks = [], choose } = db;
  return { choose: mog ? { on: [], from: choose ? choose.from : { targets, batch, start, trees, picks } } : null };
};
// 聞くモンスターと、その親子。いまの手順で「作る」ことになっているもののうち、まだ聞いていないもの
//   { rows: [[目標から何回前か, [モンスター]]], open: いる(on)の先をたどらずに、目標から届くもの }
function ownedChoices(on = [], { again } = db.choose) {
  const parents = new Map();
  (again ? review.result : planState.result).steps.forEach((s) => parents.set(s.child, [...(parents.get(s.child) || []), ...s.parents.map((p) => p.monster)]));
  const goals = db.targets.map((t) => t.monster);
  const walk = (stop) => {
    const depth = new Map();
    let now = goals;
    for (let n = 1; now.length; n++) {
      const next = [];
      const go = (id) => (parents.get(id) || []).forEach((p) => {
        if (Engine.isPair(p)) { go(p); return; } // 4体配合の途中の子は、段に数えない
        if (depth.has(p) || goals.includes(p) || !parents.has(p)) return;
        depth.set(p, n);
        if (!stop.includes(p)) next.push(p);
      });
      now.forEach(go);
      now = next;
    }
    return depth;
  };
  const rows = new Map();
  [...walk([])].filter(([id]) => monsterOf(id) && (again || !db.asked.includes(id))).forEach(([id, n]) => rows.set(n, [...(rows.get(n) || []), id]));
  const level = (id) => Engine.RANKS.indexOf(monsterOf(id).rank);
  return {
    rows: [...rows].sort((a, b) => a[0] - b[0]).map(([n, ids]) => [n, ids.sort((a, b) => level(b) - level(a) || byName(monsterOf(a), monsterOf(b)))]),
    open: new Set(walk(on).keys()),
  };
}
// 計算が終わったとき: 聞くものがなければ、そのまま手順へ
function settleChoose() {
  if (!db.choose || db.choose.again || planState.stale) return;
  if (settings().mog && planState.result && ownedChoices().rows.length) { if (tab === 'make') render(); return; }
  db = { ...db, choose: null };
  persist();
  if (tab === 'make') render();
}
// いつでも開き直せるように: 何も仲間にしていないときの手順から、目標に出てくるモンスターを全部並べる。いまの手順と進み具合には触らない
let review = null; // { key 目標と条件, result }
const reviewKey = () => JSON.stringify([db.targets, db.closed, db.settings]);
function chooseAgain() {
  closeSheet();
  db = { ...db, choose: { on: [...db.met], again: true } };
  $toast.hidden = true;
  persist();
  tab = 'make';
  render();
  window.scrollTo(0, 0);
}
function leaveChoose(text) {
  db = { ...db, choose: null };
  persist();
  render();
  if (text) toast(text);
}
async function loadReview() {
  const key = reviewKey();
  review = { key, result: null };
  const { monsters, recipes, skills, targets, closed } = db;
  let result = null;
  try { result = await planAside({ monsters, recipes, skills, targets, closed, settings: db.settings, stock: [], met: [], prev: [], batch: null, steady: false }); } catch (e) { console.error(e); }
  if (!review || review.key !== key) return;
  review = result && { key, result };
  if (!db.choose || !db.choose.again) return;
  if (!result) { leaveChoose('計算できませんでした'); return; }
  if (!ownedChoices().rows.length) { leaveChoose('この目標には、選ぶモンスターがいない'); return; }
  if (tab === 'make') render();
}
const againButton = (cls = 'btn small') => settings().mog && button(['仲間を選ぶ'], '仲間にしたことがあるモンスターを、一覧からまとめて選ぶ', chooseAgain, cls);

function viewChoose() {
  const { again } = db.choose;
  if (again && (!review || review.key !== reviewKey())) loadReview();
  const names = db.targets.map((t) => monsterName(t.monster)).join('・');
  const { from } = db.choose;
  const held = (id) => db.stock.some((e) => e.monster === id); // いま持っているものは、外せない
  const list = h('div', { class: 'tiers' });
  const FEW = 24; // これより少なければ、札を大きくする
  const total = h('span', { class: 'grow sub', role: 'status' });
  const ready = again ? review && review.result : !planState.stale && planState.result;
  const draw = () => {
    if (!ready) { list.replaceChildren(h('p', { class: 'note', role: 'status' }, '計算中…')); return; }
    const { on } = db.choose;
    const { rows, open } = ownedChoices(on);
    list.classList.toggle('is-few', rows.reduce((n, [, ids]) => n + ids.length, 0) <= FEW);
    const flip = (id) => { db = { ...db, choose: { ...db.choose, on: on.includes(id) ? on.filter((x) => x !== id) : [...on, id] } }; persist(); keepFocus(list, draw); };
    const shown = rows.map(([n, ids]) => [n, ids.filter((id) => open.has(id))]).filter(([, ids]) => ids.length);
    list.replaceChildren(...shown.map(([n, ids]) => h('section', { class: 'tier' }, h('h3', null, n === 1 ? '直前の親' : `${n}つ前`, h('span', { class: 'count' }, `${ids.length}種`)),
      h('ul', null, ids.map((id) => { const yes = on.includes(id); return h('li', null, h('button', { type: 'button', class: 'pick-cell own-cell', 'aria-pressed': String(yes), 'aria-label': monsterName(id), title: again && held(id) ? '「作ったモンスター」にいる' : yes ? '押すと取り消す' : '仲間にしたことがあれば押す', disabled: again && held(id), onclick: () => flip(id) },
        badge(id), h('span', null, monsterName(id)), h('span', { class: 'state' }, yes && 'いる', h('i', { class: `box ${yes ? 'on' : ''}` })))); })))));
    const [all, left] = [rows, shown].map((x) => x.reduce((n, [, ids]) => n + ids.length, 0));
    const picked = shown.flatMap(([, ids]) => ids).filter((id) => on.includes(id)).length;
    total.textContent = picked ? `${picked}種を選択${all > left ? `・素材 ${all - left}種が不要になった` : ''}` : 'いなければ、選ばずに進む';
  };
  const done = () => {
    const { on } = db.choose;
    const { rows, open } = ownedChoices(on);
    if (again) {
      const seen = rows.flatMap(([, ids]) => ids).filter((id) => open.has(id));
      const met = [...new Set([...db.met.filter((id) => on.includes(id) || !seen.includes(id)), ...seen.filter((id) => on.includes(id))])];
      if (met.length === db.met.length && met.every((id) => db.met.includes(id))) { leaveChoose(); return; }
      db = { ...db, choose: null }; // 「元に戻す」で、この画面に戻らないように
      turned = { text: '仲間のチェックを変えた', size: planSize() };
      commit({ met, asked: [...new Set([...db.asked, ...seen])] }, turned.text, 'met');
      window.scrollTo(0, 0);
      return;
    }
    commit({ met: [...new Set([...db.met, ...on])], asked: [...new Set([...db.asked, ...on, ...rows.flatMap(([, ids]) => ids).filter((id) => open.has(id))])], choose: null }, '', 'met');
    window.scrollTo(0, 0);
  };
  draw();
  return [h('section', { class: 'card owned' },
    h('div', { class: 'owned-head' }, badge(db.targets.at(-1).monster, 'huge'), h('div', null, h('h2', null, '仲間にしたことがあるモンスターを選ぶ'),
      h('p', { class: 'sub' }, `${names}の素材。選ぶと、その下の配合がいらなくなる`))),
    list,
    h('div', { class: 'owned-foot' }, total,
      again ? button('戻る', '変えずに、手順に戻る', () => leaveChoose(), 'btn plain') : button(from.targets.length ? '戻る' : '目標を変える', from.targets.length ? '目標を変える前に戻る' : '作りたいモンスターを選び直す', () => commit({ ...from, choose: null }, '', 'undo'), 'btn plain'),
      h('button', { type: 'button', class: 'btn primary large', title: '選んだ内容で、集める・配合する手順を出す', disabled: !ready, onclick: done }, '手順を見る')))];
}

// 目標が2つ以上あるときの出し方。目標ごとに木を分けるか、全部をまとめるか
const isSplit = () => db.targets.length > 1 && db.look !== 'all';
const LOOKS = [['split', '目標ごと', '素材と配合を、目標ごとに分けて出す'], ['all', 'まとめて', '集める・配合・全体の手順を、全部の目標でまとめて出す']];
const setLook = (key) => { db = { ...db, look: key }; part = { at: '', pick: null }; persist(); render(); };
const lookSeg = () => h('div', { class: 'seg small look' }, LOOKS.map(([key, label, title]) => h('button', { type: 'button', title, 'aria-pressed': String((key === 'split') === isSplit()), onclick: () => setLook(key) }, label)));

const toggle = (label, on, title, onchange) => {
  const el = h('button', {
    type: 'button', class: 'toggle', title, 'aria-pressed': String(on), onclick: () => { on = !on; el.setAttribute('aria-pressed', String(on)); onchange(on); },
  }, label);
  return el;
};

// add は足すモンスター
function editGoal({ add: extra } = {}) {
  let targets = db.targets.map((t) => ({ ...t }));
  if (extra) targets.push({ monster: extra, count: 1, skills: [] });
  let places = { closed: db.closed, settings: db.settings };
  const goals = h('div', { class: 'goal-edit' });
  const add = (id) => {
    if (targets.some((t) => t.monster === id && !t.skills.length)) { toast(`${monsterName(id)} は追加済み`); return; }
    targets = [...targets, { monster: id, count: 1, skills: [] }];
    draw();
    [...goals.querySelectorAll('.add-skill')].at(-1)?.focus();
  };
  const draw = () => goals.replaceChildren(
    h('ul', { class: 'rows' }, targets.map((t) => h('li', null,
      h('div', { class: 'row' }, badge(t.monster), h('b', { class: 'grow' }, monsterName(t.monster)),
        stepper(t.count, '数', (count) => { t.count = count; keepFocus(goals, draw); }, 1),
        iconButton('×', '目標から外す', () => { targets = targets.filter((x) => x !== t); draw(); })),
      skillChips({ ids: t.skills, limit: skillRoom(t.monster), onChange: (skills) => { t.skills = skills; } })))),
    picker({ items: () => (places.settings.limited ? db.monsters : listed()), placeholder: '目標を足す', onPick: add }));
  draw();
  const save = () => {
    const isNew = targets.some((t) => !db.targets.some((x) => x.monster === t.monster));
    commit({ targets, ...places, ...(isNew && askOwned({ ...Engine.DEFAULT_SETTINGS, ...places.settings }.mog)) }, isNew ? '' : '保存した');
    return isNew;
  };
  const had = JSON.stringify([targets, places]);
  // 変えた目標や場所は、保存してから移る。新しい目標なら、保存するだけで選ぶ画面になる
  const again = () => {
    const isNew = JSON.stringify([targets, places]) !== had && save();
    if (isNew || !settings().mog || !db.targets.length) closeSheet(); else chooseAgain();
  };
  openSheet(sheetForm({
    title: '目標と条件',
    body: h('div', { class: 'column' },
      h('div', { class: 'field' }, h('span', { class: 'label' }, '目標'), goals),
      h('div', { class: 'field' }, h('span', { class: 'label' }, '行ける場所・条件'),
        placeToggles((now) => { places = now; })),
      settings().mog && db.targets.length > 0 && !extra && h('div', { class: 'field' }, h('span', { class: 'label' }, '仲間にしたモンスター'),
        h('div', null, button('一覧から選び直す', '仲間にしたことがあるモンスターを選ぶ画面に戻る', again, 'btn small')))),
    onSave: () => { save(); return ''; },
  }));
  const plus = extra && [...goals.querySelectorAll('.add-skill')].at(-1);
  if (plus) plus.focus();
}

// 最初からやり直す。何が消えるかを見せてから戻す
function askRestart() {
  const { own = [], got = [] } = db.start || {};
  const mine = (id) => own.reduce((n, e) => n + (e.monster === id ? e.count : 0), 0);
  const have = new Map();
  db.stock.forEach((e) => have.set(e.monster, (have.get(e.monster) || 0) + e.count));
  const gone = [...have].filter(([id, n]) => n > mine(id)).map(([id, n]) => `${nameText(id)}${n - mine(id) > 1 ? ` ×${n - mine(id)}` : ''}`);
  const names = got.filter((id) => !mine(id)).map(monsterName);
  let forget = true;
  openSheet(sheetForm({
    title: '最初からやり直す',
    body: h('div', { class: 'column' },
      h('p', null, '1段目に戻す。'),
      gone.length > 0 && h('div', { class: 'field' }, h('span', { class: 'label' }, '作ったモンスターから消えるもの'), gone.join('・')),
      names.length > 0 && h('div', { class: 'field' },
        h('label', { class: 'check', title: '付けると、また作る手順に戻る。外すと、モグダンジョンで捕まえる手順になる' },
          h('input', { type: 'checkbox', checked: true, onchange: (e) => { forget = e.target.checked; } }), 'この手順で付いた「仲間にした」も外す'),
        h('div', { class: 'sub gap' }, names.join('・')))),
    submit: ['やり直す', '1段目に戻す（元に戻せる）'],
    onSave: () => {
      opened.clear();
      [allSteps, roadTop, part] = [false, 0, { at: '', pick: null }];
      commit(Engine.restart(db, forget), '1段目に戻した', 'rebase');
      return '';
    },
  }));
}

// ---- モンスター1体の画面 --------------------------------------------------------

let trail = [];             // ここまでにたどってきたモンスター（スキルは { skill }）。いちばん後ろが、いま出しているもの
const unfolded = new Set(); // 「ほか n か所」を開いた項目

// add は、いま配合した個体のスキル。手持ちのその個体に、付いたスキルを足すところから始める
function openMonster(id, { add } = {}) {
  if (Engine.isAny(id) || !(Engine.isPair(id) || monsterOf(id))) return;
  trail = [id];
  openSheet(h('div', { class: 'one' }), drawOne);
  turnOne();
  const at = add ? stockOf(id).findIndex((e) => String([...(e.skills || [])].sort()) === String([...add].sort())) : -1;
  const plus = at >= 0 && $sheet.querySelectorAll('.unit')[at].querySelector('.add-skill');
  if (plus) plus.click();
}
function openSkill(skill) {
  trail = [{ skill }];
  openSheet(h('div', { class: 'one' }), drawOne);
  turnOne();
}
// 編集から戻る。消したモンスターやスキルは飛ばす
function reopenOne(from) {
  trail = from.filter((x) => (x.skill ? db.skills.some((s) => s.id === x.skill) : Engine.isPair(x) || monsterOf(x)));
  if (!trail.length) { $sheet.close(); return; }
  openSheet(h('div', { class: 'one' }), drawOne);
  turnOne();
}
function turnOne() {
  unfolded.clear();
  drawOne();
  $sheet.querySelector('.facts').scrollTop = 0;
  $sheet.querySelector('.close').focus({ preventScroll: true });
}
const stockOf = (id) => db.stock.filter((e) => e.monster === id);

// 左に項目名、右に答え
const fact = (key, label, ...kids) => h('div', { class: 'fact', 'data-key': key }, h('dt', null, label), h('dd', null, kids));
const unknownFact = (id) => h('span', { class: 'none' }, '情報なし', DEV && button('入力', 'データを編集する', () => detour(() => editMonster(id)), 'link'));
// 長い一覧は、はじめの3つだけ出す
function shortList(key, list, draw, unit, max = 3) {
  const rest = unfolded.has(key) ? 0 : Math.max(0, list.length - max);
  return h('ul', { class: `list-${key}` }, list.slice(0, list.length - rest).map(draw),
    rest > 0 && h('li', null, button(`ほか ${rest} ${unit}`, '全部出す', () => { unfolded.add(key); drawOne(); }, 'link')));
}
// 押すと、そのモンスターの画面に移る。系統の枠と、いま出しているモンスターは押せない
function whoLink(id) {
  const inner = [badge(id, 'mini'), h('span', null, nameText(id))];
  if (Engine.isAny(id) || id === trail.at(-1)) return h('span', { class: 'who' }, inner);
  return h('button', { type: 'button', class: 'who', title: `${nameText(id)} を見る`, onclick: () => { trail.push(id); turnOne(); } }, inner);
}
// 押すと、そのスキルの画面に移る
const skillLink = (id, title = 'このスキルを見る') => button(skillName(id), title, () => { trail.push({ skill: id }); turnOne(); }, 'skill');
// 折れるときは、記号と次の名前を一緒に送る
const between = (list, sign, draw) => list.map((x, i) => (i ? h('span', { class: 'joined' }, h('span', { class: 'op' }, sign), draw(x)) : draw(x)));

function drawOne() {
  const box = $sheet.querySelector('.one');
  if (!box) return;
  const id = trail.at(-1);
  if (id.skill && !db.skills.some((s) => s.id === id.skill)) { closeSheet(); return; }
  const pair = !id.skill && Engine.isPair(id); // 4体配合の途中の子
  const m = id.skill ? skillOf(id.skill) : pair ? { name: nameText(id) } : monsterOf(id);
  if (!m) { closeSheet(); return; }
  const back = trail.at(-2);
  const goal = db.targets.some((t) => t.monster === id);
  const mine = id.skill ? [] : stockOf(id);
  const close = iconButton('×', '閉じる', closeSheet);
  close.classList.add('close');
  const old = box.querySelector('.facts');
  const top = old ? old.scrollTop : 0;
  keepFocus(box, () => box.replaceChildren(
    h('div', { class: 'one-head' },
      h('div', { class: 'mark' }, back && iconButton('←', `${back.skill ? skillName(back.skill) : nameText(back)} に戻る`, () => { trail.pop(); turnOne(); }), id.skill ? h('span', { class: 'badge huge is-skill' }, h('b', null, '技')) : badge(id, 'huge')),
      h('div', { class: 'grow' }, h('h2', null, m.name), h('div', { class: 'sub' }, id.skill ? (m.max ? `スキル・最大 ${m.max}ポイント` : 'スキル') : pair ? '4体配合の途中で生まれる。種族は自由' : kindText(id) || '系統・ランク不明')), close),
    id.skill ? h('dl', { class: 'facts' }, skillFacts(m)) : h('dl', { class: 'facts' },
      planFact(id),
      mine.length > 0 && fact('mine', '作った個体', mine.map((e) => h('div', { class: 'unit' }, h('span', null, `${e.count}体`),
        skillChips({ wish: true, ids: e.skills || [], limit: skillRoom(id), onChange: (skills) => commit(giveSkills(e, skills), `${m.name}${e.count > 1 ? ' 1体' : ''}のスキルを直した`) })))),
      settings().mog && !pair && fact('mog', 'モグダンジョン',
        h('label', { class: 'check', title: '付けると、作らずにモグダンジョンで捕まえる手順になる' },
          h('input', { type: 'checkbox', checked: isMet(id), onchange: (e) => setMet([id], e.target.checked) }), '仲間にしたことがある'),
        h('div', { class: 'sub' }, isMet(id) ? '何度でも捕まえられる' : '1体仲間にすると、捕まえられるようになる')),
      !pair && wildFact(m),
      recipeFact(id, m),
      !pair && skillFact(m)),
    id.skill ? h('div', { class: 'foot', hidden: !DEV }, DEV && button('データを編集', '名前・材料・最大ポイントを編集する', () => detour(() => editSkill(id.skill)), 'btn plain')) : pair ? '' : h('div', { class: 'foot' },
      DEV ? button('データを編集', '系統・場所・作り方などを編集する', () => detour(() => editMonster(id)), 'btn plain') : h('span'),
      goal ? button('目標を変更', '付けるスキルや数を変える', () => detour(() => editGoal(), false))
        : button('目標に足す', '付けるスキルを選んで、いまの目標と並行して作る', () => detour(() => editGoal({ add: id }), false)))));
  const facts = box.querySelector('.facts');
  facts.scrollTop = top;
  // スキルの候補は下に開くので、先にその行を上へ送る
  facts.addEventListener('click', (e) => { if (e.target.matches('.add-skill')) e.target.closest('.unit').scrollIntoView({ block: 'start' }); }, true);
}
// 計算が終わったら、手順で変わる項目だけを新しくする（スキルを書いている途中の欄を消さない）
function renewOne() {
  const box = $sheet.open && $sheet.querySelector('.one');
  if (!box || planState.stale) return;
  const id = trail.at(-1);
  if (id.skill) return;
  keepFocus(box, () => [planFact(id), recipeFact(id, monsterOf(id) || {})].forEach((el) => box.querySelector(`[data-key="${el.dataset.key}"]`).replaceWith(el)));
}

// いまの手順での役目。段ごとに、素材になる（use）か、作る（make）か
//   [{ no 何段目, kind, kids 何の素材か, done もう作ったか, why 作る理由, ways その個体が引き継ぐスキルの道のり }]
function rolesOf(id) {
  const list = allFuses();
  const now = ((db.start && db.start.round) || 0) + 1;
  const roles = [];
  const role = (no, kind) => {
    const old = roles.find((x) => x.no === no && x.kind === kind);
    if (old) return old;
    roles.push({ no, kind, kids: [], done: false, why: '', ways: [] });
    return roles.at(-1);
  };
  // 同じ道のりは1度だけ。もとから持っているだけのスキルは「スキル」の項目で足りる
  const told = new Set();
  const fresh = (ways) => ways.filter(({ skill, lines }) => {
    const key = JSON.stringify([skill, lines.map((line) => line.map((x) => [x.monster, x.skill, x.how, x.no]))]);
    return !lines.every((line) => line.length === 1 && line[0].fixed) && !told.has(key) && told.add(key);
  });
  list.forEach(({ no, step }, i) => {
    if (no < now) return;
    for (const p of step.parents.filter((x) => x.monster === id)) {
      const r = role(no, 'use');
      if (!r.kids.includes(step.child)) r.kids.push(step.child);
      r.ways.push(...fresh(wayTo(list, p, i)));
    }
    if (step.child !== id) return;
    const r = role(no, 'make');
    r.done = Boolean(db.batch) && db.batch.fuses.some((f) => f.step === step && f.done >= f.count);
    r.why = r.why || whyMake(preparesFor(list, i));
    r.ways.push(...fresh(wayTo(list, bornOf(step), i + 1)));
  });
  return roles;
}
const ONE_HOLD = { lucky: '付いた個体を捕まえる', stock: '作った個体が持っている', added: '配合したときに付いた', own: 'もとから持っている' };
function planFact(id) {
  const roles = rolesOf(id);
  const target = db.targets.find((t) => t.monster === id);
  // 道のりの最後は、いま見ているモンスターなので書かない
  const way = ({ skill, lines }) => lines.map((line, i) => h('div', { class: 'way-line' },
    i ? h('span', { class: 'sub' }, 'もう1つの材料') : skillTag(skill), h('div', null, line.length === 1 ? h('span', { class: 'sub' }, line[0].fixed ? ONE_HOLD.own : ONE_HOLD[line[0].how])
      : line.slice(0, -1).map((x, n) => [' ', h('span', { class: 'link-of', title: `${skillName(x.skill)} を持つ` }, n > 0 && h('span', { class: 'op' }, '→'), whoLink(x.monster),
        !n && x.skill !== skill && h('span', { class: 'was' }, skillName(x.skill)), (holds(x) || n === line.length - 2) && h('span', { class: 'sub' }, holds(x) || 'から'))]))));
  const line = (r) => h('li', null, h('span', { class: 'when' }, `${r.no}段目`), h('div', null,
    h('div', { class: 'job' }, r.kind === 'use' ? [r.kids.slice(0, -1).map(whoLink), h('span', { class: 'joined' }, whoLink(r.kids.at(-1)), h('span', { class: 'sub' }, 'の素材'))] : r.done ? '作った' : '作る'),
    r.why && h('div', { class: 'sub' }, r.why), !(target && r.kind === 'make') && r.ways.map(way))); // 目標そのものの道のりは長いので、「全部の道のりを見る」に任せる
  const el = fact('plan', 'いまの手順', roles.length ? h('ul', { class: 'roles' }, roles.map(line))
    : h('span', { class: 'none' }, (target && goalHow(target)) || '使わない'),
  roles.some((r) => r.ways.length) && hasDetail() && db.targets.some((t) => t.skills.length)
    && button('引き継ぎの流れを見る', '目標まで、どこを通すかを見る', () => { closeSheet(); openDetail('skill'); }, 'link'));
  el.hidden = !planState.result || !db.targets.length;
  return el;
}

function wildFact(m) {
  const places = m.places || [];
  if (m.scout === null) return fact('wild', '野生', h('span', { class: 'none' }, '出ない'));
  if (!places.length) return fact('wild', '野生', typeof m.scout === 'number' ? h('span', { class: 'none' }, '出る（場所の情報なし）', DEV && button('入力', 'データを編集する', () => detour(() => editMonster(m.id)), 'link')) : unknownFact(m.id));
  const areas = new Map(); // 地方ごとに1行
  for (const p of places) {
    const [, area, name] = p.match(/^(\S+)\s+(.+)$/) || [null, '', p];
    areas.set(area, [...(areas.get(area) || []), { name, shut: Engine.isClosed(p, db.closed) }]);
  }
  const shutNote = () => h('span', { class: 'sub', title: '「目標と条件」の「行ける場所」で変えられる' }, 'まだ行けない');
  return fact('wild', '野生', h('ul', { class: 'list-places' }, [...areas].map(([area, list]) => h('li', { class: list.every((x) => x.shut) ? 'is-shut' : '' },
    area && h('span', { class: 'area' }, area), h('div', { class: 'spots' }, list.map((x) => h('span', { class: x.shut ? 'is-shut' : '' }, x.name, x.shut && !list.every((y) => y.shut) && shutNote())), list.every((x) => x.shut) && shutNote())))));
}

function skillFact(m) {
  const { skills = [], maybe = [] } = m;
  // ランダムに付くスキルを、ほかに持つことがあるもの
  const others = (s) => listed().filter((x) => x.id !== m.id && [...(x.skills || []), ...(x.maybe || [])].includes(s)).map((x) => x.name);
  const lucky = (s) => { const list = others(s); return `野生やモグダンジョンの個体に、ランダムで付く。付いた個体を選んで捕まえる${list.length ? `\nほかに付くモンスター: ${list.slice(0, 6).join('・')}${list.length > 6 ? ' など' : ''}` : ''}`; };
  const row = (list, title, note) => list.length > 0 && h('div', { class: 'tags' }, list.map((s) => skillLink(s, title(s))), h('span', { class: 'sub' }, note));
  return fact('skill', 'スキル', !skills.length && !maybe.length ? unknownFact(m.id)
    : [row(skills, () => `どの${m.name}も、もとから持っている`, 'もとから付いている'), row(maybe, lucky, 'ランダムで付く')]);
}

// スキルの画面の中身: 材料・持っているモンスター・何の材料になるか
function skillFacts({ id, from }) {
  const who = (key) => listed().filter((m) => (m[key] || []).includes(id)).map((m) => ({ monster: m.id })).sort(byKind);
  const [own, lucky] = [who('skills'), who('maybe')];
  const next = db.skills.filter((s) => s.from.includes(id));
  const list = (key, items) => shortList(key, items, (x) => h('li', null, whoLink(x.monster)), '種', 15);
  return [
    from.length > 0 && fact('from', '材料', h('div', { class: 'tags' }, between(from, '＋', (s) => skillLink(s))), h('div', { class: 'sub' }, '親が材料を持ち、最大まで振って配合すると付く')),
    own.length > 0 && fact('own', 'もとから持つ', list('own', own)),
    lucky.length > 0 && fact('lucky', 'ランダムで付く', list('lucky', lucky)),
    !from.length && !own.length && !lucky.length && fact('own', '持ち主', h('span', { class: 'none' }, '情報なし')),
    next.length > 0 && fact('next', '材料になる', h('div', { class: 'tags' }, next.map((s) => skillLink(s.id)))),
  ];
}

// その配合が、登録してあるどの作り方か
function isBy(r, { parents }) {
  const same = (a, b) => String([...a].sort()) === String([...b].sort());
  if (r.type === 'quad') return parents.every((p) => Engine.isPair(p.monster)) && same(parents.flatMap((p) => Engine.pairParents(p.monster)), r.parents);
  const used = parents.map((p) => p.slot || p.monster);
  if (r.type === 'half') return same(used, [r.parents[0], Engine.anyRank(r.families[0])]);
  if (r.type !== 'family') return same(used, r.parents);
  const [a, b] = r.families;
  return [[a, b], [b, a]].some(([x, y]) => same(used, [Engine.anyId(x, r.rank, true), Engine.anyRank(y)]));
}
function recipeFact(id, m) {
  const now = ((db.start && db.start.round) || 0) + 1;
  const made = allFuses().filter((x) => x.no >= now && x.step.child === id).map((x) => x.step);
  const recipes = Engine.isPair(id) ? [{ type: 'pair', parents: Engine.pairParents(id) }] : recipesOf(id);
  const list = recipes.map((r) => ({ r, step: made.find((s) => isBy(r, s)) })).sort((a, b) => Boolean(b.step) - Boolean(a.step)); // いま使う作り方を上に
  const row = ({ r, step }) => {
    const slots = r.type === 'family' || r.type === 'half' ? r.families.map(Engine.anyRank) : [];
    return h('li', null, h('div', { class: 'recipe-line' }, between([...r.parents, ...slots], '×', whoLink),
      r.type === 'family' && h('span', { class: 'sub' }, `どちらかが${r.rank}`),
      step && !slots.length && list.length > 1 && h('span', { class: 'sub' }, 'いまの手順で使う')),
    step && slots.length > 0 && h('div', { class: 'recipe-now' }, h('span', { class: 'sub' }, 'いまの手順:'), between(step.parents.map((p) => p.monster), '×', whoLink)));
  };
  // 片方の親と同じ種族で生まれさせる配合は、登録した作り方には出てこない
  const same = made.filter((s) => !recipes.some((r) => isBy(r, s)) && s.parents.some((p) => p.monster === id));
  return fact('recipe', '作り方', list.length ? shortList('recipes', list, row, '通り') : typeof m.scout === 'number' || m.note ? h('span', { class: 'none' }, '配合では作れない') : unknownFact(id),
    same.map((s) => h('div', { class: 'recipe-now' }, h('span', { class: 'sub' }, 'いまの手順:'), between(s.parents.map((p) => p.monster), '×', whoLink), h('span', { class: 'sub' }, '親と同じ種族で生まれる'))), m.note && h('div', { class: 'sub' }, specialWay(id) || (m.note.startsWith('ほかに') ? m.note : `条件: ${m.note}`)));
}

// 仲間のチェックを変えた直後の通知の文と、そのときの手順の大きさ。計算が終わったら、どう変わったかを通知に添える
let turned = null;
const planSize = () => { const { result: r, rounds } = planState; return r && !r.problems.length ? [`${r.collectCount}体`, `${rounds.length}段`] : null; };
// redraw が false のとき（仲間の一覧）は、結果をその画面に出すので、まとめて変えたときだけ通知する
function setMet(ids, on, redraw = true) {
  const patch = { ...Engine.markMet(db, ids, on), asked: [...new Set([...db.asked, ...ids])] };
  const what = ids.length > 1 ? `${ids.length}種` : monsterName(ids[0]);
  const text = redraw || patch.stock || ids.length > 1 ? `${what} のチェックを${on ? '付けた' : '外した'}${patch.stock ? '（作ったモンスターからも外した）' : ''}` : '';
  turned = { text, size: planSize() };
  commit(patch, text, 'met', redraw);
}
function tellTurned() {
  if (!turned || planState.stale) return;
  const [now, label] = [planSize(), $toast.firstChild];
  const diff = now && turned.size ? now.flatMap((x, i) => (x === turned.size[i] ? [] : [`${turned.size[i]} → ${x}`])) : [];
  if (diff.length && !$toast.hidden && label.textContent === turned.text) label.append(h('span', { class: 'sub' }, `手順: ${diff.join('・')}`));
  turned = null;
}

// ---- 場所と、手に入れ方 --------------------------------------------------------

// 場所の書き足し（「夜」「15階」など）
const placeDetail = (id, place) => {
  const text = ((monsterOf(id) || {}).places || []).find((p) => Engine.placeName(p) === place) || '';
  return (text.match(/（(.*)）$/) || [])[1];
};
const placeText = (id, place) => { const more = placeDetail(id, place); return more ? `${place}（${more}）` : place; };
const slotNote = (slot) => { const { family, rank, exact } = Engine.parseAny(slot); return rank === 'X' && !exact ? family : `${family}の${rank}${exact ? '' : '以下'}`; };
const regionAt = (place) => { const i = REGIONS.indexOf(Engine.regionOf(place)); return i < 0 ? REGIONS.length : i; };
const byKind = (a, b) => Engine.RANKS.indexOf(infoOf(a.monster).rank) - Engine.RANKS.indexOf(infoOf(b.monster).rank)
  || FAMILIES.indexOf(infoOf(a.monster).family) - FAMILIES.indexOf(infoOf(b.monster).family);

// どこで手に入れるか。色と名前
const SOURCES = { mog: 'モグダンジョン', free: 'どこでもよい', unknown: '入手方法の情報なし', wild: '野生で捕まえる', stock: 'もういる', fuse: '配合' };
const { sourceOf } = Engine;
// 場所は登録してあるのに、どこも「まだ行けない」になっているとき、その地方や場所の名前。そうでなければ空
function shutBy(id) {
  const { places = [], scout } = monsterOf(id) || {};
  const shut = typeof scout === 'number' && places.length > 0 && places.every((p) => Engine.isClosed(p, db.closed));
  return shut ? db.closed.filter((c) => places.some((p) => Engine.isClosed(p, [c]))) : [];
}
// 捕まえるのも配合もできないものは、手に入れ方が条件の欄に書いてあることがある（コラボなど）
const specialWay = (id) => (!recipesOf(id).length && typeof (monsterOf(id) || {}).scout !== 'number' && (monsterOf(id) || {}).note) || '';
const unknownText = (id) => { const names = shutBy(id); return names.length ? `行ける場所がない（${names.join('・')}）` : specialWay(id) || SOURCES.unknown; };

// ---- いまの段の中身と、押したときの動き --------------------------------------------

// 画面に出す、いまの段。なければ null。中身は db.batch（捕まえても配合しても、行は消えず、並びも変わらない）
//   no 何段目か・last 最後の段か・need / got 集める数と捕まえた数・total / done 配合の回数と済んだ数
//   places [{ place, source, name, rows: [{ at, monster, lucky, own, source, need, got, full, locked }] }]
//          name は「まだ行けない」に入れる場所の名前（野生だけ）。at は caughtRow に渡す番号
//   fuses  [{ key, step, count, done, left, full, have: [親1, 親2], points: [親1の分, 親2の分], level ポイントがたまるレベル }]
function nowStage() {
  const { batch } = db;
  if (!planState.rounds.length || !batch || batch.fuses.some((f) => !f.step)) return null;
  const sum = (list, name) => list.reduce((n, x) => n + x[name], 0);
  const have = Engine.haveParents(batch, db.stock);
  const groups = new Map();
  batch.gather.forEach((x, at) => {
    const place = x.source === 'wild' ? placeText(x.monster, x.place) : x.source === 'unknown' ? unknownText(x.monster) : SOURCES[x.source];
    if (!groups.has(place)) groups.set(place, { place, source: x.source, name: x.source === 'wild' ? x.place : null, rows: [] });
    // もう配合に使った分は、取り消せない。own は、もとから持っていて、この段で引き継ぐスキル
    const parents = batch.fuses.flatMap((f) => f.step.parents).filter((p) => p.monster === x.monster && String([...p.unit].sort()) === String([...x.unit].sort()));
    const own = [...new Set(parents.flatMap((p) => p.skills))].filter((s) => !x.lucky.includes(s));
    groups.get(place).rows.push({ ...x, own, at, full: x.got >= x.need, locked: x.got >= x.need && !Engine.canUncatch(db, at) });
  });
  const order = (g) => (g.source === 'wild' ? regionAt(g.place) : 90 + ['mog', 'free', 'unknown'].indexOf(g.source));
  const places = [...groups.values()].sort((a, b) => order(a) - order(b) || a.place.localeCompare(b.place, 'ja'));
  places.forEach((g) => g.rows.sort(byKind));
  return {
    no: ((db.start && db.start.round) || 0) + 1, last: planState.rounds.length === 1,
    need: sum(batch.gather, 'need'), got: sum(batch.gather, 'got'), total: sum(batch.fuses, 'count') + batch.old, done: sum(batch.fuses, 'done') + batch.old,
    places,
    fuses: batch.fuses.map((f, i) => {
      const points = Engine.pointsOf(f.step, db.skills);
      return { ...f, left: f.count - f.done, full: f.done >= f.count, have: have[i], points, level: Engine.levelFor(f.step, points, db.skills) };
    }),
  };
}

// ---- スキルの道のり ------------------------------------------------------------

const allFuses = () => Engine.timeline(db, planState.rounds);
// 個体（配合の親の形）が引き継ぐスキルと、その道のり [{ skill, lines }]。before は、何番目の配合より前か
const wayTo = (list, unit, before) => unit.skills.map((skill) => ({ skill, lines: Engine.trace(list, db, unit, skill, before) }));
const bornOf = (step) => ({ monster: step.child, how: 'fuse', skills: step.skills, unit: step.skills });
// この手順を始める前から、仲間にしたことがあったか
const metBefore = (id) => isMet(id) && !((db.start && db.start.got) || []).includes(id);
// at 番目の配合が、スキル持ちをあとで捕まえるための準備なら、そのスキル（1体仲間にすると、モグダンジョンに出るようになる）
function preparesFor(list, at) {
  const { no, step } = list[at];
  if (step.skills.length || metBefore(step.child) || list.slice(0, at).some((x) => x.step.child === step.child)) return [];
  return [...new Set(list.filter((x) => x.no > no).flatMap((x) => x.step.parents).filter((p) => p.monster === step.child && p.how === 'scout' && p.mog).flatMap((p) => p.lucky || []))];
}
const whyMake = (ready) => (ready.length ? `${skillNames(ready)} を持つ個体を、モグダンジョンで捕まえるため` : '');
const holds = (x) => ({ own: 'もとから', lucky: 'ランダム', added: '配合で付いた', stock: x.fixed ? 'もとから' : '作った個体' }[x.how] || '');
const chainText = (line) => line.map((x) => `${nameText(x.monster)}${holds(x) ? `（${holds(x)}）` : ''}`).join(' → ');

// 集める一覧の丸を押した。足りなければ1体捕まえたことにし、そろっていれば取り消す
function caughtRow({ at, monster, full, locked }) {
  if (locked) return;
  if (full) commit(Engine.uncatch(db, at), '', 'steady');
  else commit(Engine.catchOne(db, at), `${nameText(monster)} を捕まえた`, 'steady', true, null, 4000);
}
// 「捕まえる一覧」から。いまの段に要るものなら、集める一覧のほうにも付く
function caught(x) {
  if (x.got < x.need) commit(Engine.catchAny(db, x), `${nameText(x.monster)} を捕まえた`, 'steady', true, null, 4000);
  else if (Engine.canUncatchAny(db, x)) commit(Engine.uncatchAny(db, x), '', 'steady');
}
// まとめて捕まえた
function caughtAll(list, what) {
  const open = list.filter((x) => !x.later && x.got < x.need);
  const n = open.reduce((sum, x) => sum + x.need - x.got, 0);
  if (n) commit(open.reduce((d, x) => Engine.catchAny(d, x, x.need - x.got), db), `${what}の ${n}体を捕まえた`, 'steady');
}
// 先の段で使う分のうち、いまモグダンジョンで捕まえられるもの（まだ捕まえていない数）
let aheadLeft = 0;
function countAhead(now) {
  if (planState.stale || !planState.result) return aheadLeft; // 計算し直すまでは、前の数のまま
  const left = (list) => list.filter((x) => x.source === 'mog' && !x.later).reduce((n, x) => n + x.need - x.got, 0);
  aheadLeft = left(Engine.catchList(db, planState.result)) - left(now.places.flatMap((g) => g.rows).map((x) => ({ ...x, later: !isMet(x.monster) })));
  return aheadLeft;
}
// 1回配合した。patch は、変わったあとの手持ちなど
const fusedOne = (step, patch = Engine.fuse(db, [{ step, count: 1 }])) => commit(patch, `${nameText(step.child)} ができた`, 'steady', true, ['スキルを足す', '手順にないスキルが付いたら、足しておく', () => openMonster(step.child, { add: step.skills })]);
// この段を完了。まだ付けていないものも、捕まえて配合したことにする
function finishStage(now) {
  commit(now.finish ? now.finish() : Engine.fuse(db, now.fuses.filter((f) => f.left).map((f) => ({ step: f.step, count: f.left }))), planState.rounds.length > 1 ? `${now.no}段目が終わった`
    : `${[...new Set(now.fuses.filter((f) => isGoal(f.step)).map((f) => nameText(f.step.child)))].join('・')} ができた`, 'steady');
}

// 全体の手順の四角いチェックを出すか（もういれば、作らずに済むもの。目標・途中の子・スキルを引き継ぐものには出さない）
// その配合で、目標ができあがるか（同じ種族でも、頼んだスキルがまだ付いていないものは途中の1体）
const isGoal = (s) => db.targets.some((t) => t.monster === s.child && t.skills.every((x) => s.skills.includes(x)));
const canOwn = (s) => !db.targets.some((t) => t.monster === s.child) && !Engine.isPair(s.child)
  && s.skills.every((x) => ((monsterOf(s.child) || {}).skills || []).includes(x)) && !(settings().mog && isMet(s.child));
// それを押した。もういるので、作らない。x は、目標ごとの木で押した札
let ownedAt = 0;
function markOwned(s, x) {
  if (Date.now() - ownedAt < 400) { renderResult(); return; } // 二度押しの2回目は、上がってきた別の札に当たる
  ownedAt = Date.now();
  const { name, skills } = monsterOf(s.child);
  if (settings().mog) { commit({ met: [...db.met, s.child] }, `${name} は作らない`, 'met'); return; }
  if (x) firstGoal = x.lane;
  commit({ stock: Engine.addStock(db.stock, s.child, skills || []), ...(x && { picks: [...(db.picks || []), x.id] }) }, `${name} を「作ったモンスター」に足した`);
}

// 1つずつ出すとき（スマホ）に、どれを出すか: gather 集める・fuse 配合・road 手順。
// 自分で選んだら、集め終わるか段が変わるまでそのまま。手順を見ている間は動かさない
let part = { at: '', pick: null };
const pickPart = (pick) => { part.pick = pick; };
function shownPart(now) {
  const at = `${now.no}:${now.got >= now.need}`;
  if (part.at !== at) part = { at, pick: part.pick === 'road' ? 'road' : null };
  if (isSplit()) return part.pick === 'road' ? 'road' : 'split';
  return (part.pick !== 'split' && part.pick) || (now.got < now.need ? 'gather' : 'fuse');
}

// ---- 画面: 段の進み具合・集める・配合・全体の手順 ----------------------------------

// 配合で作らない目標の、手に入れ方。配合で作るものなら null
function goalHow({ monster, skills }) {
  const trees = planState.result ? planState.result.trees.filter((x) => !x.spare && x.monster === monster && String([...x.wanted].sort()) === String([...new Set(skills)].sort())) : [];
  const [tree] = trees;
  if (!tree || trees.some((x) => x.source === 'fuse')) return null;
  if (tree.source === 'stock') return 'もういる';
  if (tree.source === 'scout') return tree.mog ? 'モグダンジョンで捕まえる' : tree.place ? `野生で捕まえる: ${placeText(monster, tree.place)}` : '野生で捕まえる';
  return shutBy(monster).length || specialWay(monster) ? unknownText(monster) : ['作り方の情報なし ', DEV && button('入力', '入手のしかたか、作り方を入力する', () => editMonster(monster), 'link')];
}
// 目標や条件を変えて、計算し直しているところか（手順のとおりに進めただけなら、すぐ終わるので出さない）
const isWaiting = () => planState.busy && planState.stale && planState.how !== 'steady';

// 目標の帯の中の、段の進み具合
function drawWay() {
  const box = document.getElementById('way');
  if (!box) return;
  const { rounds } = planState;
  // 配合で作らない目標は、下の手順に出てこないので、名前の下に手に入れ方を書く
  document.querySelectorAll('.goal-how').forEach((el, i) => el.replaceChildren(...[goalHow(db.targets[i])].flat().filter(Boolean)));
  if (!db.targets.length || !rounds.length) { box.replaceChildren(); return; }
  const past = (db.start && db.start.round) || 0;
  const all = past + rounds.length;
  box.replaceChildren(h('div', { class: 'way' },
    h('span', { class: 'left' }, 'あと', h('b', null, String(rounds.length)), '段'),
    h('span', { class: 'dots', title: `${all}段のうち ${past}段が終わった` }, all <= 24 && Array.from({ length: all }, (_, i) => h('i', { class: i < past ? 'past' : i === past ? 'now' : '' }))),
    isWaiting() && h('span', { class: 'sub', role: 'status' }, '計算中…')));
}

const heading = (now, label, ...rest) => h('h3', null, h('span', { class: 'stage-no' }, `${now.no}段目`), label, rest, lastStep && backButton());
// 直前の1手を戻す。通知の「元に戻す」が消えたあとも、次の操作をするまで使える
const backButton = () => button('元に戻す', `直前の「${lastStep.text}」を取り消す`, () => { $toast.hidden = true; lastStep.undo(); }, 'back link');
const count = (n, all) => h('span', { class: 'count' }, `${n} / ${all}`);

// ランクごとに分ける [[ランク, 行の一覧]]。低い順（モグダンジョンは、ランクで絞って入れる）
const byRank = (rows) => { const groups = new Map(); [...rows].sort(byKind).forEach((x) => { const k = infoOf(x.monster).rank || '？'; groups.set(k, [...(groups.get(k) || []), x]); }); return [...groups]; };

// 集める。捕まえても行は消さず、その場で済みにする
function gatherBox(now) {
  const row = (x) => h('li', { class: `catch ${x.full ? 'is-done' : ''}` },
    h('button', {
      type: 'button', class: 'tick', disabled: x.locked, 'aria-pressed': String(x.full), 'aria-label': `${nameText(x.monster)}を捕まえた`,
      title: x.locked ? 'もう配合に使った' : x.full ? '押すと取り消す' : `${nameText(x.monster)}を捕まえた`, onclick: () => caughtRow(x),
    }),
    h('button', {
      type: 'button', class: 'who', disabled: Engine.isAny(x.monster), ...(DEV && x.source === 'unknown' && !shutBy(x.monster).length && !specialWay(x.monster)
        ? { title: '入手のしかたか、作り方を入力する', onclick: () => editMonster(x.monster) } : { title: '作り方や場所を見る', onclick: () => openMonster(x.monster) }),
    }, badge(x.monster), h('span', null, h('b', null, nameText(x.monster)),
        x.need > 1 && h('span', { class: 'times' }, x.got && !x.full ? `${x.got}/${x.need}` : `×${x.need}`),
        x.own.length > 0 && h('span', { class: 'tags' }, x.own.map(skillTag), h('span', { class: 'sub', title: `どの${nameText(x.monster)}も、もとから持っている` }, 'もとから')),
        x.lucky.length > 0 && h('span', { class: 'tags' }, x.lucky.map(skillTag), h('span', { class: 'sub', title: '持っていない個体もいるので、付いた個体を選んで捕まえる' }, 'ランダム')))));
  const place = (g) => {
    const [, area, rest] = (g.source === 'wild' && g.place.match(/^(\S+\s+)(.+)$/)) || [null, '', g.place];
    const src = h('span', { class: `src ${g.source}`, title: g.place }, area && h('span', { class: 'area' }, area), rest);
    if (g.source !== 'mog') return h('div', { class: 'place' }, src, h('ul', null, g.rows.map(row)));
    const more = countAhead(now);
    return h('div', { class: 'place by-rank' },
      h('div', { class: 'place-head' }, src, more > 0 && button(`先の段の分も見る（${more}体）`, '先の段で使う分も、ランク別にまとめて捕まえる', () => openDetail('catch'), 'link')),
      byRank(g.rows).map(([rank, list]) => h('div', { class: 'rank' }, h('b', { title: `${rank}ランク` }, rank), h('ul', null, list.map(row)))));
  };
  return h('div', { class: `gather ${now.got >= now.need ? 'is-done' : ''}` },
    heading(now, '集める', count(now.got, now.need)), h('div', { class: 'places', onscroll: keepTop('places') }, now.places.map(place)));
}

// 配合。親 × 親 → 子
function fuseBox(now) {
  const list = allFuses();
  const tile = (id, kind, title, tags, carried) => h('button', { type: 'button', class: `tile ${kind}`, disabled: Engine.isAny(id), title: [title, ...carried.map((x) => `${skillName(x.skill)}: ${x.lines.map(chainText).join(' ／ ')}`)].join('\n'), onclick: () => openMonster(id) },
    badge(id, 'big'), h('span', { class: 'tile-name' }, splitName(nameText(id))), tags.length > 0 && h('span', { class: 'tags' }, tags));
  // その種族ならもとから持っているスキル（配合で生まれた子も、はじめから持つ）
  const own = (id, skill) => ((monsterOf(id) || {}).skills || []).includes(skill) && h('span', { class: 'until from', title: `どの${nameText(id)}も、もとから持っている` }, 'もとから');
  const parent = (f, n) => {
    const p = f.step.parents[n];
    const kind = sourceOf(p);
    const where = f.have[n] ? 'いる' : kind === 'wild' ? placeText(p.monster, p.place) : kind === 'unknown' ? unknownText(p.monster) : SOURCES[kind];
    const other = p.slot && !Engine.isAny(p.monster) ? `。${slotNote(p.slot)}なら、ほかでもよい` : '';
    // 配合の前に振るポイントは、そのスキルの札のすぐ後ろに。全部が同じ数なら、最後に1つだけ
    const points = f.points[n];
    const ids = [...new Set([...p.skills, ...points.map((x) => x.skill)])];
    const until = ({ max }, all = '') => h('span', { class: 'until', title: `配合の前に ${max ? `${max}ポイント` : '最大'}まで振る（両親の合計でよい）` }, `${all}${max ? `${max}P` : '最大'}まで`);
    const alike = points.length > 1 && points.length === ids.length && points.every((x) => x.max === points[0].max);
    const random = (id) => (p.lucky || []).includes(id) && h('span', { class: 'until from', title: '野生やモグダンジョンの個体に、ランダムで付く' }, 'ランダム');
    const held = (...kids) => h('span', { class: 'held' }, kids);
    const mixed = points.length > 0 && points.length < ids.length;
    const level = f.level && h('span', { class: 'until', title: `両親とも Lv${f.level} くらいで、ポイントがたまる` }, `Lv${f.level}`);
    const lastOf = alike ? null : points.at(-1);
    const skills = ids.map((id) => { const x = points.find((y) => y.skill === id); return h('span', { class: `held ${mixed && x ? 'whole' : ''}` }, skillTag(id), own(p.monster, id) || random(id), x && !alike && held(until(x), x === lastOf && level)); });
    if (alike) skills.push(held(until(points[0], points.length > 2 ? '全部' : '両方'), level));
    const from = Engine.isPair(p.monster) ? pairText(p.monster) : ''; // 途中の子どうしの配合で、どちらがどれか
    if (from) skills.unshift(h('span', { class: 'until from born' }, from));
    return tile(p.monster, `${kind} ${f.have[n] ? 'have' : ''}`, `${nameText(p.monster)}（${from && `${from} の子。`}${where}）${other}`, skills, wayTo(list, p, list.findIndex((x) => x.step === f.step)));
  };
  const row = (f) => {
    const { child, skills } = f.step;
    const goal = isGoal(f.step);
    const at = list.findIndex((x) => x.step === f.step);
    const ready = preparesFor(list, at);
    const why = whyMake(ready);
    const tags = ready.length ? [ready.map((id) => h('span', { class: 'skill maybe' }, skillName(id))), h('span', { class: 'until from' }, 'の準備')] : skills.map((id) => [skillTag(id), own(child, id)]);
    if (Engine.isPair(child)) tags.push(h('span', { class: 'until from free' }, '種族は自由'));
    return h('li', { class: `fuse-row ${f.full ? 'is-done' : ''}` },
      parent(f, 0), h('span', { class: 'op' }, '×'), parent(f, 1), h('span', { class: 'op' }, '→'),
      tile(child, `child ${goal ? 'goal-tile' : ''}`, why ? `${nameText(child)}。${why}` : nameText(child), tags, wayTo(list, bornOf(f.step), at + 1)),
      h('button', {
        type: 'button', class: 'did', disabled: f.full, 'aria-pressed': String(f.full), title: f.full ? '配合した（直前のものなら「元に戻す」で取り消せる）' : '配合した', 'aria-label': `${nameText(child)}を配合した`,
        onclick: () => fusedOne(f.step),
      }, h('span', { class: 'tick' }), f.left > 1 && h('span', { class: 'times' }, `あと${f.left}回`)));
  };
  return h('div', { class: 'fuse', onscroll: keepTop('fuse') },
    heading(now, '配合', count(now.done, now.total), h('span', { class: 'sub' }, 'Lv10から')),
    h('ul', { class: 'fuses' }, now.fuses.map(row)),
    h('div', { class: 'finish' }, finishButton(now)));
}
const finishButton = (now) => button(now.got >= now.need ? 'この段を完了' : 'この段をまとめて完了', '集めるところから配合まで、この段をまとめて終わりにする',
  (e) => { if (now.done < now.total && e.detail < 2) finishStage(now); }, `btn ${now.got >= now.need ? 'primary' : ''}`);

const opened = new Set(); // 親まで開いている段
let allSteps = false;     // 「ほか n 段」を開いているか
let roadTop = 0;          // 開いているときの、手順の列の位置

// 全体の手順: 上が目標、下がいまの段。持っているものにチェックを付けると、その下の配合が消える
function roadCard(now) {
  const lines = [now.fuses, ...planState.rounds.slice(1)];
  const hint = lines.some((list, i) => !opened.has(now.no + i) && list.some((f) => !f.full && canOwn(f.step)));
  const box = (s) => {
    const label = `${monsterName(s.child)}は、もういる`;
    return h('label', { class: 'own', title: `${label}（作らない）` }, h('input', { type: 'checkbox', class: 'box', 'aria-label': label, onchange: () => markOwned(s) }));
  };
  const chip = ({ step: s, count: n, full }) => {
    const goal = isGoal(s);
    return h('li', { class: `step-chip ${goal ? 'is-goal' : ''} ${full ? 'is-done' : ''}` },
      !full && canOwn(s) ? box(s) : hint && h('span', { class: 'own' }), // チェックのないものも、印の左端をそろえる
      h('button', { type: 'button', class: 'who', title: '作り方や場所を見る', onclick: () => openMonster(s.child) },
        badge(s.child, goal ? '' : 'mini'), h('span', { class: 'info' }, h('span', { class: nameText(s.child).length > 9 ? 'long' : '' }, nameText(s.child), n > 1 && h('span', { class: 'times' }, `×${n}`)),
        Engine.isPair(s.child) && h('span', { class: 'sub' }, pairText(s.child)),
        !goal && s.skills.length > 0 && h('span', { class: 'tags' }, s.skills.map(skillTag)))));
  };
  const one = (id, tag = 'span', n = 1) => h('span', { class: 'who' }, badge(id, 'mini'), h(tag, null, nameText(id), n > 1 && ` ×${n}`, tag === 'span' && Engine.isPair(id) && h('span', { class: 'sub' }, `（${pairText(id)}）`)));
  const pair = ({ step: s, count: n }) => h('li', null,
    s.parents.map((p, i) => [i > 0 && h('span', { class: 'op' }, '×'), one(p.monster)]), h('span', { class: 'op' }, '→'), one(s.child, 'b', n));
  const line = (list, i) => {
    const no = now.no + i;
    const open = opened.has(no);
    return h('li', { class: `${i === lines.length - 1 ? 'is-goal' : ''} ${i === 0 ? 'here' : ''}` },
      h('button', {
        type: 'button', class: 'no', title: open ? '親を閉じる' : '親も見る', 'aria-label': `${no}段目の親`, 'aria-expanded': String(open),
        onclick: () => { if (open) opened.delete(no); else opened.add(no); renderResult(); },
      }, String(no)),
      open ? h('ul', { class: 'mini-fuses' }, list.map(pair)) : h('ul', { class: 'step-chips' }, list.map(chip)));
  };
  const items = lines.map(line).reverse();
  items.splice(-1, 0, h('li', { class: 'fold', hidden: true }, h('button', { type: 'button', class: 'link', onclick: () => { allSteps = !allSteps; roadTop = 0; foldRoad(); } })));
  return h('section', { class: 'card road' },
    h('h2', null, '全体の手順', hint && h('span', { class: 'hint', title: '仲間にしたことがあるモンスターに付けると、その下の配合が消える' }, '仲間にしていたらチェック'), againButton('link again')),
    h('ol', { onscroll: (e) => { roadTop = e.target.scrollTop; } }, items));
}

// 手順が列に入りきらなければ、目標のすぐ下の段から「ほか n 段」に畳む。上限の高さは CSS が決める
function foldRoad() {
  const ol = document.querySelector('.road > ol');
  if (!ol || !ol.offsetParent) return; // スマホで、ほかを出している間は測れない
  const fold = ol.querySelector('.fold');
  const lines = [...ol.children].filter((li) => li !== fold);
  const bottom = (el) => el.getBoundingClientRect().bottom;
  const tight = () => bottom(lines.at(-1)) > bottom(ol) + 1; // いまの段（いちばん下）が、列からはみ出すか
  const top = roadTop;
  ol.scrollTop = 0;
  ol.classList.add('single'); // 入るなら、1段の中は1列に
  lines.forEach((li) => { li.hidden = false; });
  fold.hidden = true;
  ol.classList.remove('open');
  if (tight()) ol.classList.remove('single');
  if (tight()) {
    // 目標といまの段と、親を開いた段は、いつも出す
    const middle = lines.slice(1, -1).filter((li) => !li.querySelector('.mini-fuses'));
    if (middle.length) middle[0].before(fold);
    fold.hidden = !middle.length;
    let n = 0;
    if (!allSteps) while (n < middle.length && tight()) middle[n++].hidden = true;
    ol.classList.toggle('open', tight()); // 開いたときと、それでも入らないときだけ、列の中で動く
    fold.firstChild.textContent = allSteps ? '畳む' : `ほか ${n} 段`;
    fold.firstChild.title = allSteps ? '間の段を隠す' : '間の段も見る';
    fold.firstChild.setAttribute('aria-expanded', String(allSteps));
  }
  ol.scrollTop = ol.classList.contains('open') ? top : 0;
}
addEventListener('resize', foldRoad);

// ---- 目標ごとに分けた画面 ------------------------------------------------------
// 目標1つが横長の枠1つ。左の素材から右の目標へ、木が伸びる。列は段で、どの枠でもそろえる（同じ列のものを、いっぺんに育てる）

function splitBox(now) {
  const lanes = Engine.lanes(db, planState.rounds, planState.result.trees);
  const every = (list) => list.flatMap((x) => [x, ...every(x.parents)]);
  const works = lanes.flatMap((x) => every(x.roots)).filter((x) => x.step);
  const cols = planState.rounds.length + 1;
  const spots = lanes.flatMap((x) => [...x.leaves, ...x.roots.filter((y) => !y.step)]); // 捕まえるもの全部
  // 見出しの数は、その列の印から数える（手持ちにいたものは入れない）。同じ種類を先の段のために捕まえていると、集める一覧の数とは合わない
  const toCatch = (no) => spots.filter((x) => !x.root && x.no === no && (x.used ? x.from.how !== 'stock' : !x.own));
  const gotOf = (list) => list.filter((x) => x.have).length;
  now = { ...now, need: toCatch(now.no).length, got: gotOf(toCatch(now.no)), finish: () => Engine.fuseNodes(db, works.filter((x) => x.at >= 0 && !x.done), lanes) };
  // モグダンジョンは、一度仲間にしたものしか捕まえられない。先に要る1体（作るもの・ほかの場所のもの）
  const isShut = (x) => !x.step && !x.have && x.from.source === 'mog' && !isMet(x.monster);
  const firstOne = (x) => works.filter((w) => w.monster === x.monster).sort((a, b) => a.no - b.no)[0] || spots.find((y) => y.monster === x.monster && !y.have && y.from.source === 'wild');
  // 素材を1体捕まえた・取り消した
  const tickOf = (x) => {
    const later = isShut(x) && x.no !== now.no;
    const name = nameText(x.monster);
    return h('button', {
      type: 'button', class: 'tick', disabled: x.used || x.own || later, 'aria-pressed': String(x.have), 'aria-label': `${name}を捕まえた`,
      title: x.used ? 'もう配合に使った' : x.own ? 'もういる' : later ? '先に1体仲間にすると、モグダンジョンで捕まえられる' : x.have ? '押すと取り消す' : `${name}を捕まえた`,
      onclick: () => (x.have ? commit(Engine.uncatchLeaf(db, x, lanes), '', 'steady') : commit(Engine.catchLeaf(db, x, lanes), `${name} を捕まえた`, 'steady', true, null, 4000)),
    });
  };
  const did = (x) => h('button', {
    type: 'button', class: `tick do ${x.parents.every((p) => p.have) ? 'is-ready' : ''}`, disabled: x.done, 'aria-pressed': String(x.done), title: x.done ? '配合した（直前のものなら「元に戻す」で取り消せる）' : '配合した', 'aria-label': `${nameText(x.monster)}を配合した`,
    onclick: () => fusedOne(x.step, Engine.fuseNodes(db, [x], lanes)),
  }, !x.done && h('span', null, '配合'));
  const own = (id, skill) => ((monsterOf(id) || {}).skills || []).includes(skill);
  const goalOf = (x) => monsterName(db.targets[x.lane].monster);
  // その素材に付いていてほしいスキルと、配合の前に振るポイント。into は、それを使う配合
  const tagsOf = (x, into) => {
    const n = into ? into.step.parents.findIndex((p) => p.monster === x.monster && p.skills.every((s) => x.skills.includes(s))) : -1;
    const points = n < 0 ? [] : Engine.pointsOf(into.step, db.skills)[n];
    return [...new Set([...x.skills, ...points.map((p) => p.skill)])].map((id) => {
      const max = (points.find((p) => p.skill === id) || {}).max;
      const lucky = !x.step && (x.from.lucky || []).includes(id);
      return h('span', { class: 'skill', title: [own(x.monster, id) ? 'もとから持っている' : lucky ? 'ランダムで付く。付いた個体を捕まえる' : '', max && `配合の前に ${max}ポイントまで振る（両親の合計でよい）`].filter(Boolean).join('\n') },
        skillName(id), lucky && h('i', null, 'ランダム'), into && into.at >= 0 && max && h('i', { class: 'point' }, `${max}P`));
    });
  };
  const cell = (x, into, place) => {
    const { step } = x;
    const kind = step ? 'made' : x.from.source;
    const first = isShut(x) && firstOne(x);
    const where = step ? '' : kind === 'wild' ? placeText(x.monster, x.from.place) : kind === 'unknown' ? unknownText(x.monster) : SOURCES[kind];
    const level = !step && into && into.at >= 0 && !into.done && Engine.levelFor(into.step, Engine.pointsOf(into.step, db.skills), db.skills);
    const pair = Engine.isPair(x.monster); // 4体配合の途中の子は、何から生まれたものかを添える
    const same = !step && spots.filter((y) => y.monster === x.monster).length;
    const why = x.spare && 'スキル持ちをモグダンジョンで捕まえるために、先に1体作る';
    const tags = tagsOf(x, into);
    return h('div', { class: `sprig ${kind} ${into && into.at < 0 ? 'is-later' : ''} ${x.root ? 'is-goal' : ''} ${x.used || x.done ? 'is-done' : x.have ? 'have' : ''}`, style: place },
      step ? x.at >= 0 && did(x) : tickOf(x),
      h('button', { type: 'button', class: 'who', disabled: Engine.isAny(x.monster), title: [(pair ? pairText(x.monster) : nameText(x.monster)) + (where ? `（${where}）` : ''), into && `${goalOf(x)}用。${nameText(into.monster)}の素材`, same > 1 && `全部で${same}体`, why].filter(Boolean).join('\n'), onclick: () => openMonster(x.monster) },
        badge(x.monster, x.root ? '' : 'mini'), h('span', { class: 'info' }, h('b', null, nameText(x.monster)),
          kind === 'wild' && h('span', { class: 'sub' }, x.from.place ? x.from.place.replace(/^\S+\s+/, '') : ''),
          pair && (!step || x.at >= 0) && h('span', { class: 'sub from' }, step ? '種族は自由' : pairText(x.monster)),
          first && h('span', { class: 'sub', title: `${first.step ? `${first.no}段目で1体作る` : '野生で1体捕まえる'}と、モグダンジョンで捕まえられる` }, first.step && first.no > now.no ? `${first.no}段目のあと` : '先に1体'),
          x.spare && h('span', { class: 'sub' }, '先に1体作る'),
          level > 10 && h('span', { class: 'lv', title: `Lv${level} くらいで、ポイントがたまる` }, `Lv${level}`),
          tags.length > 0 && h('span', { class: 'tags' }, tags))),
      step && !x.done && canOwn(step) && h('label', { class: 'own', title: `${nameText(x.monster)}は、もういる（作らない）` }, h('input', { type: 'checkbox', class: 'box', 'aria-label': `${nameText(x.monster)}は、もういる`, onchange: () => markOwned(step, x) })));
  };
  const titleOf = (i) => { const t = db.targets[i]; return [badge(t.monster, 'mini'), button(monsterName(t.monster), '作り方や場所を見る', () => openMonster(t.monster), 'name opens'), t.count > 1 && h('span', { class: 'times' }, `×${t.count}`), metCheck(t.monster)]; };
  const endOf = (lane) => Math.max(...lane.roots.map((x) => (x.step ? x.no : now.no)));
  const isEmpty = (lane) => !lane.roots.length; // 作れない目標と、足したばかりで計算中の目標
  const isMade = (lane) => !isEmpty(lane) && lane.roots.every((x) => !x.step && x.have); // できあがった目標は、名前だけ残す
  const isBare = (lane) => !isEmpty(lane) && !isMade(lane) && justCatch(lane) && !metCheck(db.targets[lanes.indexOf(lane)].monster); // 捕まえるだけの目標は、名前を別に出さない（チェックを付け外しできるときは出す）
  const justCatch = (lane) => lane.roots.every((x) => !x.step);
  const toGo = (lane) => (isEmpty(lane) ? h('span', { class: 'sub' }, planState.stale ? '計算中…' : 'いまは作れない') : isMade(lane) ? h('span', { class: 'made-it' }, 'できた') : justCatch(lane) ? h('span', { class: 'sub' }, '捕まえるだけ') : h('span', { class: 'sub' }, `あと${endOf(lane) - now.no + 1}段`));

  // 1つの枠。素材1体が1行で、配合でできる子は、親の行のまん中に置く
  const tall = (x) => (x.step ? 1 + Math.max(...x.parents.map(tall)) : 0);
  const colOf = (x) => (x.step ? x.no - now.no + 1 : x.root ? 0 : x.no - now.no);
  const laneBox = (lane, i) => {
    if (isMade(lane) || isEmpty(lane)) return h('section', { class: 'lane', style: '--n: 1' }, h('h3', { class: 'lane-name', style: 'grid-column: 1 / -1' }, titleOf(i), toGo(lane)));
    let row = 0;
    const cells = [];
    const put = (x, into) => {
      const from = row;
      const at = cells.length;
      cells.push(null);
      if (x.step) x.parents.map((p, n) => [p, tall(p), n]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).forEach(([p]) => put(p, x)); else row++;
      const el = cell(x, into, `grid-column: ${colOf(x) + 1}; grid-row: ${from + 1} / ${row + 1}`);
      cells[at] = el;
      x.el = el;
    };
    lane.roots.forEach((x) => put(x, null));
    // 名前は、いちばん上の行の左が空いていれば、そこに置く
    const room = Math.min(...every(lane.roots).filter((x) => x.el.style.gridRowStart === '1' && !x.step).map(colOf));
    const bare = isBare(lane);
    const free = bare || (Number.isFinite(room) && room > 0);
    if (!free) cells.forEach((el) => { ['gridRowStart', 'gridRowEnd'].forEach((k) => { el.style[k] = String(Number(el.style[k]) + 1); }); });
    return h('section', { class: 'lane', style: `--n: ${row + (free ? 0 : 1)}` },
      h('span', { class: 'here', style: `grid-row: 1 / ${row + 1 + (free ? 0 : 1)}` }),
      !bare && h('h3', { class: 'lane-name', style: `grid-column: 1 / ${free ? room + 1 : -1}; grid-row: 1` }, titleOf(i), toGo(lane)), cells);
  };
  const heads = Array.from({ length: cols }, (_, i) => {
    const later = toCatch(now.no + i);
    return h('span', { title: ['いっぺんに育てて、配合するもの', i < cols - 1 && `${now.no + i}段目で配合するもの。先に捕まえて、一緒に育ててもよい`][Math.min(i, 1)] || '' },
      i === 1 && h('b', { class: 'is-now' }, '配合', count(now.done, now.total)),
      i < cols - 1 && h(i ? 'span' : 'b', { class: i ? '' : 'is-now' }, `${now.no + i}段目`, h('i', null, 'の素材'), i ? later.length > 0 && count(gotOf(later), later.length) : now.need > 0 && count(now.got, now.need)));
  });
  const board = h('div', { class: 'split', style: `--cols: ${cols}`, onscroll: keepTop('split') },
    h('div', { class: `split-head ${cols > 6 ? 'is-deep' : ''}` }, heads, h('span', { class: 'finish' }, works.some((x) => !x.done && canOwn(x.step)) && h('span', { class: 'sub', title: '右端の四角。もう仲間にいるものに付けると、作る手順から外れる' }, '□ もういる'), finishButton(now))),
    lanes.map(laneBox));
  board.kinds = new Set(spots.filter((x) => !x.have).map((x) => x.from.source));
  board.wires = works.map((x) => [x.el, x.parents.map((p) => p.el), x.at >= 0 && !x.done && x.parents.every((p) => p.have || p.step) ? 'is-ready' : x.done ? 'is-done' : '']);

  const into = new Map(works.flatMap((x) => x.parents.map((p) => [p.el, x.el])));
  const kindOf = new Map(spots.filter((x) => x.el).map((x) => [x.el, x.monster]));
  const light = (el) => {
    const way = new Set();
    for (let at = el; at; at = into.get(at)) way.add(at);
    board.querySelectorAll('.wires path').forEach((path) => path.classList.toggle('is-lit', way.has(path.child) && path.child !== el));
    kindOf.forEach((monster, x) => x.classList.toggle('is-same', x !== el && kindOf.has(el) && monster === kindOf.get(el)));
  };
  board.addEventListener('pointerover', (e) => light(e.target.closest('.sprig')));
  board.addEventListener('pointerleave', () => light(null));

  // 狭い画面: いまの段の配合だけを、目標ごとに並べる
  const line = (x) => h('li', { class: 'now-row' }, x.parents.map((p, n) => [n > 0 && h('span', { class: 'op' }, '×'), cell(p, x)]), h('span', { class: 'op' }, '→'), cell(x, null));
  const now1 = lanes.map((lane, i) => {
    const list = every(lane.roots).filter((x) => x.at >= 0);
    const first = every(lane.roots).filter((x) => x.step).sort((a, b) => a.no - b.no)[0];
    return h('section', { class: 'lane' }, !isBare(lane) && h('h3', { class: 'lane-name' }, titleOf(i), toGo(lane)),
      isMade(lane) || isEmpty(lane) ? '' : list.length ? h('ul', null, list.sort((a, b) => a.at - b.at).map(line)) : lane.roots.map((x) => (x.step ? h('p', { class: 'note' }, `次の配合は ${first.no}段目`) : cell(x, null))));
  });
  return h('div', { class: 'stage is-split' }, h('section', { class: 'card now', 'aria-label': 'いまやること' }, board, h('div', { class: 'split-now', onscroll: keepTop('split-now') }, (board.kinds.size > 0 || lastStep) && h('div', { class: 'keys-row' }, keysOf(board.kinds), lastStep && backButton()), now1, h('div', { class: 'finish' }, finishButton(now)))), roadCard(now));
}

// 入りきらないときは、まず場所などの書き足しを1行に詰め、次に字と印を小さくし、最後に先の段のスキルを隠す（配合図では見える）。それより多い分は、欄の中で送る
function fitSplit(board) {
  delete board.dataset.fit;
  for (const n of ['1', '2', '3']) {
    if (board.scrollHeight <= board.clientHeight + 1 && board.scrollWidth <= board.clientWidth + 1) return;
    board.dataset.fit = n;
  }
}
// 親と子をつなぐ線。大きさが変わるたびに引き直す
function drawWires() {
  const board = document.querySelector('.split');
  if (!board || !board.offsetParent) return;
  board.querySelectorAll('.lane').forEach((lane) => {
    const box = lane.getBoundingClientRect();
    const paths = board.wires.filter(([el]) => lane.contains(el)).sort((a, b) => (a[2] === 'is-ready') - (b[2] === 'is-ready')).map(([el, from, kind]) => {
      const to = el.getBoundingClientRect();
      const [x, y] = [to.left - box.left, to.top + to.height / 2 - box.top];
      const bend = x - 11;
      return [el, `<path class="${kind}" d="${from.map((p) => { const r = p.getBoundingClientRect(); return `M${r.right - box.left} ${r.top + r.height / 2 - box.top}H${bend}V${y}`; }).join('')}H${x}"/>`];
    });
    let svg = lane.querySelector('.wires');
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'wires'); svg.setAttribute('aria-hidden', 'true'); lane.prepend(svg); }
    svg.innerHTML = paths.map((x) => x[1]).join('');
    [...svg.children].forEach((path, i) => { path.child = paths[i][0]; });
  });
}
const wireWatch = new ResizeObserver((list) => {
  const board = list.map((x) => x.target).find((x) => x.classList.contains('split'));
  if (board && board.offsetParent) fitSplit(board);
  drawWires();
});

// 目標の帯の中の、いまの段（目標ごとに分けたときだけ）
const KINDS = [['wild', '野生'], ['mog', 'モグダンジョン'], ['free', 'どこでもよい']];
const keysOf = (kinds) => h('span', { class: 'keys' }, KINDS.filter(([key]) => kinds.has(key)).map(([key, label]) => h('span', { class: `src ${key}`, title: `この色の素材は、${SOURCES[key]}` }, label)));
function drawNowLine(now, kinds) {
  const box = document.getElementById('now-line');
  if (!box) return;
  box.hidden = !now;
  if (now) keepFocus(box, () => box.replaceChildren(h('b', null, `${now.no}段目`), h('span', { class: 'sub', title: 'どのモンスターも、Lv10 から配合できる' }, 'Lv10から'),
    keysOf(kinds), kinds.has('mog') ? button('ランク別に見る', '捕まえるものを、場所とランクごとに並べた一覧を開く', () => openDetail('catch'), 'link') : '', lastStep ? backButton() : ''));
}

// ---- 詳細 -----------------------------------------------------------------

const $detail = document.getElementById('detail');
const PANES = [['map', '配合図'], ['catch', '捕まえる一覧'], ['skill', 'スキル']];
let pane = 'map'; // 詳細に出しているもの

function openDetail(show = pane, skill = '') {
  $detail.replaceChildren(
    h('div', { class: 'detail-head' }, h('h2', null, '詳細'),
      h('div', { class: 'seg panes' }, PANES.map(([key, label]) => h('button', { type: 'button', 'data-key': key, title: `${label}を出す`, onclick: () => showPane(key) }, label))),
      iconButton('×', '閉じる', () => $detail.close())),
    h('div', { class: 'detail-body' }));
  if (!$detail.open) $detail.showModal();
  drawDetail();
  showPane(show);
  const way = skill && $detail.querySelector(`.way-of[data-skill="${CSS.escape(skill)}"]`);
  if (way) way.scrollIntoView({ block: 'nearest' }); // スマホでは縦に並ぶので、押したスキルまで送る
  $detail.querySelector('.panes [aria-pressed="true"]').focus({ preventScroll: true }); // 開いたときのフォーカスは、出しているもののボタンに
}
function showPane(key) {
  pane = key;
  const body = $detail.querySelector('.detail-body');
  body.dataset.show = key;
  body.scrollTop = 0;
  $detail.querySelectorAll('.panes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));
}
// 開いている間は、中身だけを描き直す（中に置いた通知と、見ていた位置を残す）
function drawDetail() {
  if (!$detail.open) return;
  const { result: r } = planState;
  if (!hasDetail()) { $detail.close(); return; }
  if (planState.stale && $detail.querySelector('.pane')) return; // 計算し直すまでは、前のまま（数が一瞬ずれて見えないように）
  const body = $detail.querySelector('.detail-body');
  const map = body.querySelector('.map');
  const [top, left] = [body.scrollTop, map ? map.scrollLeft : 0];
  keepFocus(body, () => body.replaceChildren(mapPane(r), catchPane(r), skillPane(r)));
  body.scrollTop = top;
  body.querySelector('.map').scrollLeft = left;
}
const hasDetail = () => db.targets.length > 0 && Boolean(planState.result) && planState.result.trees.length > 0;
$detail.addEventListener('click', (e) => { if (e.target === $detail && downOn === $detail) $detail.close(); });
// 開いている間に画面を描き直すと、開いたボタンに戻れないので、改めて戻す
$detail.addEventListener('close', () => {
  const b = document.getElementById('to-detail');
  if (b && (document.activeElement === document.body || $detail.contains(document.activeElement))) b.focus({ preventScroll: true });
});

// 捕まえる一覧。先の段の分も、ここでまとめて印を付けられる。捕まえても、段が終わるまで行は残る
function catchPane(r) {
  const rows = Engine.catchList(db, r).sort(byKind);
  const total = (list, name) => list.reduce((n, x) => n + x[name], 0);
  const row = (x) => {
    const [any, full] = [Engine.isAny(x.monster), x.got >= x.need];
    const locked = full && !Engine.canUncatchAny(db, x);
    return h('li', { class: `pick ${full ? 'is-done' : ''}` },
      h('button', {
        type: 'button', class: 'tick', disabled: locked || x.later, 'aria-pressed': String(full), 'aria-label': `${nameText(x.monster)}を捕まえた`,
        title: x.later ? '先に1体仲間にすると、モグダンジョンで捕まえられる' : locked ? 'もう配合に使った' : full ? '押すと取り消す' : `${nameText(x.monster)}を捕まえた`, onclick: () => caught(x),
      }),
      badge(x.monster),
      h('div', { class: 'grow' },
        any ? h('span', { class: 'name' }, slotNote(x.monster)) : button(monsterName(x.monster), '作り方や場所を見る', () => openMonster(x.monster), 'name opens'),
        x.need > 1 && h('span', { class: 'times' }, x.got && !full ? `${x.got}/${x.need}` : `×${x.need}`),
        x.lucky.length > 0 && h('span', { class: 'tags' }, x.lucky.map(skillTag), h('span', { class: 'sub', title: '持っていない個体もいるので、付いた個体を選んで捕まえる' }, 'ランダム')),
        (x.later || x.uses.length > 0) && h('div', { class: 'sub' }, x.later && '先に1体仲間にしてから ', x.uses.length > 0 && ['→ ', x.uses.map((id, i) => [i > 0 && '・', h('span', { class: 'unbroken' }, nameText(id))])])),
      DEV && x.source === 'unknown' && !shutBy(x.monster).length && !specialWay(x.monster) && button('入力', '入手のしかたか、作り方を入力する', () => editMonster(x.monster), 'btn small'));
  };
  const count = (list) => h('span', { class: 'sub grow' }, `${total(list, 'got') ? `${total(list, 'got')} / ` : ''}${total(list, 'need')}体`);
  const group = (kind, title, list, extra) => list.length > 0 && h('div', { class: 'group' },
    h('h3', null, h('span', { class: `src ${kind}` }, title), count(list), extra), h('ul', null, list.map(row)));
  const from = (source) => rows.filter((x) => x.source === source);
  const groups = (list, name) => { const out = new Map(); list.forEach((x) => out.set(name(x), [...(out.get(name(x)) || []), x])); return [...out]; };
  const [mog, unknown] = [from('mog'), from('unknown')];
  // いまの一覧で「捕まえた」になっている分は、手持ちの一覧には出さない
  const used = r.useStock.map((c) => ({ ...c, count: c.count - total(rows.filter((x) => x.monster === c.monster && String([...x.unit].sort()) === String([...c.skills].sort())), 'got') })).filter((c) => c.count > 0);
  return h('div', { class: 'pane', 'data-pane': 'catch' },
    !rows.length && h('p', { class: 'note' }, '全部そろっている'),
    mog.length > 0 && h('div', { class: 'group' }, h('h3', null, h('span', { class: 'src mog' }, 'モグダンジョン'), count(mog)),
      h('div', { class: 'ranks' }, byRank(mog).map(([rank, list]) => h('section', null,
        h('h4', null, h('b', null, rank), 'ランク', count(list),
          list.some((x) => !x.later && x.got < x.need) && button('全部捕まえた', `${rank}ランクの分を、まとめて捕まえたことにする`, () => caughtAll(list, `${rank}ランク`), 'btn small')),
        h('ul', null, list.map(row)))))),
    h('div', { class: 'pane two' },
      groups(from('wild'), (x) => placeText(x.monster, x.place)).sort(([a], [b]) => regionAt(a) - regionAt(b) || a.localeCompare(b, 'ja')).map(([place, list]) => group('wild', place, list)),
      group('free', 'どこでもよい', from('free')),
      groups(unknown, (x) => unknownText(x.monster)).map(([text, list]) => group('unknown', text, list, shutBy(list[0].monster).length > 0 && button('変更', '行ける場所を変える', () => editGoal(), 'link'))),
      used.length > 0 && h('div', { class: 'group' }, h('h3', null, h('span', { class: 'src stock' }, 'もういるモンスターを使う'), h('span', { class: 'sub' }, `${total(used, 'count')}体`)),
        h('ul', { class: 'rows' }, used.map((c) => h('li', { class: 'row' }, badge(c.monster),
          h('div', { class: 'grow' }, nameText(c.monster), c.skills.length > 0 && h('span', { class: 'tags' }, c.skills.map(skillTag))), h('span', { class: 'qty' }, `${c.count}体`)))))));
}

// 狙ったスキルを、誰から持ってきて、何段目にどこを通すか。スキル1つが1列で、上から下へ段の順
function skillPane(r) {
  const list = allFuses();
  const now = ((db.start && db.start.round) || 0) + 1;
  const seen = new Set();
  const ways = db.targets.flatMap((t) => t.skills.flatMap((skill) => {
    const ends = list.flatMap(({ step }, i) => (step.child === t.monster && t.skills.every((s) => step.skills.includes(s)) ? [i] : []));
    const found = ends.length ? ends.map((i) => Engine.trace(list, db, bornOf(list[i].step), skill, i + 1)) : r.routes.filter((x) => x.target === t.monster && x.skill === skill).map((x) => x.lines);
    return found.map((lines) => ({ target: t.monster, skill, lines }));
  })).filter((x) => { const k = JSON.stringify([x.target, x.skill, x.lines.map((l) => l.map((y) => [y.monster, y.skill, y.how]))]); return !seen.has(k) && seen.add(k); });
  const stop = ({ no, monster, tag, text }) => h('li', { class: no === undefined ? '' : no < now ? 'is-past' : no === now ? 'here' : '' },
    no !== undefined && h('i', { title: no ? `${no}段目` : '済んだ配合' }, no ? String(no) : '✓'),
    h('div', { class: 'row' }, badge(monster, 'mini'), h('b', null, nameText(monster)), tag), h('div', { class: 'sub' }, text));
  const stops = (x) => {
    if (x.how === 'pass' || x.how === 'made') {
      const points = x.how === 'made' && `${x.from.map((id) => `${skillName(id)} を${skillOf(id).max ? `${skillOf(id).max}まで` : '最大まで'}`).join('、')}振っておく（両親の合計でよい）`;
      return stop({ ...x, tag: x.how === 'made' && skillTag(x.skill), text: [`× ${nameText(x.other)}`, points && h('div', null, points)] });
    }
    const place = x.source === 'wild' ? placeText(x.monster, x.place) : SOURCES[x.source || (x.how === 'stock' ? 'stock' : '')];
    const hold = { own: 'もとから持っている', lucky: 'ランダム。付いた個体を捕まえる', stock: x.fixed ? 'もとから持っている' : '' }[x.how];
    const first = x.how === 'lucky' && x.source === 'mog' && !metBefore(x.monster) && list.slice(0, x.by).find((y) => y.step.child === x.monster);
    return [first && stop({ no: first.no, monster: x.monster, text: '1体作る。モグダンジョンで捕まえられるようになる' }),
      stop({ ...x, tag: skillTag(x.skill), text: x.how === 'added' ? '配合したときに付いた' : x.no !== undefined ? '生まれたときから持っている' : [place && h('span', { class: `src ${x.source || 'stock'}` }, place), ' ', hold] })];
  };
  const many = db.targets.length > 1;
  return h('div', { class: 'pane', 'data-pane': 'skill' }, ways.length ? h('div', { class: 'ways' }, ways.map((x) => h('section', { class: 'way-of', 'data-skill': x.skill },
    h('h3', null, skillTag(x.skill), many && h('span', { class: 'sub' }, monsterName(x.target))),
    x.lines.map((line, i) => [i > 0 && h('div', { class: 'sub' }, 'もう1つの材料'), h('ol', { class: 'route' }, line.map(stops))]))))
    : h('p', { class: 'note' }, '付けたいスキルを選んでいない。「目標と条件」で選べる'));
}

// 目標を左端に置き、右へ親をたどる図
function mapPane(r) {
  const goalAt = (t) => db.targets.findIndex((x) => x.monster === t.monster);
  const node = (n) => {
    const kids = n.parents.flatMap((p) => (Engine.isPair(p.monster) && p.parents.length ? p.parents : [p]));
    const kind = { stock: 'stock', fuse: 'fuse', unregistered: 'unknown' }[n.source] || (n.mog ? 'mog' : 'wild');
    return h('li', null,
      h('button', { type: 'button', class: `node ${kind === 'fuse' ? 'made' : kind}`, title: kind === 'wild' && n.place ? placeText(n.monster, n.place) : kind === 'unknown' ? unknownText(n.monster) : SOURCES[kind], onclick: () => openMonster(n.monster) },
        badge(n.monster, 'mini'), h('span', null, h('b', null, nameText(n.monster)), n.skills.length > 0 && h('span', { class: 'tags' }, n.skills.map(skillTag)),
          n.spare && h('span', { class: 'sub', title: '仲間にすると、欲しいスキルを持つ個体をモグダンジョンで捕まえられる' }, '先に1体作る'))),
      kids.length > 0 && h('ul', null, kids.map(node)));
  };
  return h('div', { class: 'pane', 'data-pane': 'map' },
    h('div', { class: 'tags legend' }, ['fuse', 'wild', 'mog', 'stock'].map((kind) => h('span', { class: `src ${kind === 'fuse' ? 'made' : kind}` }, SOURCES[kind]))),
    h('div', { class: 'map' }, [...r.trees].sort((a, b) => Boolean(a.spare) - Boolean(b.spare) || goalAt(a) - goalAt(b)).slice(0, 20).map((t) => h('ul', { class: 'root' }, node(t)))),
    r.trees.length > 20 && h('p', { class: 'note' }, `ほか ${r.trees.length - 20} 体分は省略`));
}

// ---- 計算の結果を描く --------------------------------------------------------

const REASONS = {
  tooManySlots: (p) => `${monsterName(p.monster)}: 付けられるスキルは ${skillRoom(p.monster)} つまで。`,
  tooManySkills: (p) => `${monsterName(p.monster)}: スキルの材料が多すぎて計算できない。スキルを減らす。`,
  skillNoHolder: (p) => [`${monsterName(p.monster)}: ${skillNames(p.skills)} を持つモンスターが見つからない。`,
    DEV && p.skills.map((id) => [' ', button(`${skillName(id)} の持ち主を入力`, 'このスキルを持つモンスターを登録する', () => editSkill(id), 'link')])],
  skillNoRoute: (p) => [`${monsterName(p.monster)}: ${skillNames(p.skills)} を引き継げる配合が見つからない。`, closedHint()],
  noRoute: (p) => [`${monsterName(p.monster)}: いまの条件では作れない。`, closedHint()],
  tooBig: (p) => `${monsterName(p.monster)}: 手順が多すぎて表示できない。`,
};
const closedHint = () => (db.closed.length ? [` 行けない場所: ${db.closed.join('・')} `, button('行ける場所を変更', '行ける場所を変える', () => editGoal(), 'link')] : '');

// スマホで、1つずつ出すときの切り替え
function partsBar(now, show) {
  const parts = isSplit() ? [['split', 'いまの段', `${now.done}/${now.total}`], ['road', '手順']]
    : [now.places.length > 0 && ['gather', '集める', `${now.got}/${now.need}`], ['fuse', '配合', `${now.done}/${now.total}`], ['road', '手順']].filter(Boolean);
  const seg = h('div', { class: 'seg parts' }, parts.map(([key, label, n]) => h('button', {
    type: 'button', 'data-part': key, 'aria-pressed': String(key === show), title: `${label}を出す`, onclick: () => { pickPart(key); renderResult(); window.scrollTo(0, 0); },
  }, label, n && h('span', { class: 'count' }, n))));
  if (db.targets.length < 2) return seg;
  const [key, , title] = LOOKS[isSplit() ? 1 : 0];
  return h('div', { class: 'parts-row' }, seg, button(isSplit() ? 'まとめる' : '分ける', title, () => setLook(key), 'btn small'));
}

// 配合の数で、札の並べ方と大きさが変わる（CSS）
function stageBox(now) {
  const n = now.fuses.length;
  const fuse = fuseBox(now);
  return h('div', { class: 'stage', style: `--n: ${n}`, 'data-many': n > 4 && String(Math.min(n, 6)), 'data-tight': n === 4 && Boolean(fuse.querySelector('.until')) },
    h('section', { class: 'card now', 'aria-label': 'いまやること' }, now.places.length > 0 && gatherBox(now), fuse), roadCard(now));
}

let listTop = {}; // 集める一覧と配合の、欄の中の位置 [縦, 横]（描き直しても残す）
const keepTop = (name) => (e) => { listTop[name] = [e.target.scrollTop, e.target.scrollLeft]; };
let drawn = { no: 0, show: '' }; // 前に描いた段と、スマホで出していたもの

function renderResult() {
  drawWay();
  const more = document.getElementById('to-detail');
  if (more) more.hidden = !hasDetail();
  const again = document.getElementById('to-start');
  if (again) again.disabled = !Engine.canRestart(db);
  if (onPlan) onPlan();
  const box = document.getElementById('result');
  if (box) keepFocus(box, () => drawResult(box));
  drawDetail();
  renewOne();
  tellTurned();
}
function drawResult(box) {
  const { result: r, busy, error } = planState;
  const put = (...parts) => box.replaceChildren(...parts.flat().filter(Boolean));
  const waiting = isWaiting();
  delete box.dataset.show;
  box.classList.toggle('is-waiting', waiting);
  const back = (text) => lastStep && h('div', { class: 'row' }, h('span', { class: 'grow' }, text), backButton());
  if (!db.targets.length) { put(); return; }
  if (error) { put(h('section', { class: 'card bad wide' }, '計算できませんでした。目標か条件を変えてください')); return; }
  if (!r || (waiting && !planState.rounds.length)) { if (busy) put(h('section', { class: 'card note wide' }, '計算中…')); return; }
  const now = r.fusionCount > 0 ? nowStage() : null;
  const show = now ? shownPart(now) : '';
  if (now) box.dataset.show = show;
  put(
    (r.problems.length > 0 || (waiting && r.warnings.length > 0)) && h('section', { class: 'card wide trouble' },
      r.problems.map((p) => h('p', { class: 'bad' }, REASONS[p.reason](p))),
      waiting && r.warnings.map((w) => h('p', { class: 'note' }, `${monsterName(w.monster)}: スキルが多いので、計算に時間がかかる。`)),
      !r.trees.length && back('')),
    r.trees.length > 0 && !r.fusionCount && (r.collectCount
      ? h('section', { class: 'card wide' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, !r.unregistered.length && `配合はいらない。${r.collect.every((c) => c.mog === c.count) ? 'モグダンジョンで' : r.collect.every((c) => !c.mog) ? '野生で' : ''}捕まえる`), lastStep && backButton()),
        settings().mog && db.targets.some((t) => isMet(t.monster) && recipesOf(t.monster).length) && h('p', { class: 'note' }, '配合で作るときは、名前の横の「仲間にした」のチェックを外す'), catchPane(r))
      : h('section', { class: 'card wide' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, '目標のモンスターができた'), lastStep && backButton(), button('次の目標を選ぶ', 'できた目標を外して、次を選ぶ', () => commit({ targets: [] }), 'btn primary')))),
    now && [partsBar(now, show), isSplit() ? splitBox(now) : stageBox(now)]);
  foldRoad();
  wireWatch.disconnect();
  const split = box.querySelector('.split');
  drawNowLine(split && now, split && split.kinds);
  if (split) { if (split.offsetParent) fitSplit(split); drawWires(); wireWatch.observe(split); split.querySelectorAll('.lane').forEach((x) => wireWatch.observe(x)); }
  // 段が終わったら（スマホでは、出すものが変わったときも）先頭から見せる
  const no = now ? now.no : 0;
  if (drawn.no !== no) listTop = {};
  else Object.entries(listTop).forEach(([name, [top, left]]) => { const list = box.querySelector(`.${name}`); if (list) [list.scrollTop, list.scrollLeft] = [top, left]; });
  const turned = drawn.show !== show && now && box.querySelector('.parts').offsetParent;
  if (drawn.no !== no || turned) window.scrollTo(0, 0);
  drawn = { no, show };
}
