const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../store.js');
const Engine = require('../engine.js');

const names = (db, ids) => ids.map((id) => db.monsters.find((m) => m.id === id).name);

test('モンスターの表を貼り付ける。知らないスキルは一緒に登録する', () => {
  const r = Store.paste(Store.empty(), 'monsters', '名前\t系統\tランク\t入手\tスキル\nあ\t魔獣系\tF\tすぐ\tこうげき、ぼうぎょ\nい\t\t\t不可\t\nう\t\t\t変\t');
  assert.equal(r.added, 2);
  assert.deepEqual(r.errors, ['4行目: 入手「変」が読めません']);
  const [a, b] = r.db.monsters;
  assert.deepEqual([a.name, a.family, a.rank, a.scout, a.skills.length], ['あ', '魔獣系', 'F', 1, 2]);
  assert.equal(b.scout, null);
  assert.deepEqual(r.db.skills.map((s) => s.name), ['こうげき', 'ぼうぎょ']);
});

test('配合の表を貼り付ける。同じ配合は増やさない（親の順番は問わない）', () => {
  const first = Store.paste(Store.empty(), 'recipes', '子\t親1\t親2\nえ\tあ\tい\nお\tあ\tい\tう\tえ');
  assert.deepEqual([first.added, first.db.recipes.map((x) => x.type)], [2, ['pair', 'quad']]);
  assert.deepEqual(names(first.db, first.db.recipes[0].parents), ['あ', 'い']);
  const again = Store.paste(first.db, 'recipes', 'え\tイ\tア\nお\tえ\tう\tい\tあ\nか\tあ');
  assert.deepEqual([again.added, again.updated, again.db.recipes.length], [0, 2, 2]);
  assert.equal(again.errors.length, 1);
});

test('系統配合・場所・条件を貼り付ける', () => {
  const r = Store.paste(Store.empty(), 'recipes', 'え\t甲系\t乙系\tｄ\nえ\t乙系\t甲系\tD\nえ\tあ\tい\tう');
  assert.deepEqual([r.added, r.updated, r.errors.length], [1, 1, 1]);
  const { type, families, rank } = r.db.recipes[0];
  assert.deepEqual([type, families, rank], ['family', ['甲系', '乙系'], 'D']);
  const m = Store.paste(Store.empty(), 'monsters', 'あ\t甲系\tｆ\tすぐ\t\t北 森（夜）、南 海\tクリア後').db.monsters[0];
  assert.deepEqual([m.rank, m.places, m.note], ['F', ['北 森（夜）', '南 海'], 'クリア後']);
});

test('スキルの表と、ときどき持つスキルを貼り付ける', () => {
  const r = Store.paste(Store.empty(), 'skills', '名前\t材料\t最大ポイント\n上\t下1、下2\t２００\n変\t\t多い');
  assert.deepEqual([r.db.skills.find((s) => s.name === '上').max, r.errors], [200, ['3行目: 最大ポイント「多い」が読めません']]);
  const m = Store.paste(r.db, 'monsters', 'あ\t\t\tすぐ\t\t\t\t下1').db.monsters[0];
  assert.deepEqual([m.skills, m.maybe], [[], [r.db.skills.find((s) => s.name === '下1').id]]);
  const up = r.db.skills.find((s) => s.name === '上');
  assert.deepEqual(up.from.map((id) => r.db.skills.find((s) => s.id === id).name), ['下1', '下2']);
});

test('サイズを貼り付ける。同梱のデータの更新では、手持ちや進み具合を残したまま、サイズだけが埋まる', () => {
  const row = (size) => `あ\t\t\tすぐ\t\t\t\t\t${size}`;
  const { db, errors } = Store.paste(Store.empty(), 'monsters', `${row('ｌ')}\nい\t\t\tすぐ\n${row('M').replace('あ', 'う')}`);
  assert.deepEqual([db.monsters.map((m) => m.size), errors], [['L', undefined], ['3行目: サイズ「M」が読めません']]);
  assert.equal(Store.paste(db, 'monsters', 'あ\t甲系').db.monsters[0].size, 'L'); // 空欄は、今の内容を残す
  assert.equal(Store.paste(db, 'monsters', row('S')).db.monsters[0].size, '');
  const seed = { id: '1', target: 'え', monsters: 'え,,,不可\nあ,,,すぐ\nい,,,すぐ', recipes: 'え,あ,い' };
  const first = Store.addSeed(Store.empty(), seed);
  const mine = { ...first, stock: [{ monster: first.monsters[1].id, count: 2, skills: [] }], met: [first.monsters[1].id], start: { key: 'x', round: 2 } };
  const next = Store.addSeed(mine, { ...seed, id: '2', monsters: 'え,,,不可,,,,,L\nあ,,,すぐ\nい,,,すぐ' });
  assert.deepEqual(next.monsters.map((m) => m.size || ''), ['L', '', '']);
  assert.deepEqual([next.stock, next.met, next.start, next.targets], [mine.stock, mine.met, mine.start, mine.targets]);
});

test('同梱のデータの更新は、自分で直した内容・消した配合や目標を戻さない', () => {
  const seed = { id: '1', target: 'え', monsters: 'え,,,不可\nあ,,,面倒\nい,,,すぐ', recipes: 'え,あ,い' };
  const first = Store.addSeed(Store.empty(), seed);
  assert.deepEqual([first.targets.length, first.recipes.length], [1, 1]);
  const mine = { ...first, targets: [], recipes: [], monsters: first.monsters.map((m) => (m.name === 'あ' ? { ...m, scout: 1 } : m)) };
  const next = Store.addSeed(mine, { ...seed, id: '2', skills: 'わざ,,150', monsters: seed.monsters + ',わざ' });
  assert.deepEqual([next.seeded, next.targets, next.recipes, next.monsters.length], ['2', [], [], 3]);
  assert.equal(next.monsters.find((m) => m.name === 'あ').scout, 1);
  assert.deepEqual(next.monsters.find((m) => m.name === 'い').skills, [next.skills[0].id]);
});

test('同梱のデータで足した配合は一度だけ入る。進み具合は本人の値を残す', () => {
  const seed = { id: '1', target: 'え', monsters: 'え,,,不可\nあ,,,すぐ\nい,,,すぐ', recipes: 'え,あ,い' };
  const first = Store.addSeed(Store.empty(), seed);
  const next = { ...seed, id: '2', settings: { mog: true }, closed: ['魔界'], added: 'え,あ,あ\nあ,い,乙系' };
  const db = Store.addSeed(first, next);
  assert.deepEqual([db.recipes.map((r) => r.type), db.settings, db.closed], [['pair', 'pair', 'half'], { mog: true }, ['魔界']]);
  // 消した配合は、次の版で足し直さない（added から外してあれば）
  const later = Store.addSeed({ ...db, recipes: [], settings: { mog: false } }, { ...next, id: '3', added: '' });
  assert.deepEqual([later.recipes, later.settings], [[], { mog: false }]);
});

test('同梱のデータの onlyFirst は、2回目からは入れ直さない。空いている系統は埋まる', () => {
  const seed = { id: '1', target: 'え', closed: ['魔界'], added: 'え,い,い', onlyFirst: ['closed', 'added'], monsters: 'え,,,不可\nあ,,,すぐ\nい,,,すぐ', recipes: 'え,あ,い' };
  const first = Store.addSeed(Store.empty(), seed);
  assert.deepEqual([first.closed, first.recipes.length], [['魔界'], 2]);
  const next = Store.addSeed({ ...first, closed: [], recipes: first.recipes.slice(0, 1) }, { ...seed, id: '2', monsters: 'あ,甲系,,' });
  assert.deepEqual([next.closed, next.recipes.length, next.monsters.find((m) => m.name === 'あ').family], [[], 1, '甲系']);
});

test('「モンスター × 系統」の配合を貼り付ける', () => {
  const r = Store.paste(Store.empty(), 'recipes', 'え\tあ\t乙系\nえ\t乙系\tあ\nえ\t甲系\t乙系');
  assert.deepEqual([r.added, r.updated, r.errors.length], [1, 1, 1]);
  assert.deepEqual([r.db.recipes[0].type, names(r.db, r.db.recipes[0].parents), r.db.recipes[0].families], ['half', ['あ'], ['乙系']]);
});

test('「データだけ」の読み込みは、手持ちを名前で結び直して残す', () => {
  const phone = {
    ...Store.empty(),
    monsters: [{ id: 'm1', name: 'あ', skills: [] }, { id: 'm2', name: 'い', skills: ['s1'] }],
    skills: [{ id: 's1', name: 'わざ', from: [] }],
    stock: [{ monster: 'm1', count: 2, skills: ['s1'] }, { monster: 'pair:m1+m2', count: 1, skills: [] }],
    met: ['m1', 'm2'], closed: ['魔界'],
  };
  const file = {
    ...Store.empty(),
    monsters: [{ id: 'x9', name: 'ア', skills: [] }, { id: 'm2', name: 'べつ', skills: [] }],
    skills: [{ id: 'k1', name: 'わざ', from: [] }],
  };
  const db = Store.replaceData(phone, file);
  assert.deepEqual(db.stock[0], { monster: 'x9', count: 2, skills: ['k1'] });
  const added = db.monsters.find((m) => m.name === 'い');
  assert.notEqual(added.id, 'm2');
  assert.deepEqual(added.skills, ['k1']);
  // 新しく増えた「べつ」は、仲間にしたことにしない
  assert.deepEqual([db.met, db.closed], [['x9', added.id], ['魔界']]);
  assert.equal(db.stock[1].monster, 'pair:' + ['x9', added.id].sort().join('+'));
});

test('途中の段は、書き出して読み込んでも同じ。前の版の形は直し、壊れていれば捨てる', () => {
  const read = (batch) => Store.checkFile(JSON.stringify({ ...Store.empty(), batch })).batch;
  const now = { fuses: [{ key: 'k', step: null, count: 2, done: 1 }], gather: [{ monster: 'm1', need: 1, got: 1 }], old: 0 };
  assert.deepEqual([read(now), read(null)], [now, null]);
  assert.deepEqual(read({ left: [{ key: 'k', count: 2 }], done: [{ child: 'm1', count: 1 }, { child: 'm2', count: 2 }] }),
    { fuses: [{ key: 'k', step: null, count: 2, done: 0 }], gather: [], old: 3 });
  assert.deepEqual([read({}), read('x'), read({ left: 1, done: [] })], [null, null, null]);
});

test('違うファイルは読み込まない', () => {
  assert.throws(() => Store.checkFile('あ'), /読み込めません/);
  assert.throws(() => Store.checkFile('{"a":1}'), /保存したファイルを選んで/);
  assert.throws(() => Store.checkFile('{"monsters":[1],"recipes":[],"skills":[]}'), /壊れていて/);
  assert.equal(Store.checkFile(JSON.stringify(Store.empty())).version, 1);
});

test('同梱のデータで場所やランダムのスキルが増えたモンスターには、本人の分を残したまま足す', () => {
  const seed = (id, row, wider) => ({ id, target: 'あ', monsters: `あ,甲系,F,すぐ,,カレキ地方 草原,,力1\n${row}`, recipes: '', wider });
  const old = Store.addSeed(Store.empty(), seed('1', 'い,甲系,F,すぐ,,カレキ地方 草原,,力1', []));
  const mine = { ...old, monsters: old.monsters.map((m) => (m.name === 'い' ? { ...m, places: ['マルタ地方 自分で書いた所'] } : m)) };
  const row = 'い,甲系,F,すぐ,,カレキ地方 草原、カレキ地方 湿原,,力1、守り1';
  const look = (db) => { const m = db.monsters.find((x) => x.name === 'い'); return [m.places, m.maybe.map((x) => db.skills.find((s) => s.id === x).name)]; };
  assert.deepEqual(look(Store.addSeed(mine, seed('2', row, ['い']))), [['マルタ地方 自分で書いた所', 'カレキ地方 草原', 'カレキ地方 湿原'], ['力1', '守り1']]);
  assert.deepEqual(look(Store.addSeed(mine, seed('2', row))), [['マルタ地方 自分で書いた所'], ['力1']]);
});

test('種類を取り違えた表は、登録を書き換えずに断る', () => {
  const db = Store.paste(Store.empty(), 'monsters', 'キラーマシン,物質系,B').db;
  for (const text of ['子,親1,親2\nキラーマシン,メタルハンター,さまようよろい', 'キラーマシン,物質系,ZZ']) {
    const r = Store.paste(db, 'monsters', text);
    assert.equal(r.errors.length, 1);
    assert.deepEqual([r.added, r.updated, r.db.monsters], [0, 0, db.monsters]);
  }
});

test('前の版になかったモンスターを名前だけ登録していたら、作り方も入る。前の版からいて作り方を消したものには戻さない', () => {
  const old = { id: 'a', target: 'あ', monsters: 'あ\n親', recipes: 'あ,親,親' };
  let db = { ...Store.addSeed(Store.empty(), old), recipes: [] }; // 「あ」の作り方は、本人が消した
  db = Store.paste(db, 'monsters', '新しい子').db;
  const seed = { ...old, id: 'b', had: ['あ', '親'], monsters: 'あ\n親\n新しい子', recipes: 'あ,親,親\n新しい子,親,親' };
  const next = Store.addSeed(db, seed);
  const name = (id) => next.monsters.find((m) => m.id === id).name;
  assert.deepEqual(next.recipes.map((r) => name(r.child)), ['新しい子']);
});

test('「もとから持つスキル」が増えたら、捕まえた個体といまの段にも足す（集め直しにならない）', () => {
  const before = [{ id: 'a', skills: [] }, { id: 'b', skills: ['z'] }, { id: 'c', skills: [] }, { id: 'd', skills: [] }];
  const monsters = [{ id: 'a', skills: ['x'] }, { id: 'b', skills: ['z', 'y'] }, { id: 'c', skills: ['w'] }, { id: 'd', skills: ['v'] }];
  const p = (monster, unit) => ({ monster, unit, skills: [], lucky: [], how: 'scout' });
  const step = { parents: [p('a', []), p('b', ['z'])], child: 'c', skills: [] };
  const row = (monster, unit, got) => ({ monster, unit, lucky: [], source: 'mog', place: null, need: 1, got });
  const db = { ...Store.empty(), monsters, stock: [{ monster: 'a', count: 1, skills: [] }, { monster: 'c', count: 1, skills: [] }, { monster: 'd', count: 2, skills: [] }],
    batch: { gather: [row('a', [], 1), row('b', ['z'], 0)], ahead: [], fuses: [{ key: Engine.stepKey(step), step, count: 1, done: 0, copies: [step.parents] }], old: 0, full: true } };
  const next = Engine.fillOwn(before, db);
  const skills = (id) => next.stock.filter((e) => e.monster === id).map((e) => [e.count, e.skills]);
  assert.deepEqual(skills('a'), [[1, ['x']]]); // この段で捕まえた分
  assert.deepEqual(skills('c'), [[1, []]]);    // 配合で生まれたかもしれない分は触らない
  assert.deepEqual(skills('d'), [[2, ['v']]]); // 手順に出てこない手持ち
  assert.deepEqual(next.batch.gather.map((x) => x.unit), [['x'], ['z']]);
  assert.equal(next.batch.fuses[0].key, Engine.stepKey(next.batch.fuses[0].step));
  assert.deepEqual(Engine.haveParents(next.batch, next.stock), [[true, false]]);
});

test('配合の表で、ランクの場所を間違えた行や「系」のない系統は、登録せずに断る', () => {
  for (const line of ['こども,スライム,ドラキー,F', 'こども,スライム系,F', 'こども,スライム系,ドラキー,F']) {
    const r = Store.paste(Store.empty(), 'recipes', line);
    assert.equal(r.errors.length, 1, line);
    assert.deepEqual([r.added, r.db.monsters.length, r.db.recipes.length], [0, 0, 0], line);
  }
  assert.equal(Store.paste(Store.empty(), 'recipes', 'こども,スライム系,ドラゴン系,F').added, 1);
});

test('初めて開いたときは、目標も「仲間にした」も空。前の版で答えたものは引き継ぐ', () => {
  const db = Store.addSeed(Store.empty(), { id: '1', settings: { mog: true }, monsters: 'え,,A,不可\nあ,,F,すぐ', recipes: 'え,あ,あ' });
  assert.deepEqual([db.targets, db.met, db.asked, db.closed, db.settings], [[], [], [], [], { mog: true }]);
  const old = Store.checkFile(JSON.stringify({ ...db, asked: undefined, metSeen: [db.monsters[0].id], metInit: true, verified: { a: true } }));
  assert.deepEqual([names(old, old.asked), 'metSeen' in old, 'verified' in old, 'metInit' in old], [['え'], false, false, false]);
});

test('漢字の名前は、よみがなの一部でも見つかる。のばす棒や小さいかなの違いも気にしない', () => {
  const hit = (name, typed) => Store.match(Store.wordsOf(name), typed);
  assert.deepEqual([hit('神さま', 'かみさま'), hit('神さま', 'かみ'), hit('神さま', '神'), hit('神さま', 'さま'), hit('神さま', 'すらいむ')], [0, 1, 1, 2, -1]);
  assert.deepEqual([hit('邪神ニズゼルファ', 'じゃしん'), hit('聖鳥テペル', 'てぺる'), hit('キラーマシン2', 'きらましん'), hit('キラーマシン2', '２')], [1, 2, 1, 2]);
});

test('五十音順は、よみで並べる。アルファベットで始まる名前はいちばん後ろ', () => {
  const list = ['Sキラーマシン', '竜王', 'スライム', '神さま', 'ゴーレム', 'アークデーモン'].map((name) => ({ name }));
  assert.deepEqual(list.sort(Store.byName).map((x) => x.name), ['アークデーモン', '神さま', 'ゴーレム', 'スライム', '竜王', 'Sキラーマシン']);
});

test('よみがなで空のまま登録されたものは、本物にまとめる。自分で中身を入れたものは残す', () => {
  let db = Store.paste(Store.empty(), 'monsters', '神さま,？？？系,X,不可\nあ,,F,すぐ').db;
  db = Store.paste(db, 'recipes', '神さま,あ,あ').db;
  db = Store.paste(db, 'monsters', 'かみさま\nじぶんの,スライム系,F').db;
  const id = (name) => db.monsters.find((m) => m.name === name).id;
  const next = Store.mergeBlank({ ...db, targets: [{ monster: id('かみさま'), count: 1, skills: [] }], met: [id('かみさま'), id('あ')] });
  assert.deepEqual([next.monsters.map((m) => m.name), names(next, next.targets.map((t) => t.monster)), names(next, next.met)], [['神さま', 'あ', 'じぶんの'], ['神さま'], ['神さま', 'あ']]);
  assert.equal(Store.mergeBlank(next), next);
});

test('空の登録をまとめるとき、同じ目標は1つに、作ったモンスターは数を足す。手順の途中は続ける', () => {
  let db = Store.paste(Store.empty(), 'monsters', '神さま,？？？系,X,不可\nあ,,F,すぐ').db;
  db = Store.paste(db, 'monsters', 'かみさま').db;
  const [real, a, blank] = ['神さま', 'あ', 'かみさま'].map((n) => db.monsters.find((m) => m.name === n).id);
  const own = [{ monster: real, count: 1, skills: [] }, { monster: blank, count: 1, skills: [] }];
  const going = { ...db, targets: [{ monster: a, count: 1, skills: [] }], stock: own, trees: [{ monster: a }], batch: { no: 2 }, start: { own, got: [] } };
  const next = Store.mergeBlank(going);
  assert.deepEqual([next.stock, next.trees, next.batch], [[{ monster: real, count: 2, skills: [] }], going.trees, going.batch]);
  assert.ok(next.start.own.every((e) => e.monster === real));
  const both = Store.mergeBlank({ ...going, targets: own });
  assert.deepEqual([both.targets.length, both.trees, both.batch], [1, [], null]);
});

test('中身の形が違うファイルは、読み込まない', () => {
  const db = Store.paste(Store.empty(), 'monsters', 'あ,,F,すぐ').db;
  for (const bad of [{ stock: null }, { targets: [null] }, { met: 'x' }]) {
    assert.throws(() => Store.checkFile(JSON.stringify({ ...db, ...bad })), /壊れていて/);
  }
});

test('限定モンスターを出すかどうかの設定は、保存しても残る', () => {
  const db = { ...Store.empty(), settings: { mog: true, limited: true, skillSlots: 9 } };
  assert.deepEqual(Store.checkFile(JSON.stringify(db)).settings, { mog: true, limited: true });
});
