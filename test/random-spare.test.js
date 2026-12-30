// 予備（先に1体だけ作っておき、スキル持ちをモグダンジョンで捕まえられるようにする手順）を使う場面だけを集めて、最後まで進める
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { mogCase, playStages } = require('../support/checks.js');
const { rng, simulate, leftSpares } = require('../support/random.js');

// 野生では捕まえられないものと、たまにスキルを持つものを増やして、予備が要る場面を出やすくする
function spareCase(seed) {
  const d = mogCase(seed, seed % 2 === 0);
  const r = rng(seed + 9);
  Object.assign(d.settings, { mog: true, canKeepParentSpecies: true });
  d.closed = ['場所0', '場所1', '場所2'];
  d.monsters = d.monsters.map((m) => ({
    ...m, maybe: [...new Set([...m.maybe, ...d.skills.filter(() => r() < 0.3).map((s) => s.id)])], places: r() < 0.5 ? [] : m.places,
  }));
  if (seed % 4 === 0) d.targets.push({ monster: d.monsters[seed % d.monsters.length].id, count: 2, skills: [] });
  return d;
}

test('ランダム: 予備を使う手順も、段ごとに最後まで進められる。続きから計算しても増えない', (t) => {
  let plans = 0, left = 0, presses = 0, moved = 0, grew = 0;
  for (let seed = 1; seed <= 6000; seed++) {
    const d = spareCase(seed);
    const r = Engine.plan(d);
    if (r.problems.length || !r.trees.some((x) => x.spare)) continue;
    plans++;
    left += leftSpares(r).length > 0;
    simulate(d, r);
    const again = Engine.plan({ ...d, prev: r.trees, steady: true });
    assert.ok(again.collectCount + again.fusionCount <= r.collectCount + r.fusionCount, `seed ${seed}: 続きから計算すると増える`);
    const seen = playStages(d, rng(seed * 7), `seed ${seed}`, false);
    presses += seen.presses;
    moved += seen.moved;
    grew += seen.grew;
  }
  t.diagnostic(`予備を使う ${plans}件（1体余る ${left}件）、${presses}回押した。段の途中で一覧が変わった ${moved}、配合が後ろに増えた ${grew}`);
  assert.ok(plans > 50);
  assert.ok(moved / presses < 0.005);
});
