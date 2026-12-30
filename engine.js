// 配合の計算。画面には依存しない（ブラウザ・Worker・Node のどれでも動く）。
(function (root, factory) {
  const api = factory();
  api.source = () => `self.Engine = (${factory})();`; // Worker に文字で渡すため（ファイルを直接開いたときは、worker.js を読み込めない）
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ゲームのルール。確かめ具合は画面の「設定」に出す
  const DEFAULT_SETTINGS = {
    parentsConsumed: true,       // 配合すると親はいなくなる（false の計算は未対応）
    canKeepParentSpecies: true,  // 子に、親と同じ種族を選べる
    skillSlots: 3,               // 1体が持てるスキルの数（Sサイズ）
    skillSlotsLarge: 3,          // 同じく、Lサイズ（増えるのは特性で、スキルの数は同じ）
    hasQuad: true,               // 4体配合がある
    hasSkillFrom: true,          // 親のスキルを最大まで振って配合すると、上位スキルになる（1回の配合で1段）
    stageEffort: 2,              // 1段増えるのを、何体捕まえる手間と同じに数えるか。同じ段の子はいっぺんに育てられるので、段が少ないほど早い
    mog: false,                  // 追憶のモグダンジョンが使える（一度仲間にしたモンスターは、何度でも捕まえ直せる）
  };

  // コスト = (手間 + 段の数 * stageEffort) * EFFORT + 配合回数。手間が同じなら配合回数の少ないほうを選ぶ。
  const EFFORT = 1e6;
  // スカウトした個体は、もとから持つスキルのほかに、ランダムなスキルを1つ持つ。狙った1つを引くまでの手間を足す
  const MAYBE_EFFORT = 2;
  const MOG_EFFORT = 1;          // モグダンジョンで1体捕まえる手間（本人いわく「簡単に手に入る」）
  const UNREGISTERED = 1e4;      // 作り方が未登録のモンスターの手間。ほかに道があればそちらを使う
  const WARN_STATES = 1e6;       // 種族の数 × スキルの組み合わせ。これを超えると、数秒かかることがある
  const MAX_SKILLS = 12;
  const MAX_NODES = 20000;

  const SCOUT = 1, STOCK = 2, UNKNOWN = 3, FUSE = 4, SAME = 5;
  const SOURCE = { [SCOUT]: 'scout', [STOCK]: 'stock', [UNKNOWN]: 'unregistered' };

  const PAIR = 'pair:';
  const pairId = (a, b) => PAIR + [a, b].sort().join('+');
  const isPair = (id) => id.startsWith(PAIR);
  const pairParents = (id) => id.slice(PAIR.length).split('+');

  // 系統配合の枠。「物質系のDランク」（exact）か「物質系のDランク以下」のどちらか。
  // 片方が指定ランクなら、もう片方はどのランクでもよい（X以下 = 全部）
  const RANKS = ['G', 'F', 'E', 'D', 'C', 'B', 'A', 'S', 'X'];
  const ANY = 'any:';
  const ANY_EFFORT = 2;          // 具体的なモンスターが決まっていない枠の手間（すぐ捕まる1体よりは重い）
  const anyId = (family, rank, exact) => ANY + (exact ? '=' : '<') + rank + ':' + family;
  const anyRank = (family) => anyId(family, RANKS.at(-1), false);
  const isAny = (id) => id.startsWith(ANY);
  const parseAny = (id) => ({ exact: id[4] === '=', rank: id[5], family: id.slice(7) });
  function fits(who, slot) {
    if (!who.family || who.family !== slot.family) return false;
    const rank = RANKS.indexOf(who.rank);
    if (rank < 0) return false;
    if (slot.exact) return who.exact !== false && who.rank === slot.rank;
    return rank <= RANKS.indexOf(slot.rank);
  }

  // 「タイジュ地方 リョクオー平野（夜）」→「タイジュ地方 リョクオー平野」、その地方は「タイジュ地方」
  const placeName = (text) => text.replace(/（.*）$/, '').trim();
  const regionOf = (text) => placeName(text).split(/\s/)[0];
  // まだ行けない場所か。closed には、地方の名前か場所の名前を入れる
  const isClosed = (place, closed) => closed.includes(regionOf(place)) || closed.includes(placeName(place));

  // その種族が持てるスキルの数
  const skillRoom = (settings, s) => (s.large ? settings.skillSlotsLarge : settings.skillSlots);

  function popcount(n) {
    let c = 0;
    while (n) { n &= n - 1; c++; }
    return c;
  }

  // ---- 準備 ----------------------------------------------------------------

  // 捕まえるときのコスト。手間も配合回数も同じ案が並ぶと、手持ちが変わるたびに案が入れ替わってしまうので、
  // 結果に響かない小さな差をつけて、ランクの低いもの・ランクを問わないものを優先する
  function scoutCost(scout, i, info) {
    if (scout === null) return null;
    const rank = info ? RANKS.indexOf(info.rank) : 0;
    return scout * EFFORT + (rank < 0 ? RANKS.length : rank) * 1e-4 + (info && info.exact ? 5e-3 : 0) + i * 1e-7;
  }

  // 4体配合は「AとBの子」という仮の種族を挟んで、2体の配合3回に分ける。4体の組み合わせ方は問わない。
  // 系統配合は「物質系のDランク」という仮の種族（枠）を親にする。
  function buildModel(data, settings) {
    const index = new Map();
    const species = [];
    const byParent = [];
    const byChild = [];
    const slotsOf = [];   // そのモンスターが入れる枠
    const fillers = [];   // その枠に入れるモンスター
    const quads = [];     // その種族ができる4体配合（登録した順の4体）

    const addSpecies = (id, scout, skills, virtual, info) => {
      const i = species.length;
      index.set(id, i);
      species.push({ id, scout, skills, virtual, ...info, cost: scoutCost(scout, i, info) });
      byParent.push([]);
      byChild.push([]);
      slotsOf.push([]);
      fillers.push([]);
      quads.push([]);
      return species.length - 1;
    };
    const addFusion = (a, b, child) => {
      byParent[a].push({ other: b, child });
      if (a !== b) byParent[b].push({ other: a, child });
      byChild[child].push([a, b]);
    };
    const ensurePair = (idA, idB) => {
      const id = pairId(idA, idB);
      if (index.has(id)) return index.get(id);
      const [a, b] = [index.get(idA), index.get(idB)];
      const v = addSpecies(id, null, [], true, { large: species[a].large && species[b].large }); // 子はどれでもよいので、小さいほうにする
      addFusion(a, b, v);
      return v;
    };

    const ensureAny = (id) => (index.has(id) ? index.get(id)
      : addSpecies(id, ANY_EFFORT, [], true, { slot: true, ...parseAny(id) }));

    const known = new Set(settings.mog ? [...data.met, ...data.stock.map((e) => e.monster)] : []);
    for (const m of data.monsters) {
      const listed = m.places || [];
      const free = listed.filter((p) => !isClosed(p, data.closed));
      const open = !listed.length || free.length > 0; // 場所が未登録なら、行けるものとみなす
      const places = typeof m.scout === 'number' ? free : []; // 「捕まえられない」なら、場所が書いてあっても使わない
      const met = known.has(m.id);
      let scout = typeof m.scout === 'number' && m.scout >= 0 && open ? m.scout : null;
      if (met) scout = scout === null ? MOG_EFFORT : Math.min(scout, MOG_EFFORT);
      addSpecies(m.id, scout, m.skills || [], false, { family: m.family, rank: m.rank, large: m.size === 'L', places, maybe: m.maybe || [], met });
    }
    for (const e of data.stock) if (isAny(e.monster)) ensureAny(e.monster);
    for (const r of data.recipes) {
      if (!index.has(r.child) || !r.parents.every((p) => index.has(p))) continue;
      const child = index.get(r.child);
      if (r.type === 'quad') {
        if (!settings.hasQuad || r.parents.length !== 4) continue;
        const [a, b, c, d] = r.parents;
        quads[child].push([a, b, c, d].map((p) => index.get(p)));
        const seen = new Set();
        for (const [w, x, y, z] of [[a, b, c, d], [a, c, b, d], [a, d, b, c]]) {
          const key = [pairId(w, x), pairId(y, z)].sort().join('*');
          if (seen.has(key)) continue;
          seen.add(key);
          addFusion(ensurePair(w, x), ensurePair(y, z), child);
        }
      } else if (r.type === 'family') {
        const [a, b] = r.families;
        if (!RANKS.includes(r.rank)) continue;
        addFusion(ensureAny(anyId(a, r.rank, true)), ensureAny(anyRank(b)), child);
        if (a !== b) addFusion(ensureAny(anyRank(a)), ensureAny(anyId(b, r.rank, true)), child);
      } else if (r.type === 'half') { // 「たけやりへい × ゾンビ系」。相手のランクは問わない
        addFusion(index.get(r.parents[0]), ensureAny(anyRank(r.families[0])), child);
      } else if (r.parents.length === 2) {
        addFusion(index.get(r.parents[0]), index.get(r.parents[1]), child);
      }
    }
    species.forEach((slot, i) => {
      if (!slot.slot) return;
      species.forEach((who, j) => {
        if (i !== j && fits(who, slot)) { slotsOf[j].push(i); fillers[i].push(j); }
      });
    });
    return { index, species, byParent, byChild, slotsOf, fillers, quads };
  }

  // 欲しいスキルと、その材料になるスキルだけをビットで持つ。
  function buildSkillContext(model, data, wanted, settings) {
    const defs = new Map(data.skills.map((s) => [s.id, s]));
    const ids = [];
    const visit = (id) => {
      if (ids.includes(id)) return;
      ids.push(id);
      const def = defs.get(id);
      if (settings.hasSkillFrom && def && def.from) def.from.forEach(visit);
    };
    wanted.forEach(visit);

    const toMask = (list) => list.reduce((m, id) => {
      const i = ids.indexOf(id);
      return i < 0 ? m : m | (1 << i);
    }, 0);
    const toIds = (mask) => ids.filter((_, i) => mask & (1 << i));

    const uppers = [];
    if (settings.hasSkillFrom) {
      ids.forEach((id, i) => {
        const def = defs.get(id);
        if (def && def.from && def.from.length) uppers.push({ bit: 1 << i, from: toMask(def.from) });
      });
    }
    // 両親のスキルから、1回の配合で子の候補に出るスキル。できた上位スキルを、同じ配合の中でさらに進めることはできない
    const growMemo = new Map();
    const grow = (mask) => {
      if (!uppers.length) return mask;
      if (!growMemo.has(mask)) growMemo.set(mask, uppers.reduce((m, u) => ((mask & u.from) === u.from ? m | u.bit : m), mask));
      return growMemo.get(mask);
    };
    // want を作るあいだだけの見方。答えに関係ない違いを省いて、調べる状態を減らす
    //   relevant: want と、その材料をたどって出てくるスキル
    //   spent:    その上位スキルがあれば、もう用のない材料（want に入っていず、ほかの上位スキルにも使わない）
    const viewMemo = new Map();
    const view = (want) => {
      if (viewMemo.has(want)) return viewMemo.get(want);
      let relevant = want;
      for (let before = -1; before !== relevant;) {
        before = relevant;
        for (const u of uppers) if (relevant & u.bit) relevant |= u.from;
      }
      const spent = uppers.filter((u) => relevant & u.bit).map((u) => ({
        bit: u.bit,
        from: ids.reduce((m, _, i) => (u.from & (1 << i) && !(want & (1 << i))
          && !uppers.some((v) => v !== u && relevant & v.bit && v.from & (1 << i)) ? m | (1 << i) : m), 0),
      }));
      const memo = (fn) => { const m = new Map(); return (x) => { if (!m.has(x)) m.set(x, fn(x)); return m.get(x); }; };
      // covers: そのスキルを持っていれば足りる範囲（用のない材料も、持っているのと同じに扱う）
      const covers = memo((mask) => {
        let m = mask;
        for (let before = -1; before !== m;) {
          before = m;
          for (const u of spent) if (m & u.bit) m |= u.from;
        }
        return m;
      });
      const trim = memo((mask) => spent.reduce((m, u) => (covers(mask) & u.bit ? m & ~u.from : m), mask & relevant));
      viewMemo.set(want, { covers, trim });
      return viewMemo.get(want);
    };
    // 持てる数に収まるなら全部持つ。超えるなら、ちょうど持てる数だけの組み合わせを全部試す。
    const chooseMemo = new Map();
    const choose = (mask, slots) => {
      if (popcount(mask) <= slots) return [mask];
      const key = slots + '/' + mask;
      if (chooseMemo.has(key)) return chooseMemo.get(key);
      const out = [];
      for (let sub = mask; sub; sub = (sub - 1) & mask) {
        if (popcount(sub) === slots) out.push(sub);
      }
      if (slots === 0) out.push(0);
      chooseMemo.set(key, out);
      return out;
    };

    return {
      key: ids.join(','), count: ids.length, ids, uppers, toMask, toIds, grow, view, choose,
      init: model.species.map((s) => toMask(s.skills)),
      maybe: model.species.map((s) => toMask(s.maybe || []) & ~toMask(s.skills)),
    };
  }

  // 1体捕まえるコスト。again なら、モグダンジョンで捕まえ直してもよい
  function catchCost(model, sp, again) {
    const s = model.species[sp];
    return Math.min(s.scout === null ? Infinity : s.cost, again ? scoutCost(MOG_EFFORT, sp, s) : Infinity);
  }

  // ---- 最小の手間を求める（ダイクストラ法の応用。安い順に確定させるので循環しても止まる） ----

  function usefulSpecies(model, ctx, goal, stockStates, keep) {
    const seen = new Uint8Array(model.species.length);
    const queue = [];
    const add = (sp) => { if (!seen[sp]) { seen[sp] = 1; queue.push(sp); } };
    add(goal);
    if (keep && ctx.count) {
      ctx.init.forEach((mask, sp) => { if (mask | ctx.maybe[sp]) add(sp); });
      for (const [s] of stockStates) add(s >> ctx.count);
      // 相手は誰でもよい配合のために、一番手間の少ないモンスターも候補に入れる
      let cheap = -1;
      model.species.forEach((s, sp) => {
        if (s.scout !== null && (cheap < 0 || s.scout < model.species[cheap].scout)) cheap = sp;
      });
      if (cheap >= 0) add(cheap);
    }
    while (queue.length) {
      const sp = queue.pop();
      for (const [a, b] of model.byChild[sp]) { add(a); add(b); }
      model.fillers[sp].forEach(add);
    }
    return seen;
  }

  // その種族ができてから目標ができるまでに、少なくともあとどれだけかかるか（スキルは無視して、少なめに見積もる）。
  // 目標に近いものから調べるための目安。少なめなら、答えの良さは変わらず、見込みのない組み合わせを調べずに済む
  function outlook(model, goal, useful, stockStates, K, keep, again, rate) {
    const n = model.species.length;
    // 安い順に確定させる。from は、確定した種族から次へ伸ばす
    const settle = (value, from) => {
      const done = new Uint8Array(n);
      const heap = [];
      const push = (sp) => {
        let i = heap.push([value[sp], sp]) - 1;
        for (let up; i > 0 && heap[up = (i - 1) >> 1][0] > heap[i][0]; i = up) [heap[up], heap[i]] = [heap[i], heap[up]];
      };
      const put = (sp, v) => { if (useful[sp] && !done[sp] && v < value[sp]) { value[sp] = v; push(sp); } };
      for (let sp = 0; sp < n; sp++) if (value[sp] < Infinity) push(sp);
      while (heap.length) {
        const [, sp] = heap[0];
        const last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          for (let i = 0; ;) {
            const l = 2 * i + 1;
            const s = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l;
            if (l >= heap.length || heap[s][0] >= heap[i][0]) break;
            [heap[s], heap[i]] = [heap[i], heap[s]];
            i = s;
          }
        }
        if (done[sp]) continue;
        done[sp] = 1;
        from(sp, put);
      }
    };
    const least = new Float64Array(n).fill(Infinity); // その種族を1体そろえる、いちばん少ない手間
    model.species.forEach((s, sp) => {
      if (!useful[sp]) return;
      const cost = catchCost(model, sp, again && again.has(sp));
      least[sp] = cost < Infinity || s.virtual || model.byChild[sp].length ? cost : UNREGISTERED * EFFORT;
    });
    for (const [s, price] of stockStates) if (useful[s >> K]) least[s >> K] = Math.min(least[s >> K], price);
    settle(least, (sp, put) => {
      for (const slot of model.slotsOf[sp]) put(slot, least[sp]);
      for (const { other, child } of model.byParent[sp]) put(child, least[sp] + least[other] + 1);
    });
    const ahead = new Float64Array(n).fill(Infinity);
    if (least[goal] === Infinity) return ahead;
    const back = (sp, put) => {
      for (const [a, b] of model.byChild[sp]) { put(a, ahead[sp] + least[b] + 1 + rate); put(b, ahead[sp] + least[a] + 1 + rate); }
      for (const who of model.fillers[sp]) put(who, ahead[sp]);
    };
    ahead[goal] = 0;
    settle(ahead, back);
    if (keep) {
      // スキルを渡すだけの相手は、どの種族とも配合できる
      let give = Infinity;
      model.species.forEach((s, sp) => { if (!s.virtual) give = Math.min(give, least[sp] + ahead[sp] + 1 + rate); });
      model.species.forEach((s, sp) => { if (!s.virtual && useful[sp]) ahead[sp] = Math.min(ahead[sp], give); });
      settle(ahead, back);
    }
    return ahead;
  }

  // 調べた印を書く場所。毎回作ると、種族とスキルが多いときに時間がかかるので、使った所だけ消して使い回す
  let board = null;
  function cleanBoard(total) {
    if (!board || board.dist.length < total) {
      board = {
        dist: new Float64Array(total).fill(Infinity), work: new Float64Array(total), deep: new Uint8Array(total), kind: new Uint8Array(total),
        p1: new Int32Array(total), p2: new Int32Array(total), closed: new Uint8Array(total), used: [],
      };
    }
    for (const state of board.used) { board.dist[state] = Infinity; board.closed[state] = 0; }
    board.used = [];
    return board;
  }

  // again: モグダンジョンで捕まえ直せるつもりで計算する種族、avoid: 使わない種族
  // 戻り値は、次に search を呼ぶまでのあいだだけ使える
  // rate: 1段の重さ。dist は、手間に段の重さを足したもの
  function search(model, ctx, goal, want, stockStates, settings, again, avoid, rate = 0) {
    const K = ctx.count;
    const low = (1 << K) - 1;
    const total = model.species.length << K;
    const keep = settings.canKeepParentSpecies;
    const useful = usefulSpecies(model, ctx, goal, stockStates, keep);
    if (avoid !== undefined && avoid !== goal) useful[avoid] = 0;
    const { covers, trim } = ctx.view(want);
    const born = (parents, sp) => trim(ctx.grow(parents) | ctx.init[sp]);
    const enough = (f, mask) => (covers(f) & mask) === mask; // f があれば、mask は要らない

    // work は手間だけ、deep は何段かかるか
    const { dist, work, deep, kind, p1, p2, closed, used } = cleanBoard(total);
    const ahead = K ? outlook(model, goal, useful, stockStates, K, keep, again, rate) : null;
    if (ahead && ahead[goal] === Infinity) return null;
    const finals = model.species.map(() => []);
    const donors = []; // 種族を問わず、そのスキルを持つ一番安い1体

    // 二分ヒープ。同じ手間なら、余計なスキルを持たないほうを先に確定させる
    const heap = [];
    const less = (x, y) => x.order - y.order || x.bits - y.bits || x.state - y.state;
    const pushHeap = (item) => {
      let i = heap.push(item) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (less(heap[up], heap[i]) <= 0) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const popHeap = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let s = i;
          const l = 2 * i + 1, r = l + 1;
          if (l < heap.length && less(heap[l], heap[s]) < 0) s = l;
          if (r < heap.length && less(heap[r], heap[s]) < 0) s = r;
          if (s === i) break;
          [heap[s], heap[i]] = [heap[i], heap[s]];
          i = s;
        }
      }
      return top;
    };

    const relax = (state, own, stages, how, a, b) => {
      const cost = own + rate * stages;
      if (closed[state] || cost >= dist[state]) return;
      const mask = state & low;
      const rest = ahead ? ahead[state >> K] : 0;
      if (rest === Infinity) return;
      for (const f of finals[state >> K]) if (enough(f, mask)) return;
      if (dist[state] === Infinity) used.push(state);
      dist[state] = cost;
      work[state] = own;
      deep[state] = stages;
      kind[state] = how;
      p1[state] = a;
      p2[state] = b;
      pushHeap({ order: cost + rest, cost, bits: popcount(mask), state });
    };
    const fuse = (child, a, b) => {
      if (!useful[child]) return;
      const all = born((a & low) | (b & low), child);
      const cost = work[a] + work[b] + 1;
      const stages = Math.min(255, Math.max(deep[a], deep[b]) + 1);
      for (const mask of ctx.choose(all, skillRoom(settings, model.species[child]))) relax((child << K) | mask, cost, stages, FUSE, a, b);
    };

    for (const [s, price, wait] of stockStates) if (useful[s >> K]) relax((s >> K << K) | trim(s & low), price, wait, STOCK, 0, 0);
    model.species.forEach((s, sp) => {
      if (!useful[sp]) return;
      const state = (sp << K) | trim(ctx.init[sp]);
      const lucky = trim(ctx.maybe[sp]);
      const cost = catchCost(model, sp, again && again.has(sp));
      if (cost < Infinity) {
        relax(state, cost, 0, SCOUT, 0, 0);
        for (let i = 0; i < K; i++) {
          if (lucky & (1 << i)) relax(state | (1 << i), cost + MAYBE_EFFORT * EFFORT, 0, SCOUT, 0, 0);
        }
      } else if (!s.virtual && !model.byChild[sp].length) relax(state, UNREGISTERED * EFFORT, 0, UNKNOWN, 0, 0);
    });

    while (heap.length) {
      const { cost, state } = popHeap();
      if (closed[state] || cost > dist[state]) continue;
      const sp = state >> K;
      const mask = state & low;
      if (finals[sp].some((f) => enough(f, mask))) continue;
      closed[state] = 1;
      finals[sp].push(mask);
      if (sp === goal && (mask & want) === want) return { state, dist, kind, p1, p2 };
      if (!(settings.leftoversOnly && kind[state] === STOCK)) {
        for (const slot of model.slotsOf[sp]) if (useful[slot]) relax((slot << K) | mask, work[state], deep[state], SAME, state, 0);
      }

      for (const { other, child } of model.byParent[sp]) {
        for (const m of finals[other]) fuse(child, state, (other << K) | m);
      }
      // 「X × 何か → X」。相手からスキルをもらうか、X が最初から持つスキルを持ち直す
      if (keep && K && !model.species[sp].virtual) {
        if (!donors.some((d) => enough(d & low, mask) && dist[d] <= cost)) {
          donors.push(state);
          finals.forEach((masks, x) => {
            if (x === sp || model.species[x].virtual) return;
            for (const m of masks.slice()) {
              if (born(m | mask, x) !== m) fuse(x, (x << K) | m, state);
            }
          });
        }
        for (const d of donors) {
          if (born(mask | (d & low), sp) !== mask) fuse(sp, state, d);
        }
        for (const m of finals[sp]) {
          if (born(m | mask, sp) !== m) fuse(sp, (sp << K) | m, state);
        }
      }
    }
    return null;
  }

  // ---- 手順の木 --------------------------------------------------------------

  class TooBig extends Error {}

  // need（その個体に本当に必要なスキル）だけを親へさかのぼって割り当てる
  // slot は、その個体が埋めている系統配合の枠
  function expand(model, ctx, res, state, need, counter) {
    if (++counter.n > MAX_NODES) throw new TooBig();
    const K = ctx.count;
    const low = (1 << K) - 1;
    const sp = state >> K;
    const how = res.kind[state];
    if (how === SAME) return { ...expand(model, ctx, res, res.p1[state], need, counter), slot: sp };
    if (how !== FUSE) return { sp, need, source: SOURCE[how], slot: model.species[sp].slot ? sp : undefined };

    const a = res.p1[state], b = res.p2[state];
    let na = 0, nb = 0, made = 0;
    const take = (bit, material) => {
      if (!material && ctx.init[sp] & bit) return; // 子が最初から持っている。材料にする分は、親から要る
      if (a & low & bit) { na |= bit; return; }
      if (b & low & bit) { nb |= bit; return; }
      made |= bit;
      const from = ctx.uppers.find((u) => u.bit === bit).from;
      for (let i = 0; i < K; i++) if (from & (1 << i)) take(1 << i, true);
    };
    for (let i = 0; i < K; i++) if (need & (1 << i)) take(1 << i, false);
    return {
      sp, need, source: 'fuse', made, virtual: model.species[sp].virtual,
      parents: [expand(model, ctx, res, a, na, counter), expand(model, ctx, res, b, nb, counter)],
    };
  }

  // 捕まえる個体に、たまたま持っていてほしいスキル（もとから持つものを除く）
  const lucky = (ctx, node) => node.need & ~ctx.init[node.sp];

  function treeCost(env, ctx, node) {
    if (node.source === 'fuse') return 1 + treeCost(env, ctx, node.parents[0]) + treeCost(env, ctx, node.parents[1]);
    if (node.source === 'scout') return catchCost(env.model, node.sp, node.again || env.again.has(node.sp)) + (lucky(ctx, node) ? MAYBE_EFFORT * EFFORT : 0);
    return node.source === 'unregistered' ? UNREGISTERED * EFFORT : 0;
  }

  // 何段かかるか。手順の中で作ってから捕まえ直すものは、作った段のあと
  function stagesOf({ model, stock }, solved) {
    const made = new Map(); // 種族 → 何段目が終われば仲間にいるか
    const walk = (n) => {
      const d = n.parents ? 1 + Math.max(...n.parents.map(walk)) : n.again || n.source === 'spare' ? made.get(n.sp) || 0 : waitOf(stock, n);
      made.set(n.sp, Math.min(d, made.has(n.sp) ? made.get(n.sp) : d));
      return d;
    };
    return Math.max(0, ...solved.map(({ tree, inner = [] }) => { inner.forEach(walk); return walk(tree); }));
  }
  const waitOf = (stock, n) => (n.source === 'stock' && stock[n.entry] ? stock[n.entry].wait : 0);
  const height = (stock, n) => (n.parents ? 1 + Math.max(...n.parents.map((p) => height(stock, p))) : waitOf(stock, n));
  const stageCost = (env, n) => (env.settings.stageEffort ? env.settings.stageEffort * EFFORT * n : 0);

  // user は、その個体を材料にして作る種族（4体配合の途中の子は飛ばして、できあがる種族にする）
  function eachLeaf(node, fn, user) {
    if (node.source === 'fuse') node.parents.forEach((p) => eachLeaf(p, fn, node.virtual ? user : node.sp));
    else fn(node, user);
  }

  function cloneTree(node) {
    return node.parents ? { ...node, parents: node.parents.map(cloneTree) } : { ...node };
  }

  // 手持ちは手間0で計算する。prices は、足りなかった手持ちにつける仮の手間（種族 → 手間）
  function bestTree(env, ctx, goal, want, left, prices) {
    const states = new Map();
    env.stock.forEach((e, i) => {
      const price = prices.get(e.sp) || 0;
      if (!(left[i] > 0) || price === Infinity) return;
      const state = (e.sp << ctx.count) | ctx.toMask(e.skills);
      states.set(state, [price, Math.min(e.wait, states.has(state) ? states.get(state)[1] : e.wait)]);
    });
    const stockStates = [...states].map(([s, x]) => [s, ...x]).sort((x, y) => x[0] - y[0]);
    const key = [ctx.key, goal, want, stockStates.map((s) => s.join(':')).join('.'), [...env.again].join('.'), env.avoid, env.rate].join('|');
    if (!env.cache.has(key)) {
      const res = search(env.model, ctx, goal, want, stockStates, env.settings, env.again, env.avoid, env.rate);
      env.cache.set(key, res && expand(env.model, ctx, res, res.state, want, { n: 0 }));
    }
    const tree = env.cache.get(key);
    return tree && cloneTree(tree);
  }

  // 木の中の「手持ち」に実際の個体を割り当てる。足りなかった分を short に返す
  function assignStock(env, ctx, tree, left) {
    const { stock } = env;
    const rest = left.slice();
    const short = [];
    const leaves = [];
    eachLeaf(tree, (l) => { if (l.source === 'stock') leaves.push(l); });
    // 代わりのきかないものから割り当てる
    const free = (l) => (l.slot === undefined ? 0 : 1);
    leaves.sort((x, y) => popcount(y.need) - popcount(x.need) || free(x) - free(y));
    for (const leaf of leaves) {
      const pick = findStock(env, ctx, leaf, rest);
      if (pick < 0) short.push(leaf);
      else { rest[pick]--; leaf.entry = pick; leaf.sp = stock[pick].sp; }
    }
    return { rest, short };
  }

  // スキルの少ない個体から使い、特別な個体を残す。系統配合の枠なら、枠に合うほかのモンスターでもよい
  function findStock(env, ctx, node, left, same) {
    const { stock, model } = env;
    const others = same || node.slot === undefined ? [] : [node.slot, ...model.fillers[node.slot]];
    const rate = (e) => e.skills.length * 2 + (e.sp === node.sp ? 0 : 1);
    let pick = -1;
    stock.forEach((e, i) => {
      if (left[i] <= 0 || (ctx.toMask(e.skills) & node.need) !== node.need) return;
      if (e.sp !== node.sp && !others.includes(e.sp)) return;
      if (pick < 0 || rate(e) < rate(stock[pick])) pick = i;
    });
    return pick;
  }

  // 仕上げ: 集める・作ることになっている個体が、余っている手持ちで足りるなら置き換える
  // 代わりのきかないものから順に: スキルが要る個体 → 同じ種族 → 系統配合の枠
  function useLeftovers(env, ctx, tree, left) {
    fillFromStock(env, ctx, tree, left, true, true);
    fillFromStock(env, ctx, tree, left, true, false);
    fillFromStock(env, ctx, tree, left, false, false);
  }
  function fillFromStock(env, ctx, node, left, same, needy) {
    if (node.source === 'stock') return;
    let pick = needy && !node.need ? -1 : findStock(env, ctx, node, left, same);
    if (pick >= 0 && env.going && notYet(env, ctx, node, left, pick)) pick = -1;
    if (pick < 0) {
      if (node.parents) node.parents.forEach((p) => fillFromStock(env, ctx, p, left, same, needy));
      return;
    }
    eachLeaf(node, (l) => { if (l.source === 'stock') left[l.entry]++; });
    left[pick]--;
    node.source = 'stock';
    node.entry = pick;
    node.sp = env.stock[pick].sp;
    delete node.parents;
  }

  // 「1体作ってから、同じ種族のスキル持ちを捕まえて、2体を配合する」（remake）の途中か。
  // もう片方の親がまだ手持ちにいれば、手持ちのスキル持ちは配合の結果ではなく、これから使う親
  function notYet(env, ctx, node, left, pick) {
    const twin = (node.parents || []).findIndex((p) => p.sp === node.sp && p.need === node.need);
    if (twin < 0) return false;
    return findStock(env, ctx, node.parents[1 - twin], left.map((n, i) => (i === pick ? n - 1 : n)), true) >= 0;
  }

  // 1体分を解く。手持ちが足りなければ、足りない分だけ通常の手間で解き直したものと、
  // その手持ちに少しずつ手間をつけて使いすぎを抑えたものを比べ、一番小さいものを選ぶ
  const PRICES = [0, 0.01, 0.4, 1, 1.5, 2.5, 6, 15, 60, Infinity].map((p) => p * EFFORT);
  function solveUnit(env, ctx, goal, want, left, depth) {
    const ladder = depth || ctx.count > 6 ? [0, 0.01 * EFFORT, 3 * EFFORT, Infinity] : PRICES;
    const level = new Map();
    let best = null;
    // 手持ちなしの案に、手持ちを当てはめたもの。案のとおりに進めている間は、これがあるので残りが増えない
    if (!depth && env.stock.length) {
      const tree = bestTree(env, ctx, goal, want, left.map(() => 0), level);
      if (tree) {
        const now = left.slice();
        useLeftovers(env, ctx, tree, now);
        best = { tree, left: now, cost: treeCost(env, ctx, tree) + stageCost(env, height(env.stock, tree)) };
      }
    }
    for (let i = 0; i < ladder.length * 2; i++) {
      const prices = new Map([...level].map(([sp, n]) => [sp, ladder[Math.min(n, ladder.length - 1)]]));
      const tree = bestTree(env, ctx, goal, want, left, prices);
      if (!tree) break;
      const { rest, short } = assignStock(env, ctx, tree, left);
      for (const sp of new Set(short.map((l) => l.sp))) level.set(sp, (level.get(sp) || 0) + 1);
      const enough = !short.length;
      let now = rest;
      let ok = true;
      for (const leaf of short) {
        const sub = solveUnit(env, ctx, leaf.slot === undefined ? leaf.sp : leaf.slot, leaf.need, now, depth + 1);
        if (!sub) { ok = false; break; }
        Object.assign(leaf, sub.tree);
        now = sub.left;
      }
      if (ok) {
        now = now.slice();
        useLeftovers(env, ctx, tree, now);
        const cost = treeCost(env, ctx, tree) + stageCost(env, height(env.stock, tree));
        if (!best || cost < best.cost) best = { tree, left: now, cost };
      }
      if (enough) break;
    }
    return best;
  }

  // ---- 捕まえる場所 -----------------------------------------------------------

  // 系統配合の枠は、どうせ使うモンスター（なければ、どうせ行く場所のモンスター）で埋めて、行き先を増やさない。
  // 途中まで進めても提案が変わらないように、手持ちから使う分も「使うモンスター」に数える
  const placesOf = (model, sp) => [...new Set((model.species[sp].places || []).map(placeName))];
  function usedSpecies(solved) {
    const used = new Set();
    solved.forEach(({ tree }) => eachLeaf(tree, (l) => {
      if (l.source === 'stock' || (l.source === 'scout' && l.slot === undefined)) used.add(l.sp);
    }));
    return used;
  }
  // keep: 前の手順を続けているとき。前に選んだモンスターがまだ捕まえられるなら、選び直さない
  function fillSlots(model, tree, used, keep = false) {
    const { species } = model;
    const goingTo = new Set([...used].flatMap((sp) => placesOf(model, sp)));
    const byRank = (x, y) => RANKS.indexOf(species[x].rank) - RANKS.indexOf(species[y].rank) || x - y;
    eachLeaf(tree, (l) => {
      if (l.source !== 'scout' || l.slot === undefined || l.need) return;
      // 作るつもりのもの（まだ捕まえられない）を当てにしているなら、そのまま
      if (!species[l.sp].virtual && (keep || species[l.sp].scout === null)) return;
      const options = model.fillers[l.slot]
        .filter((sp) => !species[sp].virtual && species[sp].scout !== null && species[sp].scout <= species[l.sp].scout)
        .sort(byRank);
      l.sp = options.find((sp) => used.has(sp)) ?? options.find((sp) => placesOf(model, sp).some((p) => goingTo.has(p))) ?? options[0] ?? l.sp;
    });
  }

  // 捕まえる場所を決める。mog はモグダンジョン。仲間にしたことがあるものは、野生にいても、必ずモグダンジョンにする（本人の希望）
  function setPlaces(model, solved) {
    const scouts = [];
    solved.forEach(({ tree }) => eachLeaf(tree, (l) => { if (l.source === 'scout') scouts.push(l); }));
    const votes = new Map();
    for (const sp of new Set([...usedSpecies(solved), ...scouts.map((l) => l.sp)])) {
      for (const p of placesOf(model, sp)) votes.set(p, (votes.get(p) || 0) + 1);
    }
    for (const l of scouts) {
      const places = placesOf(model, l.sp);
      l.mog = Boolean(l.again || model.species[l.sp].met);
      if (places.length && !l.mog) l.place = places.reduce((x, y) => (votes.get(y) > votes.get(x) ? y : x));
    }
  }

  // 親の並びを、登録した配合の順番にそろえる（途中まで進めても並びが変わらないように）
  function tidy(model, node) {
    if (!node.parents) return;
    const [x, y] = node.parents;
    if (x.virtual && x.parents && y.virtual && y.parents && !x.need && !y.need) {
      const four = [...x.parents, ...y.parents];
      const key = (list) => [...list].sort((p, q) => p - q).join();
      const order = model.quads[node.sp].find((q) => key(q) === key(four.map((n) => n.sp)));
      if (order) {
        const [p, q, r, t] = order.map((sp) => four.splice(four.findIndex((n) => n.sp === sp), 1)[0]);
        const pairOf = (m, n) => model.index.get(pairId(model.species[m.sp].id, model.species[n.sp].id));
        Object.assign(x, { sp: pairOf(p, q), parents: [p, q] });
        Object.assign(y, { sp: pairOf(r, t), parents: [r, t] });
      }
    }
    const [m, n] = node.parents.map((p) => (p.slot === undefined ? p.sp : p.slot));
    const listed = (one, two) => model.byChild[node.sp].some((k) => k[0] === one && k[1] === two);
    if (!listed(m, n) && listed(n, m)) node.parents.reverse();
    node.parents.forEach((p) => tidy(model, p));
  }

  // 目標の親。4体配合なら4体を、登録した順に並べる
  function innerOf(model, tree) {
    if (!tree.parents) return [];
    const inner = tree.parents.flatMap((p) => (isPair(model.species[p.sp].id) && p.parents ? p.parents : [p]));
    // スキルを引き継ぐために組み合わせ方が変わっても、並びは登録した4体の順にする
    const order = model.quads[tree.sp].find((q) => inner.length === 4 && inner.every((n) => q.includes(n.sp)));
    if (order) inner.sort((x, y) => order.indexOf(x.sp) - order.indexOf(y.sp));
    return inner;
  }

  // ---- 追憶のモグダンジョン -----------------------------------------------------

  // 一度仲間にしたモンスターは、何度でも捕まえ直せる。手順の順番に見ていって、2体目からは「捕まえ直す」に置き換える。
  // env.again を当てにして捕まえることにした個体は、まだ仲間にしていなければ、そこで作る手順に差し替える。
  // env.lent は、試しに「もう仲間にしてある」ことにする種族（予備の候補を絞るときだけ使う）
  // 目標の親をどの順に作るかで手間が変わるので、並びも選ぶ（同じ手間なら、登録した順）
  function reuse(env, solved, left) {
    const { model } = env;
    let got = new Set([...model.species.flatMap((x, sp) => (x.met ? [sp] : [])), ...(env.lent || [])]);
    let rest = left;
    let spare = new Set(); // 先に作った予備のうち、まだ使っていないもの
    const out = [];
    for (const item of solved) {
      const { ctx } = item;
      let best = null;
      const whole = got.has(item.tree.sp) || !item.tree.parents;
      const count = whole ? 0 : innerOf(model, item.tree).length;
      const listed = Array.from({ length: count }, (_, i) => i);
      const before = item.order && item.order.length === count ? item.order : listed; // 前の手順の続きなら、同じ順
      for (const order of env.fixed ? [before] : env.inOrder ? [listed] : orders(count)) {
        const now = { got: new Set(got), left: rest.slice(), used: usedSpecies(solved), spare: new Set(spare) };
        const tree = cloneTree(item.tree);
        let inner = [];
        if (whole) {
          if (!revisit(env, ctx, tree, now, [])) continue;
          inner = innerOf(model, tree);
        } else {
          const all = innerOf(model, tree);
          inner = order.map((i) => all[i]);
          if (!inner.every((n) => revisit(env, ctx, n, now, [tree.sp]))) continue;
        }
        now.got.add(tree.sp);
        if (item.unit.spare) now.spare.add(tree.sp);
        const cost = treeCost({ ...env, again: new Set() }, ctx, tree);
        if (!best || cost < best.cost - 1e-3) best = { ...item, tree, inner, cost, now, order };
      }
      if (!best) return null;
      got = best.now.got;
      rest = best.now.left;
      spare = best.now.spare;
      out.push(best);
    }
    return { solved: out, got, cost: out.reduce((n, x) => n + x.cost, 0) };
  }
  const orders = (n) => (n < 2 ? [n ? [0] : []] : orders(n - 1).flatMap((o) => Array.from({ length: n }, (_, i) => [...o.slice(0, n - 1 - i), n - 1, ...o.slice(n - 1 - i)])))
    .sort((a, b) => (a.join() < b.join() ? -1 : 1));

  // now: { got: そこまでに一度は仲間にした種族, left: 残っている手持ち, spare: 使っていない予備 }、making: いま作っている途中の種族
  function revisit(env, ctx, node, now, making) {
    const { model } = env;
    const { virtual, scout } = model.species[node.sp];
    // 親がもうそろっている配合は、捕まえ直すより早いので、そのまま。
    // 前の手順を続けているとき（fixed）は、少し早くなるだけなら変えない（捕まえた素材が余ってしまう）
    if (node.source === 'fuse' && !virtual && !(node.need & ~ctx.init[node.sp]) && now.got.has(node.sp)
      && treeCost(env, ctx, node) > catchCost(model, node.sp, true) + (env.fixed ? EFFORT / 2 : 0)) {
      eachLeaf(node, (l) => { if (l.source === 'stock') now.left[l.entry]++; });
      Object.assign(node, { source: 'scout', parents: undefined });
    }
    if (node.source === 'scout' && !virtual) {
      if (now.got.has(node.sp)) { // スキルがいらないなら、捕まえ直すより先に、作っておいた予備を使う
        if (!node.need && now.spare.delete(node.sp)) node.source = 'spare'; else node.again = true;
        return true;
      }
      if (scout === null) {
        const again = new Set([...env.again].filter((x) => x !== node.sp && !making.includes(x)));
        const sub = solveUnit({ ...env, again }, ctx, node.sp, node.need, now.left, 0)
          || (making.includes(`again:${node.sp}`) ? null : remake(env, ctx, node, now, again)); // 同じことの中で、もう一度は始めない
        if (!sub) return false;
        const { slot } = node;
        tidy(model, sub.tree);
        fillSlots(model, sub.tree, now.used);
        Object.assign(node, sub.tree, { slot });
        now.left = sub.left.slice();
        if (sub.remade) making = [...making, `again:${node.sp}`];
      }
    }
    if (node.source === 'fuse') {
      const chain = virtual ? making : [...making, node.sp];
      if (!node.parents.every((p) => revisit(env, ctx, p, now, chain))) return false;
    }
    if (!virtual && node.source !== 'unregistered') now.got.add(node.sp);
    return true;
  }

  // ランダムにしか付かないスキルが要るのに、まだ仲間にしていない種族。
  // まずスキルなしで1体作り、そのスキルを持つ個体をモグダンジョンで捕まえて、2体を配合する（種族はそのまま選ぶ）
  function remake(env, ctx, node, now, again) {
    if (!node.need || !env.settings.canKeepParentSpecies) return null;
    const one = solveUnit({ ...env, again }, ctx, node.sp, 0, now.left, 0);
    if (!one) return null;
    const caught = { sp: node.sp, need: node.need, source: 'scout', again: true };
    return { remade: true, left: one.left, tree: { sp: node.sp, need: node.need, source: 'fuse', made: 0, virtual: false, parents: [one.tree, caught] } };
  }

  // ---- 結果をまとめる ----------------------------------------------------------

  const kindKey = (monster, skills) => monster + '/' + [...skills].sort().join(',');

  // roots は [{ ctx, tree }]。stop に入れた個体は「もうある」ものとして、その先はたどらない。
  // owned は、この手順に入る前に仲間にしている（か、すぐ捕まえられる）種族
  function buildSteps(model, stock, roots, owned, stop = new Set(), once = stop) {
    const seq = [];
    const visit = (ctx, node) => {
      if (node.source !== 'fuse' || stop.has(node)) return;
      node.parents.forEach((p) => { if (!once.has(p)) visit(ctx, p); });
      // skills = 引き継ぐスキル、unit = その個体が持っているスキル（同じ種族の別の個体と取り違えないため）
      const side = (n) => {
        const skills = ctx.toIds(n.need);
        const unit = n.source === 'stock' ? stock[n.entry].skills
          : n.source === 'fuse' || n.source === 'spare' ? skills : [...model.species[n.sp].skills, ...ctx.toIds(lucky(ctx, n))];
        const out = { monster: model.species[n.sp].id, skills, unit, how: n.source === 'spare' ? 'fuse' : n.source };
        if (n.source === 'scout') Object.assign(out, { place: n.place || null, mog: Boolean(n.mog), again: Boolean(n.again) });
        if (n.source === 'scout' || n.source === 'unregistered') out.lucky = ctx.toIds(lucky(ctx, n)); // その個体に持っていてほしいスキル
        if (n.slot !== undefined) out.slot = model.species[n.slot].id;
        return out;
      };
      const parents = node.parents.map(side);
      const child = side(node);
      const own = model.species[node.sp].skills;
      seq.push({
        parents,
        child: child.monster,
        skills: child.skills,
        inherit: child.skills.filter((s) => !own.includes(s)),
        made: ctx.toIds(node.made),
        count: 1,
      });
    };
    roots.forEach(({ ctx, tree }) => visit(ctx, tree));

    const stepKey = (s) => s.parents.map((p) => kindKey(p.monster, p.skills) + '/' + kindKey('', p.unit)).sort().join('*')
      + '>' + kindKey(s.child, s.skills);
    const merged = new Map();
    for (const s of seq) {
      const k = stepKey(s);
      if (!merged.has(k)) { merged.set(k, { ...s, copies: [s.parents] }); continue; }
      const m = merged.get(k);
      m.count++;
      m.copies.push(kindKey(m.parents[0].monster, m.parents[0].unit) === kindKey(s.parents[0].monster, s.parents[0].unit) ? s.parents : [...s.parents].reverse());
    }
    // 同じ配合でも、親の手に入れ方が回ごとに違うときだけ、回ごとの親（copies）を残す
    const alike = (p, q) => p.how === q.how && p.mog === q.mog && p.place === q.place;
    for (const s of merged.values()) if (s.copies.every((c) => c.every((p, n) => alike(p, s.parents[n])))) delete s.copies;
    // 同じ配合をまとめたうえで、材料を作る配合が必ず先に来るように並べる
    const rest = [...merged.values()];
    const out = [];
    const done = new Set();
    while (rest.length) {
      const pending = new Set(rest.map((s) => kindKey(s.child, s.skills)));
      const first = new Set(rest.map((s) => s.child).filter((id) => !done.has(id) && !owned.has(id))); // これから初めて作る種族
      const i = rest.findIndex((s) => s.parents.every((p) => !pending.has(kindKey(p.monster, p.unit)) && !(p.again && first.has(p.monster))));
      if (i < 0) return seq; // まとめると順番が決められないときは、1回ずつ並べる
      done.add(rest[i].child);
      out.push(...rest.splice(i, 1));
    }
    return out;
  }

  // 目標の親（4体配合なら4体）ごとに手順を分ける。最後の配合は final
  function buildParts(model, stock, solved, early) {
    const parts = [];
    const owned = new Set(early);
    for (const { ctx, tree, unit, inner } of solved) {
      if (tree.source !== 'fuse') continue;
      const add = (node, final, steps) => {
        let collect = 0;
        steps.forEach((s) => owned.add(s.child));
        if (!final) eachLeaf(node, (l) => { if (l.source !== 'stock' && l.source !== 'spare') collect++; });
        parts.push({
          target: unit.monster, monster: model.species[node.sp].id, skills: ctx.toIds(node.need), final, steps,
          collectCount: collect, fusionCount: steps.reduce((n, s) => n + s.count, 0),
        });
      };
      for (const p of inner) if (p.source === 'fuse') add(p, false, buildSteps(model, stock, [{ ctx, tree: p }], owned));
      add(tree, true, buildSteps(model, stock, [{ ctx, tree }], owned, new Set(inner)));
    }
    return parts;
  }

  // 狙ったスキルを、どのモンスターから持ってきて、どこを通すか。
  // how: own（最初から持っている）・lucky（たまたま持つ個体を捕まえる）・stock（手持ち）・pass（引き継ぐ）・made（ここで上位スキルになる）
  // 材料が2つあるスキルは、2本目以降を合流するところまでの別の線にする
  function skillLines(model, ctx, node, bit) {
    const at = (how) => ({ monster: model.species[node.sp].id, skill: ctx.toIds(bit)[0], how });
    if (node.source === 'stock') return [[at('stock')]];
    if (ctx.init[node.sp] & bit) return [[at('own')]];
    if (node.source !== 'fuse') return [[at('lucky')]];
    const parentWith = (b) => node.parents.find((p) => p.need & b);
    if (!(node.made & bit)) {
      const [main, ...sides] = skillLines(model, ctx, parentWith(bit), bit);
      return [[...main, at('pass')], ...sides];
    }
    const { from } = ctx.uppers.find((u) => u.bit === bit);
    const lines = ctx.ids.flatMap((_, i) => (from & (1 << i) ? skillLines(model, ctx, parentWith(1 << i), 1 << i) : []));
    lines[0].push(at('made'));
    return lines;
  }

  function buildRoutes(model, solved) {
    const seen = new Set();
    return solved.flatMap(({ ctx, tree, unit }) => unit.wanted.map((skill) => ({
      target: unit.monster, skill, lines: skillLines(model, ctx, tree, ctx.toMask([skill])),
    }))).filter((x) => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); });
  }

  function toTree(model, ctx, node) {
    return {
      monster: model.species[node.sp].id,
      skills: ctx.toIds(node.need),
      source: node.source === 'spare' ? 'fuse' : node.source, // 予備を使うところは、親のない「配合」になる
      made: ctx.toIds(node.made || 0),
      ...(node.slot !== undefined && { slot: model.species[node.slot].id }),
      ...(node.source === 'scout' && { place: node.place || null, mog: Boolean(node.mog), again: Boolean(node.again) }),
      parents: node.parents ? node.parents.map((p) => toTree(model, ctx, p)) : [],
    };
  }

  // 前に出した手順（toTree の形）を、今の手持ちに当てはめる。これがあるので、手順のとおりに進めている間は、残りも並びも変わらない
  function fromTree(model, ctx, t) {
    const sp = model.index.get(t.monster);
    if (sp === undefined) return null;
    const node = { sp, need: ctx.toMask(t.skills), slot: t.slot === undefined ? undefined : model.index.get(t.slot), virtual: model.species[sp].virtual };
    if (!t.parents.length) {
      // 未登録だったものも、1体手に入れたあとなら捕まえ直せる
      const unknown = t.source === 'unregistered' && model.species[sp].scout === null && !model.byChild[sp].length;
      return { ...node, source: unknown ? 'unregistered' : 'scout' };
    }
    const parents = t.parents.map((p) => fromTree(model, ctx, p));
    return parents.every(Boolean) ? { ...node, source: 'fuse', made: ctx.toMask(t.made), parents } : null;
  }
  // 登録や手持ちを直したあとでも、その手順がまだ成り立つか
  function holds(model, ctx, settings, node) {
    const { sp, need, parents } = node;
    const extra = need & ~ctx.init[sp];
    if (node.source === 'stock') return true;
    if (node.source === 'scout') {
      // 捕まえられないのに「捕まえる」になっているもの。モグダンジョンを使わないときは、作り直せない
      return (settings.mog || model.species[sp].scout !== null) && !(extra & ~ctx.maybe[sp]) && popcount(extra) <= 1;
    }
    if (node.source === 'unregistered') return true;
    const [a, b] = parents.map((p) => (p.slot === undefined ? p.sp : p.slot));
    const registered = model.byChild[sp].some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    const kept = settings.canKeepParentSpecies && !node.virtual && parents.some((p) => p.sp === sp);
    return (registered || kept) && popcount(need) <= skillRoom(settings, model.species[sp])
      && parents.every((p) => p.slot === undefined || p.sp === p.slot || model.fillers[p.slot].includes(p.sp))
      && !(extra & ~ctx.grow(parents[0].need | parents[1].need))
      && parents.every((p) => holds(model, ctx, settings, p));
  }
  function resume(env, units, prev) {
    let left = env.stock.map((e) => e.count);
    const solved = [];
    const rest = [...prev];
    for (const u of units) {
      const i = rest.findIndex((t) => env.model.index.get(t.monster) === u.goal && t.wanted.join() === u.wanted.join());
      const [old] = i < 0 ? [] : rest.splice(i, 1);
      const tree = old ? fromTree(env.model, u.ctx, old) : null;
      if (!tree) return null;
      left = left.slice();
      useLeftovers({ ...env, going: true }, u.ctx, tree, left);
      if (!holds(env.model, u.ctx, env.settings, tree)) return null;
      solved.push({ ctx: u.ctx, tree, unit: u, order: old.order });
    }
    const r = finish({ ...env, fixed: true }, solved, [], left);
    return sparesUsed(r) ? r : null; // 登録を直して、予備が要らなくなったら、考え直す
  }

  // 目標が2つ以上あるとき、どの目標から手順を決めるか。両方に要るものは、先に決めたほうで作り、あとのほうは捕まえ直す。
  // 小さい目標から決めると、大きい目標だけが先に進むことがなく、どの目標にも1段目からやることができる
  const several = (units) => new Set(units.map((u) => u.goal)).size > 1;
  function smallFirst(env, units) {
    const left = env.stock.map((e) => e.count);
    const size = new Map(units.map((u) => {
      try { return [u, (solveUnit(env, u.ctx, u.goal, u.want, left, 0) || { cost: Infinity }).cost]; } catch (e) { if (!(e instanceof TooBig)) throw e; return [u, Infinity]; }
    }));
    return [...units].sort((a, b) => (size.get(a) === size.get(b) ? 0 : size.get(a) - size.get(b)));
  }
  // 前の手順の続きなら、前と同じ順（途中で順番が変わると、作っているものが、もう片方の目標に移ってしまう）
  function likeBefore(env, units, prev) {
    const rest = prev.map((t) => (t.spare ? null : t));
    const at = new Map(units.map((u) => {
      const i = rest.findIndex((t) => t && env.model.index.get(t.monster) === u.goal && t.wanted.join() === u.wanted.join());
      if (i >= 0) rest[i] = null;
      return [u, i < 0 ? prev.length : i];
    }));
    return [...units].sort((a, b) => at.get(a) - at.get(b));
  }

  function diagnose(env, data, ctx, goal, wanted) {
    if (wanted.length && search(env.model, { ...ctx, ...buildSkillContext(env.model, data, [], env.settings) }, goal, 0, [], env.settings, env.again)) {
      const held = new Set();
      data.monsters.forEach((m) => [...(m.skills || []), ...(m.maybe || [])].forEach((s) => held.add(s)));
      env.stock.forEach((e) => e.skills.forEach((s) => held.add(s)));
      const reach = (mask) => (ctx.grow(mask) === mask ? mask : reach(ctx.grow(mask)));
      const canGet = ctx.toIds(reach(ctx.toMask([...held])));
      const lacking = wanted.filter((s) => !canGet.includes(s));
      return lacking.length ? { reason: 'skillNoHolder', skills: lacking } : { reason: 'skillNoRoute', skills: wanted };
    }
    return { reason: 'noRoute' };
  }

  function solveAll(env, units) {
    let left = env.stock.map((e) => e.count);
    const solved = [];
    const failed = [];
    for (const u of units) {
      let r = null;
      try {
        const again = new Set([...env.again].filter((x) => x !== u.goal)); // 目標そのものを当てにしない
        r = solveUnit({ ...env, again }, u.ctx, u.goal, u.want, left, 0);
      } catch (e) {
        if (!(e instanceof TooBig)) throw e;
        failed.push({ unit: u, tooBig: true });
        continue;
      }
      if (!r) { failed.push({ unit: u }); continue; }
      left = r.left;
      solved.push({ ctx: u.ctx, tree: r.tree, unit: u });
    }
    return finish(env, solved, failed, left);
  }

  // 並びをそろえ、枠を埋め、2体目からを「捕まえ直す」に置き換えて、手間を数える
  function finish(env, solved, failed, left) {
    solved.forEach(({ tree }) => tidy(env.model, tree));
    const used = usedSpecies(solved);
    solved.forEach(({ tree }) => fillSlots(env.model, tree, used, env.fixed));
    const base = { env, failed, stock: env.stock, list: solved.map((x) => x.unit) };
    if (!env.settings.mog) {
      const cost = solved.reduce((n, x) => n + treeCost(env, x.ctx, x.tree), 0);
      return { ...base, cost: cost + stageCost(env, stagesOf(env, solved)), got: new Set(), solved: solved.map((x) => ({ ...x, inner: innerOf(env.model, x.tree) })) };
    }
    const shared = reuse(env, solved, left);
    return shared ? { ...base, ...shared, cost: shared.cost + stageCost(env, stagesOf(env, shared.solved)) }
      : { ...base, solved: [], got: new Set(), cost: Infinity, failed: [...failed, ...solved.map((x) => ({ unit: x.unit }))] };
  }

  // モグダンジョンがあるときの見直し。
  // ①その案で仲間にするモンスターは「2体目からすぐ捕まる」ものとして解き直す ②使っている種族を1つずつ外してみて、少なく済むなら乗り換える
  const better = (a, b) => ((b.failed.length - a.failed.length || b.cost - a.cost) < 0 ? b : a);
  function settle(from, units) {
    let best = from;
    for (let i = 0; i < 4; i++) {
      const next = better(best, solveAll({ ...best.env, again: best.got }, best.failed.length ? units : best.list));
      if (next === best) break;
      best = next;
    }
    return best;
  }
  function improve(model, env, first, units) {
    // どうにかして1体は手に入る種族（登録された配合をたどっても行き着かないものは、当てにしない）
    const reach = new Set(model.species.flatMap((x, sp) => (x.scout !== null || (!x.virtual && !model.byChild[sp].length) ? [sp] : [])));
    env.stock.forEach((e) => reach.add(e.sp));
    for (let before = -1; before !== reach.size;) {
      before = reach.size;
      model.byChild.forEach((list, sp) => { if (list.some(([a, b]) => reach.has(a) && reach.has(b)) || model.fillers[sp].some((x) => reach.has(x))) reach.add(sp); });
    }
    const makeable = new Set([...reach].filter((sp) => !model.species[sp].virtual && (model.species[sp].scout !== null || model.byChild[sp].length)));
    let best = better(settle(first, units), settle(solveAll({ ...env, again: makeable }, units), units));
    // 大きいデータでは、試す回数を減らす
    let budget = Math.min(150, Math.round(3e4 / model.species.length));
    for (let found = true; found && budget > 0;) {
      found = false;
      for (const x of best.got) {
        if (model.species[x].met || units.some((u) => u.goal === x)) continue;
        if (budget-- <= 0) break;
        const again = new Set([...best.got].filter((y) => y !== x));
        const next = better(best, solveAll({ ...best.env, again, avoid: x, inOrder: true }, best.failed.length ? units : best.list));
        if (next !== best) { best = settle({ ...next, env: { ...next.env, avoid: undefined, inOrder: false } }, units); found = true; break; }
      }
    }
    return best;
  }

  // 予備: 目標とは別に、先に1体だけ作っておくもの。一度仲間にすれば、狙ったスキルを持つ個体をモグダンジョンで捕まえて、
  // そのまま親に使える（予備と配合しなくてよい）。予備は、スキルのいらない配合があればそこで使い、なければ1体余る。
  // それでも少なく済むときだけ、そうする
  const spareUnit = (model, ctx, sp) => ({ ctx, goal: sp, want: 0, wanted: [], monster: model.species[sp].id, spare: true });
  // どの予備も、そのあとの捕まえ直しに役立っているか
  const sparesUsed = (r) => r.solved.every((x) => !x.unit.spare || (x.tree.source === 'fuse' && r.solved.some((y) => {
    let used = false;
    eachLeaf(y.tree, (l) => { if (l.source === 'scout' && l.sp === x.tree.sp) used = true; });
    return used;
  })));
  function withSpares(model, env, units, ctx, first) {
    const useful = (x, sp) => !x.met && !x.virtual && x.scout === null && model.byChild[sp].length > 0
      && units.some((u) => u.ctx.maybe[sp]) && !units.some((u) => u.goal === sp);
    const rest = new Set(env.settings.mog ? model.species.flatMap((x, sp) => (useful(x, sp) ? [sp] : [])) : []);
    const wins = (next, best) => !next.failed.some((x) => x.unit.spare) && sparesUsed(next)
      && (next.failed.length - best.failed.length || next.cost - best.cost + 0.5) < 0;
    // 1体作る手間（捕まえ直すより余計にかかる分）と、作る途中で仲間になる種族
    const full = env.stock.map((e) => e.count);
    const costOf = (sp, got) => {
      const e = { ...env, again: new Set([...got].filter((x) => x !== sp)) };
      const tree = bestTree(e, ctx, sp, 0, full, new Map());
      if (!tree) return null;
      const brings = new Set([sp]);
      const walk = (n) => { if (!model.species[n.sp].virtual) brings.add(n.sp); (n.parents || []).forEach(walk); };
      walk(tree);
      return { sp, brings, extra: treeCost(e, ctx, tree) - catchCost(model, sp, true) };
    };
    const quickly = (e, more) => settle(solveAll(e, more), more);
    let best = first, list = units;
    let budget = Math.min(150, Math.round(1e4 / model.species.length)); // 大きいデータでは、試す回数を減らす
    for (let found = true; found;) {
      found = false;
      let pool = [...rest].map((sp) => costOf(sp, best.got)).filter(Boolean);
      while (pool.length && !found && budget-- > 0) {
        // 残りの候補を全部「もう仲間にしてある」ことにして解く。それでも、作る手間の分だけ少なくならない候補は、予備にしても得をしない
        const lent = new Set(pool.flatMap((c) => [...c.brings]));
        const free = quickly({ ...env, lent, again: new Set([...best.got, ...lent]) }, list);
        const fewer = best.failed.length - free.failed.length;
        const before = pool.length;
        pool = fewer > 0 ? pool : fewer < 0 ? [] : pool.filter((c) => free.cost + c.extra < best.cost - 0.5);
        // その答えで使った候補だけを、本当に予備にして解いてみる
        const caught = new Set();
        free.solved.forEach(({ tree }) => eachLeaf(tree, (l) => { if (l.source === 'scout') caught.add(l.sp); }));
        const own = pool.filter((c) => caught.has(c.sp));
        const picks = own.length ? own : pool.filter((c) => [...c.brings].some((sp) => caught.has(sp)));
        if (!picks.length) { if (pool.length < before) continue; break; } // 外した候補に頼った答えだったなら、残りだけでもう一度
        pool = pool.filter((c) => !picks.includes(c));
        let win = null;
        for (const { sp } of picks) {
          if (budget-- <= 0) break;
          const more = [spareUnit(model, ctx, sp), ...list];
          const next = quickly({ ...env, again: new Set([...best.got, sp]) }, more);
          if (wins(next, best) && (!win || better(win.next, next) === next)) win = { sp, more, next };
        }
        if (!win) continue;
        const deep = explore(model, env, win.more); // 少なくなるものだけ、詳しく計算する
        [best, list, found] = [wins(deep, best) ? better(win.next, deep) : win.next, win.more, true];
        rest.delete(win.sp);
      }
    }
    return best;
  }

  // いくつかの解き方を試して、一番小さいものを使う（手持ちの割り当ては順番で変わるため）
  function explore(model, env, units) {
    const { stock, settings } = env;
    const tries = [[env, units]];
    if (stock.length) {
      if (units.length > 1) tries.push([env, [...units].reverse()]);
      // 系統配合の枠には、余った手持ちだけを入れる（できたばかりのモンスターを枠に回して作り直しになるのを防ぐ）
      if (model.fillers.some((f) => f.length)) {
        tries.push([{ ...env, settings: { ...settings, leftoversOnly: true }, cache: new Map() }, units]);
      }
      tries.push([{ ...env, stock: [], cache: new Map() }, units]);
    }
    // 段の重さを入れずに探したものも比べる（重さを入れると、手間がいちばん少ないものを逃すことがある）
    if (env.rate) tries.push(...tries.map(([e, list]) => [{ ...e, rate: 0 }, list]));
    const best = tries.map(([e, list]) => solveAll(e, list)).reduce(better);
    return settings.mog ? improve(model, env, best, units) : best;
  }

  /**
   * data: { monsters, recipes, skills, stock, targets, settings, met, closed }
   *   met    仲間にしたことのあるモンスターの id（手持ちにいるものは、入っていなくてもよい）
   *   closed まだ行けない地方か場所の名前
   *   batch  いまの段の覚え書き（follow の結果）。この段でできた子は、次の段からしか親に使えないので、段の数に入れる
   *   prev   前の結果の trees。同じ手間なら、前の手順を続ける
   *   steady 手順のとおりに1つ進めただけのとき true。前の手順が続けられるなら、ほかの案を探さない
   *   first  手持ちを先に使わせる目標の番号（なければ、小さい目標から）
   *   regroup 前の手順（prev）が、目標を小さい順に決めていなかった版のものなら true。続けたまま、どちらの目標で作るかだけを決め直す
   * 戻り値:
   *   collect      集めるもの [{ monster, count, place, mog, after, skills, uses }]。skills はその個体に持っていてほしいランダムな
   *                スキル、uses は何を作るために要るか、mog は count のうちモグダンジョンで捕まえる数、
   *                after は、手順の中で1体作ってからでないと捕まえられないもの
   *   unregistered 作り方が未登録のもの [{ monster, count }]
   *   useStock     使う手持ち [{ monster, skills, count }]
   *   steps        配合の順番 [{ parents, child, skills, inherit, made, count }]
   *   parts        目標の親ごとに分けた手順 [{ target, monster, final, steps, collectCount, fusionCount }]
   *   routes       狙ったスキルの道順 [{ target, skill, lines: [[{ monster, skill, how }]] }]
   *   trees        配合の木（1体ずつ。決めた順で、目標の順とは限らない）。spare は、目標とは別に先に1体作っておくもの（予備）。
   *                source が fuse で parents がないものは、その予備を使うところ。
   *                order は、目標の親を作る順（登録した順なら付かない）
   *   problems     作れなかったもの [{ monster, reason, skills }]
   *   warnings     注意 [{ type, monster }]
   */
  function plan(input) {
    const data = { monsters: [], recipes: [], skills: [], stock: [], targets: [], met: [], closed: [], ...input };
    const settings = { ...DEFAULT_SETTINGS, ...input.settings };
    const result = {
      collect: [], unregistered: [], useStock: [], steps: [], parts: [], routes: [], trees: [],
      problems: [], warnings: [], collectCount: 0, fusionCount: 0,
    };
    if (!settings.parentsConsumed) {
      result.problems.push({ reason: 'parentsKept' });
      return result;
    }

    const model = buildModel(data, settings);
    const stock = data.stock
      .filter((e) => !e.reserved && e.count > 0 && model.index.has(e.monster))
      .map((e) => ({ sp: model.index.get(e.monster), skills: e.skills || [], count: e.count, wait: bornNow(data.batch, e) ? 1 : 0 }));

    const units = [];
    const contexts = new Map();
    for (const t of data.targets) {
      if (!model.index.has(t.monster) || !(t.count > 0)) continue;
      const wanted = [...new Set(t.skills || [])];
      if (wanted.length > skillRoom(settings, model.species[model.index.get(t.monster)])) {
        result.problems.push({ monster: t.monster, reason: 'tooManySlots', skills: wanted });
        continue;
      }
      const key = [...wanted].sort().join(',');
      if (!contexts.has(key)) contexts.set(key, buildSkillContext(model, data, wanted, settings));
      const ctx = contexts.get(key);
      if (ctx.count > MAX_SKILLS) {
        result.problems.push({ monster: t.monster, reason: 'tooManySkills', skills: ctx.ids });
        continue;
      }
      if (model.species.length << ctx.count > WARN_STATES) result.warnings.push({ type: 'manySkills', monster: t.monster });
      for (let i = 0; i < t.count; i++) {
        units.push({ at: data.targets.indexOf(t), ctx, goal: model.index.get(t.monster), want: ctx.toMask(wanted), wanted, monster: t.monster });
      }
    }

    const env = { model, settings, cache: new Map(), stock, again: new Set(), rate: settings.stageEffort * EFFORT };
    const bare = buildSkillContext(model, data, [], settings);
    // 前の手順にあった予備。もう仲間にしたなら、役目は終わっている
    const spares = (input.prev || []).filter((t) => t.spare && settings.mog && model.index.has(t.monster)).map((t) => model.index.get(t.monster))
      .filter((sp) => !model.species[sp].met && !units.some((u) => u.goal === sp)).map((sp) => spareUnit(model, bare, sp));
    const lead = (list) => [...list].sort((a, b) => (b.at === input.first) - (a.at === input.first));
    const small = lead(several(units) ? smallFirst(env, units) : units);
    const goOn = (order) => (input.prev && units.length ? resume(env, [...spares, ...order], input.prev) : null);
    let again = goOn(lead(likeBefore(env, units, input.prev || [])));
    if (again && input.regroup) { // 途中まで進めた分がむだになるなら、決め直さない
      const sorted = goOn(small);
      if (sorted && sorted.cost <= again.cost + 0.5) again = sorted;
    }
    let best = again;
    if (!again || again.cost === Infinity || !input.steady) {
      best = withSpares(model, env, small, bare, explore(model, env, small));
      // 前の手順を続けても手間が同じなら、続ける
      if (again && !best.failed.length && again.cost <= best.cost + 0.5) best = again;
    }

    const seenProblem = new Set();
    for (const { unit, tooBig } of best.failed) {
      const key = unit.monster + '/' + unit.ctx.key;
      if (seenProblem.has(key)) continue;
      seenProblem.add(key);
      result.problems.push({
        monster: unit.monster,
        ...(tooBig ? { reason: 'tooBig' } : diagnose(env, data, unit.ctx, unit.goal, unit.wanted)),
      });
    }

    setPlaces(model, best.solved);
    const usedStock = best.stock;
    const count = (map, key, make) => {
      if (!map.has(key)) map.set(key, { ...make(), count: 0 });
      map.get(key).count++;
    };
    const collect = new Map(), unregistered = new Map(), useStock = new Map();
    for (const { ctx, tree } of best.solved) {
      eachLeaf(tree, (l, user) => {
        const monster = model.species[l.sp].id;
        if (l.source === 'scout') {
          const skills = ctx.toIds(lucky(ctx, l));
          const key = kindKey(monster, skills);
          count(collect, key, () => ({ monster, place: null, mog: 0, after: false, skills, uses: [] }));
          const row = collect.get(key);
          const { uses } = row;
          if (l.mog) row.mog++;
          else row.place = l.place || null;
          if (user !== undefined && !uses.includes(model.species[user].id)) uses.push(model.species[user].id);
        } else if (l.source === 'unregistered') count(unregistered, monster, () => ({ monster }));
        else if (l.source === 'stock') count(useStock, l.entry, () => ({ monster, skills: usedStock[l.entry].skills }));
      });
    }
    result.collect = [...collect.values()];
    // 手順の中で作ったあとでないと、捕まえられないもの
    const wild = new Set(result.collect.filter((c) => c.count > c.mog).map((c) => c.monster));
    for (const c of result.collect) c.after = !wild.has(c.monster) && !model.species[model.index.get(c.monster)].met;
    result.unregistered = [...unregistered.values()];
    result.useStock = [...useStock.values()];
    const early = new Set([...wild, ...model.species.filter((x) => x.met).map((x) => x.id)]);
    result.steps = buildSteps(model, usedStock, best.solved.flatMap(({ ctx, tree, inner }) => [...inner, tree].map((node) => ({ ctx, tree: node }))), early,
      new Set(), new Set(best.solved.flatMap((x) => x.inner)));
    result.parts = buildParts(model, usedStock, best.solved, early);
    result.routes = buildRoutes(model, best.solved);
    result.trees = best.solved.map(({ ctx, tree, unit, order }) => ({
      ...toTree(model, ctx, tree), wanted: unit.wanted, ...(unit.spare && { spare: true }), ...(order && order.some((x, i) => x !== i) && { order }),
    }));
    result.collectCount = [...result.collect, ...result.unregistered].reduce((n, c) => n + c.count, 0);
    result.fusionCount = result.steps.reduce((n, s) => n + s.count, 0);
    return result;
  }

  // Worker の側の受け口
  function serve(scope) {
    scope.onmessage = ({ data: { id, input } }) => {
      try {
        scope.postMessage({ id, result: plan(input) });
      } catch (e) {
        scope.postMessage({ id, error: String((e && e.message) || e) });
      }
    };
  }

  // ---- 段に分ける --------------------------------------------------------------

  // 配合1種類を見分ける名前（捕まえたあとも変わらない）
  const stepKey = (s) => s.parents.map((p) => kindKey(p.monster, p.unit)).sort().join('*') + '>' + kindKey(s.child, s.skills);

  /**
   * 手順を「段」に分ける。1段 = いっぺんに育てて、いっぺんに配合する分。同じ段の親は、その段が始まる前に全部そろう。
   * 育て方は問わない（預かり所でも経験値は入る）ので、1段の数に上限はない。並行して育てる数がいちばん多くなるように、できる配合は全部その段に入れる（段の数も、これがいちばん少ない）。
   *   r    plan の結果
   *   keep いま進めている段の残り [{ key, count }]。これを先に入れて、ほかにもいまできる配合があれば足す
   *   free 段の途中で足す配合の、親に使える手持ち（この段でできた子は入れない。育てる間を置いてから、次の段で使う）
   * 戻り値: [[{ step, count, copies }]]。copies は、親の手に入れ方が回ごとに違うときの、回ごとの親
   */
  function schedule(r, keep = [], free = []) {
    const { steps } = r;
    const bred = new Set(steps.map((s) => s.child));
    const later = new Set(r.collect.filter((c) => c.after && bred.has(c.monster)).map((c) => c.monster)); // 1体作ってからでないと捕まらないもの
    const needOf = (p) => (p.how === 'fuse' ? kindKey(p.monster, p.skills) : p.how === 'scout' && later.has(p.monster) ? `met:${p.monster}` : null);
    const needs = steps.map((s) => Array.from({ length: s.count }, (_, k) => ((s.copies && s.copies[k]) || s.parents).map(needOf).filter(Boolean))); // 1回ごと
    const stockIn = (i, k) => ((steps[i].copies && steps[i].copies[k]) || steps[i].parents).filter((p) => p.how === 'stock');
    const makes = steps.map((s) => [kindKey(s.child, s.skills), `met:${s.child}`]);
    const far = steps.map(() => 0); // 目標まで、あと何回の配合があるか
    for (let i = steps.length - 1; i >= 0; i--) {
      for (let j = i + 1; j < steps.length; j++) {
        if (needs[j].flat().some((n) => makes[i].includes(n))) far[i] = Math.max(far[i], far[j] + 1);
      }
    }
    const order = steps.map((_, i) => i).sort((a, b) => far[b] - far[a] || a - b);

    // 1段分を選ぶ。できるもの全部（親の取り合いになったら、目標から遠いものが先）。段の途中なら、いまの段の残りが先。
    // at = { left: まだ段に入れていない回, bag: 前の段までにできた子, met: 前の段までに作った種族 }
    const next = ({ left, bag, met }, kept) => {
      const now = new Map(bag);
      const picked = new Map();
      // 親がそろっている回を1つ選んで、この段に入れる
      const ready = (needed) => {
        const use = new Map();
        for (const x of needed) {
          if (x.startsWith('met:')) { if (!met.has(x)) return false; continue; }
          use.set(x, (use.get(x) || 0) + 1);
          if ((now.get(x) || 0) < use.get(x)) return false;
        }
        for (const [x, m] of use) now.set(x, now.get(x) - m);
        return true;
      };
      const rest = left.map((list) => [...list]);
      const pick = (i, k) => { rest[i].splice(rest[i].indexOf(k), 1); picked.set(i, [...(picked.get(i) || []), k]); };
      const tryPick = (i, ok = () => true) => { const k = rest[i].find((x) => ok(x) && ready(needs[i][x])); if (k !== undefined) pick(i, k); return k !== undefined; };
      const wanted = new Map(kept.map((k) => [k.key, k.count]));
      for (const i of wanted.size ? order : []) {
        const key = stepKey(steps[i]);
        while (wanted.get(key) > 0 && tryPick(i)) wanted.set(key, wanted.get(key) - 1);
      }
      if (picked.size) {
        let spare = [...picked].flatMap(([i, list]) => list.flatMap((k) => stockIn(i, k))).reduce((list, p) => takeStock(list, p), free);
        const without = (i, k) => stockIn(i, k).reduce((list, p) => { const next = list && takeStock(list, p); return next === list ? null : next; }, spare);
        for (const i of order) while (tryPick(i, (k) => without(i, k))) spare = without(i, picked.get(i).at(-1));
      } else for (const i of order) while (tryPick(i));
      if (!picked.size) { const i = order.find((x) => rest[x].length); pick(i, rest[i][0]); } // 念のため（ここには来ないはず）。止まらずに1つ進める
      const got = new Map(bag);
      for (const [i, list] of picked) {
        for (const x of list.flatMap((k) => needs[i][k])) if (!x.startsWith('met:')) got.set(x, (got.get(x) || 0) - 1);
        got.set(makes[i][0], (got.get(makes[i][0]) || 0) + list.length);
      }
      return { picked, at: { left: rest, bag: got, met: new Set([...met, ...[...picked.keys()].map((i) => makes[i][1])]) } };
    };

    let at = { left: steps.map((s) => Array.from({ length: s.count }, (_, k) => k)), bag: new Map(), met: new Set() };
    const rounds = [];
    while (at.left.some((list) => list.length)) {
      const one = next(at, rounds.length ? [] : keep);
      ({ at } = one);
      rounds.push([...one.picked].sort((a, b) => a[0] - b[0])
        .map(([i, list]) => ({ step: steps[i], count: list.length, ...(steps[i].copies && { copies: list.map((k) => steps[i].copies[k]) }) })));
    }
    return wildFirst(rounds, r);
  }
  // まだ仲間にしていないものは、最初に要る1体が野生（か、入手方法が未登録）で、2体目からがモグダンジョン。計算した木の順と段の順は違うことがあるので、段の順に合わせる
  function wildFirst(rounds, { collect, unregistered }) {
    const mog = new Set(collect.filter((c) => c.mog).map((c) => c.monster));
    const wild = new Map([ // 両方あるもの → 1体目の手に入れ方
      ...collect.filter((c) => c.count > c.mog && !isAny(c.monster)).map((c) => [c.monster, { how: 'scout', mog: false, again: false, place: c.place }]),
      ...unregistered.map((c) => [c.monster, { how: 'unregistered', mog: false, again: false, place: null }]),
    ].filter(([id]) => mog.has(id)));
    const here = (p) => (p.how === 'scout' || p.how === 'unregistered') && wild.has(p.monster);
    const seen = new Set();
    for (const x of wild.size ? rounds.flat() : []) {
      if (!(x.copies || [x.step.parents]).flat().some(here)) continue;
      x.copies = (x.copies || Array.from({ length: x.count }, () => x.step.parents)).map((c) => c.map((p) => {
        if (!here(p)) return p;
        if (seen.has(p.monster)) return { ...p, how: 'scout', mog: true, again: true, place: null };
        seen.add(p.monster);
        return { ...p, ...wild.get(p.monster) };
      }));
    }
    return rounds;
  }

  // ---- 手持ちの増減（元の配列は書き換えない） --------------------------------------

  const sameSkills = (a, b) => kindKey('', a || []) === kindKey('', b || []);

  function addStock(stock, monster, skills, n = 1) {
    const i = stock.findIndex((e) => e.monster === monster && !e.reserved && sameSkills(e.skills, skills));
    if (i < 0) return [...stock, { monster, count: n, skills: [...(skills || [])] }];
    return stock.map((e, j) => (j === i ? { ...e, count: e.count + n } : e));
  }

  // 手順に出ている個体（種族と、持っているスキル）を1体減らす。
  // 手持ちになければ「その場で捕まえた」とみなして何もしない。同じ種族の別の個体は、あとの手順で使うかもしれないので触らない
  function takeStock(stock, { monster, unit }) {
    const pick = stock.findIndex((e) => e.monster === monster && !e.reserved && e.count > 0 && sameSkills(e.skills, unit));
    if (pick < 0) return stock;
    return stock
      .map((e, i) => (i === pick ? { ...e, count: e.count - 1 } : e))
      .filter((e) => e.count > 0);
  }

  // その配合の親が、手持ちに両方そろっているか
  function hasParents(stock, step) {
    let left = stock;
    return step.parents.map((p) => {
      const next = takeStock(left, p);
      const have = next !== left;
      left = next;
      return have;
    });
  }

  // 「配合した」: 親2体を減らし、子を1体増やす
  function applyStep(stock, step) {
    const after = step.parents.reduce(takeStock, stock);
    return addStock(after, step.child, step.skills);
  }

  // ---- いまの段の覚え書き --------------------------------------------------------
  // 段が始まったときの中身を覚えておく。捕まえても配合しても、行は消えず、並びも変わらない。
  //   batch = { fuses, gather, ahead, old, full }
  //   fuses  この段の配合 [{ key, step, count, done, copies }]。count は済んだ分も入れた数、done は済んだ数、copies は残りの1回ごとの親
  //   gather 集めるもの [{ monster, lucky, unit, source, place, need, got, first }]。got は捕まえた数、
  //          lucky はその個体に持っていてほしいスキル、unit はその個体のスキル全部、first はこの段で初めて仲間にしたもの
  //   ahead  先の段で使う分のうち、この段の間に捕まえたもの [{ monster, lucky, unit, source, place, uses, got, first }]
  //   old    前の版で済ませていた配合の数（中身は残っていない）
  //   full   できる配合を全部入れた段なら true。前の版の段（種類の数をおさえていた）には付いていない

  // どこで手に入れるか: wild 野生・mog モグダンジョン・free どれでもよい・unknown 未登録・stock 手持ち・fuse 配合
  function sourceOf(p) {
    if (p.how === 'fuse' || p.how === 'stock') return p.how;
    if (p.how === 'unregistered') return 'unknown';
    return isAny(p.monster) ? 'free' : p.mog ? 'mog' : p.place ? 'wild' : 'unknown';
  }
  const unitKey = (x) => kindKey(x.monster, x.unit);
  const isReal = (id) => !isAny(id) && !isPair(id);

  // 段の残り（schedule の keep の形）
  const leftOf = (batch) => batch.fuses.filter((f) => f.count > f.done).map((f) => ({ key: f.key, count: f.count - f.done }));

  // 手持ちの e が全部、まだ終わっていないこの段でできた子か
  const bornNow = (batch, e) => Boolean(batch) && leftOf(batch).length > 0
    && batch.fuses.reduce((n, f) => n + (f.step.child === e.monster && sameSkills(f.step.skills, e.skills) ? f.done : 0), 0) >= e.count;

  // この段でできた子は、次の段までの間、親に使わない（同じ種族・スキルの親と取り違えないように、手持ちから分けておく）
  function setAside(fuses, stock) {
    const kids = [];
    for (const f of fuses) {
      for (let i = 0; i < f.done; i++) {
        const next = takeStock(stock, { monster: f.step.child, unit: f.step.skills });
        if (next !== stock) kids.push(f.step);
        stock = next;
      }
    }
    return { free: stock, back: (list) => kids.reduce((x, s) => addStock(x, s.child, s.skills), list) };
  }
  // 段の親に、手持ちを当てはめる。手順が「手持ちを使う」と決めている親が先。each(配合, 親の番号, いるか, その回の親)
  function seat(fuses, stock, each) {
    let { free } = setAside(fuses, stock);
    const wait = [];
    for (const f of fuses) f.step.parents.forEach((_, n) => { for (let i = 0; i < f.count - f.done; i++) wait.push([f, n, f.copies[i][n]]); });
    for (const first of [true, false]) {
      for (const [f, n, p] of wait) {
        if ((p.how === 'stock') !== first) continue;
        const next = takeStock(free, p);
        each(f, n, next !== free, p);
        free = next;
      }
    }
  }
  // 配合ごとに、両親がそろっているか [[親1, 親2]]。済んだ配合は、そろっていたとみなす
  function haveParents(batch, stock) {
    const have = new Map(batch.fuses.map((f) => [f, f.step.parents.map(() => true)]));
    seat(batch.fuses, stock, (f, n, yes) => { if (!yes) have.get(f)[n] = false; });
    return [...have.values()];
  }

  // 集める一覧を、いまの手持ちに合わせる。
  //   keep なら、行も並びも数も変えずに、捕まえた数だけを合わせる（足りない親の数から逆に数えるので、捕まえずに配合した分も「捕まえた」になる）
  //   keep でなければ作り直す。この段で捕まえた分は、まだ使うものだけ残す
  //   collect は、手順ぜんたいの「捕まえるもの」。使うつもりだった手持ちがもういないときに、どこで捕まえるかを見る
  function gatherRows(rows, fuses, stock, keep, collect = []) {
    const whereOf = (p) => {
      if (p.how !== 'stock') return { source: sourceOf(p), place: p.place || null };
      const row = rows.find((x) => x.monster === p.monster);
      if (row) return { source: row.source, place: row.place };
      const c = collect.find((x) => x.monster === p.monster);
      return c && !c.mog && c.place ? { source: 'wild', place: c.place } : { source: 'mog', place: null }; // 一度は手持ちにいたので、モグダンジョンで捕まる
    };
    const used = new Map();  // 足りている数
    const short = new Map(); // 足りない親
    for (const f of fuses) for (const p of f.step.parents) used.set(unitKey(p), (used.get(unitKey(p)) || 0) + f.done);
    seat(fuses, stock, (f, n, yes, p) => {
      const k = unitKey(p);
      if (yes) used.set(k, (used.get(k) || 0) + 1); else short.set(k, [...(short.get(k) || []), p]);
    });
    const out = rows.map((x) => ({ ...x }));
    for (const k of new Set(out.map(unitKey))) {
      const same = out.filter((x) => unitKey(x) === k);
      const sum = (name) => same.reduce((n, x) => n + x[name], 0);
      const lack = short.get(k) || [];
      let more = (keep ? Math.max(0, sum('need') - lack.length) : Math.min(sum('got'), used.get(k) || 0)) - sum('got');
      for (const x of more > 0 ? same : [...same].reverse()) {
        const n = more > 0 ? Math.min(more, x.need - x.got) : Math.max(more, -x.got);
        x.got += n;
        more -= n;
      }
      if (!keep) same.forEach((x) => { x.need = x.got; });
      short.set(k, lack.slice(sum('need') - sum('got'))); // 一覧にある分を除く
    }
    for (const p of [...short.values()].flat()) {
      const row = { monster: p.monster, lucky: p.lucky || [], unit: p.unit, ...whereOf(p), need: 1, got: 0, first: false };
      const same = out.find((x) => x.source === row.source && x.place === row.place && unitKey(x) === unitKey(row));
      if (same) same.need++; else out.push(row);
    }
    return out.filter((x) => x.need > 0).map((x) => ({ ...x, first: x.first && x.got > 0 }));
  }

  // 親の左右を ref に合わせる。同じ配合でも、計算し直すと左右が入れ替わることがある
  function inOrder(parents, ref) {
    const fit = (list) => list.reduce((n, p, i) => n + (unitKey(p) === unitKey(ref[i]) ? 2 : 0) + (p.monster === ref[i].monster ? 1 : 0), 0);
    const other = [...parents].reverse();
    return fit(other) > fit(parents) ? other : parents;
  }
  // 画面に出す親。捕まえたあとは「手持ち」に変わるので、どこで手に入れたものかは前のものを残す
  function renew(old, { step, copies }) {
    const parents = step.parents.map((_, n) => (copies.find((c) => c[n].how !== 'stock') || copies[0])[n]);
    const from = (p, q) => (p.how === 'stock' && unitKey(p) === unitKey(q) ? { ...q, skills: p.skills } : p);
    return { ...step, copies: undefined, parents: old ? parents.map((p, n) => from(p, old.parents[n])) : parents };
  }
  // 親が、同じ種族の別の個体（スキルが違う）に入れ替わっただけなら、同じ配合の続きとみなす
  function sameFuse(r, fuses, f) {
    if (!f.step || f.done >= f.count || r.steps.some((s) => stepKey(s) === f.key)) return f;
    const loose = (s) => s.parents.map((p) => p.monster).sort().join('*') + '>' + kindKey(s.child, s.skills);
    const s = r.steps.find((x) => loose(x) === loose(f.step) && !fuses.some((y) => y.key === stepKey(x)));
    return s ? { ...f, key: stepKey(s) } : f;
  }

  /**
   * 手順を段に分けて、いまの段の覚え書きを合わせる。
   *   batch  前の覚え書き（なければ null）
   *   steady 手順のとおりに1つ進めただけのとき true
   * 戻り値: { rounds: 残りの段, batch, over: 前の段が終わったか }
   */
  function follow(r, { batch, stock, steady }) {
    if (!r.steps.length && r.problems.length) return { rounds: [], batch, over: false }; // 作れない間は、段の途中のまま待つ
    if (batch && steady) batch = { ...batch, fuses: batch.fuses.reduce((list, f, i) => { const x = sameFuse(r, list, f); return x === f ? list : list.map((y, j) => (j === i ? x : y)); }, batch.fuses) };
    const left = batch ? leftOf(batch) : [];
    const alive = left.filter((k) => r.steps.some((s) => stepKey(s) === k.key));
    const begun = Boolean(batch) && (batch.old > 0 || batch.fuses.some((f) => f.done > 0));
    // 前の版の段は、そこまでで区切る。残りは、いまできるほかの配合と一緒に、次の段に入る
    const full = Boolean(batch && batch.full);
    const over = begun && (!alive.length || !full);
    const old = batch && !over ? { ...batch, fuses: full ? batch.fuses : [] } : { fuses: [], gather: [], old: 0 };
    // まだ何も配合していない段は、手順が変わったら組み直す
    const keep = steady && full && alive.length > 0 && alive.length === left.length;
    const rounds = schedule(r, !over && (keep || begun) ? alive : [], batch ? setAside(batch.fuses, stock).free : []);
    if (!rounds.length) return { rounds, batch: null, over };
    const now = new Map();
    for (const { step, count, copies } of rounds[0]) {
      const key = stepKey(step);
      const before = now.has(key) ? now.get(key).copies : [];
      now.set(key, { step, copies: [...before, ...(copies || Array.from({ length: count }, () => step.parents))] });
    }
    const added = [...now.keys()].filter((k) => !old.fuses.some((f) => f.key === k)).map((key) => ({ key, step: null, count: 0, done: 0 }));
    const fuses = [...old.fuses, ...added].map((f) => {
      const x = now.get(f.key);
      if (!x) return { ...f, count: f.done, copies: [] };
      const copies = x.copies.map((c) => inOrder(c, (f.step || x.step).parents));
      return { ...f, step: renew(f.step, { step: x.step, copies }), count: f.done + copies.length, copies };
    }).filter((f) => f.count);
    // 配合が増えたら、集める一覧は、捕まえた分を残して組み直す
    const more = keep && fuses.some((f) => f.count - f.done > (left.find((x) => x.key === f.key) || { count: 0 }).count);
    return { rounds, batch: { fuses, gather: gatherRows(old.gather, fuses, stock, keep && !more, r.collect), ahead: trimAhead(old.ahead, r, rounds[0]), old: old.old || 0, full: true }, over };
  }
  // 先の段の分として捕まえた数を、手順が先の段で使うつもりの手持ちに合わせる
  function trimAhead(ahead, r, now) {
    const later = new Map(); // 先の段で使う手持ち
    const add = (x, n) => later.set(unitKey(x), (later.get(unitKey(x)) || 0) + n);
    r.useStock.forEach((e) => add({ monster: e.monster, unit: e.skills }, e.count));
    for (const { step, count, copies } of now) {
      for (const p of (copies || Array.from({ length: count }, () => step.parents)).flat()) if (p.how === 'stock') add(p, -1);
    }
    return (ahead || []).map((x) => {
      const got = Math.max(0, Math.min(x.got, later.get(unitKey(x)) || 0));
      add(x, -got);
      return { ...x, got };
    }).filter((x) => x.got);
  }

  // 下の3つは { stock, met, batch } を受け取り、変わったあとの { stock, met, batch } を返す

  // 集める一覧の at 番目を、1体捕まえた
  function catchOne({ stock, met, batch }, at) {
    const row = batch.gather[at];
    const after = addStock(stock, row.monster, row.unit);
    const isNew = isReal(row.monster) && !met.includes(row.monster);
    const rows = batch.gather.map((x) => (x === row ? { ...x, got: Math.min(x.need, x.got + 1), first: x.first || isNew } : x));
    return { stock: after, met: isNew ? [...met, row.monster] : met, batch: { ...batch, gather: gatherRows(rows, batch.fuses, after, true) } };
  }
  // 捕まえたのを取り消す（その行の全部。先の段の分として捕まえた同じ個体も）。もう配合に使った分は戻せない
  function uncatch(state, at) {
    const row = state.batch.gather[at];
    const { stock, met, batch } = dropAhead(state, (x) => unitKey(x) === unitKey(row));
    let { free, back } = setAside(batch.fuses, stock);
    let n = 0;
    for (; n < row.got; n++) {
      const next = takeStock(free, row);
      if (next === free) break;
      free = next;
    }
    const after = back(free);
    const undo = row.first && n === row.got && !after.some((e) => e.monster === row.monster);
    const rows = batch.gather.map((x) => (x === row ? { ...x, got: x.got - n, first: x.first && !undo } : x));
    return { stock: after, met: undo ? met.filter((id) => id !== row.monster) : met, batch: { ...batch, gather: gatherRows(rows, batch.fuses, after, true) } };
  }
  // 取り消せるか（まだ1体は、配合に使わずに残っているか）
  const canUncatch = ({ stock, batch }, at) => { const { free } = setAside(batch.fuses, stock); return batch.gather[at].got > 0 && takeStock(free, batch.gather[at]) !== free; };

  // 手順ぜんたいの「捕まえるもの」。いまの段の分に、先の段で使う分を足したもの。捕まえても、段が終わるまで行は残る
  // 戻り値: [{ monster, lucky, unit, source, place, need, got, uses 何を作るためか, later まだ捕まえられないか（先に1体作る） }]
  function catchList({ batch, met, monsters }, r) {
    const { gather = [], ahead = [], fuses = [] } = batch || {};
    const rows = [];
    const rowOf = (x) => {
      let row = rows.find((y) => sameRow(x, y));
      if (!row) rows.push(row = { monster: x.monster, lucky: x.lucky || [], unit: x.unit, source: x.source, place: x.place || null, need: 0, got: 0, uses: [] });
      return row;
    };
    const put = (x, need, got, uses) => { const row = rowOf(x); row.need += need; row.got += got; row.uses = [...new Set([...row.uses, ...uses])]; };
    // その配合でできるもの。4体配合の途中の子なら、できあがる種族
    const steps = [...fuses.flatMap((f) => (f.step ? [f.step] : [])), ...r.steps];
    const endOf = (id) => { const s = isPair(id) && steps.find((x) => x.parents.some((p) => p.monster === id)); return s ? endOf(s.child) : id; };
    for (const x of gather) put(x, x.need, x.got, fuses.filter((f) => f.step && f.step.parents.some((p) => unitKey(p) === unitKey(x))).map((f) => endOf(f.step.child)));
    for (const x of ahead) put(x, x.got, x.got, x.uses);
    // 残り全部から、いまの段の残りを引いた分が、先の段の分
    const rest = [...r.collect.flatMap((c) => {
      const x = { monster: c.monster, lucky: c.skills, unit: [...((monsters.find((m) => m.id === c.monster) || {}).skills || []), ...c.skills], uses: c.uses };
      return [{ ...x, source: isAny(c.monster) ? 'free' : c.place ? 'wild' : 'unknown', place: c.place, n: c.count - c.mog }, { ...x, source: 'mog', place: null, n: c.mog }];
    }), ...r.unregistered.map((c) => ({ monster: c.monster, lucky: [], unit: (monsters.find((m) => m.id === c.monster) || {}).skills || [], uses: [], source: 'unknown', place: null, n: c.count }))];
    for (const g of gather) {
      let n = g.need - g.got;
      const same = rest.filter((x) => unitKey(x) === unitKey(g));
      for (const x of [...same.filter((y) => sameRow(y, g)), ...same]) { const m = Math.min(n, x.n); x.n -= m; n -= m; }
    }
    for (const x of rest) if (x.n > 0) put(x, x.n, 0, x.uses);
    return rows.map((x) => ({ ...x, later: x.source === 'mog' && !met.includes(x.monster) }));
  }
  const sameRow = (x, y) => x.source === y.source && (x.place || null) === (y.place || null) && unitKey(x) === unitKey(y);
  // 捕まえる一覧（catchList）の1行を、n 体捕まえた。いまの段に足りないものなら、そちらに付ける
  function catchAny(state, row, n = 1) {
    for (; n > 0; n--) {
      const { stock, met, batch } = state;
      const open = (x) => x.got < x.need && unitKey(x) === unitKey(row);
      const here = batch ? batch.gather.findIndex((x) => open(x) && sameRow(x, row)) : -1;
      const at = here < 0 && batch ? batch.gather.findIndex(open) : here;
      if (at >= 0) { state = catchOne(state, at); continue; }
      const first = isReal(row.monster) && !met.includes(row.monster);
      const { monster, lucky, unit, source, place, uses } = row;
      const ahead = (batch && batch.ahead) || [];
      const old = ahead.find((x) => sameRow(x, row));
      state = {
        stock: addStock(stock, monster, unit), met: first ? [...met, monster] : met,
        batch: batch && { ...batch, ahead: old ? ahead.map((x) => (x === old ? { ...x, got: x.got + 1 } : x)) : [...ahead, { monster, lucky, unit, source, place, uses, got: 1, first }] },
      };
    }
    return state;
  }
  // その行の捕まえた分を、まとめて取り消す
  function uncatchAny(state, row) {
    let next = dropAhead(state, (x) => sameRow(x, row));
    state.batch.gather.forEach((x, at) => { if (sameRow(x, row) && canUncatch(next, at)) next = uncatch(next, at); });
    return next;
  }
  const canUncatchAny = (state, row) => Boolean(state.batch) && ((state.batch.ahead || []).some((x) => sameRow(x, row)) || state.batch.gather.some((x, at) => sameRow(x, row) && canUncatch(state, at)));
  // 捕まえた個体（種族と、持っているスキル）を、1体だけ取り消す。先の段の分として捕まえたものがあれば、そちらから
  function uncatchOne({ stock, met, batch }, unit) {
    const { free, back } = setAside(batch.fuses, stock);
    const left = takeStock(free, unit);
    if (left === free) return { stock, met, batch };
    const after = back(left);
    const same = (x) => unitKey(x) === unitKey(unit) && x.got > 0;
    const early = (batch.ahead || []).find(same);
    const row = early || batch.gather.findLast(same);
    const undo = Boolean(row) && row.first && row.got === 1 && !after.some((e) => e.monster === unit.monster);
    const ahead = (batch.ahead || []).map((x) => (x === early ? { ...x, got: x.got - 1 } : x)).filter((x) => x.got);
    const rows = batch.gather.map((x) => (x === row && undo ? { ...x, first: false } : x));
    return { stock: after, met: undo ? met.filter((id) => id !== unit.monster) : met, batch: { ...batch, ahead, gather: gatherRows(rows, batch.fuses, after, true) } };
  }
  // ここから3つは、目標ごとに分けた木（lanes）の札を押したとき。同じ種類が何体も要るので、どの札を押したかを picks に古い順で覚える
  // 覚えは、まず画面で印の付いている札に合わせる（一覧のほうで捕まえたり取り消したりすると、ずれているため）
  const shown = (picks = [], leaf, lanes) => {
    const same = lanes.flatMap((x) => [...x.leaves, ...x.roots.filter((y) => !y.step)]).filter((x) => unitKey(x.from) === unitKey(leaf.from));
    const on = same.filter((x) => x.have && !x.used).map((x) => x.id).sort((a, b) => picks.indexOf(a) - picks.indexOf(b));
    return [...picks.filter((id) => !same.some((x) => x.id === id)), ...on];
  };
  const catchFrom = (state, { from: { monster, unit, lucky, source, place }, into }) => catchAny(state, { monster, unit, lucky: lucky || [], source, place: place || null, uses: into ? [into] : [] });
  const catchLeaf = (state, leaf, lanes) => ({ ...catchFrom(state, leaf), picks: [...shown(state.picks, leaf, lanes).filter((id) => id !== leaf.id), leaf.id] });
  const uncatchLeaf = (state, leaf, lanes) => ({ ...uncatchOne(state, leaf.from), picks: shown(state.picks, leaf, lanes).filter((id) => id !== leaf.id) });
  // 配合した（works は配合の札）。印のない親は、先に捕まえたことにする。そうしないと、ほかの札のために捕まえた分や、できあがった目標を使ってしまう
  function fuseNodes(state, works, lanes) {
    const parents = works.flatMap((x) => x.parents);
    const ready = parents.filter((p) => !p.have).reduce(catchFrom, state);
    return { ...fuse(ready, works.map(({ step }) => ({ step, count: 1 }))), picks: [...parents.reduce((list, p) => shown(list, p, lanes), state.picks), ...works.map((x) => x.id)] };
  }
  // 先の段の分として捕まえたものを、手持ちから外す
  function dropAhead({ stock, met, batch }, test) {
    const gone = (batch.ahead || []).filter(test);
    if (!gone.length) return { stock, met, batch };
    const { free, back } = setAside(batch.fuses, stock);
    const after = back(gone.reduce((list, x) => { for (let i = 0; i < x.got; i++) list = takeStock(list, x); return list; }, free));
    const lost = gone.filter((x) => x.first && !after.some((e) => e.monster === x.monster) && !batch.gather.some((y) => y.monster === x.monster && y.got)).map((x) => x.monster);
    return { stock: after, met: met.filter((id) => !lost.includes(id)), batch: { ...batch, ahead: batch.ahead.filter((x) => !gone.includes(x)) } };
  }

  // 手持ちの1体のスキルを直す（手順にないスキルが、ゲームで付いたとき）。その個体を作った行と控え、自分で入れた手持ちの覚えも合わせる
  function changeSkills({ stock, batch, start }, monster, from, to) {
    const is = (e) => e.monster === monster && sameSkills(e.skills, from);
    const move = (list) => {
      const old = list.find(is);
      if (!old) return list;
      const twin = list.find((e) => e !== old && e.monster === monster && Boolean(e.reserved) === Boolean(old.reserved) && sameSkills(e.skills, to));
      return list.flatMap((e) => (e === twin ? [{ ...e, count: e.count + 1 }]
        : e === old ? [...(e.count > 1 ? [{ ...e, count: e.count - 1 }] : []), ...(twin ? [] : [{ ...e, count: 1, skills: [...to] }])] : [e]));
    };
    const born = (step) => ({ ...step, skills: [...to], made: (step.made || []).filter((x) => to.includes(x)) });
    const made = (x) => is({ monster: x.step.child, skills: x.step.skills });
    const fuse = batch && batch.fuses.find((f) => f.step && f.done === 1 && f.count === 1 && made(f));
    const row = batch && !fuse && from.every((x) => to.includes(x)) && batch.gather.find((x) => x.need === 1 && x.got === 1 && is({ monster: x.monster, skills: x.unit }));
    const last = start && (start.log || []).findLast(made);
    return {
      stock: move(stock),
      batch: batch && {
        ...batch, fuses: batch.fuses.map((f) => (f === fuse ? { ...f, step: born(f.step), key: stepKey(born(f.step)) } : f)),
        gather: batch.gather.map((x) => (x === row ? { ...x, unit: [...to], lucky: [...x.lucky, ...to.filter((s) => !from.includes(s))] } : x)),
      },
      start: start && { ...start, own: move(start.own || []), log: (start.log || []).map((x) => (x === last ? { ...x, step: born(x.step) } : x)) },
    };
  }

  // 配合した。list は [{ step, count }]。まとめて済ませるときは、親を全部使ってから子を足す
  function fuse({ stock, met, batch }, list) {
    const all = list.flatMap(({ step, count }) => Array.from({ length: count }, () => step));
    const { free, back } = setAside(batch ? batch.fuses : [], stock);
    const used = back(all.flatMap((s) => s.parents).reduce((x, p) => takeStock(x, p), free));
    const after = all.reduce((x, s) => addStock(x, s.child, s.skills), used);
    const seen = [...new Set([...met, ...all.flatMap((s) => [...s.parents.map((p) => p.monster), s.child]).filter(isReal)])];
    if (!batch) return { stock: after, met: seen, batch };
    const fuses = batch.fuses.map((f) => ({ ...f, done: Math.min(f.count, f.done + all.filter((s) => stepKey(s) === f.key).length) }));
    return { stock: after, met: seen, batch: { ...batch, fuses, gather: gatherRows(batch.gather, fuses, after, true) } };
  }

  // ---- 仲間のチェックと、最初からのやり直し ------------------------------------------

  // 仲間にしたことがあるかを付け外しする。外したものは「いない」のだから、手持ちからも外す（残すと、いることになって手順が変わらない）
  function markMet({ stock, met }, ids, on) {
    if (on) return { met: [...new Set([...met, ...ids])] };
    const left = stock.filter((e) => !ids.includes(e.monster));
    return { met: met.filter((x) => !ids.includes(x)), ...(left.length < stock.length && { stock: left }) };
  }

  // 手順を進めて増えた分を、あとで戻せるように覚えておく（db.start の中）
  //   own 手順を進めていなければ持っていたはずの手持ち（自分で入れたもの）、got 手順を進めて「仲間にした」が付いた種族、
  //   log 済んだ配合の控え [{ no 何段目, step }]（配合した順。スキルがどこから来たかを、あとからたどるため）
  // steady は、手順のとおりに進めたとき。そうでない手持ちの変更は、自分で直したもの
  function tally(before, after, steady) {
    const { start, stock, met } = after;
    if (!start) return start;
    let { own = [], got = [] } = start;
    if (steady) got = [...new Set([...got, ...met.filter((x) => !before.met.includes(x))])];
    else if (stock !== before.stock) {
      const key = (e) => kindKey(e.monster, e.skills || []);
      const sum = (list, k) => list.reduce((n, e) => n + (key(e) === k ? e.count : 0), 0);
      own = [...new Map([...own, ...stock].map((e) => [key(e), e])).entries()]
        .map(([k, e]) => ({ ...e, count: Math.max(0, sum(own, k) + sum(stock, k) - sum(before.stock, k)) })).filter((e) => e.count);
    }
    return { ...start, own, got: got.filter((x) => met.includes(x)), log: steady ? addLog(start, before.batch, after.batch) : start.log || [] };
  }
  function addLog({ log = [], round = 0 }, before, after) {
    const done = (f) => { const old = before && before.fuses.find((x) => x.key === f.key); return old ? old.done : 0; };
    const slim = ({ monster, skills, unit, how, mog, place, lucky }) => ({ monster, skills, unit, how, mog, place, lucky });
    const fresh = after && after !== before ? after.fuses.filter((f) => f.step && f.done > done(f) && !log.some((x) => x.no === round + 1 && stepKey(x.step) === stepKey(f.step))) : [];
    return [...log, ...fresh.map(({ step }) => ({ no: round + 1, step: { parents: step.parents.map(slim), child: step.child, skills: step.skills, made: step.made } }))];
  }

  // 登録に「もとから持つスキル」が増えたとき、もう捕まえた個体と、いまの段の覚え書きにも足す（足さないと、別の個体とみなして集め直しになる）
  //   before 増える前の登録（monsters）
  function fillOwn(before, db) {
    const none = new Set(before.filter((m) => !(m.skills || []).length).map((m) => m.id));
    const grown = new Map(db.monsters.filter((m) => none.has(m.id) && (m.skills || []).length).map((m) => [m.id, m.skills]));
    if (!grown.size) return db;
    const up = (id, unit) => [...new Set([...(grown.get(id) || []), ...(unit || [])])];
    const row = (x) => ({ ...x, unit: up(x.monster, x.unit) });
    const { batch, start } = db;
    const room = { ...DEFAULT_SETTINGS, ...db.settings };
    const steps = [...(batch ? batch.fuses.map((f) => f.step).filter(Boolean) : []), ...((start && start.log) || []).map((x) => x.step)];
    let { stock } = db;
    // この段で捕まえた分
    for (const x of batch ? [...batch.gather, ...(batch.ahead || [])] : []) {
      for (let i = 0; i < x.got; i++) {
        const rest = takeStock(stock, x);
        if (rest !== stock) stock = addStock(rest, x.monster, up(x.monster, x.unit));
      }
    }
    // 手順に出てこない手持ち。手順に出てくる種族は、配合で生まれた子と見分けられないので触らない
    const used = new Set(steps.flatMap((s) => [s.child, ...s.parents.map((p) => p.monster)]));
    const fill = (list) => {
      const out = [];
      for (const e of list || []) {
        const more = up(e.monster, e.skills);
        const fits = more.length <= room[(db.monsters.find((m) => m.id === e.monster) || {}).size === 'L' ? 'skillSlotsLarge' : 'skillSlots'];
        const next = grown.has(e.monster) && !used.has(e.monster) && fits ? { ...e, skills: more } : { ...e };
        const twin = out.find((x) => kindKey(x.monster, x.skills || []) === kindKey(next.monster, next.skills || []) && Boolean(x.reserved) === Boolean(next.reserved));
        if (twin) twin.count += next.count; else out.push(next);
      }
      return out;
    };
    const caught = (p) => (p.how === 'scout' || p.how === 'unregistered' ? row(p) : p);
    return {
      ...db, stock: fill(stock), start: start && { ...start, own: fill(start.own) },
      batch: batch && {
        ...batch, gather: batch.gather.map(row), ahead: (batch.ahead || []).map(row),
        fuses: batch.fuses.map((f) => {
          if (!f.step) return f;
          const step = { ...f.step, parents: f.step.parents.map(caught) };
          return { ...f, step, key: stepKey(step), ...(f.copies && { copies: f.copies.map((c) => c.map(caught)) }) };
        }),
      },
    };
  }

  // ---- スキルがどこから来たか --------------------------------------------------------

  // 済んだ配合・いまの段・残りの段を、順に並べる [{ no 何段目, step }]
  function timeline({ start, batch }, rounds) {
    const no = ((start && start.round) || 0) + 1;
    return [...((start && start.log) || []).filter((x) => x.no < no), ...(batch ? batch.fuses : []).filter((f) => f.step).map(({ step }) => ({ no, step })),
      ...rounds.slice(1).flatMap((list, i) => list.map(({ step }) => ({ no: no + 1 + i, step })))];
  }
  /**
   * いまの段と残りの段を、目標ごとの木に分ける。どの配合も、どの素材も、どれか1つの目標に1回だけ入る。
   *   state  { targets, batch, start, stock, monsters, picks }。picks は、押した札の id（古い順。同じ種類が何体も要るとき、どれに付けたか）
   *   rounds 残りの段（follow の結果。先頭がいまの段）
   *   trees  plan の trees（配合で作らない目標の、手に入れ方を見る）
   * 戻り値: 目標の数だけの [{ roots: [node], leaves: [素材の node] }]。node は
   *   配合でできるもの { id, monster, skills, no 何段目でできるか, at いまの段の何番目の行か（先の段なら -1）, done, step, parents: [node], root, spare 予備か }
   *   素材            { id, monster, into 何を作るためか, no 何段目で使うか, from その親の情報（配合の親と同じ形。source も付ける）, have もういるか, used もう配合に使ったか, own 始める前からの手持ちか }
   */
  function lanes({ targets, batch, start, stock, monsters, picks = [] }, rounds, trees) {
    const now = ((start && start.round) || 0) + 1;
    const rows = (batch ? batch.fuses : []).map((f) => ({ ...f, nodes: [] })); // nodes は、その行の配合の札
    const known = (p, step) => (p.how === 'stock' && step.parents.find((q) => q.how !== 'stock' && unitKey(q) === unitKey(p))) || p; // 捕まえたあとも、どこで手に入れたものかを残す
    const works = [
      ...rows.flatMap((f, at) => (f.step ? Array.from({ length: f.count }, (_, k) => ({
        no: now, at, step: f.step, done: k < f.done, parents: (k < f.done || !f.copies[k - f.done] ? f.step.parents : inOrder(f.copies[k - f.done], f.step.parents)).map((p) => known(p, f.step)),
      })) : [])),
      ...rounds.slice(1).flatMap((list, i) => list.flatMap(({ step, count, copies }) => Array.from({ length: count }, (_, k) => ({ no: now + 1 + i, at: -1, step, done: false, parents: (copies && copies[k]) || step.parents })))),
    ];
    const free = new Set(works);
    const last = (ok) => [...free].reverse().find(ok);
    const all = [];   // 素材
    const names = new Map();
    const nameOf = (path) => { const n = (names.get(path) || 0) + 1; names.set(path, n); return n > 1 ? `${path}#${n}` : path; };
    const leaf = (p, no, path, lane, into = null) => {
      const node = { id: nameOf(`${path}<${p.monster}`), monster: p.monster, into, skills: p.skills || [], no, from: { ...p, source: sourceOf(p) }, have: false, used: false, own: false, lane, parents: [] };
      all.push(node);
      return node;
    };
    const grow = (w, path, lane) => {
      free.delete(w);
      const node = { id: nameOf(`${path}<${w.step.child}`), monster: w.step.child, skills: w.step.skills, no: w.no, at: w.at, done: w.done, step: w.step, lane };
      if (w.at >= 0) rows[w.at].nodes.push(node);
      node.parents = [...w.parents].reverse().map((p) => {
        const fits = (x) => x.no < w.no && x.step.child === p.monster && sameSkills(x.step.skills, p.unit);
        const made = p.how === 'fuse' ? last((x) => fits(x) && !x.done) || last(fits) : p.how === 'stock' && last((x) => fits(x) && x.done);
        if (made) return grow(made, node.id, lane);
        const x = leaf(p, w.no, node.id, lane, w.step.child);
        x.used = w.done;
        return x;
      }).reverse();
      return node;
    };
    const caught = batch ? [...batch.gather, ...(batch.ahead || [])] : []; // この段で捕まえたもの
    const isNew = (e) => caught.some((x) => x.got && unitKey(x) === kindKey(e.monster, e.skills || []));
    const rest = trees.filter((t) => !t.spare);
    // 配合は、計算で決めた順に並んでいて、後ろから取る（last）。木も後ろから伸ばすと、どの目標が手持ちを使うかが、計算と合う
    const turn = (t) => trees.findIndex((x) => !x.spare && x.monster === t.monster && sameSkills(x.wanted, t.skills));
    const out = targets.map(() => ({ roots: [], leaves: [] }));
    targets.map((t, i) => [t, i]).sort(([a], [b]) => turn(b) - turn(a)).forEach(([t, i]) => {
      const lane = out[i];
      for (let k = 0; k < t.count; k++) {
        const holds = (x) => x.step.child === t.monster && t.skills.every((s) => x.step.skills.includes(s));
        const fits = rest.filter((x) => x.monster === t.monster && sameSkills(x.wanted, t.skills));
        const tree = fits.find((x) => x.source === 'fuse') || fits.find((x) => x.source === 'stock') || fits[0];
        const make = (ok) => last((x) => ok(x) && holds(x) && x.step.skills.length === t.skills.length) || last((x) => ok(x) && holds(x));
        const w = !tree || tree.source === 'fuse' ? make((x) => !x.done) || make(() => true) : tree.source === 'stock' && make((x) => x.done); // この段で作り終えた目標は、手持ちに変わっている
        if (tree) rest.splice(rest.indexOf(tree), 1);
        if (w) lane.roots.push(Object.assign(grow(w, `${i}`, i), { root: true }));
        else if (tree && tree.source !== 'fuse') {
          const mine = stock.filter((e) => e.monster === t.monster && !e.reserved && tree.skills.every((x) => (e.skills || []).includes(x)))
            .sort((a, b) => isNew(a) - isNew(b) || (a.skills || []).length - (b.skills || []).length)[0]; // 素材のために捕まえたものより、前からいるものを先に
          const natural = (monsters.find((m) => m.id === t.monster) || {}).skills || [];
          const from = { monster: t.monster, skills: tree.skills, unit: tree.source === 'stock' && mine ? mine.skills || [] : [...new Set([...natural, ...tree.skills])], how: tree.source, place: tree.place || null, mog: Boolean(tree.mog), lucky: tree.skills.filter((x) => !natural.includes(x)) };
          lane.roots.push(Object.assign(leaf(from, now, `${i}`, i), { root: true }));
        }
      }
    });
    // 予備（スキル持ちを捕まえ直すために、先に1体作っておくもの）は、それを捕まえる目標に入れる
    for (let w = last(() => true); w && out.length; w = last(() => true)) {
      const user = all.find((x) => x.monster === w.step.child && x.no > w.no);
      const lane = user ? user.lane : 0;
      out[lane].roots.push(Object.assign(grow(w, `${lane}+`, lane), { spare: true }));
    }
    out.forEach((lane, i) => { lane.leaves = all.filter((x) => x.lane === i && !x.root); });

    // いまの段に同じ配合が何回もあるときは、押した札を済みにする
    for (const { nodes, done } of rows) {
      const should = new Set([...nodes].sort((a, b) => (picks.includes(b.id) ? 2 : 0) + b.done - (picks.includes(a.id) ? 2 : 0) - a.done).slice(0, done));
      const [on, off] = [nodes.filter((x) => should.has(x) && !x.done), nodes.filter((x) => !should.has(x) && x.done)];
      on.forEach((x, i) => {
        [x.done, off[i].done] = [true, false];
        x.parents.forEach((p, n) => { const q = off[i].parents[n]; for (const k of ['from', 'skills', 'used']) [p[k], q[k]] = [q[k], p[k]]; });
      });
    }

    // 同じ個体が何体も要るときは、手持ちにいる数だけ印を付ける。使ったもの → 押したもの（新しいほうから） → 手持ちを使うはずのもの → 先に要るもの、の順
    const { free: here } = setAside(rows, stock);
    const groups = new Map();
    for (const x of all) { const k = unitKey(x.from); groups.set(k, [...(groups.get(k) || []), x]); }
    for (const [k, list] of groups) {
      const same = caught.filter((x) => unitKey(x) === k);
      let have = here.reduce((n, e) => n + (!e.reserved && kindKey(e.monster, e.skills || []) === k ? e.count : 0), 0);
      const own = Math.max(0, have + list.filter((x) => x.used).length - same.reduce((n, x) => n + x.got, 0)); // この段で捕まえた分を除いた手持ち
      const age = (x) => picks.indexOf(x.id);
      const score = (x) => (x.used ? 8 : 0) + (age(x) < 0 ? 0 : 4 + age(x) / picks.length) + (x.from.how === 'stock' && own ? 2 : 0) + (x.no === now && !x.root ? 1 : 0);
      const mine = [];
      for (const x of [...list].sort((a, b) => score(b) - score(a))) {
        x.have = x.used || have > 0;
        if (x.used || !have) continue;
        have--;
        mine.push(x);
      }
      // 取り消せない「手持ち」は、押していないものと、前に押したものから
      mine.sort((a, b) => age(a) - age(b) || (b.from.how === 'stock') - (a.from.how === 'stock')).slice(0, own).forEach((x) => { x.own = true; });
      // 手持ちに変わったものも、どこで捕まえるものだったかを、同じ種類のほかの1体から借りる
      const from = (list.find((x) => x.from.how !== 'stock') || {}).from || same[0] || { source: 'mog', place: null };
      for (const x of list) if (x.from.how === 'stock' && !x.own) Object.assign(x.from, { source: from.source, place: from.place || null });
    }
    return out;
  }

  /**
   * その個体の skill が、誰から来て、どこを通ったかをたどる。
   *   list   timeline の並び。before は、その何番目より前を見るか
   *   unit   親か子 { monster, unit 持っているスキル, how, … }（配合の親と同じ形）
   * 戻り値: [[{ monster, skill, how, … }]]。how は skillLines と同じ。2本目からは、もう1つの材料の線
   *   始まり fixed もとから持つスキルか・source と place どこで捕まえるか・by それを使う配合の番号。配合で生まれたときから持つなら no。
   *          how が added なら、手順にないのに配合で付いたもの（changeSkills で足した）
   *   途中   no 何段目か・other もう片方の親・from 上位スキルの材料（進化しなければ空）
   */
  function trace(list, { monsters, skills }, unit, skill, before = list.length) {
    const at = { monster: unit.monster, skill };
    const fixed = ((monsters.find((m) => m.id === unit.monster) || {}).skills || []).includes(skill);
    let i = unit.how === 'fuse' || unit.how === 'stock' ? before - 1 : -1;
    while (i >= 0 && !(list[i].step.child === unit.monster && sameSkills(list[i].step.skills, unit.unit))) i--;
    if (i < 0) {
      const how = unit.how === 'fuse' || unit.how === 'stock' ? 'stock' : fixed ? 'own' : 'lucky';
      return [[{ ...at, how, fixed, source: how === 'stock' ? 'stock' : sourceOf(unit), place: unit.place || null, by: before }]];
    }
    const { no, step } = list[i];
    if (fixed) return [[{ ...at, how: 'own', fixed, no }]];
    const from = step.made.includes(skill) ? (skills.find((s) => s.id === skill) || {}).from || [] : [];
    const holder = (id) => step.parents.findIndex((p) => p.skills.includes(id));
    const need = from.length ? from : [skill];
    if (need.some((id) => holder(id) < 0)) return [[{ ...at, how: 'added', fixed, no }]];
    const lines = need.flatMap((id) => trace(list, { monsters, skills }, step.parents[holder(id)], id, i));
    lines[0].push({ ...at, how: from.length ? 'made' : 'pass', no, other: step.parents[1 - holder(need[0])].monster, from });
    return lines;
  }
  const canRestart = ({ start, stock, batch }) => Boolean(start) && (start.round > 0 || Boolean(batch && (batch.old || batch.gather.some((x) => x.got) || batch.fuses.some((f) => f.done)))
    || stock.reduce((n, e) => n + e.count, 0) !== (start.own || []).reduce((n, e) => n + e.count, 0));
  // 1段目に戻す。forget なら、途中で付いた「仲間にした」も外す（自分で入れた手持ちにいるものは残す）
  function restart({ start, met }, forget) {
    const { own = [], got = [] } = start || {};
    const gone = forget ? got.filter((x) => !own.some((e) => e.monster === x)) : [];
    return { stock: own, met: met.filter((x) => !gone.includes(x)), batch: null, trees: [], start: null, picks: [] };
  }

  // 配合の前に振るポイント。親ごとに [{ skill, max, makes }]（max が null なら、最大の値が未登録）。
  // ポイントは両親の合計でよいので、そのスキルを引き継ぐ親のほうにだけ出す
  function pointsOf(step, skills) {
    const find = (id) => skills.find((s) => s.id === id) || {};
    const out = step.parents.map(() => []);
    for (const makes of step.made) {
      for (const skill of find(makes).from || []) {
        const n = Math.max(0, step.parents.findIndex((p) => p.skills.includes(skill)));
        if (!out[n].some((x) => x.skill === skill)) out[n].push({ skill, max: find(skill).max || null, makes });
      }
    }
    return out;
  }

  // レベルを上げると、この段階ごとに、スキル1つにつき3ポイント（Lv63からは4ポイント）もらえる
  const POINT_LEVELS = [3, 6, 9, 11, 14, 18, 20, 24, 29, 30, 35, 36, 39, 41, 44, 48, 50, 53, 56, 59, 63, 69, 71, 74, 80, 85, 90, 93, 96, 100];
  // 配合の前に振るポイント（pointsOf）が、両親を合わせてたまるレベルの目安。振るものがないか、最大の値が未登録なら null。
  // スキルは、捕まえた個体が2つ、配合で生まれた個体が3つ持つとみなす。子は両親のポイントの半分を引き継ぐので、上位スキルを持つ親は、その材料に振った分の半分を持っている
  function levelFor(step, points, skills) {
    const all = points.flat();
    if (!all.length || !all.every((x) => x.max)) return null;
    const find = (id) => skills.find((s) => s.id === id) || {};
    const handed = step.parents.flatMap((p) => p.skills).flatMap((id) => find(id).from || []).reduce((n, id) => n + (find(id).max || 0) / 2, 0);
    const total = all.reduce((n, x) => n + x.max, 0) - handed;
    const gain = step.parents.reduce((n, p) => n + (p.how === 'fuse' || p.how === 'stock' ? 3 : 2), 0);
    let sum = 0;
    const level = POINT_LEVELS.find((lv) => { sum += (lv < 63 ? 3 : 4) * gain; return sum >= total; });
    return level ? Math.max(10, level) : null; // 配合は Lv10 から
  }

  return {
    plan, serve, schedule, stepKey, addStock, takeStock, applyStep, hasParents, isPair, pairParents, pairId,
    sourceOf, haveParents, follow, catchOne, uncatch, canUncatch, catchList, catchAny, uncatchAny, canUncatchAny, catchLeaf, uncatchLeaf, fuseNodes, changeSkills, fuse, pointsOf, levelFor, markMet, fillOwn, tally, canRestart, restart, timeline, lanes, trace,
    isAny, parseAny, anyId, anyRank, fits, placeName, regionOf, isClosed, RANKS, ANY_EFFORT, MAYBE_EFFORT, MOG_EFFORT, DEFAULT_SETTINGS,
  };
});
