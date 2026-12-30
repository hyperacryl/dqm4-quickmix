// local-data.js（自分用・非公開）があるときだけ、実際のデータで最初から最後まで通す
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { simulate, leftSpares } = require('../support/random.js');
const { skip, THREE, firstMet, start, nameIn, press } = require('../support/local.js');


// [進み具合, スキル, 集める数, 配合の回数]
for (const [label, how, collect, fuse] of [
  ['モグダンジョンなし・魔界あり', { mog: false, closed: [] }, 29, 28],
  ['モグダンジョンなし・魔界なし', { mog: false }, 35, 34],
  ['モグダンジョンあり・魔界あり', { closed: [] }, 24, 23],
  ['モグダンジョンあり・魔界なし', {}, 27, 26],
  ['モグダンジョンあり・魔界なし・スキル3つ', { skills: THREE }, 29, 28],
]) test(`サージタウスを一から: ${label}`, { skip }, (t) => {
  const db = start(how);
  const began = performance.now();
  const r = Engine.plan(db);
  t.diagnostic(`${Math.round(performance.now() - began)} ミリ秒、${r.collectCount}体・${r.fusionCount}回`);
  assert.deepEqual([r.problems, r.unregistered, r.warnings], [[], [], []]);
  assert.ok(r.collectCount <= collect && r.fusionCount <= fuse);
  simulate(db, r);
  assert.ok(r.collect.every((c) => !(c.place && Engine.isClosed(c.place, db.closed))));
  assert.deepEqual(r.parts.map((p) => nameIn(db)(p.monster)).at(-1), 'サージタウス');
});

for (const [skills, checked, spare] of [[[], false, []], [THREE, false, []], [THREE, true, []]]) test(`手順のとおりに上から押すと、残りが1ずつ減って、サージタウス（と、余る予備）だけが残る（スキル ${skills.length}つ${checked ? '・仲間のチェックあり' : ''}）`, { skip }, () => {
  let db = start({ skills });
  if (checked) db.met = firstMet(db);
  let r = Engine.plan(db);
  const spares = leftSpares(r).map((x) => [x.monster, 1, []]);
  assert.deepEqual(spares.map(([id]) => nameIn(db)(id)), spare);
  for (let left = r.collectCount + r.fusionCount; left > 0; left--) {
    assert.equal(r.collectCount + r.fusionCount, left);
    const names = r.steps.map((s) => s.child).join();
    const [c] = r.steps[0].parents.every((p, i) => Engine.hasParents(db.stock, r.steps[0])[i]) ? [r.steps[0]]
      : r.steps[0].parents.filter((p, i) => !Engine.hasParents(db.stock, r.steps[0])[i])
        .map((p) => r.collect.find((x) => x.monster === p.monster && p.unit.every((s) => [...x.skills, ...db.monsters.find((m) => m.id === p.monster).skills].includes(s))));
    assert.ok(c && !c.after, '一番上の手順が、すぐにできない');
    [db, r] = press(db, r, c);
    // 並びは変わらない（配合したら、その行だけが消える）
    const now = r.steps.map((s) => s.child).join();
    assert.ok(names === now || c.parents, '捕まえただけで、手順の並びが変わった');
  }
  assert.deepEqual(db.stock.map((e) => [e.monster, e.count, [...e.skills].sort()]), [...spares, [db.targets[0].monster, 1, [...db.targets[0].skills].sort()]]);
});

test('仲間のチェックがあると手順が減り、段は多くても5つ。スキルを3つ入れても作れる', { skip }, (t) => {
  for (const skills of [[], THREE]) {
    const db = start({ skills });
    db.met = firstMet(db);
    const r = Engine.plan(db);
    assert.deepEqual(r.problems, []);
    simulate(db, r);
    const rounds = Engine.schedule(r);
    t.diagnostic(`スキル ${skills.length}つ: ${r.collectCount}体・${r.fusionCount}回・${rounds.length}段`);
    assert.ok(r.fusionCount <= 16 && rounds.length <= 5 && rounds.every((x) => x.length <= 5));
  }
});

test('途中の子に使えるスキルが付いても、段は増えない（並行して育てられるほうを選ぶ）', { skip }, () => {
  const db = start({ skills: THREE });
  db.met = firstMet(db);
  const id = (n) => db.monsters.find((m) => m.name === n).id;
  const skill = (n) => db.skills.find((s) => s.name === n).id;
  const own = [['ゴールデンゴーレム', 1, []], ['キラーマシン', 3, ['剣闘士']], ['まおうのつかい', 2, []], ['セルゲイナス', 1, []]];
  const stages = (skills) => {
    const now = { ...db, stock: [...own, ['メタルスコーピオン', 1, skills]].map(([n, count, list]) => ({ monster: id(n), count, skills: list.map(skill) })) };
    const r = Engine.plan(now);
    simulate(now, r);
    return Engine.schedule(r).length;
  };
  assert.ok(stages(['すばやさアップ2']) <= stages([]));
});

test('段の途中で、できた子にスキルを足しても、残りの段は増えない', { skip }, () => {
  let db = { ...start({ skills: THREE }), batch: null, start: null, trees: [] };
  db.met = firstMet(db);
  const id = (n) => db.monsters.find((m) => m.name === n).id;
  const go = (steady) => {
    const r = Engine.plan({ ...db, prev: db.trees, steady });
    const { rounds, batch } = Engine.follow(r, { batch: db.batch, stock: db.stock, steady });
    db = { ...db, batch, trees: r.trees };
    return rounds.length;
  };
  go(false);
  let left = 0;
  for (const n of ['セルゲイナス', 'メタルスコーピオン']) {
    db = { ...db, ...Engine.fuse(db, [{ step: db.batch.fuses.find((f) => f.step.child === id(n)).step, count: 1 }]) };
    left = go(true);
  }
  db = { ...db, ...Engine.changeSkills(db, id('メタルスコーピオン'), [], [db.skills.find((s) => s.name === 'すばやさアップ2').id]) };
  assert.ok(go(false) <= left);
});

test('上位のモンスターを仲間にしていれば、その下の配合は出てこない', { skip }, () => {
  const db = start({});
  const before = Engine.plan(db);
  const under = (node) => [node.monster, ...node.parents.flatMap(under)];
  const find = (node, id) => (node.monster === id && node.parents.length ? node : node.parents.map((p) => find(p, id)).find(Boolean));
  for (const s of before.steps) {
    if (Engine.isPair(s.child) || s.child === db.targets[0].monster) continue;
    const now = { ...db, met: [s.child] };
    const after = Engine.plan({ ...now, prev: before.trees });
    simulate(now, after);
    assert.ok(!after.steps.some((x) => x.child === s.child), `${nameIn(db)(s.child)} を、まだ作ろうとしている`);
    assert.ok(after.fusionCount < before.fusionCount);
    // 下の木にいたものは、ほかで使わない限り消える
    const elsewhere = new Set(after.trees.flatMap(under));
    const gone = under(find(before.trees[0], s.child)).slice(1).filter((id) => !elsewhere.has(id));
    assert.ok(gone.every((id) => !after.steps.some((x) => x.child === id) && !after.collect.some((c) => c.monster === id)));
  }
});

test('開き直しても、段の中身は変わらない', { skip }, () => {
  for (const skills of [[], THREE]) {
    for (const checked of [true, false]) {
      const db = start({ skills });
      if (checked) db.met = firstMet(db);
      const look = (r) => Engine.schedule(r).map((list) => list.map((x) => `${Engine.stepKey(x.step)}#${x.count}`).sort());
      const first = Engine.plan(db);
      assert.deepEqual(look(Engine.plan({ ...db, prev: first.trees, steady: true })), look(first));
    }
  }
});

test('全種の系統とランク、Lサイズの印が入っている', { skip }, () => {
  const { monsters, recipes, skills } = start();
  assert.deepEqual([monsters.length, recipes.length, skills.length, monsters.filter((m) => m.size === 'L').length], [580, 845, 318, 112]);
  assert.deepEqual(monsters.filter((m) => !m.family || !m.rank).map((m) => m.name), []);
  assert.deepEqual(skills.filter((x) => !x.max).map((x) => x.name), []);
});

test('剣闘士・攻撃力アップ4・すばやさアップ4 の出どころが分かる', { skip }, () => {
  const db = start({ skills: THREE });
  const r = Engine.plan(db);
  assert.equal(r.routes.length, 3);
  for (const x of r.routes) assert.equal(nameIn(db)(x.lines[0].at(-1).monster), 'サージタウス');
});
