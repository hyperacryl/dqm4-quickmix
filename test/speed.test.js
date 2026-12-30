const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { rng, simulate } = require('../support/random.js');

function bigCase(stock) {
  const r = rng(42);
  const int = (n) => Math.floor(r() * n);
  const monsters = Array.from({ length: 500 }, (_, i) => ({
    id: 'm' + i, scout: i < 150 ? [1, 3, 10][int(3)] : null, skills: ['s' + int(60)],
  }));
  const recipes = Array.from({ length: 1500 }, (_, i) => {
    const child = 150 + (i % 350);
    const p = () => 'm' + int(child);
    return i % 10 === 0
      ? { type: 'quad', parents: [p(), p(), p(), p()], child: 'm' + child }
      : { type: 'pair', parents: [p(), p()], child: 'm' + child };
  });
  const skills = Array.from({ length: 60 }, (_, i) => ({ id: 's' + i, from: [] }));
  skills.push({ id: 'u1', from: ['s1', 's2'] }, { id: 'u2', from: ['s3', 's4', 's5'] });
  return {
    monsters, recipes, skills,
    stock: stock ? Array.from({ length: 80 }, () => { const m = monsters[int(500)]; return { monster: m.id, count: 1 + int(3), skills: m.skills }; }) : [],
    settings: { skillSlots: 3 },
  };
}

function measure(t, d, limit) {
  const start = performance.now();
  const plan = Engine.plan(d);
  const ms = Math.round(performance.now() - start);
  t.diagnostic(`${ms} ミリ秒、集める ${plan.collectCount} 体、配合 ${plan.fusionCount} 回`);
  assert.deepEqual(plan.problems, []);
  simulate(d, plan);
  assert.ok(ms < limit);
}

test('500種族・配合1500件: スキルなし5種類を各2体、手持ち80件', (t) => {
  const d = bigCase(true);
  d.targets = ['m499', 'm480', 'm450', 'm400', 'm350'].map((monster) => ({ monster, count: 2, skills: [] }));
  measure(t, d, 3000);
});

test('500種族・配合1500件: モグダンジョンあり、スキルなしとスキル1つ', (t) => {
  const d = bigCase(false);
  d.settings.mog = true;
  d.targets = [{ monster: 'm499', count: 1, skills: [] }];
  measure(t, d, 4000);
  d.targets = [{ monster: 'm499', count: 1, skills: ['u1'] }];
  measure(t, d, 8000);
});

test('500種族・配合1500件: スキル3つ（材料込み8つ）を3体', (t) => {
  const d = bigCase(false);
  d.targets = [{ monster: 'm499', count: 3, skills: ['u1', 'u2', 's6'] }];
  measure(t, d, 8000);
});

test('500種族・配合1500件: スキル3つ（材料込み8つ）を1体、手持ち80件', (t) => {
  const d = bigCase(true);
  d.targets = [{ monster: 'm499', count: 1, skills: ['u1', 'u2', 's6'] }];
  measure(t, d, 15000);
});
