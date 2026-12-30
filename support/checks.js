const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../engine.js');
const { rng, randomCase, bruteForce, bruteMog, canReach, simulate, effort } = require('./random.js');

// 段の数を数えずに、手間だけがいちばん少ない手順を出させる（総当たりの答えと比べるため）
const flat = (d) => ({ ...d, settings: { ...d.settings, stageEffort: 0 } });

function checkPlainCases(from, to) {
  test(`ランダム: 手持ちなしなら、いつも最小の手間になる（${from}〜${to}）`, () => {
    for (let seed = from; seed <= to; seed++) {
      const d = flat(randomCase(seed, false));
      const r = Engine.plan(d);
      const want = bruteForce(d);
      if (want === null) { assert.equal(r.problems.length, 1, `seed ${seed}`); continue; }
      assert.deepEqual(r.problems, [], `seed ${seed}`);
      assert.equal(effort(d, r), want, `seed ${seed}`);
      simulate(d, r);
    }
  });
}

// 手持ちありは「まれに最小にならない」ことを設計で認めている。手順が実行できることは必ず守る
function checkStockCases(from, to) {
  test(`ランダム: 手持ちありでも手順は必ず実行でき、ほとんどで最小になる（${from}〜${to}）`, (t) => {
    let solved = 0, exact = 0, missed = 0;
    for (let seed = from; seed <= to; seed++) {
      const d = flat(randomCase(seed, true));
      const r = Engine.plan(d);
      const want = bruteForce(d);
      if (want === null) { assert.equal(r.problems.length, 1, `seed ${seed}`); continue; }
      if (r.problems.length) { missed++; continue; }
      simulate(d, r);
      assert.ok(effort(d, r) >= want, `seed ${seed}: 最小より小さいのはおかしい`);
      solved++;
      if (effort(d, r) === want) exact++;
    }
    t.diagnostic(`最小と一致 ${exact}/${solved}、作れるのに見つからない ${missed}`);
    assert.equal(missed, 0);
    assert.ok(exact / solved > 0.97);
  });
}

// モグダンジョンが使えて、場所0と場所1にはまだ行けない場合
function mogCase(seed, withStock) {
  const d = randomCase(seed, withStock);
  const r = rng(seed + 1);
  d.settings.mog = true;
  d.closed = r() < 0.7 ? ['場所0', '場所1'] : [];
  d.met = d.monsters.filter(() => r() < 0.15).map((m) => m.id);
  return d;
}
function mog(from, count) {
  test(`モグダンジョン: スキルなしなら、ほとんどで総当たりの最小になる（${from}〜）`, (t) => {
    let solved = 0, exact = 0, over = 0, sum = 0;
    for (let seed = from; seed < from + count; seed++) {
      const d = flat(mogCase(seed, false));
      d.recipes = d.recipes.filter((x) => x.type !== 'family');
      d.monsters = d.monsters.map((m) => ({ ...m, skills: [], maybe: [] }));
      d.targets[0].skills = [];
      const r = Engine.plan(d);
      const want = bruteMog(d);
      if (want === null) { assert.equal(r.problems.length, 1, `seed ${seed}`); continue; }
      assert.deepEqual(r.problems, [], `seed ${seed}`);
      simulate(d, r);
      const got = effort(d, r);
      assert.ok(got >= want, `seed ${seed}: 最小より小さいのはおかしい（${got} < ${want}）`);
      solved++;
      if (got === want) exact++; else if (want < 1000) { over += got - want; }
      if (want < 1000) sum += want;
    }
    t.diagnostic(`最小と一致 ${exact}/${solved}、余計な手間は全体の ${(over / sum * 100).toFixed(2)}%`);
    assert.ok(exact / solved > 0.97);
  });
  test(`モグダンジョン: 「捕まえた」「配合した」をばらばらの順で押しても、残りは毎回減って、最後はなくなる（${from}〜）`, (t) => {
    let presses = 0, plans = 0, extra = 0;
    for (let seed = from; seed < from + count; seed++) {
      let d = mogCase(seed, seed % 2 === 0);
      if (seed % 5 === 0) d.targets.push({ monster: d.monsters[seed % d.monsters.length].id, count: 1 + (seed % 2), skills: [] });
      const random = rng(seed);
      let r = Engine.plan(d);
      if (r.problems.length) continue;
      plans++;
      const rest = () => r.collectCount + r.fusionCount;
      while (rest()) {
        simulate(d, r);
        const ready = r.steps.filter((s) => Engine.hasParents(d.stock, s).every(Boolean));
        const can = [...r.collect.filter((c) => !c.after), ...r.unregistered, ...ready];
        assert.ok(can.length, `seed ${seed}: 進めない`);
        const c = can[Math.floor(random() * can.length)];
        const m = d.monsters.find((x) => x.id === c.monster);
        const stock = c.parents ? Engine.applyStep(d.stock, c) : Engine.addStock(d.stock, c.monster, [...(m ? m.skills : []), ...(c.skills || [])]);
        const before = rest();
        d = { ...d, stock, met: [...new Set([...d.met, ...d.stock.map((e) => e.monster), ...stock.map((e) => e.monster)])] };
        r = Engine.plan({ ...d, prev: r.trees, steady: true });
        assert.deepEqual(r.problems, [], `seed ${seed}`);
        presses++;
        assert.ok(rest() < before + 6, `seed ${seed}: 残りが大きく増えた`);
        if (rest() !== before - 1) extra++;
      }
    }
    t.diagnostic(`${plans}件で ${presses}回押した。残りがちょうど1減らなかった ${extra}`);
    assert.ok(extra / presses < 0.005);
  });
  test(`前の手順を続けている途中で、手持ち・配合・行ける場所を直しても、手順は必ず実行できる（${from}〜）`, (t) => {
    let edits = 0;
    for (let seed = from; seed < from + count; seed++) {
      let d = mogCase(seed, true);
      if (seed % 3 === 0) d.settings.mog = false;
      const random = rng(seed * 3);
      const drop = (list) => { const i = Math.floor(random() * list.length); return list.filter((_, j) => j !== i); };
      let r = Engine.plan(d);
      for (let i = 0; i < 5 && !r.problems.length; i++) {
        d = [
          () => ({ ...d, stock: drop(d.stock) }),
          () => ({ ...d, recipes: drop(d.recipes) }),
          () => ({ ...d, closed: random() < 0.5 ? ['場所2'] : [] }),
          () => ({ ...d, monsters: d.monsters.map((m) => (random() < 0.3 ? { ...m, maybe: [], family: '甲系' } : m)) }),
          () => ({ ...d, settings: { ...d.settings, mog: !d.settings.mog } }),
          () => (r.steps.length ? { ...d, stock: Engine.applyStep(d.stock, r.steps[0]) } : d),
        ][Math.floor(random() * 6)]();
        // 手で直したときも、うっかり steady が付いていても、できない手順を出さない
        r = Engine.plan({ ...d, prev: r.trees, steady: random() < 0.5 });
        if (!r.problems.length) simulate(d, r);
        edits++;
      }
    }
    t.diagnostic(`直した回数 ${edits}`);
  });
}

// 段の数も手間に数えたとき（いつもの使い方）。数えないときより段が増えたり、段が減る分より多く捕まえたりしないか
function checkDepth(from, count) {
  test(`段の数も手間に数えると、段が減るか同じで、余計に捕まえすぎない（${from}〜）`, (t) => {
    let plans = 0, less = 0, worse = 0;
    for (let seed = from; seed < from + count; seed++) {
      const d = mogCase(seed, seed % 2 === 0);
      if (seed % 3 === 0) d.settings.mog = false;
      const [a, b] = [flat(d), d].map((x) => Engine.plan(x));
      assert.equal(a.problems.length, b.problems.length, `seed ${seed}: 作れるかどうかが変わった`);
      if (a.problems.length) continue;
      simulate(d, b);
      plans++;
      const [x, y] = [a, b].map((r) => ({ stages: Engine.schedule(r).length, work: effort(d, r) }));
      if (y.stages < x.stages) less++;
      if (y.work + Engine.DEFAULT_SETTINGS.stageEffort * y.stages > x.work + Engine.DEFAULT_SETTINGS.stageEffort * x.stages) worse++;
    }
    t.diagnostic(`${plans}件、段が減った ${less}、かえって手間が増えた ${worse}`);
    assert.ok(less > 0 && worse / plans < 0.03);
  });
}

// 作れるものを「作れない」と言わないか。子に親と同じ種族を選べるとき（実際のルール）は、1件も取りこぼさない
function checkReach(from, count) {
  test(`モグダンジョン: 作れるものは、必ず手順が出る（${from}〜）`, (t) => {
    let can = 0, missed = 0;
    for (let seed = from; seed < from + count; seed++) {
      const d = mogCase(seed, seed % 2 === 0);
      if (!canReach(d)) continue;
      can++;
      const r = Engine.plan(d);
      if (!r.problems.length) { simulate(d, r); continue; }
      assert.ok(!d.settings.canKeepParentSpecies, `seed ${seed}: 作れるのに、作れないと出た`);
      missed++;
    }
    t.diagnostic(`作れる ${can}件のうち、見つからない ${missed}`);
    assert.ok(missed / can < 0.02);
  });
}

// 段に分けたものを、段ごとにまとめてやってみる
function playRounds(r, rounds) {
  const late = new Set(r.collect.filter((c) => c.after && r.steps.some((s) => s.child === c.monster)).map((c) => c.monster));
  const children = [];
  const met = new Set();
  const key = (id, skills) => `${id}/${[...skills].sort()}`;
  const used = new Map();
  for (const list of rounds) {
    const made = [];
    for (const { step: s, count } of list) {
      for (let i = 0; i < count; i++) {
        for (const p of s.parents) {
          if (p.how === 'fuse') {
            const at = children.indexOf(key(p.monster, p.skills));
            assert.ok(at >= 0, '親が、前の段までにできていない');
            children.splice(at, 1);
          } else if (p.how === 'scout' && late.has(p.monster)) assert.ok(met.has(p.monster), 'まだ1体も作っていないものを、捕まえようとしている');
        }
        made.push([s.child, key(s.child, s.skills)]);
      }
      used.set(s, (used.get(s) || 0) + count);
    }
    for (const [id, k] of made) { children.push(k); met.add(id); }
  }
  assert.ok(r.steps.every((s) => used.get(s) === s.count), '段に入っていない配合がある');
  assert.equal(rounds.length, fewest(r, late), '段の数が、いちばん少なくなっていない');
}
// できるものを毎回全部やったときの段の数（これより少なくはできない）
function fewest(r, late) {
  const key = (id, skills) => `${id}/${[...skills].sort()}`;
  let rest = r.steps.flatMap((s) => Array.from({ length: s.count }, (_, k) => ({ s, parents: (s.copies && s.copies[k]) || s.parents })));
  const have = [], met = new Set();
  let n = 0;
  for (; rest.length; n++) {
    const born = [], wait = [];
    for (const x of rest) {
      const bag = [...have];
      const ok = x.parents.every((p) => {
        if (p.how === 'scout' && late.has(p.monster)) return met.has(p.monster);
        if (p.how !== 'fuse') return true;
        const at = bag.indexOf(key(p.monster, p.skills));
        if (at >= 0) bag.splice(at, 1);
        return at >= 0;
      });
      if (!ok) { wait.push(x); continue; }
      have.splice(0, have.length, ...bag);
      born.push(x.s);
    }
    assert.ok(born.length, '進めない');
    born.forEach((s) => { have.push(key(s.child, s.skills)); met.add(s.child); });
    rest = wait;
  }
  return n;
}
function checkRounds(from, count) {
  test(`段: どの段も、前の段までにそろうものだけでできる。段の途中で中身が変わらない（${from}〜）`, (t) => {
    let plans = 0, most = 0, presses = 0, moved = 0;
    for (let seed = from; seed < from + count; seed++) {
      let d = mogCase(seed, seed % 2 === 0);
      if (seed % 3 === 0) d.settings.mog = false;
      if (seed % 4 === 0) d.targets.push({ monster: d.monsters[seed % d.monsters.length].id, count: 2, skills: [] });
      let r = Engine.plan(d);
      if (r.problems.length || !r.steps.length) continue;
      plans++;
      let rounds = Engine.schedule(r);
      playRounds(r, rounds);
      most = Math.max(most, rounds.length);
      // 段の中を好きな順に押す。残りは、その段の分だけが減っていく
      const random = rng(seed);
      const left = new Map(rounds[0].map((x) => [Engine.stepKey(x.step), x.count]));
      while (left.size) {
        const now = rounds[0].filter((x) => left.has(Engine.stepKey(x.step)));
        const { step } = now[Math.floor(random() * now.length)];
        const k = Engine.stepKey(step);
        const stock = Engine.applyStep(d.stock, step);
        const met = [...d.met, ...step.parents.map((p) => p.monster), step.child, ...stock.map((e) => e.monster)];
        d = { ...d, stock, met: [...new Set(met)].filter((id) => d.monsters.some((m) => m.id === id)) };
        if (left.get(k) > 1) left.set(k, left.get(k) - 1); else left.delete(k);
        r = Engine.plan({ ...d, prev: r.trees, steady: true });
        assert.deepEqual(r.problems, [], `seed ${seed}`);
        presses++;
        if (!left.size) break;
        rounds = Engine.schedule(r, [...left].map(([key, n]) => ({ key, count: n })));
        const shown = rounds[0].map((y) => `${Engine.stepKey(y.step)}:${y.count}`).sort();
        if (String(shown) !== String([...left].map(([key, n]) => `${key}:${n}`).sort())) { moved++; break; }
      }
    }
    t.diagnostic(`${plans}件、いちばん多くて ${most}段、${presses}回押した。段の途中で中身が変わった ${moved}`);
    assert.ok(moved / presses < 0.02); // スキル違いの同じ種族が手持ちにいると、まれに入れ替わる（手順は最後まで正しい）
  });
}

// 手持ち・仲間・いまの段（集める行と配合の行の、中身・並び・数）を、くらべられる形にする
const plain = ({ stock, met, batch }) => JSON.stringify([
  stock.map((e) => `${e.monster}/${[...(e.skills || [])].sort()}:${e.count}`).sort(), [...met].sort(),
  batch.gather.map((x) => [x.source, x.place, x.monster, x.unit, x.need, x.got, x.first]), batch.fuses.map((f) => [f.key, f.count, f.done]),
]);
// 前からある行（並び・捕まえた数・配合した数）はそのままで、配合が増えただけか
function onlyGrew(a, b) {
  const [[stock, met, rows, fuses], [stock2, met2, rows2, fuses2]] = [a, b].map((x) => JSON.parse(x));
  const same = (list, list2, need) => list.every((x, i) => list2[i] && x.every((v, n) => (n === need ? v <= list2[i][n] : String(v) === String(list2[i][n]))));
  return String([stock, met]) === String([stock2, met2]) && same(rows, rows2, 4) && same(fuses, fuses2, 1);
}
// 残りの配合に足りない親の数を、別のやり方で数える（種類ごとに、要る数 − 手持ち。この段でできた子は、まだ使わない）
function lacking(b, stock) {
  const kind = (id, skills) => `${id}/${[...skills].sort()}`;
  const need = new Map();
  for (const f of b.fuses) for (const p of f.step.parents) need.set(kind(p.monster, p.unit), (need.get(kind(p.monster, p.unit)) || 0) + f.count - f.done);
  const born = (k) => b.fuses.filter((f) => kind(f.step.child, f.step.skills) === k).reduce((n, f) => n + f.done, 0);
  const have = (k) => Math.max(0, stock.filter((e) => kind(e.monster, e.skills || []) === k).reduce((n, e) => n + e.count, 0) - born(k));
  return [...need].reduce((n, [k, m]) => n + Math.max(0, m - have(k)), 0);
}

// いま配合できるのに、先の段に回っている配合。この段でできた子を親に使うものは、間を置くので数えない
function heldBack({ stock, batch }, r, rounds) {
  const copies = (x) => x.copies || Array.from({ length: x.count }, () => x.step.parents);
  const born = batch.fuses.flatMap((f) => Array.from({ length: f.done }, () => ({ monster: f.step.child, unit: f.step.skills })));
  let bag = [...born, ...rounds[0].flatMap(copies).flat()].reduce((list, p) => Engine.takeStock(list, p), stock);
  const late = new Set(r.collect.filter((c) => c.after && r.steps.some((s) => s.child === c.monster)).map((c) => c.monster));
  return rounds.slice(1).flat().filter((x) => copies(x).some((parents) => {
    let left = bag;
    const ok = parents.every((p) => {
      if (p.how !== 'stock') return p.how !== 'fuse' && !(p.how === 'scout' && late.has(p.monster));
      const next = Engine.takeStock(left, p);
      const have = next !== left;
      left = next;
      return have;
    });
    if (ok) bag = left;
    return ok;
  })).map((x) => x.step.child);
}

// 画面と同じ動かし方で、最後の段まで進める。捕まえる・取り消す・配合する・まとめて終わらせる・（edit なら）手持ちを直す、をばらばらに押す。
// 途中で確かめること: 残りの数が合う、押した行だけが増える、取り消すと元に戻る、次の段に印が残らない
function playStages(d, random, why, edit) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const seen = { stages: 0, presses: 0, undone: 0, edits: 0, moved: 0, grew: 0, ways: 0, odd: 0, ahead: 0, lost: 0, extra: 0 };
  let r;
  let start = { key: '', round: 0, own: d.stock, got: [], log: [] };
  const empty = !d.stock.length;
  // 目標のスキルの道のり。はじめに手持ちがなければ、必ず捕まえた1体（そのスキルを自分で持つ種族）から始まり、目標で終わる
  const natural = (x) => { const m = d.monsters.find((y) => y.id === x.monster); return Boolean(m) && [...m.skills, ...(m.maybe || [])].includes(x.skill); };
  let first = true;
  const ways = (rounds) => {
    const list = Engine.timeline({ start, batch: d.batch }, rounds);
    for (const x of r.routes) {
      const { skills } = d.targets.find((t) => t.monster === x.target && t.skills.includes(x.skill));
      const ends = list.flatMap(({ step }, i) => (step.child === x.target && skills.every((s) => step.skills.includes(s)) ? [i] : []));
      const found = ends.map((i) => Engine.trace(list, d, { monster: x.target, how: 'fuse', unit: list[i].step.skills }, x.skill, i + 1));
      for (const lines of found) {
        assert.deepEqual([lines[0].at(-1).monster, lines[0].at(-1).skill], [x.target, x.skill], `${why}: 道のりの終わりが目標ではない`);
        assert.ok(!empty || seen.edits || lines.every((l) => l[0].how !== 'stock' || natural(l[0])), `${why}: 道のりが途中で切れている`);
        assert.ok(lines.every((l) => l.every((y, i) => !i || y.no >= (l[i - 1].no || 0))), `${why}: 段の順に並んでいない`);
      }
      if (first && ends.length) {
        const plainWay = (lines) => JSON.stringify(lines.map((l) => l.map((y) => [y.monster, y.skill, y.how])));
        seen.ways++;
        if (!found.some((lines) => plainWay(lines) === plainWay(x.lines))) seen.odd++;
      }
    }
    first = false;
  };
  const go = (patch, steady = true) => { // 戻り値: いまの段が終わったか
    const before = d;
    d = { ...d, ...patch };
    d.met = [...new Set([...d.met, ...d.stock.map((e) => e.monster).filter((id) => d.monsters.some((m) => m.id === id))])];
    start = Engine.tally({ ...before, start }, { ...d, start }, steady);
    r = Engine.plan({ ...d, prev: d.trees, steady });
    if (seen.edits && r.problems.length) { d = { ...d, batch: null }; return true; } // 手持ちを直したせいで、作れなくなった
    assert.deepEqual(r.problems, [], why);
    const { rounds, batch, over } = Engine.follow(r, { batch: d.batch, stock: d.stock, steady });
    d = JSON.parse(JSON.stringify({ ...d, batch, trees: r.trees })); // 保存して開き直しても同じ
    start = JSON.parse(JSON.stringify({ ...start, round: start.round + (over ? 1 : 0) }));
    if (batch) assert.deepEqual(heldBack(d, r, rounds), [], `${why}: いま配合できるのに、先の段に回っている`);
    ways(rounds);
    return over || !batch;
  };
  d = { ...d, batch: null, trees: [] };
  go({}, false);
  for (let n = 0; d.batch; n++) {
    assert.ok(n < 400, `${why}: 終わらない`);
    const { gather, fuses } = d.batch;
    assert.ok(gather.every((x) => x.got >= 0 && x.got <= x.need && x.need > 0), why);
    assert.equal(gather.reduce((m, x) => m + x.need - x.got, 0), lacking(d.batch, d.stock), `${why}: 残りの数が合わない`);
    const what = random();
    if (edit && what < 0.05) { // 一覧は組み直してよいが、捕まえた印は手持ちと合っていること（上で見る）
      const i = Math.floor(random() * d.stock.length);
      const stock = random() < 0.5 ? d.stock.filter((_, j) => j !== i) : Engine.addStock(d.stock, pick(d.monsters).id, []);
      if (Engine.plan({ ...d, stock }).problems.length) continue; // もう手に入らないものを消した
      go({ stock }, false);
      seen.edits++;
      continue;
    }
    const open = gather.flatMap((x, i) => (x.got < x.need ? [i] : []));
    // 手順ぜんたいの捕まえる一覧。いまの段の行を含み、残りの合計は計算の結果と合う
    const all = Engine.catchList(d, r);
    const more = all.reduce((m, x) => m + x.need - x.got, 0) - r.collectCount;
    assert.ok(more >= 0, `${why}: 全部の一覧から、捕まえるものが抜けている`);
    if (more) seen.extra++;
    const can = all.filter((x) => x.got < x.need && !x.later);
    if (can.length && random() < 0.15) {
      const x = pick(can);
      const row = (list) => list.find((y) => y.source === x.source && y.place === x.place && y.monster === x.monster && String([...y.unit].sort()) === String([...x.unit].sort()));
      const next = Engine.catchAny(d, x);
      if (!x.got) assert.equal(plain(Engine.uncatchAny({ ...d, ...next }, x)), plain(d), `${why}: 先の分を取り消しても元に戻らない`);
      go(next);
      seen.ahead++;
      const now = row(Engine.catchList(d, r));
      if (!now || now.got !== x.got + 1) seen.lost++;
      continue;
    }
    const left = fuses.filter((f) => f.done < f.count);
    let over, want; // want は、押した直後（計算し直す前）の中身
    const press = (patch) => { want = plain({ ...d, ...patch }); over = go(patch); seen.presses++; };
    if (open.length && what < 0.7) {
      const at = pick(open);
      const before = plain(d);
      const next = Engine.catchOne(d, at);
      assert.deepEqual(next.batch.gather.map((x) => x.got), gather.map((x, i) => x.got + (i === at)), `${why}: 押した行だけが増える`);
      if (!gather[at].got) assert.equal(plain(Engine.uncatch({ ...d, ...next }, at)), before, `${why}: 取り消しても元に戻らない`);
      press(next);
      if (!over && !gather[at].got && plain(d) === want && random() < 0.4) { // 計算し直したあとで取り消す
        press(Engine.uncatch(d, at));
        assert.equal(want, before, `${why}: 計算し直したあとで取り消すと、元に戻らない`);
        seen.undone++;
      }
    } else if (what < 0.95) { // 捕まえずに配合しても、親は捕まえたことになる
      press(Engine.fuse(d, [{ step: pick(left).step, count: 1 }]));
    } else press(Engine.fuse(d, left.map((f) => ({ step: f.step, count: f.count - f.done }))));
    if (over) {
      seen.stages++;
      if (d.batch) assert.ok(d.batch.fuses.every((f) => !f.done) && d.batch.gather.every((x) => !x.got), `${why}: 前の段の印が残っている`);
    } else if (plain(d) !== want) { if (onlyGrew(want, plain(d))) seen.grew++; else seen.moved++; }
  }
  // 手持ちを直すと、残りが「捕まえるだけ」になることもある
  for (const x of d.targets) assert.ok(r.problems.length || r.collectCount || d.stock.some((e) => e.monster === x.monster), `${why}: 目標ができていない`);
  return seen;
}
function checkStages(from, count) {
  test(`段: 前からある行は、段が終わるまで並びも数も変わらない（配合できるものが増えたら後ろに足す）。取り消すと元に戻る（${from}〜）`, (t) => {
    let plans = 0;
    const sum = { stages: 0, presses: 0, undone: 0, edits: 0, moved: 0, grew: 0, ways: 0, odd: 0, ahead: 0, lost: 0, extra: 0 };
    for (let seed = from; seed < from + count; seed++) {
      const d = mogCase(seed, seed % 2 === 0);
      d.settings.canKeepParentSpecies = true; // 実際のルール（「いいえ」だと、途中で手順を見つけられなくなることがまれにある）
      if (seed % 3 === 0) d.settings.mog = false;
      if (seed % 4 === 0) d.targets.push({ monster: d.monsters[seed % d.monsters.length].id, count: 2, skills: [] });
      const r = Engine.plan(d);
      if (r.problems.length || !r.steps.length) continue;
      plans++;
      const seen = playStages(d, rng(seed * 7), `seed ${seed}`, seed % 5 === 0);
      for (const k of Object.keys(sum)) sum[k] += seen[k];
    }
    t.diagnostic(`${plans}件、${sum.stages}段、${sum.presses}回押した。取り消し ${sum.undone}、手持ちを直した ${sum.edits}、段の途中で一覧が変わった ${sum.moved}、配合が後ろに増えた ${sum.grew}。スキルの道のり ${sum.ways}、手順の木と違うもの ${sum.odd}。先の分を捕まえた ${sum.ahead}、行が変わった ${sum.lost}`);
    assert.ok(sum.lost / Math.max(1, sum.ahead) < 0.03);
    assert.ok(sum.extra / sum.presses < 0.003); // 同じ段でできたばかりの子を使う手順に変わると、まれに1体余分に出る（次の段で直る）
    assert.ok(sum.odd / Math.max(1, sum.ways) < 0.02); // 同じ種族・スキルの個体を2通りで作るときだけ、どちらの道か決まらない
    // スキル違いの同じ種族が入り乱れると、ごくまれに、捕まえた個体がほかの配合に回って手順が変わる
    assert.ok(sum.moved / sum.presses < 0.008);
  });
}

// ファイルの名前の番号で、受け持つ範囲を決める（同時に走らせて早く終わらせるため、細かく分けてある）
function fromName(file) {
  const [, kind, no] = file.match(/random-(\w+)-(\d+)\.test\.js$/);
  const i = Number(no) - 1;
  const part = (files) => [Math.floor((i * 1000) / files) + 1, Math.floor(((i + 1) * 1000) / files)];
  ({
    stock: () => checkStockCases(...part(8)),   // 1〜1000 を8ファイルで
    none: () => checkPlainCases(...part(4)),    // 1〜1000 を4ファイルで
    round: () => { checkRounds(30000 + i * 300, 300); checkReach(20000 + i * 300, 300); checkDepth(20000 + i * 300, 300); checkStages(40000 + i * 500, 500); }, // 4ファイルで1200件（最後まで進めるのは2000件）
  })[kind]();
}

module.exports = { fromName, mog, mogCase, checkStages, playStages };
