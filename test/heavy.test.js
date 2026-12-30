'use strict';
// 実データの重い条件（スキル・目標2つ・仲間なし）で、捕まえる・取り消す・配合するを混ぜて最後まで進める。
// 「いる／いない」と集める一覧が、いつも手持ちに合っていること
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../engine.js');
const { firstMet, start } = require('../support/local.js');

const file = path.join(__dirname, '../local-data.js');
// 前に壊れたこと: 親の左右ちがい、集める場所が「手持ち」になる
const GAMES = Array.from({ length: 12 }, (_, i) => i + 1);
const skip = !fs.existsSync(file) && 'local-data.js がない（自分用のデータ）';

test('重い条件でも、親の「いる」と集める一覧が手持ちに合う', { skip }, () => {
  const base = start();
  let a = 0;
  const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pick = (x) => x[Math.floor(rnd() * x.length)];
  const key = (x) => `${x.monster}/${[...x.unit].sort()}`;
  const skills = ['剣闘士', '攻撃力アップ4', 'すばやさアップ4'].map((n) => base.skills.find((s) => s.name === n).id);
  const crafts = base.monsters.filter((m) => base.recipes.some((r) => r.child === m.id)).map((m) => m.id);
  const first = firstMet(base);
  const goal = base.targets[0].monster;

  for (const game of GAMES) {
    a = game * 7919;
    const targets = [{ monster: goal, count: rnd() < 0.3 ? 2 : 1, skills: skills.filter(() => rnd() < 0.6) }];
    const more = pick(crafts);
    if (rnd() < 0.3 && more !== goal) targets.push({ monster: more, count: 1, skills: [] });
    const settings = { ...base.settings, mog: rnd() < 0.85 };
    let db = { ...base, stock: [], batch: null, trees: [], targets, settings, met: rnd() < 0.4 ? [] : first.filter(() => rnd() < 0.85) };
    let rounds;
    const calc = (steady) => {
      const r = Engine.plan({ ...db, prev: db.trees, steady });
      const o = Engine.follow(r, { batch: db.batch, stock: db.stock, steady });
      db = { ...db, batch: o.batch, trees: r.trees };
      rounds = o.rounds;
    };
    calc(false);
    for (let i = 0; rounds.length; i++) {
      const at = `${game}回目の ${i}手`;
      assert.ok(i < 260, `${at}: 終わらない`);
      const { gather, fuses } = db.batch;
      const all = gather.map((_, n) => n);
      const open = all.filter((n) => gather[n].got < gather[n].need), back = all.filter((n) => Engine.canUncatch(db, n));
      const x = rnd();
      if (open.length && x < 0.6) db = { ...db, ...Engine.catchOne(db, pick(open)) };
      else if (back.length && x < 0.7) db = { ...db, ...Engine.uncatch(db, pick(back)) };
      else db = { ...db, ...Engine.fuse(db, [{ step: pick(fuses.filter((f) => f.count > f.done)).step, count: 1 }]) };
      calc(true);
      if (!db.batch) break;
      const lack = new Set(db.batch.gather.filter((g) => g.got < g.need).map(key));
      const have = Engine.haveParents(db.batch, db.stock);
      db.batch.fuses.forEach((f, n) => f.step.parents.forEach((p, k) => {
        if (f.count - f.done === 1) assert.ok(have[n][k] || lack.has(key(p)), `${at}: いない親が、集める一覧にない`);
      }));
      for (const g of db.batch.gather) assert.ok(!['stock', 'fuse'].includes(g.source) && (settings.mog || g.source !== 'mog'), `${at}: 集める場所が ${g.source}`);
    }
  }
});
