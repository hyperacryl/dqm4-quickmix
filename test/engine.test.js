// 実行: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');

// 設計ノートの「テスト」の表。設定は仮の値のまま
const base = () => ({
  monsters: [
    { id: 'A', name: 'A', scout: 1, skills: ['s1'] },
    { id: 'B', name: 'B', scout: 1, skills: [] },
    { id: 'C', name: 'C', scout: 1, skills: [] },
    { id: 'D', name: 'D', scout: 1, skills: ['s2'] },
    { id: 'E', name: 'E', scout: null, skills: [] },
    { id: 'F', name: 'F', scout: null, skills: [] },
    { id: 'G', name: 'G', scout: null, skills: [] },
    { id: 'H', name: 'H', scout: null, skills: [] },
  ],
  recipes: [
    { type: 'pair', parents: ['A', 'B'], child: 'E' },
    { type: 'pair', parents: ['E', 'C'], child: 'F' },
    { type: 'quad', parents: ['A', 'B', 'C', 'D'], child: 'G' },
  ],
  skills: [
    { id: 's1', name: 's1', from: [] },
    { id: 's2', name: 's2', from: [] },
  ],
  stock: [],
  targets: [],
  settings: {},
});
const run = (change) => {
  const d = base();
  change(d);
  return Engine.plan(d);
};
const collected = (r) => Object.fromEntries(r.collect.map((c) => [c.monster, c.count]).sort());
const check = (r, items, fusions) => {
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.unregistered, []);
  assert.deepEqual(collected(r), items);
  assert.equal(r.fusionCount, fusions);
};

test('F を1体', () => {
  check(run((d) => { d.targets = [{ monster: 'F', count: 1 }]; }), { A: 1, B: 1, C: 1 }, 2);
});
test('F を2体', () => {
  check(run((d) => { d.targets = [{ monster: 'F', count: 2 }]; }), { A: 2, B: 2, C: 2 }, 4);
});
test('F を1体、手持ち E1', () => {
  check(run((d) => {
    d.targets = [{ monster: 'F', count: 1 }];
    d.stock = [{ monster: 'E', count: 1, skills: [] }];
  }), { C: 1 }, 1);
});
test('F を2体、手持ち E1', () => {
  check(run((d) => {
    d.targets = [{ monster: 'F', count: 2 }];
    d.stock = [{ monster: 'E', count: 1, skills: [] }];
  }), { A: 1, B: 1, C: 2 }, 3);
});
test('G を1体（4体配合）', () => {
  const r = run((d) => { d.targets = [{ monster: 'G', count: 1 }]; });
  check(r, { A: 1, B: 1, C: 1, D: 1 }, 3);
  assert.equal(r.steps.at(-1).child, 'G');
  assert.deepEqual(r.steps.slice(0, 2).map((s) => Engine.isPair(s.child)), [true, true]);
});
test('s1 を持つ F を1体', () => {
  check(run((d) => { d.targets = [{ monster: 'F', count: 1, skills: ['s1'] }]; }), { A: 1, B: 1, C: 1 }, 2);
});
test('s2 を持つ F を1体', () => {
  check(run((d) => { d.targets = [{ monster: 'F', count: 1, skills: ['s2'] }]; }), { A: 1, B: 1, C: 1, D: 1 }, 3);
});
test('s2 を持つ F を1体、canKeepParentSpecies は「いいえ」→ 作れない', () => {
  const r = run((d) => {
    d.targets = [{ monster: 'F', count: 1, skills: ['s2'] }];
    d.settings = { canKeepParentSpecies: false };
  });
  assert.deepEqual(r.problems.map((p) => [p.monster, p.reason]), [['F', 'skillNoRoute']]);
  assert.equal(r.steps.length, 0);
});
test('F×A→E を足して F を1体（循環）', () => {
  check(run((d) => {
    d.recipes.push({ type: 'pair', parents: ['F', 'A'], child: 'E' });
    d.targets = [{ monster: 'F', count: 1 }];
  }), { A: 1, B: 1, C: 1 }, 2);
});
test('配合もスカウトも登録がない H → 未登録', () => {
  const r = run((d) => { d.targets = [{ monster: 'H', count: 1 }]; });
  assert.deepEqual(r.unregistered, [{ monster: 'H', count: 1 }]);
  assert.deepEqual(r.collect, []);
});

// ---- 設計の表にない部分 ----

test('途中に未登録があっても、分かっている分は出す', () => {
  const r = run((d) => {
    d.recipes.push({ type: 'pair', parents: ['F', 'H'], child: 'G' });
    d.recipes = d.recipes.filter((x) => x.type !== 'quad');
    d.targets = [{ monster: 'G', count: 1 }];
  });
  assert.deepEqual(collected(r), { A: 1, B: 1, C: 1 });
  assert.deepEqual(r.unregistered, [{ monster: 'H', count: 1 }]);
});
test('上位スキルは材料をそろえて作る', () => {
  const r = run((d) => {
    d.skills.push({ id: 's3', name: 's3', from: ['s1', 's2'] });
    d.targets = [{ monster: 'F', count: 1, skills: ['s3'] }];
  });
  check(r, { A: 1, B: 1, C: 1, D: 1 }, 3);
  assert.equal(r.steps.filter((s) => s.made.includes('s3')).length, 1);
});
test('上位スキルは1回の配合で1段ずつ進む', () => {
  const r = run((d) => {
    d.skills.push({ id: 'u2', name: 'u2', from: ['s1'] }, { id: 'u3', name: 'u3', from: ['u2'] }, { id: 'u4', name: 'u4', from: ['u3'] });
    d.targets = [{ monster: 'F', count: 1, skills: ['u4'] }];
  });
  // 2回の配合では足りないので、1体足して3回にする（どこで足すかは問わない）
  assert.deepEqual([r.collectCount, r.fusionCount], [4, 3]);
  assert.deepEqual(r.steps.map((s) => s.made), [['u2'], ['u3'], ['u4']]);
  assert.deepEqual(r.routes[0].lines[0].map((x) => [x.skill, x.how]), [['s1', 'own'], ['u2', 'made'], ['u3', 'made'], ['u4', 'made']]);
  assert.equal(r.routes[0].lines[0].at(-1).monster, 'F');
});
test('ときどき持つスキルは、それを持つ個体を捕まえる。ほかの個体とは分けて数える', () => {
  const change = (d) => {
    d.monsters.find((m) => m.id === 'B').maybe = ['s9'];
    d.skills.push({ id: 's9', name: 's9', from: [] });
    d.targets = [{ monster: 'F', count: 1, skills: ['s9'] }, { monster: 'E', count: 1 }];
  };
  const r = run(change);
  assert.deepEqual(r.collect.filter((c) => c.monster === 'B').map((c) => [c.skills, c.count]).sort(), [[[], 1], [['s9'], 1]]);
  assert.deepEqual(r.routes[0].lines[0].map((x) => x.how), ['lucky', 'pass', 'pass']);
  // その個体を捕まえたら、手持ちとして使う。持っていない個体を捕まえても、残りは減らない
  const after = (skills) => run((d) => { change(d); d.targets.pop(); d.stock = [{ monster: 'B', count: 1, skills }]; });
  assert.equal(after(['s9']).collect.some((c) => c.monster === 'B'), false);
  assert.deepEqual(after([]).collect.find((c) => c.monster === 'B').skills, ['s9']);
});
test('「使わない」手持ちには触らない', () => {
  check(run((d) => {
    d.targets = [{ monster: 'F', count: 1 }];
    d.stock = [{ monster: 'E', count: 1, skills: [], reserved: true }];
  }), { A: 1, B: 1, C: 1 }, 2);
});
test('欲しいモンスターを持っていれば、何もしなくてよい', () => {
  const r = run((d) => {
    d.targets = [{ monster: 'F', count: 1 }];
    d.stock = [{ monster: 'F', count: 1, skills: [] }];
  });
  check(r, {}, 0);
  assert.equal(r.useStock.length, 1);
});
test('持てる数より多いスキルは指定できない', () => {
  const r = run((d) => {
    d.settings = { skillSlots: 1 };
    d.targets = [{ monster: 'F', count: 1, skills: ['s1', 's2'] }];
  });
  assert.equal(r.problems[0].reason, 'tooManySlots');
});
test('Lサイズは、Sサイズとは別の数だけスキルを持てる。数を減らしたら、前の手順は続けない', () => {
  const four = (size, settings = {}) => (d) => {
    d.monsters.find((m) => m.id === 'B').skills = ['s3'];
    d.monsters.find((m) => m.id === 'C').skills = ['s4'];
    d.skills.push({ id: 's3', name: 's3', from: [] }, { id: 's4', name: 's4', from: [] });
    d.monsters.find((m) => m.id === 'F').size = size;
    d.targets = [{ monster: 'F', count: 1, skills: ['s1', 's2', 's3', 's4'] }];
    d.settings = settings;
  };
  const r = run(four('L', { skillSlotsLarge: 4 }));
  check(r, { A: 1, B: 1, C: 1, D: 1 }, 3);
  assert.equal(r.steps.at(-1).skills.length, 4);
  assert.ok(r.steps.slice(0, -1).every((s) => s.child === 'F' || s.skills.length <= 3));
  assert.equal(run(four('', { skillSlotsLarge: 4 })).problems[0].reason, 'tooManySlots');
  assert.equal(run(four('L')).problems[0].reason, 'tooManySlots'); // はじめの値は、Lサイズも3つ
  // 途中の子（L）に4つ持たせる手順は、3つまでに直したら作り直す
  const via = (settings) => (d) => { four('L', settings)(d); d.monsters.push({ id: 'Z', name: 'Z', scout: null, size: 'L', skills: [] }); d.recipes.push({ type: 'pair', parents: ['F', 'C'], child: 'Z' }); d.targets = [{ monster: 'Z', count: 1, skills: ['s1', 's2', 's3'] }]; };
  const before = run(via({ skillSlotsLarge: 4 }));
  const old = { ...before.trees[0], parents: before.trees[0].parents.map((p) => (p.monster === 'F' ? { ...p, skills: ['s1', 's2', 's3', 's4'] } : p)) };
  const after = run((d) => { via()(d); d.prev = [old]; d.steady = true; });
  assert.deepEqual(after.problems, []);
  assert.ok(after.steps.every((s) => s.skills.length <= 3));
});
test('段: 数はいちばん少なく、できる配合は全部いまの段に入れる。同じ配合は、まとめて済ませる', () => {
  const rounds = (...targets) => Engine.schedule(run((d) => {
    for (const [id, a, b] of [['P', 'A', 'B'], ['Q', 'A', 'C'], ['R', 'A', 'D']]) { d.monsters.push({ id, name: id, scout: null, skills: [] }); d.recipes.push({ type: 'pair', parents: [a, b], child: id }); }
    d.targets = targets.map(([monster, count]) => ({ monster, count }));
  })).map((list) => list.map((x) => `${x.step.child}${x.count}`).sort().join(' '));
  assert.deepEqual(rounds(['F', 20]), ['E20', 'F20']);
  assert.deepEqual(rounds(['F', 1], ['E', 3]), ['E4', 'F1']);
  // Q・R はいつでもできるので、E と並行して、はじめの段で育てる
  const two = rounds(['F', 1], ['Q', 1], ['R', 1]);
  assert.deepEqual([two.length, two.map((x) => x.split(' ').length)], [2, [3, 1]]);
});
test('持っているモンスターがいないスキル', () => {
  const r = run((d) => {
    d.skills.push({ id: 's9', name: 's9', from: [] });
    d.targets = [{ monster: 'F', count: 1, skills: ['s9'] }];
  });
  assert.deepEqual(r.problems[0], { monster: 'F', reason: 'skillNoHolder', skills: ['s9'] });
});
test('まだ行けない場所にしかいないモンスターは、配合で作る', () => {
  const change = (d) => {
    d.monsters.find((m) => m.id === 'E').scout = 1;
    d.monsters.find((m) => m.id === 'E').places = ['北 森（夜）', '北 山'];
    d.targets = [{ monster: 'F', count: 1 }];
  };
  check(run(change), { C: 1, E: 1 }, 1);
  check(run((d) => { change(d); d.closed = ['北 森']; }), { C: 1, E: 1 }, 1);
  for (const closed of [['北'], ['北 森', '北 山']]) check(run((d) => { change(d); d.closed = closed; }), { A: 1, B: 1, C: 1 }, 2);
});
test('モグダンジョン: 2体目からは捕まえ直す。仲間にしたことがあれば、1体目から', () => {
  const change = (d) => { d.settings = { mog: true }; d.targets = [{ monster: 'F', count: 2 }]; };
  const r = run(change);
  check(r, { A: 1, B: 1, C: 1, F: 1 }, 2);
  assert.deepEqual(r.collect.filter((c) => c.after).map((c) => [c.monster, c.mog]), [['F', 1]]);
  const met = run((d) => { change(d); d.met = ['E']; });
  check(met, { C: 1, E: 1, F: 1 }, 1);
  assert.equal(met.steps[0].parents.find((p) => p.monster === 'E').mog, true);
});
test('モグダンジョン: スキルを引き継ぐ個体は、捕まえ直しで済ませない', () => {
  const r = run((d) => { d.settings = { mog: true }; d.met = ['E', 'F']; d.targets = [{ monster: 'F', count: 1, skills: ['s1'] }]; });
  assert.deepEqual([r.problems, r.fusionCount > 0], [[], true]);
  assert.ok(r.steps.at(-1).skills.includes('s1'));
});
test('「モンスター × 系統」の配合', () => {
  const r = run((d) => {
    d.monsters.find((m) => m.id === 'D').family = '甲系';
    d.monsters.find((m) => m.id === 'D').rank = 'F';
    d.recipes.push({ type: 'half', parents: ['A'], families: ['甲系'], child: 'H' });
    d.targets = [{ monster: 'H', count: 1 }];
  });
  check(r, { A: 1, D: 1 }, 1);
});
test('親が残る設定は未対応と返す', () => {
  const r = run((d) => { d.settings = { parentsConsumed: false }; d.targets = [{ monster: 'F', count: 1 }]; });
  assert.equal(r.problems[0].reason, 'parentsKept');
});
