// 保存（IndexedDB）・書き出し・読み込み・貼り付け取り込み
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yomi.js'));
  else root.Store = factory(root.Yomi);
})(typeof self !== 'undefined' ? self : this, function (Yomi) {
  'use strict';

  const empty = () => ({
    version: 1, monsters: [], recipes: [], skills: [], stock: [], targets: [], settings: {},
    met: [],    // 仲間にしたことのあるモンスター
    choose: null, // 目標を決めたあとの「仲間にしたことがあるか」を選んでいる途中 { on 選んだもの, from 目標を変える前 }
    asked: [],  // 「仲間にしたことがあるか」を、もう答えたモンスター（次の目標では聞かない）
    batch: null, // いま進めている段の覚え書き（形は engine.js の「いまの段の覚え書き」）
    closed: [], // まだ行けない地方・場所
    trees: [],  // いま進めている手順（開き直しても、同じ手順の続きから始められるように）
    start: null, // 進み具合の棒の、はじめの数
  });

  function newId(prefix, list) {
    for (;;) {
      const id = prefix + Math.random().toString(36).slice(2, 9);
      if (!list.some((x) => x.id === id)) return id;
    }
  }

  // 検索用: 全角半角・ひらがなカタカナ・大文字小文字を区別しない
  const fold = (s) => String(s).normalize('NFKC').toLowerCase().trim()
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

  // 検索と並べ替えに使う名前。よみがなで引けて、小さいかな・のばす棒・中点の違いも気にしない
  const BIG = { ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ' };
  const loose = (s) => fold(s).replace(/[ァィゥェォッャュョヮ]/g, (c) => BIG[c]).replace(/[ー\-・\s]/g, '');
  const wordsOf = (name) => [...new Set([loose(name), loose(Yomi.read(name))])];
  // 名前に合う度合い。0 全部同じ・1 頭が同じ・2 途中にある・-1 合わない
  function match(words, typed) {
    const key = loose(typed);
    if (!key) return 2;
    return words.includes(key) ? 0 : words.some((w) => w.startsWith(key)) ? 1 : words.some((w) => w.includes(key)) ? 2 : -1;
  }
  // 五十音順。アルファベットで始まる名前は、いちばん後ろ
  const { compare } = new Intl.Collator('ja', { numeric: true }); // 並べ替えのたびに作ると、数百件で遅い
  const kana = new Map();
  const kanaOf = (name) => { if (!kana.has(name)) kana.set(name, [/^[a-z]/.test(fold(name)), Yomi.read(name)]); return kana.get(name); };
  const byName = (a, b) => { const [x, y] = [kanaOf(a.name), kanaOf(b.name)]; return x[0] - y[0] || compare(x[1], y[1]) || compare(a.name, b.name); };

  // 前の版で、よみがなで打って空のまま登録されたもの（「かみさま」など）を、本物（「神さま」）にまとめる
  function mergeBlank(db) {
    const made = new Set(db.recipes.map((r) => r.child));
    const isBlank = (m) => !m.family && !m.rank && !m.note && m.scout === undefined && !(m.places || []).length && !(m.skills || []).length && !(m.maybe || []).length && !made.has(m.id);
    const real = new Map(db.monsters.filter((m) => !isBlank(m)).map((m) => [loose(Yomi.read(m.name)), m.id]));
    const to = new Map(db.monsters.filter(isBlank).map((m) => [m.id, real.get(loose(Yomi.read(m.name)))]).filter(([, id]) => id));
    if (!to.size) return db;
    const move = (id) => to.get(id) || id;
    const each = (x) => ({ ...x, monster: move(x.monster) });
    const alike = (x) => JSON.stringify([x.monster, [...(x.skills || [])].sort()]);
    const targets = new Map(db.targets.map(each).map((t) => [alike(t), t]));
    const stock = new Map();
    db.stock.map(each).forEach((e) => { const had = stock.get(alike(e)); stock.set(alike(e), had ? { ...had, count: had.count + e.count } : e); });
    // 手順の途中の控えは、名前（id）だけ差し替えて続ける。空のものを作る手順だったなら、組み直す
    const swap = (x) => (x ? JSON.parse([...to].reduce((text, [old, id]) => text.split(old).join(id), JSON.stringify(x))) : x);
    const stale = [...to.keys()].some((id) => JSON.stringify([db.targets, db.trees, db.batch]).includes(id));
    return {
      ...db, monsters: db.monsters.filter((m) => !to.has(m.id)), recipes: db.recipes.map((r) => ({ ...r, parents: r.parents.map(move) })),
      targets: [...targets.values()], stock: [...stock.values()], met: [...new Set(db.met.map(move))], asked: [...new Set(db.asked.map(move))], trees: stale ? [] : db.trees, batch: stale ? null : db.batch, start: swap(db.start), choose: null,
    };
  }

  // ---- ブラウザの中への保存 ----

  // ?test を付けて開くと、ふだんの記録とは別の所に保存する（support/fresh.html から開く）
  const PLACE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test') ? 'dqm4-haigou-test' : 'dqm4-haigou';
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(PLACE, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  // 保存してあったものを、今の形にそろえる
  // 前の版の「確かめたかどうか」（metSeen・metChecked・verified）は使わない。確かめたものは、答えたことにする
  // ゲームのルールの設定と、手持ちの「使わない」の印も、いまはない
  const complete = ({ metChecked, metInit, metSeen, verified, ...data }) => {
    const { trees, stock, batch } = widen(data);
    const { mog, limited } = data.settings || {};
    return { ...empty(), ...(metSeen && { asked: metSeen }), ...data, settings: { ...(mog !== undefined && { mog }), ...(limited !== undefined && { limited }) }, trees, stock: stock.map(({ reserved, ...e }) => e), batch };
  };
  // 前の版の系統配合は、相手を「指定ランク以下」に絞っていた。続きの手順がそのまま使えるように、「どのランクでも」に読み替える
  const widen = ({ trees = [], stock = [], batch }) => JSON.parse(JSON.stringify({ trees, stock, batch: fixBatch(batch) }).replace(/any:<[A-Z]:/g, 'any:<X:'));
  // 前の版の段は { left: [{ key, count }], done: [{ child, count }] } だけ。残りの配合を引き継ぎ、済んだ分は数だけ残す
  function fixBatch(b) {
    if (!b) return null;
    if (Array.isArray(b.fuses) && Array.isArray(b.gather)) return b;
    if (!Array.isArray(b.left) || !Array.isArray(b.done)) return null;
    return { fuses: b.left.map((k) => ({ key: k.key, step: null, count: k.count, done: 0 })), gather: [], old: b.done.reduce((n, x) => n + x.count, 0) };
  }
  async function load() {
    const con = await open();
    return new Promise((resolve, reject) => {
      const req = con.transaction('kv').objectStore('kv').get('db');
      req.onsuccess = () => { con.close(); resolve(complete(req.result || {})); };
      req.onerror = () => { con.close(); reject(req.error); };
    });
  }
  async function save(db) {
    const con = await open();
    return new Promise((resolve, reject) => {
      const tx = con.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(db, 'db');
      tx.oncomplete = () => { con.close(); resolve(); };
      tx.onerror = () => { con.close(); reject(tx.error); };
    });
  }

  // ---- 書き出し・読み込み ----

  function checkFile(text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('このファイルは読み込めません'); }
    const lists = ['monsters', 'recipes', 'skills'];
    if (!data || typeof data !== 'object' || !lists.every((k) => Array.isArray(data[k]))) {
      throw new Error('DQM4 QuickMix で保存したファイルを選んでください');
    }
    const named = (x) => x && typeof x.id === 'string' && typeof x.name === 'string';
    if (!data.monsters.every(named) || !data.skills.every(named)
      || !data.recipes.every((r) => r && typeof r.child === 'string' && Array.isArray(r.parents))
      || !['targets', 'stock', 'met', 'asked', 'closed', 'trees', 'picks'].every((k) => data[k] === undefined || Array.isArray(data[k]))
      || ![...(data.targets || []), ...(data.stock || [])].every((x) => x && typeof x.monster === 'string' && x.count > 0)) {
      throw new Error('ファイルが壊れていて、読み込めません');
    }
    return complete(data);
  }

  // 「データだけ」の読み込み。手持ちと欲しいモンスターは今のものを残し、名前で結び直す
  function replaceData(db, file) {
    const monsters = [...file.monsters];
    const skills = [...file.skills];
    const remap = (list, old, prefix) => {
      const byName = new Map(list.map((x) => [fold(x.name), x.id]));
      const names = new Map(old.map((x) => [x.id, x]));
      return (id) => {
        const from = names.get(id);
        if (!from) return id;
        const key = fold(from.name);
        if (!byName.has(key)) {
          const copy = { ...from, id: list.some((x) => x.id === from.id) ? newId(prefix, list) : from.id };
          list.push(copy);
          byName.set(key, copy.id);
        }
        return byName.get(key);
      };
    };
    const skillId = remap(skills, db.skills, 's');
    const before = monsters.length;
    const plainId = remap(monsters, db.monsters, 'm');
    const monsterId = (id) => (id.startsWith('pair:')
      ? 'pair:' + id.slice(5).split('+').map(plainId).sort().join('+') : plainId(id));
    const move = (x) => ({ ...x, monster: monsterId(x.monster), skills: (x.skills || []).map(skillId) });
    const stock = db.stock.map(move);
    const targets = db.targets.map(move);
    for (let i = before; i < monsters.length; i++) {
      monsters[i] = { ...monsters[i], skills: (monsters[i].skills || []).map(skillId), maybe: (monsters[i].maybe || []).map(skillId) };
    }
    return {
      ...db, monsters, skills, recipes: file.recipes, stock, targets, met: db.met.map(plainId), asked: db.asked.map(plainId), trees: [], start: null,
      settings: file.settings, batch: null,
    };
  }

  // ---- 表の貼り付け ----

  const SCOUT_WORDS = { すぐ: 1, 面倒: 3, 大変: 10, かなり大変: 10, 不可: null, できない: null, '×': null };

  function parseScout(text) {
    const s = text.normalize('NFKC').trim();
    if (!s) return undefined;
    if (s in SCOUT_WORDS) return SCOUT_WORDS[s];
    if (s === 'x' || s === 'X') return null;
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  const rankOf = (text) => text.normalize('NFKC').trim().toUpperCase();
  const isRank = (text) => /^[GFEDCBASX]$/.test(rankOf(text));

  // 同じ配合かどうか。親の順番は問わない（4体配合も、4体の組み合わせ方を問わない）
  const splitPlaces = (text) => text.split(/[、\n]/).map((s) => s.trim()).filter(Boolean);
  const recipeKey = (r) => {
    const p = r.type === 'family' ? [...r.families, r.rank] : r.type === 'half' ? [...r.parents, ...r.families] : r.parents;
    return r.type + ':' + [...p].sort().join('*') + '>' + r.child;
  };

  function paste(db, kind, text) {
    const monsters = [...db.monsters];
    const skills = [...db.skills];
    const recipes = [...db.recipes];
    const keys = new Set(kind === 'recipes' ? recipes.map(recipeKey) : []);
    const errors = [];
    let added = 0, updated = 0;

    const finder = (list, prefix, make) => {
      const byName = new Map(list.map((x, i) => [fold(x.name), i]));
      return (name) => {
        const key = fold(name);
        if (byName.has(key)) return { i: byName.get(key), fresh: false };
        list.push({ id: newId(prefix, list), name: name.trim(), ...make });
        byName.set(key, list.length - 1);
        return { i: list.length - 1, fresh: true };
      };
    };
    const monster = finder(monsters, 'm', { skills: [] });
    const skill = finder(skills, 's', { from: [] });
    const skillIds = (cell) => cell.split(/[、/]/).map((s) => s.trim()).filter(Boolean).map((s) => skills[skill(s).i].id);

    const lines = text.split(/\r?\n/);
    lines.forEach((line, n) => {
      if (!line.trim()) return;
      const cells = line.split(line.includes('\t') ? '\t' : ',').map((c) => c.trim());
      if (n === 0 && ['名前', '子'].includes(cells[0])) return;
      const fail = (why) => errors.push(`${n + 1}行目: ${why}`);
      if (!cells[0]) { fail('名前がありません'); return; }

      if (kind === 'monsters') {
        const scout = parseScout(cells[3] || '');
        // 種類を取り違えた表（配合の表など）で、登録を壊さない
        if (cells[1] && !/系$/.test(cells[1])) { fail(`系統「${cells[1]}」が読めません（「◯◯系」と書く）`); return; }
        if (cells[2] && !isRank(cells[2])) { fail(`ランク「${cells[2]}」が読めません`); return; }
        if (Number.isNaN(scout)) { fail(`入手「${cells[3]}」が読めません`); return; }
        if (cells[8] && !['S', 'L'].includes(rankOf(cells[8]))) { fail(`サイズ「${cells[8]}」が読めません`); return; }
        const { i, fresh } = monster(cells[0]);
        const change = {};
        if (cells[1]) change.family = cells[1];
        if (cells[2]) change.rank = rankOf(cells[2]);
        if (scout !== undefined) change.scout = scout;
        if (cells[4]) change.skills = skillIds(cells[4]);
        if (cells[5]) change.places = splitPlaces(cells[5]);
        if (cells[6]) change.note = cells[6];
        if (cells[7]) change.maybe = skillIds(cells[7]);
        if (cells[8]) change.size = rankOf(cells[8]) === 'L' ? 'L' : ''; // 空なら S
        monsters[i] = { ...monsters[i], ...change };
        if (fresh) added++; else updated++;
      } else if (kind === 'recipes') {
        const parents = cells.slice(1).filter(Boolean);
        const letter = parents.slice(0, parents.length === 3 ? 2 : 4).find(isRank);
        if (letter) { fail(`親「${letter}」が読めません（ランクは「系統・系統・ランク」の最後に書く）`); return; }
        const family = parents.length === 3 && isRank(parents[2]);
        const odd = family && parents.slice(0, 2).find((x) => !/系$/.test(x));
        if (odd) { fail(`系統「${odd}」が読めません（「◯◯系」と書く）`); return; }
        // 「たけやりへい × ゾンビ系」のように、片方だけ系統のもの
        const side = parents.length === 2 ? parents.filter((x) => /系$/.test(x)) : [];
        if (side.length === 2) { fail('系統どうしの配合は「系統・系統・ランク」で書いてください'); return; }
        if (!family && parents.length !== 2 && parents.length !== 4) { fail('親は2体か4体、系統配合は「系統・系統・ランク」で書いてください'); return; }
        const id = (name) => monsters[monster(name).i].id;
        const r = family
          ? { type: 'family', parents: [], families: parents.slice(0, 2), rank: rankOf(parents[2]), child: id(cells[0]) }
          : side.length ? { type: 'half', parents: parents.filter((x) => x !== side[0]).map(id), families: side, child: id(cells[0]) }
          : { type: parents.length === 4 ? 'quad' : 'pair', parents: parents.map(id), child: id(cells[0]) };
        if (keys.has(recipeKey(r))) updated++;
        else { recipes.push({ id: newId('r', recipes), ...r }); keys.add(recipeKey(r)); added++; }
      } else {
        const max = (cells[2] || '').normalize('NFKC');
        if (max && !/^\d+$/.test(max)) { fail(`最大ポイント「${cells[2]}」が読めません`); return; }
        const { i, fresh } = skill(cells[0]);
        if (max) skills[i] = { ...skills[i], max: Number(max) };
        if (cells[1]) {
          const from = skillIds(cells[1]);
          skills[i] = { ...skills[i], from };
        }
        if (fresh) added++; else updated++;
      }
    });
    return { db: { ...db, monsters, skills, recipes }, added, updated, errors };
  }

  // 同梱のデータ（local-data.js）を足す。今ある登録・手持ちはそのまま残し、空いているところだけ埋める
  function addSeed(db, seed) {
    const again = Boolean(db.seeded);
    const skip = (key) => again && (seed.onlyFirst || []).includes(key); // はじめて入れるときだけの項目
    const a = paste(db, 'skills', seed.skills || '');
    const b = paste(a.db, 'monsters', seed.monsters);
    const c = paste(b.db, 'recipes', seed.recipes).db;
    const added = paste(c, 'recipes', (!skip('added') && seed.added) || '').db.recipes.slice(c.recipes.length); // この版で足した配合は、一度だけ足す
    const blank = (v) => v === undefined || v === '' || (Array.isArray(v) && !v.length);
    const keep = (list, old) => list.map((x) => {
      const mine = old.find((y) => y.id === x.id);
      return mine ? { ...x, ...Object.fromEntries(Object.entries(mine).filter(([, v]) => !blank(v))) } : x;
    });
    // 場所とランダムのスキルが増えたモンスターは、本人の分を残したまま足す
    const wider = new Set((seed.wider || []).map(fold));
    const join = (a, b) => [...new Set([...(a || []), ...(b || [])])];
    const widened = (list) => list.map((m) => {
      const x = wider.has(fold(m.name)) && c.monsters.find((y) => y.id === m.id);
      return x ? { ...m, places: join(m.places, x.places), maybe: join(m.maybe, x.maybe) } : m;
    });
    const goal = seed.target && c.monsters.find((m) => fold(m.name) === fold(seed.target));
    // 2回目から（データの更新）は、本人が消した配合や目標を戻さない
    const known = (id) => db.monsters.some((m) => m.id === id);
    // ただし、前の版のデータになかった種族を自分で登録して、作り方が空のままなら、その作り方は入れる
    const had = new Set((seed.had || []).map(fold));
    const filled = new Set(db.recipes.map((r) => r.child));
    const empties = new Set(seed.had ? db.monsters.filter((m) => !had.has(fold(m.name)) && !filled.has(m.id)).map((m) => m.id) : []);
    return {
      ...c, seeded: seed.id,
      monsters: widened(keep(c.monsters, db.monsters)), skills: keep(c.skills, db.skills),
      recipes: [...(again ? c.recipes.filter((r) => db.recipes.includes(r) || !known(r.child) || empties.has(r.child)) : c.recipes), ...added],
      settings: { ...seed.settings, ...db.settings },
      closed: [...new Set([...db.closed, ...((!skip('closed') && seed.closed) || [])])],
      targets: again || !goal || db.targets.some((t) => t.monster === goal.id)
        ? db.targets : [{ monster: goal.id, count: 1, skills: [] }, ...db.targets],
    };
  }

  return { empty, newId, fold, wordsOf, match, byName, mergeBlank, load, save, checkFile, replaceData, paste, addSeed, recipeKey, rankOf, isRank, splitPlaces };
});
