// いまの段の覚え書き（集める一覧と、配合の行）
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const Store = require('../store.js');

const base = () => ({
  monsters: [['A', 1, ['s1']], ['B', 1, []], ['C', 1, []], ['D', 1, ['s2']], ['E', null, []], ['F', null, []], ['G', null, []]]
    .map(([id, scout, skills]) => ({ id, name: id, scout, skills, places: scout ? [`北 ${id}の森（夜）`] : [] })),
  recipes: [
    { type: 'pair', parents: ['A', 'B'], child: 'E' },
    { type: 'pair', parents: ['E', 'C'], child: 'F' },
    { type: 'quad', parents: ['A', 'B', 'C', 'D'], child: 'G' },
  ],
  skills: ['s1', 's2'].map((id) => ({ id, name: id, from: [] })),
  stock: [], targets: [], settings: {}, met: [], closed: [], batch: null, trees: [],
});

// 1段目から始める。go は「押す → 計算し直す → 段を合わせる」
function playing(change) {
  let d = base();
  change(d);
  const go = (patch = {}, steady = true) => {
    d = { ...d, ...patch };
    const r = Engine.plan({ ...d, prev: d.trees, steady });
    const x = Engine.follow(r, { batch: d.batch, stock: d.stock, steady });
    d = { ...d, batch: x.batch, trees: r.trees };
    return x;
  };
  go({}, false);
  return {
    go,
    now: () => d,
    gather: () => d.batch.gather.map((x) => [x.monster, x.source, x.got, x.need]),
    fuses: () => d.batch.fuses.map((f) => [f.step.child, f.done, f.count]),
    have: () => Engine.haveParents(d.batch, d.stock),
    fuseOne: (i = 0) => go(Engine.fuse(d, [{ step: d.batch.fuses[i].step, count: 1 }])),
  };
}

test('捕まえても配合しても行は残る。もう一度押すと取り消せる', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }, { monster: 'E', count: 1 }]; });
  const start = [['A', 'wild', 0, 2], ['B', 'wild', 0, 2]];
  assert.deepEqual([p.gather(), p.fuses()], [start, [['E', 0, 2]]]);
  assert.equal(p.now().batch.gather[0].place, '北 Aの森');
  p.go(Engine.catchOne(p.now(), 1));
  assert.deepEqual([p.gather(), p.now().met], [[start[0], ['B', 'wild', 1, 2]], ['B']]);
  p.go(Engine.uncatch(p.now(), 1));
  assert.deepEqual([p.gather(), p.now().stock, p.now().met], [start, [], []]);
  // 捕まえずに配合したら、親は捕まえたことになる。使った分は取り消せない
  p.fuseOne();
  assert.deepEqual([p.gather(), p.fuses()], [[['A', 'wild', 1, 2], ['B', 'wild', 1, 2]], [['E', 1, 2]]]);
  assert.equal(Engine.canUncatch(p.now(), 0), false);
  p.go(Engine.catchOne(p.now(), 0));
  assert.equal(Engine.canUncatch(p.now(), 0), true);
  p.go(Engine.uncatch(p.now(), 0));
  assert.deepEqual(p.gather()[0], ['A', 'wild', 1, 2]);
  // 残りを終わらせると、次の段になる。できた E は、集める一覧に出ない
  assert.equal(p.fuseOne().over, true);
  assert.deepEqual([p.gather(), p.fuses(), p.now().batch.fuses[0].step.parents.map((x) => x.how)], [[['C', 'wild', 0, 1]], [['F', 0, 1]], ['stock', 'scout']]);
});

test('捕まえたあとも、どこで手に入れたものかを覚えている', () => {
  const p = playing((d) => { d.targets = [{ monster: 'E', count: 1 }]; });
  p.go(Engine.catchOne(p.now(), 0));
  const [a] = p.now().batch.fuses[0].step.parents;
  assert.deepEqual([Engine.sourceOf(a), a.place, p.have()], ['wild', '北 Aの森', [[true, false]]]);
});

test('途中で手持ちを直しても、捕まえた印は手持ちと合う', () => {
  const p = playing((d) => { d.targets = [{ monster: 'E', count: 2 }]; });
  p.go(Engine.catchOne(p.now(), 0));
  p.go(Engine.catchOne(p.now(), 0));
  p.go({ stock: [{ monster: 'A', count: 1, skills: ['s1'] }] }, false); // 2体のうち1体を消した
  assert.deepEqual(p.gather(), [['A', 'wild', 1, 2], ['B', 'wild', 0, 2]]);
  p.go({ stock: [...p.now().stock, { monster: 'B', count: 2, skills: [] }] }, false); // 手で足したものは、はじめからいたことにする
  assert.deepEqual([p.gather(), p.have()], [[['A', 'wild', 1, 2]], [[false, true]]]);
});

test('途中で計算できない設定にしても、戻せば段の続きから始められる', () => {
  const p = playing((d) => { d.targets = [{ monster: 'E', count: 2 }]; });
  p.fuseOne();
  const x = p.go({ settings: { parentsConsumed: false } }, false);
  assert.deepEqual([x.over, x.rounds], [false, []]);
  p.go({ settings: {} }, false);
  assert.deepEqual([p.fuses(), p.gather()], [[['E', 1, 2]], [['A', 'wild', 1, 2], ['B', 'wild', 1, 2]]]);
});

test('同じ配合2回でも、いまできる分は、いまの段で並行して育てる', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 2 }]; d.stock = [{ monster: 'E', count: 1, skills: [] }]; });
  // E は1体いるので、F の1体目は、E の2体目と並行してできる
  assert.deepEqual([p.fuses(), p.gather().map((x) => x[0]).sort()], [[['E', 0, 1], ['F', 0, 1]], ['A', 'B', 'C']]);
  p.fuseOne(1);
  assert.deepEqual(p.fuses(), [['E', 0, 1], ['F', 1, 1]]);
  p.fuseOne(0);
  assert.deepEqual(p.fuses(), [['F', 0, 1]]);
});

test('段の途中でも、いま配合できるものは全部いまの段に足す。この段でできた子を使う配合だけ、次の段に回す', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }, { monster: 'E', count: 1 }]; });
  p.fuseOne(); // E が1体できた。F は E を親に使うので、次の段
  const x = p.go({ targets: [...p.now().targets, { monster: 'G', count: 1 }] }, false);
  assert.deepEqual([p.fuses()[0], p.fuses().length, x.rounds.length], [['E', 1, 2], 3, 2]);
  assert.ok(p.fuses().slice(1).every(([id, done, count]) => Engine.isPair(id) && done === 0 && count === 1));
  assert.deepEqual(x.rounds[1].map((y) => y.step.child).sort(), ['F', 'G']);
  // 捕まえた印は残り、足りない分だけ増える
  assert.deepEqual(p.gather().sort(), [['A', 'wild', 1, 3], ['B', 'wild', 1, 3], ['C', 'wild', 0, 1], ['D', 'wild', 0, 1]]);
});

// E は一度作ってからでないと捕まらない。E だけが、たまにスキル s9 を持っている
const needsMade = (goal, skills = ['s9']) => (d) => {
  d.monsters.find((m) => m.id === 'E').maybe = ['s9'];
  d.skills.push({ id: 's9', name: 's9', from: [] });
  d.settings = { mog: true };
  d.targets = [{ monster: goal, count: 1, skills }];
};

test('先に1体作っておけば、スキル持ちを捕まえて、そのまま親に使う（作った1体とは配合しない）', () => {
  const p = playing(needsMade('F'));
  const { steps, trees, collectCount } = Engine.plan(p.now());
  assert.deepEqual([steps.map((s) => s.child), trees.map((t) => [t.monster, Boolean(t.spare)]), collectCount], [['E', 'F'], [['E', true], ['F', false]], 4]);
  p.fuseOne();
  const rows = (got) => [[['E', 'mog', got, 1], ['C', 'wild', 0, 1]].sort(), [['F', 0, 1]]];
  const now = () => [p.gather().sort(), p.fuses()];
  const at = () => p.now().batch.gather.findIndex((x) => x.monster === 'E');
  assert.deepEqual([now(), p.now().batch.gather[at()].lucky], [rows(0), ['s9']]);
  p.go(Engine.catchOne(p.now(), at()));
  assert.deepEqual(now(), rows(1));
  p.go(Engine.uncatch(p.now(), at()));
  assert.deepEqual(now(), rows(0));
  p.fuseOne();
  assert.deepEqual(p.now().stock.map((e) => [e.monster, e.skills, e.count]), [['E', [], 1], ['F', ['s9'], 1]]); // 予備の E が余る
});

test('段の途中で1体作ると捕まえられるようになる親は、その段のうちに捕まえて配合できる', () => {
  const p = playing((d) => { needsMade('F')(d); d.targets.push({ monster: 'G', count: 1, skills: [] }); });
  const before = p.fuses().map((f) => f[0]);
  const x = p.fuseOne(before.indexOf('E'));
  assert.deepEqual([x.over, p.fuses().map((f) => f[0])], [false, [...before, 'F']]);
  assert.deepEqual(p.gather().filter((g) => g[0] === 'E'), [['E', 'mog', 0, 1]]);
});

test('先に作った1体は、スキルのいらない配合があれば、そこで使う', () => {
  // H は E と F から作る。スキル持ちの E は F の親に、作った E は H の親に回る
  const p = playing((d) => {
    needsMade('H')(d);
    d.monsters.push({ id: 'H', name: 'H', scout: null, skills: [], places: [] });
    d.recipes.push({ type: 'pair', parents: ['E', 'F'], child: 'H' });
  });
  for (let i = 0; p.now().batch; i++) { assert.ok(i < 9); p.fuseOne(); }
  assert.deepEqual(p.now().stock.map((e) => [e.monster, e.skills, e.count]), [['H', ['s9'], 1]]);
});

test('場所が書いてあっても「捕まえられない」なら、1体作ってから捕まえる', () => {
  const p = playing((d) => { needsMade('F')(d); d.monsters.find((m) => m.id === 'E').places = ['北 Eの森']; });
  const r = Engine.plan(p.now());
  const e = r.collect.find((c) => c.monster === 'E');
  assert.deepEqual([e.after, e.mog, e.place], [true, 1, null]);
  assert.deepEqual(Engine.schedule(r).map((list) => list.map((x) => x.step.child)), [['E'], ['F']]);
});

test('前の版の手順（作った1体とスキル持ちを配合する）の途中でも、行はなくならない', () => {
  const p = playing(needsMade('F'));
  const leaf = (monster, more) => ({ monster, skills: [], source: 'scout', made: [], parents: [], ...more });
  const first = { monster: 'E', skills: [], source: 'fuse', made: [], parents: [leaf('A'), leaf('B')] };
  const again = { monster: 'E', skills: ['s9'], source: 'fuse', made: [], parents: [first, leaf('E', { skills: ['s9'] })] };
  p.go({ batch: null, trees: [{ monster: 'F', skills: ['s9'], source: 'fuse', made: [], parents: [again, leaf('C')], wanted: ['s9'] }] });
  p.fuseOne();
  assert.deepEqual([p.gather(), p.fuses(), p.now().batch.gather[0].lucky], [[['E', 'mog', 0, 1]], [['E', 0, 1]], ['s9']]);
  p.go(Engine.catchOne(p.now(), 0));
  assert.deepEqual([p.gather(), p.fuses()], [[['E', 'mog', 1, 1]], [['E', 0, 1]]]);
  p.go(Engine.uncatch(p.now(), 0));
  assert.deepEqual([p.gather(), p.fuses()], [[['E', 'mog', 0, 1]], [['E', 0, 1]]]);
});

test('前の版で保存した段は、そこまでで区切って、いまできるもの全部の段に組み直す', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }, { monster: 'G', count: 1 }]; });
  const { key } = p.now().batch.fuses[0];
  const open = (batch) => Store.checkFile(JSON.stringify({ ...Store.empty(), batch })).batch;
  const all = JSON.stringify([p.fuses(), p.gather()]);
  assert.equal(p.go({ batch: open({ left: [{ key, count: 1 }], done: [{ child: 'x', count: 1 }] }) }).over, true); // 途中まで進めていた
  assert.deepEqual([p.now().batch.old, p.now().batch.full, JSON.stringify([p.fuses(), p.gather()])], [0, true, all]);
  // 種類をおさえていた段。まだ何もしていなければ、段の番号はそのまま。捕まえた分は残る
  const { full, ...few } = Engine.catchOne(p.now(), 0).batch;
  const x = p.go({ ...Engine.catchOne(p.now(), 0), batch: { ...few, fuses: few.fuses.slice(0, 1) } });
  assert.deepEqual([x.over, p.fuses(), p.gather().reduce((n, g) => n + g[2], 0)], [false, JSON.parse(all)[0], 1]);
  assert.equal(p.now().batch.full, true);
  // 残りがなければ、終わった段とみなす
  assert.equal(p.go({ batch: open({ left: [], done: [{ child: 'x', count: 2 }] }) }).over, true);
});

test('仲間にしたことがあれば、野生にいても、ランダムなスキルを狙うときも、モグダンジョンで捕まえる', () => {
  const p = playing((d) => { d.monsters[1].maybe = ['s9']; d.skills.push({ id: 's9', name: 's9', from: [] }); d.settings = { mog: true }; d.met = ['A', 'B']; d.targets = [{ monster: 'F', count: 1, skills: ['s9'] }]; });
  assert.deepEqual(p.gather(), [['A', 'mog', 0, 1], ['B', 'mog', 0, 1]]);
  assert.deepEqual(p.now().batch.gather[1].lucky, ['s9']);
});

test('先の段で使う分も、いま捕まえておける。段が終わるまで行は残り、取り消せる', () => {
  const p = playing((d) => { d.settings = { mog: true }; d.met = ['A', 'B', 'C']; d.targets = [{ monster: 'F', count: 1 }, { monster: 'A', count: 2 }]; });
  const list = () => Engine.catchList(p.now(), Engine.plan({ ...p.now(), prev: p.now().trees, steady: true })).map((x) => [x.monster, x.source, x.got, x.need, x.uses.join('')]).sort();
  const row = (id) => Engine.catchList(p.now(), Engine.plan({ ...p.now(), prev: p.now().trees, steady: true })).find((x) => x.monster === id);
  const first = [['A', 'mog', 0, 3, 'E'], ['B', 'mog', 0, 1, 'E'], ['C', 'mog', 0, 1, 'F']];
  assert.deepEqual([list(), p.gather()], [first, [['A', 'mog', 0, 1], ['B', 'mog', 0, 1]]]); // A の2体は、目標そのもの
  p.go(Engine.catchAny(p.now(), row('C')));
  assert.deepEqual([list()[2], p.gather(), p.now().stock.length], [['C', 'mog', 1, 1, 'F'], [['A', 'mog', 0, 1], ['B', 'mog', 0, 1]], 1]);
  p.go(Engine.catchAny(p.now(), row('A'), 2)); // いまの段に足りない分から付く
  assert.deepEqual([list()[0], p.gather()[0]], [['A', 'mog', 2, 3, 'E'], ['A', 'mog', 1, 1]]);
  p.go(Engine.uncatchAny(p.now(), row('C')));
  assert.deepEqual([list()[2], Engine.canUncatchAny(p.now(), row('C'))], [first[2], false]);
  p.go(Engine.uncatch(p.now(), 0)); // いまの段の行で取り消すと、先の分も消える
  assert.deepEqual([list(), p.now().stock, p.now().met], [first, [], ['A', 'B', 'C']]);
  // 先に捕まえておけば、次の段では集めなくてよい
  p.go(Engine.catchAny(p.now(), row('C')));
  p.fuseOne();
  assert.deepEqual([p.gather(), p.have(), p.now().batch.ahead], [[], [[true, true]], []]);
});

test('まだ作っていないものは、先に捕まえられない', () => {
  const p = playing(needsMade('F'));
  const list = () => Engine.catchList(p.now(), Engine.plan({ ...p.now(), prev: p.now().trees, steady: true })).filter((x) => x.monster === 'E').map((x) => [x.source, x.lucky.join(), x.later]);
  assert.deepEqual(list(), [['mog', 's9', true]]);
  p.fuseOne();
  assert.deepEqual(list(), [['mog', 's9', false]]);
});

test('手順にないスキルが付いたら、その個体に足せる。計算にも使い、段の印も道のりも残る', () => {
  const p = playing((d) => {
    d.skills.push({ id: 's9', name: 's9', from: [] });
    d.recipes.push({ type: 'pair', parents: ['F', 'D'], child: 'G' });
    d.targets = [{ monster: 'F', count: 1, skills: ['s9'] }];
  });
  assert.equal(Engine.plan(p.now()).problems[0].reason, 'skillNoHolder'); // s9 を持つものが、どこにもいない
  p.go({ targets: [{ monster: 'F', count: 1, skills: [] }] }, false);
  let start = { key: '', round: 0, own: [], got: [], log: [] };
  const next = Engine.fuse(p.now(), [{ step: p.now().batch.fuses[0].step, count: 1 }]);
  start = Engine.tally({ ...p.now(), start }, { ...p.now(), ...next, start }, true);
  p.go(next); // E ができた
  const change = Engine.changeSkills({ ...p.now(), start }, 'E', [], ['s9']);
  assert.deepEqual([change.stock, change.start.own, change.start.log[0].step.skills], [[{ monster: 'E', count: 1, skills: ['s9'] }], [], ['s9']]);
  p.go({ stock: change.stock, batch: change.batch, targets: [{ monster: 'F', count: 1, skills: ['s9'] }] }, false);
  assert.deepEqual([p.fuses(), Engine.plan(p.now()).problems], [[['F', 0, 1]], []]);
  const list = Engine.timeline({ start: { ...change.start, round: 1 }, batch: p.now().batch }, Engine.schedule(Engine.plan(p.now())));
  assert.deepEqual(Engine.trace(list, p.now(), { monster: 'F', how: 'fuse', unit: ['s9'] }, 's9').map((l) => l.map((x) => [x.monster, x.how, x.no])), [[['E', 'added', 1], ['F', 'pass', 2]]]);
  // 2体いるうちの1体だけを直す。同じ個体がもういれば、まとめる
  const two = Engine.changeSkills({ stock: [{ monster: 'A', count: 2, skills: ['s1'] }], batch: null, start: null }, 'A', ['s1'], ['s1', 's9']).stock;
  assert.deepEqual(two, [{ monster: 'A', count: 1, skills: ['s1'] }, { monster: 'A', count: 1, skills: ['s1', 's9'] }]);
  assert.deepEqual(Engine.changeSkills({ stock: two, batch: null, start: null }, 'A', ['s1'], ['s9', 's1']).stock, [{ monster: 'A', count: 2, skills: ['s1', 's9'] }]);
});

test('段の途中で付いたスキルを足しても、済んだ行は消えない', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }, { monster: 'G', count: 1 }]; d.skills.push({ id: 's9', name: 's9', from: [] }); });
  const i = p.now().batch.fuses.findIndex((f) => f.step.child === 'E');
  p.fuseOne(i);
  const n = p.fuses().length;
  p.go(Engine.changeSkills({ ...p.now(), start: null }, 'E', [], ['s9']), false);
  assert.deepEqual([p.fuses().length, p.now().batch.fuses[i].step.skills, p.now().batch.fuses[i].done], [n, ['s9'], 1]);
});

test('スキルの道のりは、進めたあとも、はじめの1体から目標まで途切れない', () => {
  const p = playing(needsMade('F'));
  let start = { key: '', round: 0, own: [], got: [], log: [] };
  let rounds = Engine.schedule(Engine.plan(p.now()));
  const way = () => {
    const list = Engine.timeline({ start, batch: p.now().batch }, rounds);
    const at = list.findLastIndex((x) => x.step.child === 'F');
    return [list.map((x) => [x.no, x.step.child]), Engine.trace(list, p.now(), { monster: 'F', how: 'fuse', unit: ['s9'] }, 's9', at + 1).map((l) => l.map((x) => [x.monster, x.how, x.no, x.source, x.other]))];
  };
  const press = (patch) => {
    const before = p.now();
    start = Engine.tally({ ...before, start }, { ...before, ...patch, start }, true);
    const x = p.go(patch);
    rounds = x.rounds;
    start = { ...start, round: start.round + (x.over ? 1 : 0) };
  };
  const full = [[[1, 'E'], [2, 'F']], [[['E', 'lucky', undefined, 'mog', undefined], ['F', 'pass', 2, undefined, 'C']]]];
  assert.deepEqual(way(), full);
  press(Engine.fuse(p.now(), [{ step: p.now().batch.fuses[0].step, count: 1 }])); // E を1体作った
  assert.deepEqual([way(), start.log.map((x) => [x.no, x.step.child])], [full, [[1, 'E']]]);
  press(Engine.catchOne(p.now(), p.now().batch.gather.findIndex((x) => x.monster === 'E'))); // スキル持ちの E を捕まえた
  assert.deepEqual(way(), full);
  press(Engine.fuse(p.now(), [{ step: p.now().batch.fuses[0].step, count: 1 }]));
  assert.deepEqual([way(), p.now().batch], [full, null]);
});

test('スキルの道のり: もとから持つスキル・進化・手持ちの見分け', () => {
  const p = playing((d) => {
    d.skills.push({ id: 's3', name: 's3', from: ['s1', 's2'] });
    d.targets = [{ monster: 'F', count: 1, skills: ['s3'] }];
  });
  const list = Engine.timeline({ start: null, batch: p.now().batch }, Engine.schedule(Engine.plan(p.now())));
  const lines = Engine.trace(list, p.now(), { monster: 'F', how: 'fuse', unit: ['s3'] }, 's3');
  assert.deepEqual(lines.map((l) => [l[0].monster, l[0].skill, l[0].how, l[0].source]).sort(), [['A', 's1', 'own', 'wild'], ['D', 's2', 'own', 'wild']]);
  assert.deepEqual([lines[0].at(-1).how, lines.flat().filter((x) => x.how === 'made').map((x) => x.from)], [lines[0].at(-1).monster === 'F' ? lines[0].at(-1).how : 'made', [['s1', 's2']]]);
  // 控えのない個体（自分で入れた手持ち）は、手持ちとだけ出す
  assert.deepEqual(Engine.trace([], p.now(), { monster: 'E', how: 'stock', unit: ['s1'] }, 's1').map((l) => l.map((x) => [x.how, x.fixed])), [[['stock', false]]]);
});

test('配合の前に振るポイントは、材料のスキルを引き継ぐ親に出す', () => {
  const p = playing((d) => {
    d.skills.push({ id: 's3', name: 's3', from: ['s1', 's2'] });
    d.skills[0].max = 85;
    d.targets = [{ monster: 'F', count: 1, skills: ['s3'] }];
  });
  const { steps } = Engine.plan(p.now());
  const step = steps.find((s) => s.made.length);
  const points = Engine.pointsOf(step, p.now().skills);
  step.parents.forEach((x, n) => assert.deepEqual(points[n].map((y) => y.skill).sort(), x.skills.filter((s) => s !== 's3').sort()));
  assert.deepEqual(points.flat().map((x) => [x.skill, x.max, x.makes]).sort(), [['s1', 85, 's3'], ['s2', null, 's3']]);
  assert.deepEqual(Engine.pointsOf(steps.find((s) => !s.made.length), p.now().skills), [[], []]);
});

test('ポイントがたまるレベルの目安: スキルの数と、振るポイントの合計で決まる', () => {
  const skills = [{ id: 'a1', max: 85, from: [] }, { id: 'a2', max: 200, from: ['a1'] }];
  const at = (hows, ...points) => Engine.levelFor({ parents: hows.map((how) => ({ how, skills: [] })) }, [points.map((max) => ({ max })), []], skills);
  assert.equal(at(['scout', 'scout'], 85), 24); // 捕まえた2体（スキル2つずつ）。Lv24 までに1つ24ポイント × 4 = 96
  assert.equal(at(['stock', 'stock'], 85), 14); // 配合で生まれた2体（3つずつ）。15 × 6 = 90
  assert.equal(at(['fuse', 'fuse'], 200), 36); // 36 × 6 = 216
  assert.equal(at(['fuse', 'fuse'], 200, 200), 69); // 2つ同時に進化させるとき
  assert.equal(at(['fuse', 'fuse'], 10), 10); // 配合は Lv10 から
  assert.deepEqual([at(['fuse', 'fuse']), at(['fuse', 'fuse'], null), at(['fuse', 'fuse'], 900)], [null, null, null]);
  // a2 を持つ親は、a1 に振った85の半分を引き継いでいる。200 - 42.5 = 157.5 → 27 × 6 = 162
  assert.equal(Engine.levelFor({ parents: [{ how: 'fuse', skills: ['a2'] }, { how: 'fuse', skills: [] }] }, [[{ max: 200 }], []], skills), 29);
});

test('仲間のチェックを外したら、手持ちからも外れて、作る手順に戻る', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }]; d.settings = { mog: true }; });
  p.fuseOne(); // E ができて、次の段は F
  assert.deepEqual([p.fuses(), p.now().met.includes('E')], [[['F', 0, 1]], true]);
  const patch = Engine.markMet(p.now(), ['E'], false);
  assert.deepEqual([patch.stock, patch.met.includes('E')], [[], false]);
  p.go(patch, false);
  assert.deepEqual(p.fuses()[0].slice(0, 1), ['E']);
  assert.deepEqual(Engine.markMet(p.now(), ['A'], true).stock, undefined); // 付けるときは、手持ちに触らない
});

test('最初からやり直すと、進めた分だけが消えて、自分で入れた手持ちは戻る', () => {
  const p = playing((d) => { d.targets = [{ monster: 'F', count: 1 }]; d.stock = [{ monster: 'A', count: 1, skills: ['s1'], reserved: false }, { monster: 'D', count: 2, skills: ['s2'] }]; d.met = ['A', 'D']; });
  const first = JSON.stringify([p.gather(), p.fuses()]);
  let d = { ...p.now(), start: { key: '', round: 0, own: p.now().stock, got: [] } };
  const step = (patch, steady) => { const next = { ...d, ...patch }; next.start = Engine.tally(d, next, steady); d = next; };
  assert.equal(Engine.canRestart(d), false);
  step(Engine.fuse(d, [{ step: d.batch.fuses[0].step, count: 1 }]), true); // 手持ちの A を使って E ができる
  assert.deepEqual([d.stock.map((e) => [e.monster, e.count]), d.start.got, Engine.canRestart(d)], [[['D', 2], ['E', 1]], ['B', 'E'], true]);
  step({ stock: d.stock.map((e) => (e.monster === 'D' ? { ...e, count: 3 } : e)) }, false); // 途中で D を手で1体足した
  const back = Engine.restart(d, true);
  assert.deepEqual([back.stock.map((e) => [e.monster, e.count]).sort(), back.met.sort()], [[['A', 1], ['D', 3]], ['A', 'D']]);
  assert.deepEqual(Engine.restart(d, false).met.sort(), ['A', 'B', 'D', 'E']); // 仲間のチェックは残すほう
  p.go({ ...back, stock: back.stock.map((e) => (e.monster === 'D' ? { ...e, count: 2 } : e)) }, false);
  assert.equal(JSON.stringify([p.gather(), p.fuses()]), first);
});

test('捕まえたのを取り消したり、自分で付け直したりした分は、やり直しで外さない', () => {
  const before = { stock: [], met: ['A'], start: { key: '', round: 0, own: [], got: ['B', 'C'] } };
  const drop = { ...before, met: ['A', 'B'] };
  assert.deepEqual(Engine.tally({ ...before, met: ['A', 'B', 'C'] }, drop, true).got, ['B']);
  assert.deepEqual(Engine.tally(before, { ...before, met: ['A', 'D'] }, false).got, []); // 手で付けた D は入れない
});
