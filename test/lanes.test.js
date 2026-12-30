// 目標が2つ以上あるとき、いまの段と残りの段を、目標ごとの木に分ける
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { rng } = require('../support/random.js');
const { mogCase } = require('../support/checks.js');
const { skip, THREE, firstMet, start, nameIn } = require('../support/local.js');

const plan = (d, steady) => {
  const r = Engine.plan({ ...d, prev: d.trees, steady });
  const x = Engine.follow(r, { batch: d.batch, stock: d.stock, steady });
  const { round = 0 } = d.start || {};
  return { r, rounds: x.rounds, d: JSON.parse(JSON.stringify({ ...d, batch: x.batch, trees: r.trees, start: { round: round + (x.over ? 1 : 0), log: [] } })) };
};
const nodes = (list) => list.flatMap((n) => [n, ...nodes(n.parents)]);
const look = (d) => JSON.stringify([d.batch.gather, d.batch.ahead, [...d.stock].sort((a, b) => (a.monster + a.skills < b.monster + b.skills ? -1 : 1)), [...new Set([...d.met, ...d.stock.map((e) => e.monster)])].sort()]);

test('ランダムなデータ: どの配合も素材も、どれか1つの目標に1回だけ入る。押した素材にだけ印が付き、最後まで進める', (t) => {
  const seen = { plans: 0, presses: 0, off: 0, moved: 0, other: 0, fused: 0, strayed: 0, spare: 0, count: 0, lost: 0 };
  const flat = (lanes) => lanes.flatMap((x) => nodes(x.roots));
  const marked = (lanes) => new Map(flat(lanes).map((x) => [x.id, Boolean(x.step ? x.done : x.have)]));
  for (let seed = 51000; seed < 51500; seed++) {
    const first = mogCase(seed, seed % 2 === 0);
    first.settings.canKeepParentSpecies = true;
    if (seed % 3 === 0) first.settings.mog = false;
    first.targets.push({ monster: first.monsters[seed % first.monsters.length].id, count: 1 + (seed % 5 === 0), skills: [] });
    let { r, rounds, d } = plan({ ...first, batch: null, trees: [], picks: [], met: first.met || [] }, false);
    if (r.problems.length || !r.steps.length) continue;
    seen.plans++;
    const random = rng(seed * 11);
    const pick = (list) => list[Math.floor(random() * list.length)];
    for (let n = 0; d.batch; n++) {
      const why = `seed ${seed} ${n}回目`;
      assert.ok(n < 400, `${why}: 終わらない`);
      const lanes = Engine.lanes(d, rounds, r.trees);
      assert.equal(lanes.length, d.targets.length);
      const all = lanes.flatMap((x) => nodes(x.roots));
      const works = all.filter((x) => x.step);
      const leaves = lanes.flatMap((x) => x.leaves);
      assert.equal(new Set(all.map((x) => x.id)).size, all.length, `${why}: 名前が重なっている`);
      assert.equal(works.length, [...d.batch.fuses, ...rounds.slice(1).flat()].reduce((m, x) => m + x.count, 0), `${why}: 配合の数が合わない`);
      d.batch.fuses.forEach((f, at) => assert.deepEqual([works.filter((x) => x.at === at).length, works.filter((x) => x.at === at && x.done).length], [f.count, f.done], `${why}: いまの段の配合`));
      assert.ok(works.every((x) => x.parents.length === 2 && x.parents.every((p) => (p.step ? p.no < x.no : p.no === x.no))), `${why}: 親が、前の段までにそろわない`);
      lanes.forEach((x, i) => d.targets.slice(i, i + 1).forEach((g) => assert.ok(x.roots.filter((y) => y.root).length === g.count && x.roots.filter((y) => y.root).every((y) => y.monster === g.monster), `${why}: 目標が根にない`)));
      const wait = leaves.filter((x) => !x.have).length + lanes.flatMap((x) => x.roots).filter((x) => !x.step && !x.have).length;
      if (wait !== r.collectCount) seen.off++;
      seen.presses++;
      if (lanes.flatMap((x) => x.roots).filter((x) => x.spare && x.no > d.start.round + 1).length > r.trees.filter((x) => x.spare).length) seen.spare++; // 行き場のない配合
      const here = leaves.filter((x) => x.no === d.start.round + 1 && (x.used ? x.from.how !== 'stock' : !x.own));
      if (here.length < d.batch.gather.reduce((m, x) => m + x.need, 0)) seen.count++;
      const before = marked(lanes);
      const goals = lanes.flatMap((x) => x.roots).filter((x) => !x.step && x.have).length;
      const can = leaves.filter((x) => !x.have && !(x.no > d.start.round + 1 && x.from.source === 'mog' && !d.met.includes(x.monster)));
      const left = works.filter((x) => x.at >= 0 && !x.done);
      if (can.length && random() < 0.6) {
        const x = pick(can);
        const next = { ...d, ...Engine.catchLeaf(d, x, lanes) };
        const mid = Engine.lanes(next, rounds, r.trees);
        const ticked = flat(mid).find((y) => y.id === x.id);
        assert.ok(ticked.have, `${why}: 押した素材に印が付かない`);
        assert.ok(flat(mid).every((y) => y.id === x.id || Boolean(y.step ? y.done : y.have) === before.get(y.id)), `${why}: 押していない札が変わった`);
        const back = { ...next, ...Engine.uncatchLeaf(next, ticked, mid) };
        assert.ok(flat(Engine.lanes(back, rounds, r.trees)).every((y) => Boolean(y.step ? y.done : y.have) === before.get(y.id)), `${why}: 取り消すと、ほかの札が変わる`);
        if (!leaves.some((y) => y !== x && y.have && !y.used && y.monster === x.monster)) assert.equal(look(back), look(d), `${why}: 取り消しても元に戻らない`);
        ({ r, rounds, d } = plan(next, true));
        const after = Engine.lanes(d, rounds, r.trees);
        if (!marked(after).get(x.id)) seen.moved++;
        else if (flat(after).some((y) => y.id !== x.id && before.has(y.id) && Boolean(y.step ? y.done : y.have) !== before.get(y.id))) seen.other++;
      } else {
        const x = pick(left);
        const round = d.start.round;
        seen.fused++;
        ({ r, rounds, d } = plan({ ...d, ...Engine.fuseNodes(d, [x], lanes) }, true));
        if (!d.batch) continue;
        const after = Engine.lanes(d, rounds, r.trees);
        if (d.start.round === round && !marked(after).get(x.id)) seen.strayed++;
        if (after.flatMap((y) => y.roots).filter((y) => !y.step && y.have).length < goals) seen.lost++; // できあがった目標を、素材に使ってしまった
      }
    }
    for (const x of d.targets) assert.ok(r.collectCount || d.stock.some((e) => e.monster === x.monster), `seed ${seed}: 目標ができていない`);
  }
  t.diagnostic(`${seen.plans}件、${seen.presses}回押した。残りの数が違う ${seen.off}、印が動いた ${seen.moved}、ほかの印が動いた ${seen.other}。配合 ${seen.fused}回、ほかの札に付いた ${seen.strayed}、目標が消えた ${seen.lost}。行き場のない配合 ${seen.spare}、見出しの数が足りない ${seen.count}`);
  assert.ok(seen.plans > 150);
  assert.ok(seen.off / seen.presses < 0.01); // この段でできたばかりの子を使う手順に変わると、まれに1体余分に出る（checks.js の extra と同じ）
  assert.ok((seen.moved + seen.other + seen.strayed) / seen.presses < 0.01); // 計算し直すと、まれに別の作り方に替わる
  assert.equal(seen.lost, 0);
});

test('実データ: サージタウスとキラーマジンガを並べると、どちらにも1段目からやることがある', { skip }, () => {
  for (const [skills, collect, fusions] of [[[], 15, 13], [THREE, 17, 15]]) {
    const one = start({ skills });
    const other = one.monsters.find((m) => m.name === 'キラーマジンガ').id;
    const met = firstMet(one).filter((x) => x !== other);
    for (const flip of [false, true]) { // 目標を足した順には関係しない
      const targets = [one.targets[0], { ...one.targets[0], monster: other }];
      const { r, rounds, d } = plan({ ...one, met, targets: flip ? targets.reverse() : targets }, false);
      assert.deepEqual([r.collectCount, r.fusionCount, rounds.length], [collect, fusions, 5]);
      const lanes = Engine.lanes(d, rounds, r.trees);
      const work = (lane, no) => nodes(lane.roots).filter((x) => x.step && x.no === no).length;
      const small = lanes[flip ? 0 : 1];
      assert.ok(lanes.every((x) => work(x, 1) > 0 && work(x, 2) > 0), '片方の目標が、先の段まで待つ');
      assert.ok([3, 4].includes(small.roots[0].no), 'キラーマジンガのできる段');
      assert.equal(nameIn(d)(small.roots[0].monster), 'キラーマジンガ');
    }
  }
});

test('前の版の手順（目標を足した順に決めたもの）から続けても、残りの手間は変わらない', { skip }, () => {
  const one = start();
  const other = one.monsters.find((m) => m.name === 'キラーマジンガ').id;
  const targets = [one.targets[0], { ...one.targets[0], monster: other }];
  const d = { ...one, met: firstMet(one).filter((x) => x !== other), targets };
  const now = Engine.plan(d);
  // 前の版の形: キラーマシン2 をサージタウス側で作り、キラーマジンガ側は捕まえ直す
  const [small, large] = now.trees;
  const id = one.monsters.find((m) => m.name === 'キラーマシン2').id;
  const find = (t) => t.parents.flatMap((p) => (p.monster === id ? [[t, p]] : find(p)));
  const old = JSON.parse(JSON.stringify([large, small]));
  const [[a, x]] = find(old[0]), [[b, y]] = find(old[1]);
  a.parents[a.parents.indexOf(x)] = y;
  b.parents[b.parents.indexOf(y)] = x;
  const kept = Engine.plan({ ...d, prev: old, steady: true });
  const moved = Engine.plan({ ...d, prev: old, steady: true, regroup: true });
  for (const r of [kept, moved]) assert.deepEqual([r.collectCount, r.fusionCount], [15, 13]);
  assert.equal(kept.trees[0].monster, large.monster);
  assert.equal(JSON.stringify(moved.trees), JSON.stringify(now.trees));
});

test('実データ: 押した札だけが変わる。先の段で捕まえた印は残り、もういるものは押した木に使う', { skip }, () => {
  const one = start();
  const id = (n) => one.monsters.find((m) => m.name === n).id;
  const goal = (n) => ({ monster: id(n), count: 1, skills: [] });
  const begin = (names, more = {}) => plan({ ...one, met: firstMet(one), targets: names.map(goal), picks: [], ...more }, false);
  const flat = (lanes) => lanes.flatMap((x) => nodes(x.roots));
  const see = ({ d, rounds, r }) => Engine.lanes(d, rounds, r.trees);
  const press = (at, make) => plan({ ...at.d, ...make(at.d, see(at)) }, true);
  const finish = (d, lanes) => Engine.fuseNodes(d, flat(lanes).filter((x) => x.step && x.at >= 0 && !x.done), lanes);
  const on = (at, n) => flat(see(at)).filter((x) => !x.step && x.monster === id(n) && x.have).map((x) => x.id);

  // 先の段の素材を先に捕まえて、1段目を終える
  const first = begin(['サージタウス', 'キラーマジンガ']);
  for (const x of flat(see(first)).filter((y) => !y.step && y.monster === id('キラーマシン'))) {
    const later = press(press(first, (d, lanes) => Engine.catchLeaf(d, x, lanes)), finish);
    assert.equal(later.d.start.round, 1);
    assert.deepEqual(on(later, 'キラーマシン'), [x.id]);
  }
  // いまの段と先の段の両方で使う素材。先の段の分だけ捕まえて段を終えても、その印は残る
  let at = begin(['バズズ', 'バラモス']);
  const ahead = flat(see(at)).find((y) => !y.step && y.monster === id('ヘルビースト') && y.no === 2);
  at = press(at, (d, lanes) => Engine.catchLeaf(d, ahead, lanes));
  assert.deepEqual(on(at, 'ヘルビースト'), [ahead.id]);
  assert.deepEqual(on(press(at, finish), 'ヘルビースト'), [ahead.id]);
  // できあがった目標は、同じ種類の素材に使わない
  at = begin(['サージタウス', 'キラーマシン']);
  at = press(at, (d, lanes) => Engine.catchLeaf(d, lanes[1].roots[0], lanes));
  for (let i = 0; i < 2; i++) at = press(at, finish);
  assert.ok(see(at)[1].roots[0].have, '目標のキラーマシンが消えた');
  // モグダンジョンなし。もういるものは、押した木に使う
  for (const lane of [0, 1]) {
    const none = begin(['サージタウス', 'キラーマジンガ'], { settings: { ...one.settings, mog: false } });
    const size = (x) => see(x).map((y) => nodes(y.roots).length);
    const x = nodes(see(none)[lane].roots).find((y) => y.step && y.monster === id('ヘルクラッシャー'));
    const { skills } = one.monsters.find((m) => m.id === x.monster);
    const r = Engine.plan({ ...none.d, stock: [{ monster: x.monster, count: 1, skills }], prev: none.d.trees, first: lane });
    const next = { r, ...Engine.follow(r, { batch: null, stock: [{ monster: x.monster, count: 1, skills }], steady: false }) };
    next.d = { ...none.d, batch: next.batch, stock: [{ monster: x.monster, count: 1, skills }], picks: [x.id] };
    const [a, b] = [size(none), size(next)];
    assert.ok(b[lane] < a[lane] && b[1 - lane] === a[1 - lane], `${lane}: ${a} → ${b}`);
  }
});
