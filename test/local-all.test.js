// 実際のデータの全種から、5種おきに目標にして、手順のとおりに作れるか
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { simulate } = require('../support/random.js');
const { skip, firstMet, start } = require('../support/local.js');

const CODE = ['ギルティバブル', 'やみつきサタン', 'よくぼうキャット', 'てれびあん', 'Vジャンキーマ', 'コロコロゴン', 'ファミリナイト']; // プレゼントコードでしか手に入らない

test('どのモンスターを目標にしても、手順のとおりに作れる', { skip }, (t) => {
  const db = start();
  const met = firstMet({ ...db, targets: [] });
  let slow = 0;
  db.monsters.filter((m, i) => i % 5 === 0 || CODE.includes(m.name)).forEach((m) => {
    const d = { ...db, met: met.filter((x) => x !== m.id), targets: [{ monster: m.id, count: 1, skills: [] }] };
    const began = performance.now();
    const r = Engine.plan(d);
    slow = Math.max(slow, performance.now() - began);
    assert.deepEqual([r.problems, r.unregistered.length > 0], [[], CODE.includes(m.name)], m.name);
    if (!CODE.includes(m.name)) simulate(d, r);
  });
  t.diagnostic(`いちばん遅いもので ${Math.round(slow)} ミリ秒`);
});
