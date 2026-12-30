// 自分用のデータ（local-data.js）で、手順を最後まで押していく道具（テストからだけ使う）
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../engine.js');
const Store = require('../store.js');

const file = path.join(__dirname, '..', 'local-data.js');
const skip = !fs.existsSync(file) && 'local-data.js がない';
const THREE = ['剣闘士', '攻撃力アップ4', 'すばやさアップ4'];
// 途中まで遊んだ人の代わり: Aランク以上と、行けない場所にしかいないものだけ、まだ仲間にしていない
const RARE = ['A', 'S', 'X'];
function likelyMet(m, closed) {
  const shut = (p) => { const name = p.replace(/（.*）$/, '').trim(); return closed.includes(name) || closed.includes(name.split(/\s/)[0]); };
  const gift = /プレゼントコード/.test(m.note || ''); // もらっていなければ、いない
  return !RARE.includes(m.rank) && !gift && !((m.places || []).length && m.places.every(shut));
}
function firstMet(db) {
  const goals = db.targets.map((t) => t.monster);
  return db.monsters.filter((m) => db.met.includes(m.id) || (!goals.includes(m.id) && likelyMet(m, db.closed))).map((m) => m.id);
}
function start({ mog = true, closed = ['魔界'], skills = [] } = {}) {
  const db = Store.addSeed(Store.empty(), require(file));
  const ids = skills.map((n) => db.skills.find((s) => s.name === n).id);
  return { ...db, settings: { ...db.settings, mog }, closed, targets: [{ monster: db.monsters.find((m) => m.name === 'サージタウス').id, count: 1, skills: ids }] };
}
const nameIn = (db) => (id) => db.monsters.find((m) => m.id === id).name;
const press = (db, r, c) => {
  const own = (db.monsters.find((x) => x.id === c.monster) || { skills: [] }).skills;
  const stock = c.parents ? Engine.applyStep(db.stock, c) : Engine.addStock(db.stock, c.monster, [...own, ...c.skills]);
  const met = [...new Set([...db.met, ...db.stock.map((e) => e.monster), ...stock.map((e) => e.monster)])];
  const next = { ...db, stock, met };
  return [next, Engine.plan({ ...next, prev: r.trees, steady: true })];
};
const canPress = (db, r) => [...r.collect.filter((c) => !c.after), ...r.steps.filter((s) => Engine.hasParents(db.stock, s).every(Boolean))];

module.exports = { firstMet, file, skip, THREE, start, nameIn, press, canPress };
