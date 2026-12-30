// 実際のデータで、どの順番で押しても最後まで進めるか（スキル3つ）
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { rng } = require('../support/random.js');
const { skip, THREE, start, press, canPress } = require('../support/local.js');

test('どの順番で押しても、行き止まりにならない（スキル3つ、6通り）', { skip }, () => {
  const skills = THREE;
  for (let seed = 1; seed <= 6; seed++) {
    const random = rng(seed);
    let db = start({ skills });
    let r = Engine.plan(db);
    for (let left = r.collectCount + r.fusionCount; left > 0; left = r.collectCount + r.fusionCount) {
      const can = canPress(db, r);
      assert.ok(can.length, '進めない');
      [db, r] = press(db, r, can[Math.floor(random() * can.length)]);
      assert.ok(r.collectCount + r.fusionCount < left, `順番 ${seed}: 残りが減らない`);
    }
    assert.ok(db.stock.some((e) => e.monster === db.targets[0].monster && skills.length === e.skills.length));
  }
});
