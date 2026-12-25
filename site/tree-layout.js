/* Generation layout for the Day / StJohn tree.
   Classic browser script. Also require()-able from Node.

   First open is the "home" household, not the whole 90-person graph:
   Steven, Bel, Emmaline, Steven's parents Larry + Nancy, Steven's siblings
   Christopher (and Amy) and Nathan, and Bel's parents Leonard + Elizabeth
   Freebairn. Jenny Day is not in the data (removed on purpose earlier), so
   she is not drawn. Other lines are dashed blocks you can open; nothing is
   deleted.

   Ranks are solved from spouse-equality and parent-child = exactly one
   generation. Dagre cannot express "same rank" without minLen 0, and minLen 0
   crashes dagre, so coordinates are assigned here. Spouse/sibling edges are
   not rank constraints. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined") root.TreeLayout = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const CHAR_PX = 7.2;
  const TEXT_MAX = 168;
  const PAD_X = 24;
  const PAD_Y = 18;
  const LINE_H = 15;
  const NODE_GAP = 18;
  const HOUSE_SEP = 28;
  const EDGE_GAP = 52;
  const COMP_GAP = 36;
  const JUNC = 10;

  const HOME_ANCHORS = [
    "steven-patrick-day",
    "bel-marie-day",
    "emmaline-grace-day",
    "larry-alan-day",
    "nancy-joyce-martin",
    "christopher-alan-day",
    "nathan-john-day",
    "amy-christopher-day",
    "leonard-kent-stjohn",
    "elizabeth-freebairn",
  ];

  const BRANCH_META = [
    { id: "larry", anchor: "larry-alan-day", label: "Day & Scott line", connected: true },
    { id: "nancy", anchor: "nancy-joyce-martin", label: "Martin & Zink line", connected: true },
    { id: "leonard", anchor: "leonard-kent-stjohn", label: "St. John line", connected: true },
    { id: "elizabeth", anchor: "elizabeth-freebairn", label: "Freebairn line", connected: true },
    { id: "wesley", anchor: "wesley-n-day", label: "Wesley line (unproven)", connected: false },
    { id: "unlinked", anchor: null, label: "Not yet linked", connected: false },
  ];

  function measureLabel(label, metrics) {
    const charPx = metrics && metrics.charPx ? metrics.charPx : CHAR_PX;
    const textMax = metrics && metrics.textMax ? metrics.textMax : TEXT_MAX;
    const padX = metrics && metrics.padX != null ? metrics.padX : PAD_X;
    const padY = metrics && metrics.padY != null ? metrics.padY : PAD_Y;
    const lineH = metrics && metrics.lineH ? metrics.lineH : LINE_H;
    const maxChars = Math.max(10, Math.floor(textMax / charPx));
    const lines = [];
    for (const paragraph of String(label || "").split("\n")) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        continue;
      }
      let cur = "";
      const push = (s) => { if (s) lines.push(s); };
      for (const word of words) {
        if (word.length > maxChars) {
          push(cur);
          cur = "";
          for (let i = 0; i < word.length; i += maxChars) lines.push(word.slice(i, i + maxChars));
          continue;
        }
        const next = cur ? cur + " " + word : word;
        if (next.length > maxChars) { push(cur); cur = word; }
        else cur = next;
      }
      push(cur);
    }
    if (!lines.length) lines.push("");
    const textW = Math.max(48, ...lines.map((line) => Math.ceil(line.length * charPx)));
    return {
      w: textW + padX,
      h: lines.length * lineH + padY,
      textMax: textW,
    };
  }

  function birthKey(person) {
    const raw = person && (person.birth && (person.birth.date || person.birth.range) || person.lifeSpan) || "";
    const m = String(raw).match(/\d{4}/);
    return m ? Number(m[0]) : 9999;
  }

  function buildIndexes(persons, relationships, showRuledOut) {
    const people = persons.filter((p) => showRuledOut || p.status !== "ruled-out");
    const ids = new Set(people.map((p) => p.id));
    const byId = Object.fromEntries(people.map((p) => [p.id, p]));
    const parents = new Map();
    const children = new Map();
    const spouses = new Map();
    const parentRels = [];
    const spouseRels = [];
    for (const id of ids) {
      parents.set(id, []);
      children.set(id, []);
      spouses.set(id, []);
    }
    for (const rel of relationships) {
      if (!ids.has(rel.from) || !ids.has(rel.to)) continue;
      if (rel.type === "parent-child" || rel.type === "step-parent-child") {
        parents.get(rel.to).push(rel.from);
        children.get(rel.from).push(rel.to);
        parentRels.push(rel);
      } else if (rel.type === "spouse") {
        spouses.get(rel.from).push(rel.to);
        spouses.get(rel.to).push(rel.from);
        spouseRels.push(rel);
      }
    }
    return { people, ids, byId, parents, children, spouses, parentRels, spouseRels };
  }

  function assignGenerations(index) {
    const { ids, spouses, parentRels } = index;
    const uf = new Map([...ids].map((id) => [id, id]));
    function find(a) {
      let p = a;
      while (uf.get(p) !== p) p = uf.get(p);
      let x = a;
      while (x !== p) {
        const n = uf.get(x);
        uf.set(x, p);
        x = n;
      }
      return p;
    }
    function uni(a, b) {
      a = find(a);
      b = find(b);
      if (a !== b) uf.set(b, a);
    }
    for (const [id, list] of spouses) for (const other of list) uni(id, other);

    const adj = new Map();
    function link(a, b, w) {
      if (!adj.has(a)) adj.set(a, []);
      const list = adj.get(a);
      if (!list.some((e) => e.v === b && e.w === w)) list.push({ v: b, w });
    }
    const seen = new Set();
    for (const rel of parentRels) {
      const pu = find(rel.from);
      const cu = find(rel.to);
      if (pu === cu) continue;
      const key = pu + ">" + cu;
      if (seen.has(key)) continue;
      seen.add(key);
      link(pu, cu, 1);
      link(cu, pu, -1);
    }
    const genU = new Map();
    for (const start of ids) {
      const u = find(start);
      if (genU.has(u)) continue;
      genU.set(u, 0);
      const q = [u];
      while (q.length) {
        const cur = q.pop();
        for (const edge of adj.get(cur) || []) {
          const ng = genU.get(cur) + edge.w;
          if (!genU.has(edge.v)) {
            genU.set(edge.v, ng);
            q.push(edge.v);
          }
        }
      }
    }
    const compOf = new Map();
    let ci = 0;
    for (const start of ids) {
      const u = find(start);
      if (compOf.has(u)) continue;
      const idc = ci++;
      const q = [u];
      compOf.set(u, idc);
      while (q.length) {
        const cur = q.pop();
        for (const edge of adj.get(cur) || []) {
          if (!compOf.has(edge.v)) {
            compOf.set(edge.v, idc);
            q.push(edge.v);
          }
        }
      }
    }
    const gen = new Map();
    for (const id of ids) {
      const u = find(id);
      gen.set(id, genU.get(u) || 0);
    }
    const byComp = new Map();
    for (const id of ids) {
      const c = compOf.get(find(id));
      if (!byComp.has(c)) byComp.set(c, []);
      byComp.get(c).push(id);
    }
    for (const members of byComp.values()) {
      let min = Infinity;
      for (const id of members) min = Math.min(min, gen.get(id));
      for (const id of members) gen.set(id, gen.get(id) - min);
    }
    return { gen, findSpouse: find };
  }

  function floodBranch(anchorId, home, index) {
    const { parents, children, spouses } = index;
    const seen = new Set();
    const q = (parents.get(anchorId) || []).filter((id) => !home.has(id));
    while (q.length) {
      const id = q.pop();
      if (!id || seen.has(id) || home.has(id)) continue;
      seen.add(id);
      for (const n of spouses.get(id) || []) q.push(n);
      for (const n of parents.get(id) || []) q.push(n);
      for (const n of children.get(id) || []) q.push(n);
    }
    return seen;
  }

  function classify(index, generated) {
    const home = new Set(HOME_ANCHORS.filter((id) => index.ids.has(id)));
    let grew = true;
    while (grew) {
      grew = false;
      for (const id of [...home]) {
        for (const sp of index.spouses.get(id) || []) {
          if (index.ids.has(sp) && !home.has(sp)) {
            home.add(sp);
            grew = true;
          }
        }
      }
    }
    const branchOf = new Map();
    for (const id of home) branchOf.set(id, "home");
    const buckets = {};
    for (const meta of BRANCH_META) {
      if (meta.id === "unlinked" || meta.id === "wesley") continue;
      const set = floodBranch(meta.anchor, home, index);
      buckets[meta.id] = set;
      for (const id of set) if (!branchOf.has(id)) branchOf.set(id, meta.id);
    }
    const wesleySeed = index.ids.has("wesley-n-day") ? "wesley-n-day" : null;
    const wesley = new Set();
    if (wesleySeed) {
      const q = [wesleySeed];
      while (q.length) {
        const id = q.pop();
        if (wesley.has(id) || home.has(id) || !index.ids.has(id)) continue;
        wesley.add(id);
        for (const n of index.spouses.get(id) || []) q.push(n);
        for (const n of index.parents.get(id) || []) q.push(n);
        for (const n of index.children.get(id) || []) q.push(n);
      }
    }
    buckets.wesley = wesley;
    for (const id of wesley) if (!branchOf.has(id)) branchOf.set(id, "wesley");
    const unlinked = new Set();
    for (const id of index.ids) {
      if (!branchOf.has(id)) {
        unlinked.add(id);
        branchOf.set(id, "unlinked");
      }
    }
    buckets.unlinked = unlinked;
    return { home, buckets, branchOf, gen: generated.gen };
  }

  function householdsFor(visibleIds, index, gen) {
    const uf = new Map([...visibleIds].map((id) => [id, id]));
    function find(a) {
      let p = a;
      while (uf.get(p) !== p) p = uf.get(p);
      let x = a;
      while (x !== p) {
        const n = uf.get(x);
        uf.set(x, p);
        x = n;
      }
      return p;
    }
    function uni(a, b) {
      if (!uf.has(a) || !uf.has(b)) return;
      a = find(a);
      b = find(b);
      if (a !== b) uf.set(b, a);
    }
    for (const id of visibleIds) for (const sp of index.spouses.get(id) || []) uni(id, sp);
    for (const id of visibleIds) {
      const pars = (index.parents.get(id) || []).filter((p) => visibleIds.has(p));
      if (pars.length < 2) continue;
      const g0 = gen.get(pars[0]);
      if (pars.every((p) => gen.get(p) === g0)) {
        for (const p of pars) uni(pars[0], p);
      }
    }
    const groups = new Map();
    for (const id of visibleIds) {
      const h = find(id);
      if (!groups.has(h)) groups.set(h, []);
      groups.get(h).push(id);
    }
    return { find, groups };
  }

  function bloodline(index, seed) {
    const set = new Set();
    if (!index.ids.has(seed)) return set;
    const up = [seed];
    while (up.length) {
      const id = up.pop();
      if (set.has(id)) continue;
      set.add(id);
      for (const p of index.parents.get(id) || []) up.push(p);
    }
    const down = [seed];
    const seenDown = new Set();
    while (down.length) {
      const id = down.pop();
      if (seenDown.has(id)) continue;
      seenDown.add(id);
      set.add(id);
      for (const c of index.children.get(id) || []) down.push(c);
    }
    return set;
  }

  function orderMembers(ids, index, byId, trunk) {
    const set = new Set(ids);
    const degree = new Map(ids.map((id) => [id, 0]));
    const nbrs = new Map(ids.map((id) => [id, []]));
    for (const id of ids) {
      for (const sp of index.spouses.get(id) || []) {
        if (!set.has(sp) || sp === id) continue;
        if (!nbrs.get(id).includes(sp)) {
          nbrs.get(id).push(sp);
          nbrs.get(sp).push(id);
          degree.set(id, degree.get(id) + 1);
          degree.set(sp, degree.get(sp) + 1);
        }
      }
    }
    const byBirth = (a, b) => birthKey(byId[a]) - birthKey(byId[b]) || (a < b ? -1 : 1);
    const rankHub = (id) => {
      const onTrunk = trunk && trunk.has(id) ? 0 : 1;
      const hasParents = (index.parents.get(id) || []).length ? 0 : 1;
      return [onTrunk, hasParents];
    };
    if (ids.length <= 2) {
      return [...ids].sort((a, b) => {
        const ra = rankHub(a);
        const rb = rankHub(b);
        if (ra[0] !== rb[0]) return ra[0] - rb[0];
        if (ra[1] !== rb[1]) return ra[1] - rb[1];
        return byBirth(a, b);
      });
    }
    let hub = ids[0];
    for (const id of ids) {
      const betterDegree = degree.get(id) > degree.get(hub);
      const ra = rankHub(id);
      const rb = rankHub(hub);
      const betterHub = ra[0] < rb[0] || (ra[0] === rb[0] && (ra[1] < rb[1] || (ra[1] === rb[1] && (betterDegree || (!betterDegree && degree.get(id) === degree.get(hub) && byBirth(id, hub) < 0)))));
      if (betterHub) hub = id;
    }
    const remaining = new Set(ids);
    const order = [hub];
    remaining.delete(hub);
    while (remaining.size) {
      let placed = false;
      const ends = [order[0], order[order.length - 1]];
      for (const end of ends) {
        const next = (nbrs.get(end) || []).filter((id) => remaining.has(id)).sort(byBirth)[0];
        if (!next) continue;
        if (end === order[0]) order.unshift(next);
        else order.push(next);
        remaining.delete(next);
        placed = true;
        break;
      }
      if (!placed) {
        const next = [...remaining].sort(byBirth)[0];
        order.push(next);
        remaining.delete(next);
      }
    }
    return order;
  }

  function layoutForest(households, rankOf) {
    const parentLinks = new Map(households.map((h) => [h.id, []]));
    const childLinks = new Map(households.map((h) => [h.id, []]));
    const byId = Object.fromEntries(households.map((h) => [h.id, h]));
    for (const h of households) {
      for (const pid of h.parentIds || []) {
        if (!byId[pid]) continue;
        parentLinks.get(h.id).push(pid);
        childLinks.get(pid).push(h.id);
      }
    }
    const gens = [...new Set(households.map((h) => rankOf(h)))].sort((a, b) => a - b);
    const layers = gens.map((g) => households.filter((h) => rankOf(h) === g));
    const birthOf = (h) => h.sortKey;

    for (const layer of layers) {
      layer.sort((a, b) => birthOf(a) - birthOf(b) || (a.id < b.id ? -1 : 1));
    }
    function median(h, rel) {
      const idxs = [];
      for (const id of rel.get(h.id) || []) {
        const other = byId[id];
        const layer = layers.find((L) => rankOf(other) === rankOf(L[0]) && L.includes(other));
        if (!layer) continue;
        idxs.push(layer.indexOf(other));
      }
      if (!idxs.length) return null;
      idxs.sort((a, b) => a - b);
      return idxs[Math.floor((idxs.length - 1) / 2)];
    }
    function sortLayer(layer, rel) {
      layer.sort((a, b) => {
        const ma = median(a, rel);
        const mb = median(b, rel);
        if (ma == null && mb == null) return birthOf(a) - birthOf(b) || (a.id < b.id ? -1 : 1);
        if (ma == null) return 1;
        if (mb == null) return -1;
        if (ma !== mb) return ma - mb;
        return birthOf(a) - birthOf(b) || (a.id < b.id ? -1 : 1);
      });
    }
    for (let sweep = 0; sweep < 4; sweep++) {
      for (let i = 1; i < layers.length; i++) sortLayer(layers[i], parentLinks);
      for (let i = layers.length - 2; i >= 0; i--) sortLayer(layers[i], childLinks);
    }

    const x = new Map();
    for (const layer of layers) {
      let cursor = 0;
      for (const h of layer) {
        x.set(h.id, cursor + h.w / 2);
        cursor += h.w + HOUSE_SEP;
      }
    }
    function applyPreferred(layer, pref) {
      const pos = layer.map((h) => pref.get(h.id));
      for (let i = 1; i < layer.length; i++) {
        const min = pos[i - 1] + layer[i - 1].w / 2 + HOUSE_SEP + layer[i].w / 2;
        if (pos[i] < min) pos[i] = min;
      }
      for (let i = layer.length - 2; i >= 0; i--) {
        const max = pos[i + 1] - layer[i + 1].w / 2 - HOUSE_SEP - layer[i].w / 2;
        if (pos[i] > max) pos[i] = max;
      }
      for (let i = 1; i < layer.length; i++) {
        const min = pos[i - 1] + layer[i - 1].w / 2 + HOUSE_SEP + layer[i].w / 2;
        if (pos[i] < min) pos[i] = min;
      }
      layer.forEach((h, i) => x.set(h.id, pos[i]));
    }
    function target(h, rel) {
      const ids = rel.get(h.id) || [];
      if (!ids.length) return null;
      let s = 0;
      for (const id of ids) s += x.get(id);
      return s / ids.length;
    }
    for (let iter = 0; iter < 8; iter++) {
      for (let i = layers.length - 2; i >= 0; i--) {
        const pref = new Map();
        for (const h of layers[i]) pref.set(h.id, target(h, childLinks) ?? x.get(h.id));
        applyPreferred(layers[i], pref);
      }
      for (let i = 1; i < layers.length; i++) {
        const pref = new Map();
        for (const h of layers[i]) pref.set(h.id, target(h, parentLinks) ?? x.get(h.id));
        applyPreferred(layers[i], pref);
      }
    }
    return { x, layers, childLinks, parentLinks };
  }

  function memberCenter(house, personId) {
    let left = house.x - house.w / 2;
    for (const m of house.members) {
      const cx = left + m.w / 2;
      if (m.id === personId) return cx;
      left += m.w + NODE_GAP;
    }
    return house.x;
  }

  function separateRow(group) {
    const row = group.filter(Boolean);
    if (row.length < 2) return;
    row.sort((a, b) => a.x - b.x);
    const pos = row.map((h) => h.x);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < row.length; i++) {
        const min = pos[i - 1] + row[i - 1].w / 2 + HOUSE_SEP + row[i].w / 2;
        if (pos[i] < min) pos[i] = min;
      }
      for (let i = row.length - 2; i >= 0; i--) {
        const max = pos[i + 1] - row[i + 1].w / 2 - HOUSE_SEP - row[i].w / 2;
        if (pos[i] > max) pos[i] = max;
      }
    }
    row.forEach((h, i) => { h.x = pos[i]; });
  }

  // Home view is small enough to place by hand: Day children under Larry and
  // Nancy, Bel beside Steven, Bel's parents beside that couple, ancestor
  // blocks centered on the person they expand.
  function placeHome(households) {
    const people = households.filter((h) => h.kind === "people");
    const byMember = new Map();
    for (const h of people) for (const m of h.members) byMember.set(m.id, h);
    const LN = byMember.get("larry-alan-day");
    const LE = byMember.get("leonard-kent-stjohn");
    const CA = byMember.get("christopher-alan-day");
    const SB = byMember.get("steven-patrick-day");
    const NT = byMember.get("nathan-john-day");
    const EM = byMember.get("emmaline-grace-day");
    const row = [CA, NT, SB].filter(Boolean);
    let cursor = 0;
    for (const h of row) {
      h.x = cursor + h.w / 2;
      cursor += h.w + HOUSE_SEP;
    }
    if (LN && row.length) {
      const left = row[0].x - row[0].w / 2;
      const right = row[row.length - 1].x + row[row.length - 1].w / 2;
      LN.x = (left + right) / 2;
    }
    if (EM && SB) EM.x = SB.x;
    if (LE && SB) {
      LE.x = memberCenter(SB, "bel-marie-day");
      if (LN) {
        const min = LN.x + LN.w / 2 + HOUSE_SEP + LE.w / 2;
        if (LE.x < min) LE.x = min;
      }
    }
    if (LN && SB && CA) {
      const stevenX = memberCenter(SB, "steven-patrick-day");
      const mid = ((CA.x - CA.w / 2) + stevenX) / 2;
      let x = mid;
      if (LE) {
        const max = LE.x - LE.w / 2 - HOUSE_SEP - LN.w / 2;
        if (x > max) x = max;
      }
      LN.x = x;
    }
    separateRow([LN, LE]);
    for (const chip of households.filter((h) => h.kind === "chip" && h.anchorId)) {
      const anchorHouse = byMember.get(chip.anchorId);
      if (!anchorHouse || anchorHouse.x == null) continue;
      chip.x = memberCenter(anchorHouse, chip.anchorId);
    }
    separateRow(households.filter((h) => h.kind === "chip" && h.anchorId && h.x != null));
  }

  // A line's members are the people behind that chip, plus the anchor the chip
  // hangs from (the anchor stays in the home household, so the bucket alone would
  // omit them). The closed Wesley chip is the unproven stub (George Day unknown);
  // it is this same line, not a second family. "home" is Steven's household.
  function memberIdsFor(classes, index, familyId) {
    if (familyId === "home") return new Set(classes.home);
    const ids = new Set();
    for (const id of classes.buckets[familyId] || []) if (index.ids.has(id)) ids.add(id);
    const meta = BRANCH_META.find((m) => m.id === familyId);
    if (meta && meta.anchor && index.ids.has(meta.anchor)) ids.add(meta.anchor);
    return ids;
  }

  function describeFamilies(persons, relationships, showRuledOut) {
    const index = buildIndexes(persons, relationships, !!showRuledOut);
    const classes = classify(index, assignGenerations(index));
    const lines = [{
      id: "all",
      label: "All family",
      members: [...index.ids].sort(),
    }, {
      id: "home",
      label: "Home household",
      members: [...classes.home].sort(),
    }];
    for (const meta of BRANCH_META) {
      const members = [...memberIdsFor(classes, index, meta.id)].sort();
      if (!members.length) continue;
      lines.push({ id: meta.id, label: meta.label, members });
    }
    return { lines, branchOf: Object.fromEntries(classes.branchOf) };
  }

  function prepare(persons, relationships, options) {
    const opts = options || {};
    const open = Object.assign({
      larry: false, nancy: false, leonard: false, elizabeth: false, wesley: false, unlinked: false,
    }, opts.open || {});
    const labelFor = opts.labelFor || ((person) => person.id);
    const metrics = opts.metrics || null;
    const index = buildIndexes(persons, relationships, !!opts.showRuledOut);
    const generated = assignGenerations(index);
    const classes = classify(index, generated);
    const family = opts.family && opts.family !== "all" ? opts.family : null;
    const visible = new Set();
    if (family) {
      for (const id of memberIdsFor(classes, index, family)) visible.add(id);
    } else {
      for (const id of classes.home) visible.add(id);
      for (const meta of BRANCH_META) {
        if (open[meta.id]) for (const id of classes.buckets[meta.id] || []) visible.add(id);
      }
    }
    const trunk = bloodline(index, "steven-patrick-day");

    const { find, groups } = householdsFor(visible, index, classes.gen);
    const households = [];
    const houseOfPerson = new Map();
    for (const members of groups.values()) {
      const ordered = orderMembers(members, index, index.byId, trunk);
      let w = 0;
      const sized = ordered.map((id) => {
        const box = measureLabel(labelFor(index.byId[id], index), metrics);
        w += box.w;
        return { id, ...box };
      });
      w += NODE_GAP * Math.max(0, ordered.length - 1);
      const hId = "h:" + ordered.slice().sort().join("+");
      const rank = classes.gen.get(ordered[0]);
      let sortKey = 9999;
      for (const id of ordered) sortKey = Math.min(sortKey, birthKey(index.byId[id]));
      const house = {
        id: hId,
        kind: "people",
        members: sized,
        w,
        rank,
        sortKey,
        parentIds: [],
      };
      households.push(house);
      for (const id of ordered) houseOfPerson.set(id, house);
    }
    const houseById = Object.fromEntries(households.map((h) => [h.id, h]));
    for (const rel of index.parentRels) {
      const ph = houseOfPerson.get(rel.from);
      const ch = houseOfPerson.get(rel.to);
      if (!ph || !ch || ph === ch) continue;
      if (!ch.parentIds.includes(ph.id)) ch.parentIds.push(ph.id);
    }

    const branches = [];
    for (const meta of BRANCH_META) {
      const people = [...(classes.buckets[meta.id] || [])].filter((id) => index.ids.has(id)).sort();
      if (!people.length) continue;
      const isOpen = !!open[meta.id];
      const entry = { id: meta.id, label: meta.label, count: people.length, open: isOpen, connected: meta.connected, anchor: meta.anchor };
      branches.push(entry);
      // A chosen family is drawn as its people. Chips belong to All family.
      if (family) continue;
      if (isOpen || !meta.connected) {
        if (!isOpen) {
          // Closed Wesley chip states the missing bridge. It is not a parent edge.
          const chipLabel = meta.id === "wesley"
            ? "Unproven connection\nGeorge Day unknown\n" + people.length + " people · click"
            : meta.label + "\n" + people.length + " people · click";
          const box = measureLabel(chipLabel, metrics);
          const chip = {
            id: "chip:" + meta.id,
            kind: "chip",
            members: [{ id: "chip:" + meta.id, ...box, chip: true, branch: meta.id }],
            w: box.w,
            rank: 0,
            sortKey: meta.id === "wesley" ? 1 : 2,
            parentIds: [],
            branch: meta.id,
          };
          households.push(chip);
        }
        continue;
      }
      const anchor = meta.anchor;
      const anchorHouse = houseOfPerson.get(anchor);
      if (!anchorHouse) continue;
      const box = measureLabel(meta.label + "\n" + people.length + " people · click", metrics);
      const chip = {
        id: "chip:" + meta.id,
        kind: "chip",
        members: [{ id: "chip:" + meta.id, ...box, chip: true, branch: meta.id }],
        w: box.w,
        rank: anchorHouse.rank - 1,
        sortKey: anchorHouse.members.findIndex((m) => m.id === anchor),
        parentIds: [],
        anchorId: anchor,
        branch: meta.id,
      };
      households.push(chip);
      if (!anchorHouse.parentIds.includes(chip.id)) anchorHouse.parentIds.push(chip.id);
    }

    const adjH = new Map(households.map((h) => [h.id, new Set()]));
    for (const h of households) for (const pid of h.parentIds) {
      if (!adjH.has(pid)) continue;
      adjH.get(h.id).add(pid);
      adjH.get(pid).add(h.id);
    }
    const compOf = new Map();
    let compN = 0;
    for (const h of households) {
      if (compOf.has(h.id)) continue;
      const idc = compN++;
      const q = [h.id];
      compOf.set(h.id, idc);
      while (q.length) {
        const cur = q.pop();
        for (const n of adjH.get(cur) || []) if (!compOf.has(n)) { compOf.set(n, idc); q.push(n); }
      }
    }
    const compBuckets = new Map();
    for (const h of households) {
      const c = compOf.get(h.id);
      if (!compBuckets.has(c)) compBuckets.set(c, []);
      compBuckets.get(c).push(h);
    }
    const parentOf = new Set();
    for (const h of households) for (const pid of h.parentIds) parentOf.add(pid);
    function isLone(h) {
      return h.kind === "people" && h.parentIds.length === 0 && !parentOf.has(h.id);
    }
    const components = [];
    const footer = [];
    const wesleyAside = [];
    const loners = [];
    for (const comp of compBuckets.values()) {
      if (comp.every((h) => h.kind === "chip" && !h.anchorId)) {
        for (const h of comp) {
          if (h.branch === "wesley") wesleyAside.push(h);
          else footer.push(h);
        }
      } else if (comp.every(isLone)) loners.push(...comp);
      else components.push(comp);
    }
    if (wesleyAside.length) components.push(wesleyAside);
    components.sort((a, b) => {
      const score = (list) => list.some((h) => h.members.some((m) => m.id === "steven-patrick-day")) ? 0 : 1;
      return score(a) - score(b) || b.length - a.length;
    });
    if (footer.length) components.push(footer);
    if (loners.length) components.push(loners);

    const nodes = [];
    const edges = [];
    const genealogical = { spouses: [], parents: [] };
    let rankBase = 0;
    // Wesley is not joined. Closed: sit the chip one rank above the Day-line chip.
    // Open: same generation rows as Leo's line, to the right, with no parent edge.
    let mainRight = null;
    let dayChipX = null;
    function componentIsWesley(comp) {
      return comp.some((h) => h.branch === "wesley" || h.members.some((m) => m.id === "wesley-n-day" || m.id === "george-day-wesley-father"));
    }

    for (const comp of components) {
      const unlinkedGrid = comp.length > 0 && comp.every(isLone);
      const homeOnly = comp.some((h) => h.members.some((m) => m.id === "steven-patrick-day")) &&
        comp.filter((h) => h.kind === "people").every((h) => h.members.every((m) => classes.home.has(m.id)));
      const localRank = new Map();
      if (homeOnly) {
        placeHome(comp);
        let minRank = Infinity;
        for (const h of comp) minRank = Math.min(minRank, h.rank);
        for (const h of comp) localRank.set(h.id, h.rank - minRank);
      } else if (unlinkedGrid) {
        const cols = Math.max(2, Math.ceil(Math.sqrt(comp.length)));
        comp.sort((a, b) => a.sortKey - b.sortKey || (a.id < b.id ? -1 : 1));
        comp.forEach((h, i) => localRank.set(h.id, Math.floor(i / cols)));
        const colW = [];
        comp.forEach((h, i) => {
          const c = i % cols;
          colW[c] = Math.max(colW[c] || 0, h.w);
        });
        const colX = [];
        let cursor = 0;
        for (let c = 0; c < cols; c++) {
          colX[c] = cursor + colW[c] / 2;
          cursor += colW[c] + HOUSE_SEP;
        }
        comp.forEach((h, i) => { h.x = colX[i % cols]; });
      } else {
        const placed = layoutForest(comp, (h) => h.rank);
        let minRank = Infinity;
        for (const h of comp) minRank = Math.min(minRank, h.rank);
        for (const h of comp) {
          localRank.set(h.id, h.rank - minRank);
          h.x = placed.x.get(h.id);
        }
        const onlyChips = new Map();
        for (const h of comp) {
          const r = localRank.get(h.id);
          if (!onlyChips.has(r)) onlyChips.set(r, []);
          onlyChips.get(r).push(h);
        }
        for (const group of onlyChips.values()) {
          if (!group.every((h) => h.kind === "chip" && h.anchorId)) continue;
          const anchorX = new Map();
          for (const h of group) {
            const anchorHouse = houseOfPerson.get(h.anchorId);
            const member = anchorHouse && anchorHouse.members.find((m) => m.id === h.anchorId);
            if (!anchorHouse || !member) continue;
            let left = anchorHouse.x - anchorHouse.w / 2;
            let cx = anchorHouse.x;
            for (const m of anchorHouse.members) {
              cx = left + m.w / 2;
              if (m.id === h.anchorId) break;
              left += m.w + NODE_GAP;
            }
            anchorX.set(h.id, cx);
          }
          group.sort((a, b) => (anchorX.get(a.id) || 0) - (anchorX.get(b.id) || 0));
          const pos = group.map((h) => anchorX.get(h.id) ?? h.x);
          for (let i = 1; i < group.length; i++) {
            const min = pos[i - 1] + group[i - 1].w / 2 + HOUSE_SEP + group[i].w / 2;
            if (pos[i] < min) pos[i] = min;
          }
          for (let i = group.length - 2; i >= 0; i--) {
            const max = pos[i + 1] - group[i + 1].w / 2 - HOUSE_SEP - group[i].w / 2;
            if (pos[i] > max) pos[i] = max;
          }
          for (let i = 1; i < group.length; i++) {
            const min = pos[i - 1] + group[i - 1].w / 2 + HOUSE_SEP + group[i].w / 2;
            if (pos[i] < min) pos[i] = min;
          }
          group.forEach((h, i) => { h.x = pos[i]; });
        }
      }

      let maxLocal = 0;
      for (const h of comp) maxLocal = Math.max(maxLocal, localRank.get(h.id));
      const isWesley = componentIsWesley(comp);
      let useBase = rankBase;
      if (isWesley && mainRight != null) {
        const chipOnly = comp.every((h) => h.kind === "chip");
        if (chipOnly && dayChipX != null) {
          for (const h of comp) h.x = dayChipX;
          useBase = -1;
        } else {
          let minX = Infinity;
          for (const h of comp) minX = Math.min(minX, h.x - h.w / 2);
          const shift = mainRight + HOUSE_SEP - minX;
          for (const h of comp) h.x += shift;
          useBase = 0;
        }
      }
      for (const h of comp) h.finalRank = localRank.get(h.id) + useBase;
      if (!(isWesley && mainRight != null)) rankBase += maxLocal + 2;
      if (!isWesley && comp.some((h) => h.members.some((m) => m.id === "steven-patrick-day"))) {
        mainRight = -Infinity;
        for (const h of comp) mainRight = Math.max(mainRight, h.x + h.w / 2);
        for (const h of comp) {
          if (h.kind === "chip" && h.branch === "larry") dayChipX = h.x;
        }
      }

      for (const h of comp) {
        if (h.kind === "people") {
          let left = h.x - h.w / 2;
          for (const m of h.members) {
            nodes.push({
              id: m.id,
              kind: "person",
              x: left + m.w / 2,
              y: 0,
              w: m.w,
              h: m.h,
              textMax: m.textMax,
              rank: h.finalRank,
              branch: classes.branchOf.get(m.id) || "home",
            });
            left += m.w + NODE_GAP;
          }
          for (let i = 0; i < h.members.length - 1; i++) {
            const a = h.members[i].id;
            const b = h.members[i + 1].id;
            const rel = index.spouseRels.find((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));
            if (rel) {
              edges.push({ id: "lay:" + rel.id, source: a, target: b, role: "spouse", relId: rel.id });
              genealogical.spouses.push([a, b]);
            }
          }
          const kids = [];
          for (const rel of index.parentRels) {
            if (!h.members.some((m) => m.id === rel.from)) continue;
            if (!visible.has(rel.to) || h.members.some((m) => m.id === rel.to)) continue;
            if (!kids.includes(rel.to)) kids.push(rel.to);
          }
          const kidMeta = kids.map((id) => ({ id, birth: birthKey(index.byId[id]) })).sort((a, b) => a.birth - b.birth || (a.id < b.id ? -1 : 1));
          if (kidMeta.length && (h.members.length >= 2 || kidMeta.length >= 2)) {
            const jId = "junc:" + h.id;
            nodes.push({ id: jId, kind: "junction", x: h.x, y: 0, w: JUNC, h: JUNC, textMax: 0, rank: h.finalRank, branch: "" });
            for (const m of h.members) {
              edges.push({ id: "ju:" + h.id + ":" + m.id, source: m.id, target: jId, role: "junction-up", relId: null });
            }
            for (const kid of kidMeta) {
              const relIds = index.parentRels.filter((r) => r.to === kid.id && h.members.some((m) => m.id === r.from)).map((r) => r.id);
              edges.push({ id: "jd:" + h.id + ":" + kid.id, source: jId, target: kid.id, role: "junction-down", relId: relIds[0] || null, relIds });
              for (const m of h.members) {
                if (index.parentRels.some((r) => r.from === m.id && r.to === kid.id)) genealogical.parents.push([m.id, kid.id]);
              }
            }
            h.junction = jId;
          } else {
            for (const kid of kidMeta) {
              for (const rel of index.parentRels) {
                if (rel.to !== kid.id || !h.members.some((m) => m.id === rel.from)) continue;
                edges.push({ id: "lay:" + rel.id, source: rel.from, target: rel.to, role: "parent", relId: rel.id });
                genealogical.parents.push([rel.from, rel.to]);
              }
            }
          }
        } else {
          const m = h.members[0];
          nodes.push({
            id: m.id,
            kind: "branch",
            x: h.x,
            y: 0,
            w: m.w,
            h: m.h,
            textMax: m.textMax,
            rank: h.finalRank,
            branch: h.branch,
            label: m.id,
          });
          if (h.anchorId) {
            edges.push({ id: "chip:" + h.branch, source: m.id, target: h.anchorId, role: "branch", relId: null, branch: h.branch });
          }
        }
      }
    }

    const ranks = [...new Set(nodes.map((n) => n.rank))].sort((a, b) => a - b);
    const rankH = new Map();
    for (const r of ranks) {
      let h = JUNC;
      for (const n of nodes) if (n.rank === r && n.kind !== "junction") h = Math.max(h, n.h);
      rankH.set(r, h);
    }
    const centerY = new Map();
    let y = 0;
    let prev = null;
    for (const r of ranks) {
      if (prev != null && r > prev + 1) y += COMP_GAP;
      const h = rankH.get(r);
      centerY.set(r, y + h / 2);
      y += h + EDGE_GAP;
      prev = r;
    }
    for (const n of nodes) {
      if (n.kind === "junction") continue;
      n.y = centerY.get(n.rank);
    }
    for (const n of nodes) {
      if (n.kind !== "junction") continue;
      const parentNode = nodes.find((p) => edges.some((e) => e.source === p.id && e.target === n.id && e.role === "junction-up"));
      const childNode = nodes.find((p) => edges.some((e) => e.source === n.id && e.target === p.id && e.role === "junction-down"));
      if (parentNode && childNode) {
        const top = centerY.get(parentNode.rank) + rankH.get(parentNode.rank) / 2;
        const bot = centerY.get(childNode.rank) - rankH.get(childNode.rank) / 2;
        n.y = (top + bot) / 2;
        n.rank = parentNode.rank;
      } else {
        n.y = centerY.get(n.rank) + EDGE_GAP / 2;
      }
    }

    const peopleNodes = nodes.filter((n) => n.kind !== "junction");
    let x1 = Infinity;
    let x2 = -Infinity;
    const groupsByRankJump = [];
    let current = [];
    let lastRank = null;
    const rankOrder = [...new Set(peopleNodes.map((n) => n.rank))].sort((a, b) => a - b);
    for (const r of rankOrder) {
      if (lastRank != null && r > lastRank + 1) {
        groupsByRankJump.push(current);
        current = [];
      }
      current.push(...peopleNodes.filter((n) => n.rank === r));
      lastRank = r;
    }
    if (current.length) groupsByRankJump.push(current);
    let maxW = 0;
    const groupBounds = groupsByRankJump.map((group) => {
      let a = Infinity;
      let b = -Infinity;
      for (const n of group) {
        a = Math.min(a, n.x - n.w / 2);
        b = Math.max(b, n.x + n.w / 2);
      }
      maxW = Math.max(maxW, b - a);
      return { group, a, b };
    });
    for (const gb of groupBounds) {
      const shift = (maxW - (gb.b - gb.a)) / 2 - gb.a;
      const ids = new Set(gb.group.map((n) => n.id));
      for (const n of nodes) {
        if (ids.has(n.id)) n.x += shift;
        else if (n.kind === "junction") {
          const parent = nodes.find((p) => ids.has(p.id) && edges.some((e) => e.source === p.id && e.target === n.id));
          if (parent) n.x += shift;
        }
      }
    }
    for (const n of nodes) {
      x1 = Math.min(x1, n.x - n.w / 2);
      x2 = Math.max(x2, n.x + n.w / 2);
    }

    for (const [a, b] of genealogical.spouses) {
      /* already recorded */
      void a;
      void b;
    }

    return {
      nodes,
      edges,
      genealogical,
      branches,
      branchOf: Object.fromEntries(classes.branchOf),
      home: [...classes.home],
      open: Object.assign({}, open),
      family: family || "all",
      familyMembers: family ? [...visible].sort() : null,
      focusId: index.ids.has("steven-patrick-day") ? "steven-patrick-day" : (nodes.find((n) => n.kind === "person") || {}).id || null,
    };
  }

  function boxesOverlap(a, b, pad) {
    const gap = pad || 0;
    const ax1 = a.x - a.w / 2 - gap;
    const ax2 = a.x + a.w / 2 + gap;
    const ay1 = a.y - a.h / 2 - gap;
    const ay2 = a.y + a.h / 2 + gap;
    const bx1 = b.x - b.w / 2;
    const bx2 = b.x + b.w / 2;
    const by1 = b.y - b.h / 2;
    const by2 = b.y + b.h / 2;
    return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
  }

  function audit(plan) {
    const byId = Object.fromEntries(plan.nodes.map((n) => [n.id, n]));
    const problems = [];
    for (const [a, b] of plan.genealogical.spouses) {
      const na = byId[a];
      const nb = byId[b];
      if (!na || !nb) { problems.push("missing spouse node " + a + " " + b); continue; }
      if (na.rank !== nb.rank) problems.push("spouse spans ranks " + a + " " + b + " " + na.rank + "!=" + nb.rank);
      if (Math.abs(na.y - nb.y) > 0.5) problems.push("spouse y mismatch " + a + " " + b);
    }
    for (const [p, c] of plan.genealogical.parents) {
      const np = byId[p];
      const nc = byId[c];
      if (!np || !nc) { problems.push("missing parent node " + p + " " + c); continue; }
      if (nc.rank !== np.rank + 1) problems.push("parent rank span " + p + " -> " + c + " " + np.rank + "->" + nc.rank);
      if (!(nc.y > np.y)) problems.push("parent y not below " + p + " -> " + c);
    }
    const ranks = [...new Set(plan.nodes.filter((n) => n.kind !== "junction").map((n) => n.rank))].sort((a, b) => a - b);
    for (let i = 0; i < ranks.length; i++) {
      for (let j = i + 1; j < ranks.length; j++) {
        const a = plan.nodes.find((n) => n.kind !== "junction" && n.rank === ranks[i]);
        const b = plan.nodes.find((n) => n.kind !== "junction" && n.rank === ranks[j]);
        if (a && b && !(b.y > a.y)) problems.push("rank y not monotonic " + ranks[i] + " " + ranks[j]);
      }
    }
    const solid = plan.nodes.filter((n) => n.kind !== "junction");
    let overlaps = 0;
    const samples = [];
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        if (boxesOverlap(solid[i], solid[j], 0)) {
          overlaps++;
          if (samples.length < 8) samples.push(solid[i].id + " ~ " + solid[j].id);
        }
      }
    }
    if (overlaps) problems.push("overlaps " + overlaps + " " + samples.join("; "));
    for (const junc of plan.nodes.filter((n) => n.kind === "junction")) {
      for (const n of solid) {
        if (boxesOverlap(junc, n, 0)) {
          problems.push("junction overlap " + junc.id + " ~ " + n.id);
          break;
        }
      }
    }
    return { ok: problems.length === 0, problems, overlaps };
  }

  function frameMetrics(plan, viewW, viewH, pad, maxZoom) {
    const nodes = plan.nodes.filter((n) => n.kind !== "junction");
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (const n of nodes) {
      x1 = Math.min(x1, n.x - n.w / 2);
      y1 = Math.min(y1, n.y - n.h / 2);
      x2 = Math.max(x2, n.x + n.w / 2);
      y2 = Math.max(y2, n.y + n.h / 2);
    }
    const bw = Math.max(1, x2 - x1);
    const bh = Math.max(1, y2 - y1);
    const innerW = Math.max(1, viewW - 2 * pad);
    const innerH = Math.max(1, viewH - 2 * pad);
    const fitZoom = Math.min(innerW / bw, innerH / bh);
    const zoom = Math.min(fitZoom, maxZoom == null ? 1.2 : maxZoom);
    return {
      bw, bh, fitZoom, zoom,
      fits: fitZoom > 0 && bw * zoom <= innerW + 0.6 && bh * zoom <= innerH + 0.6,
      readable: zoom >= 0.85,
    };
  }

  return {
    prepare,
    audit,
    frameMetrics,
    measureLabel,
    describeFamilies,
    HOME_ANCHORS,
    BRANCH_META,
    boxesOverlap,
  };
});
