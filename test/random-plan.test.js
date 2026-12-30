const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { randomCase, simulate, effort } = require('../support/random.js');

test('ランダム: 欲しいモンスターが複数でも、手順は必ず実行できる（3000件）', () => {
  for (let seed = 5001; seed <= 8000; seed++) {
    const d = randomCase(seed, true);
    d.targets.push({ monster: d.monsters[seed % d.monsters.length].id, count: 1 + (seed % 3), skills: [] });
    const r = Engine.plan(d);
    if (!r.problems.length) simulate(d, r);
  }
});

// 手持ちの割り当ては近似なので、ごくまれに押したあとの手順が遠回りになる。それでも必ず作り終わること
test('ランダム:「配合した」を上から押していくと、やることが減って最後はなくなる（3000件）', (t) => {
  let presses = 0, detours = 0;
  for (let seed = 7001; seed <= 10000; seed++) {
    let d = randomCase(seed, seed % 2 === 0);
    let r = Engine.plan(d);
    if (r.problems.length) continue;
    // 残り = 集める手間（同じなら配合の回数）
    const rest = () => effort(d, r) * 1000 + r.fusionCount;
    for (let left = rest(), n = 0; r.fusionCount > 0; left = rest(), n++) {
      assert.ok(n < 60, `seed ${seed}: 終わらない`);
      d = { ...d, stock: Engine.applyStep(d.stock, r.steps[0]) };
      r = Engine.plan(d);
      assert.deepEqual(r.problems, [], `seed ${seed}`);
      presses++;
      if (rest() >= left) detours++;
    }
  }
  t.diagnostic(`押した回数 ${presses}、遠回りになった ${detours}`);
  assert.ok(detours / presses < 0.002);
});
