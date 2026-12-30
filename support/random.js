// ランダムなデータでの検証に使う道具（テストからだけ使う）
const assert = require('node:assert/strict');
const Engine = require('../engine.js');

const UNKNOWN = 1e4;
const RANKS = ['F', 'E', 'D'];
const FAMILIES = ['甲系', '乙系'];
// 4体配合の分け方
const splits = ([a, b, c, e]) => [[a, b, c, e], [a, c, b, e], [a, e, b, c]];
// 系統配合の親として正しいか（片方が指定ランク。もう片方のランクは問わない）。kinds = { family, rank, upTo }
function familyFits(recipe, x, y) {
  const no = (k) => Engine.RANKS.indexOf(k.rank);
  const top = Engine.RANKS.indexOf(recipe.rank);
  const ok = (p, q) => p.family === recipe.families[0] && q.family === recipe.families[1]
    && ((no(p) === top && !p.upTo) || (no(q) === top && !q.upTo));
  return ok(x, y) || ok(y, x);
}
const kindOf = (d, id) => {
  if (!Engine.isAny(id)) return d.monsters.find((m) => m.id === id) || {};
  const { family, rank, exact } = Engine.parseAny(id);
  return { family, rank, upTo: !exact };
};
// Lサイズか。4体配合の途中の子（'~A~B' か 'pair:A+B'）は、両親とも L のときだけ L
function isLarge(d, id) {
  const m = d.monsters.find((x) => x.id === id);
  if (m) return m.size === 'L';
  const parents = id.startsWith('pair:') ? id.slice(5).split('+') : id.split('~').filter(Boolean);
  return parents.length === 2 && parents.every((x) => isLarge(d, x));
}
const slotsOf = (d, id) => { const s = { ...Engine.DEFAULT_SETTINGS, ...d.settings }; return isLarge(d, id) ? s.skillSlotsLarge : s.skillSlots; };
const setKey = (list) => [...new Set(list)].sort().join(',');

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCase(seed, withStock) {
  const r = rng(seed);
  const int = (n) => Math.floor(r() * n);
  const N = 4 + int(4);
  const ids = Array.from({ length: N }, (_, i) => 'm' + i);
  const pick = () => ids[int(N)];
  const skills = [{ id: 's0', from: [] }, { id: 's1', from: [] }];
  if (r() < 0.5) skills.push({ id: 's2', from: r() < 0.5 ? ['s0', 's1'] : ['s0'] });
  if (skills.length > 2 && r() < 0.4) skills.push({ id: 's3', from: ['s2'] });
  const some = (p) => skills.filter(() => r() < p).map((s) => s.id);
  const settings = { skillSlots: 1 + int(3), canKeepParentSpecies: r() < 0.6 };
  const big = rng(seed + 5e6);
  settings.skillSlotsLarge = settings.skillSlots + (big() < 0.7 ? 1 : 0);
  const size = new Map(ids.map((id) => [id, big() < 0.35 ? 'L' : '']));
  return {
    monsters: ids.map((id) => ({
      id, size: size.get(id), scout: r() < 0.6 ? [1, 3, 10][int(3)] : null, skills: some(0.2), maybe: some(0.15),
      family: FAMILIES[int(2)], rank: RANKS[int(3)], places: [0, 1, 2].filter(() => r() < 0.4).map((n) => `場所${n}（夜）`),
    })),
    recipes: Array.from({ length: 3 + int(6) }, () => {
      const kind = r();
      if (kind < 0.2) return { type: 'quad', parents: [pick(), pick(), pick(), pick()], child: pick() };
      if (kind < 0.4) return { type: 'family', parents: [], families: [FAMILIES[int(2)], FAMILIES[int(2)]], rank: RANKS[int(3)], child: pick() };
      return { type: 'pair', parents: [pick(), pick()], child: pick() };
    }),
    skills,
    stock: withStock
      ? Array.from({ length: 1 + int(2) }, () => ({ monster: pick(), count: 1 + int(2), skills: some(0.3) }))
      : [],
    targets: [{ monster: pick(), count: 1, skills: some(0.3).slice(0, settings.skillSlots) }],
    settings,
  };
}

// モグダンジョンがあるときの正しい最小値（手持ち・スキル・系統配合なし）。種族ごとに「捕まえるか、どの配合で作るか」を全部試す。
// 2体目からは1体の手間で捕まるので、同じ種族を2回作ることはない
function bruteMog(d) {
  const recipes = new Map(d.monsters.map((m) => [m.id, d.recipes.filter((x) => x.child === m.id)]));
  const closed = new Set(d.monsters.filter((m) => m.places.length && m.places.every((p) => Engine.isClosed(p, d.closed))).map((m) => m.id));
  const catchable = (m) => m.scout !== null && !closed.has(m.id);
  const options = d.monsters.map((m) => (d.met.includes(m.id) ? ['met'] : [...(catchable(m) ? ['catch'] : []), ...recipes.get(m.id), ...(!catchable(m) && !recipes.get(m.id).length ? ['unknown'] : [])]));
  let best = Infinity;
  const pick = new Map();
  const total = () => {
    const got = new Set(d.met);
    const making = new Set();
    const make = (id) => { // 1体手に入れる手間
      if (got.has(id)) return Engine.MOG_EFFORT;
      const how = pick.get(id);
      if (how === 'unknown') return UNKNOWN;
      if (how === 'catch') { got.add(id); return d.monsters.find((m) => m.id === id).scout; }
      if (making.has(id)) return Infinity;
      making.add(id);
      let cost = 0;
      for (const p of how.parents) cost += make(p);
      making.delete(id);
      got.add(id);
      return cost;
    };
    return make(d.targets[0].monster);
  };
  const walk = (i) => {
    if (i === options.length) { best = Math.min(best, total()); return; }
    for (const o of options[i]) { pick.set(d.monsters[i].id, o); walk(i + 1); }
  };
  walk(0);
  return best === Infinity ? null : best;
}

const effort = (d, r) => [
  ...r.collect.map((c) => (Engine.isAny(c.monster) ? Engine.ANY_EFFORT * c.count
    : d.monsters.find((m) => m.id === c.monster).scout * (c.count - (c.mog || 0)) + Engine.MOG_EFFORT * (c.mog || 0) + (c.skills.length ? Engine.MAYBE_EFFORT * c.count : 0))),
  ...r.unregistered.map((c) => UNKNOWN * c.count),
].reduce((a, b) => a + b, 0);

// 子の候補に出るスキル: 両親のスキル、それを材料にした上位スキル（1段だけ）、子が最初から持つスキル
const candidates = (d, parents, own) => [...new Set([
  ...parents, ...d.skills.filter((u) => u.from.length && u.from.every((f) => parents.includes(f))).map((u) => u.id), ...own,
])];

// engine.js とは別のやり方で正しい最小値を求める（起こりうる組み合わせを全部試し、変化がなくなるまで続ける）。
// 状態 = 種族 + スキル + どの手持ちを何体使ったか
function bruteForce(d) {
  const fusions = new Map(); // 'a|b' -> 子
  const link = (a, b, c) => {
    for (const k of new Set([a + '|' + b, b + '|' + a])) fusions.set(k, [...(fusions.get(k) || []), c]);
  };
  const someone = []; // どれでもよい1体（'~' で始まる種族）
  for (const x of d.recipes) {
    if (x.type === 'pair') link(...x.parents, x.child);
    else if (x.type === 'quad') {
      for (const [a, b, c, e] of splits(x.parents)) {
        link(a, b, `~${a}~${b}`);
        link(c, e, `~${c}~${e}`);
        link(`~${a}~${b}`, `~${c}~${e}`, x.child);
      }
    } else {
      for (const family of x.families) {
        for (const upTo of [true, false]) {
          const id = `~${family}${x.rank}${upTo}`;
          if (!someone.some((k) => k.id === id)) someone.push({ id, family, rank: x.rank, upTo });
        }
      }
    }
  }
  const kinds = [...d.monsters, ...someone];
  for (const x of d.recipes.filter((q) => q.type === 'family')) {
    kinds.forEach((p, i) => kinds.slice(i).forEach((q) => { if (familyFits(x, p, q)) link(p.id, q.id, x.child); }));
  }
  // スキルはビットで持つ
  const no = new Map(d.skills.map((s, i) => [s.id, 1 << i]));
  const mask = (list) => list.reduce((m, s) => m | no.get(s), 0);
  const size = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
  const uppers = d.skills.filter((s) => s.from.length).map((s) => [no.get(s.id), mask(s.from)]);
  const own = new Map(d.monsters.map((m) => [m.id, mask(m.skills)]));
  const bred = new Set(d.recipes.map((x) => x.child));
  const zero = d.stock.map(() => 0);
  const alive = new Map(kinds.map((k) => [k.id, []])); // 種族ごとの、調べる意味のある状態
  const queue = [];
  // 同じ種族で、スキルが同じか多く、使った手持ちも手間も同じか少ないものがあれば、調べなくても答えは変わらない
  const covers = (a, b) => a.cost <= b.cost && (a.skills & b.skills) === b.skills && a.used.every((n, i) => n <= b.used[i]);
  const put = (sp, skills, used, cost) => {
    const list = alive.get(sp) || [];
    const item = { sp, skills, used, cost, dead: false };
    if (list.some((o) => covers(o, item))) return;
    alive.set(sp, [...list.filter((o) => { o.dead = covers(item, o); return !o.dead; }), item]);
    queue.push(item);
  };
  const childSets = new Map();
  const childSkills = (parents, mine, slots) => {
    const k = (parents * 64 + mine) * 8 + slots;
    if (!childSets.has(k)) {
      const all = uppers.reduce((m, [bit, from]) => ((parents & from) === from ? m | bit : m), parents | mine);
      const subs = [];
      for (let s = all; ; s = (s - 1) & all) { if (size(s) <= slots) subs.push(s); if (!s) break; }
      childSets.set(k, subs.sort((x, y) => size(y) - size(x)));
    }
    return childSets.get(k);
  };

  for (const m of d.monsters) {
    const mine = own.get(m.id);
    if (m.scout !== null) {
      put(m.id, mine, zero, m.scout);
      for (const s of m.maybe) if (!m.skills.includes(s)) put(m.id, mine | no.get(s), zero, m.scout + Engine.MAYBE_EFFORT);
    } else if (!bred.has(m.id)) put(m.id, mine, zero, UNKNOWN);
  }
  for (const k of someone) put(k.id, 0, zero, Engine.ANY_EFFORT);
  d.stock.forEach((e, i) => put(e.monster, mask(e.skills), zero.map((_, j) => (i === j ? 1 : 0)), 0));

  for (let at = 0; at < queue.length; at++) {
    const x = queue[at];
    if (x.dead) continue;
    for (const [sp, list] of [...alive]) {
      const children = new Set(fusions.get(x.sp + '|' + sp));
      if (d.settings.canKeepParentSpecies && x.sp[0] !== '~' && sp[0] !== '~') children.add(x.sp).add(sp);
      if (!children.size) continue;
      for (const y of list) {
        const used = x.used.map((n, i) => n + y.used[i]);
        if (used.some((n, i) => n > d.stock[i].count)) continue;
        for (const c of children) for (const s of childSkills(x.skills | y.skills, own.get(c) || 0, slotsOf(d, c))) put(c, s, used, x.cost + y.cost);
      }
    }
  }
  const t = d.targets[0];
  const want = mask(t.skills);
  const goals = (alive.get(t.monster) || []).filter((x) => (x.skills & want) === want);
  return goals.length ? Math.min(...goals.map((g) => g.cost)) : null;
}

// モグダンジョンがあるとき、欲しいモンスターがそもそも作れるか（手間は数えない）。
// 手に入る「種族＋スキル」を、増えなくなるまで足していく。一度でも手に入った種族は、ランダムなスキルを持つ個体も捕まえられる
function canReach(d) {
  const kinds = new Map(d.monsters.map((m) => [m.id, m]));
  const have = new Map(); // '種族|スキル' -> { sp, skills }
  let grew = true;
  const put = (sp, skills) => {
    const k = `${sp}|${setKey(skills)}`;
    if (have.has(k)) return;
    have.set(k, { sp, skills: [...new Set(skills)] });
    grew = true;
  };
  const shut = (m) => m.places.length && m.places.every((p) => Engine.isClosed(p, d.closed || []));
  const catchIt = (m) => { put(m.id, m.skills); m.maybe.forEach((s) => put(m.id, [...m.skills, s])); };
  for (const m of d.monsters) if ((m.scout !== null && !shut(m)) || d.met.includes(m.id)) catchIt(m); // 入手方法が未登録のものは、当てにしない
  d.stock.forEach((e) => put(e.monster, e.skills));
  const subsets = (all, id) => all.reduce((acc, x) => [...acc, ...acc.map((a) => [...a, x])], [[]]).filter((s) => s.length <= slotsOf(d, id));
  while (grew) {
    grew = false;
    const now = [...have.values()];
    for (const sp of new Set(now.map((x) => x.sp))) if (kinds.has(sp)) catchIt(kinds.get(sp));
    const any = (k) => ({ sp: '', skills: [], ...k }); // 系統配合の枠は、登録がなくても埋まる
    for (const r of d.recipes) {
      const pairs = [];
      if (r.type === 'pair') pairs.push(r.parents);
      else if (r.type === 'quad') for (const [a, b, c, e] of splits(r.parents)) { pairs.push([a, b, `~${a}~${b}`], [c, e, `~${c}~${e}`], [`~${a}~${b}`, `~${c}~${e}`]); }
      for (const [a, b, mid] of pairs) {
        for (const x of now.filter((q) => q.sp === a)) for (const y of now.filter((q) => q.sp === b)) {
          for (const s of subsets(candidates(d, [...x.skills, ...y.skills], mid ? [] : kinds.get(r.child).skills), mid || r.child)) put(mid || r.child, s);
        }
      }
      if (r.type === 'family') {
        const fill = (f, upTo) => [any({ family: f, rank: r.rank, upTo }), ...now.filter((q) => kinds.has(q.sp)).map((q) => ({ ...kindOf(d, q.sp), ...q }))];
        for (const x of [...fill(r.families[0], true), ...fill(r.families[0], false)]) for (const y of [...fill(r.families[1], true), ...fill(r.families[1], false)]) {
          if (familyFits(r, x, y)) for (const s of subsets(candidates(d, [...x.skills, ...y.skills], kinds.get(r.child).skills), r.child)) put(r.child, s);
        }
      }
    }
    if (d.settings.canKeepParentSpecies) {
      const real = now.filter((q) => kinds.has(q.sp));
      for (const x of real) for (const y of real) for (const s of subsets(candidates(d, [...x.skills, ...y.skills], kinds.get(x.sp).skills), x.sp)) put(x.sp, s);
    }
  }
  return d.targets.every((t) => [...have.values()].some((x) => x.sp === t.monster && t.skills.every((s) => x.skills.includes(s))));
}

// 先に作っておく予備（spare）のうち、材料に使わずに残るもの
function leftSpares(r) {
  const uses = (t, id) => (t.source === 'fuse' && !t.parents.length && t.monster === id) || t.parents.some((p) => uses(p, id));
  return r.trees.filter((t) => t.spare && !r.trees.some((x) => uses(x, t.monster))).map((t) => ({ monster: t.monster, skills: [] }));
}

// 出てきた手順を上から実際にやってみて、材料が足りるか・ルールどおりかを確かめる
function simulate(d, r) {
  const settings = { ...Engine.DEFAULT_SETTINGS, ...d.settings };
  const bag = [];
  const own = (id) => (d.monsters.find((m) => m.id === id) || { skills: [] }).skills;
  // モグダンジョンで捕まえる分は、その種族を一度仲間にしてからでないと使えない
  const met = new Set([...(d.met || []), ...d.stock.map((e) => e.monster)]);
  const again = [];
  for (const c of [...r.collect, ...r.unregistered]) {
    const lucky = c.skills || [];
    assert.ok(lucky.length <= 1 && lucky.every((s) => d.monsters.find((m) => m.id === c.monster).maybe.includes(s)), '持っていないスキルを期待している');
    for (let i = 0; i < c.count; i++) (i < (c.mog || 0) ? again : bag).push({ monster: c.monster, skills: [...own(c.monster), ...lucky] });
    if (c.count > (c.mog || 0)) met.add(c.monster);
  }
  // 入手方法が分からないもの（unregistered）は当てにせず、先に手に入れてからの扱いにする
  const early = new Set([...(d.met || []), ...d.stock.map((e) => e.monster), ...r.collect.filter((c) => c.count > (c.mog || 0)).map((c) => c.monster)]);
  for (const c of r.collect) assert.equal(c.after, !early.has(c.monster), '「作ったあと」の印が違う');
  assert.ok(!again.length || settings.mog, 'モグダンジョンを使わない設定なのに使っている');
  // 道順は、狙ったスキルごとに目標のモンスターで終わる
  for (const x of r.routes) {
    const last = x.lines[0].at(-1);
    assert.deepEqual([last.monster, last.skill], [x.target, x.skill], '道順の終わりが目標ではない');
    assert.ok(x.lines.every((line) => ['own', 'lucky', 'stock'].includes(line[0].how)), '道順の始まりがおかしい');
  }
  for (const c of r.useStock) {
    const have = d.stock.filter((e) => e.monster === c.monster && setKey(e.skills) === setKey(c.skills)).reduce((n, e) => n + e.count, 0);
    assert.ok(c.count <= have, '手持ちより多く使っている');
    for (let i = 0; i < c.count; i++) bag.push({ monster: c.monster, skills: c.skills });
  }
  // 部品ごとの手順は、全体の手順と同じ回数になる
  assert.equal(r.parts.reduce((n, p) => n + p.fusionCount, 0), r.fusionCount, '部品ごとの手順の合計が合わない');
  for (const c of r.collect) {
    const places = Engine.isAny(c.monster) ? [] : d.monsters.find((m) => m.id === c.monster).places || [];
    assert.ok(c.place ? places.map(Engine.placeName).includes(c.place) : !places.length || c.mog === c.count, '捕まえる場所が違う');
    assert.ok(!c.place || !Engine.isClosed(c.place, d.closed || []), 'まだ行けない場所で捕まえようとしている');
  }
  const take = (p) => {
    const same = (b) => b.monster === p.monster && setKey(b.skills) === setKey(p.unit);
    if (!bag.some(same) && met.has(p.monster) && again.some(same)) bag.push(...again.splice(again.findIndex(same), 1));
    const i = bag.findIndex(same);
    assert.ok(i >= 0, `材料がない: ${p.monster}`);
    assert.ok(p.skills.every((s) => bag[i].skills.includes(s)), '材料が必要なスキルを持っていない');
    return bag.splice(i, 1)[0];
  };
  for (const s of r.steps) {
    for (let i = 0; i < s.count; i++) {
      const [x, y] = s.parents.map(take);
      const pool = candidates(d, [...x.skills, ...y.skills], own(s.child));
      assert.ok(s.skills.every((k) => pool.includes(k)), '親にないスキルを継承している');
      assert.ok(s.skills.length <= slotsOf(d, s.child), '持てる数を超えている');
      const ids = [x.monster, y.monster].sort().join('+');
      const listed = d.recipes.some((q) => {
        if (q.child !== s.child) return false;
        if (q.type === 'family') return familyFits(q, kindOf(d, x.monster), kindOf(d, y.monster));
        if (q.type === 'half') {
          return [[x, y], [y, x]].some(([a, b]) => a.monster === q.parents[0] && kindOf(d, b.monster).family === q.families[0]);
        }
        if (q.type === 'pair') return ids === [...q.parents].sort().join('+');
        return splits(q.parents).some(([a, b, c, e]) => ids === [Engine.pairId(a, b), Engine.pairId(c, e)].sort().join('+'));
      });
      const ok = Engine.isPair(s.child) ? s.child === 'pair:' + ids
        : listed || (settings.canKeepParentSpecies && (s.child === x.monster || s.child === y.monster));
      assert.ok(ok, `登録にない配合: ${ids} → ${s.child}`);
      bag.push({ monster: s.child, skills: s.skills });
      met.add(s.child);
    }
  }
  // 目標そのものを捕まえ直せる場合
  for (const x of again.splice(0)) (met.has(x.monster) && d.targets.some((t) => t.monster === x.monster) ? bag : again).push(x);
  const all = r.trees.filter((t) => t.spare);
  assert.ok(all.every((x) => settings.mog && !(d.met || []).includes(x.monster) && r.collect.some((c) => c.monster === x.monster)), '要らない予備を作っている');
  const spares = leftSpares(r);
  const goals = [...d.targets.flatMap((t) => Array.from({ length: t.count }, () => t)), ...spares]
    .sort((a, b) => (b.skills || []).length - (a.skills || []).length);
  for (const t of goals) {
    const fit = bag.filter((b) => b.monster === t.monster && (t.skills || []).every((s) => b.skills.includes(s)))
      .sort((a, b) => a.skills.length - b.skills.length)[0];
    assert.ok(fit, `欲しいモンスターができていない: ${t.monster}`);
    bag.splice(bag.indexOf(fit), 1);
  }
  assert.equal(bag.length + again.length, 0, '余りが出ている');
}

module.exports = { rng, randomCase, bruteForce, bruteMog, canReach, simulate, leftSpares, effort };
