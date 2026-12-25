/* Day family tree.
   Classic browser script. Also require()-able from Node (buildElements,
   timelineEntries, conflictReport). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined") api.start();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const CONF_COLOR = {
    CONFIRMED: "#1f7a4d",
    PROBABLE: "#b8860b",
    CANDIDATE: "#5c6570",
    "TREE-ONLY": "#5c6570",
    CONFLICT: "#a32020",
    UNKNOWN: "#8a8175",
    "NOT-FOUND": "#8a8175",
    "RULED-OUT": "#9a948a",
  };

  function cfg() {
    return (typeof window !== "undefined" && window.TREE_CONFIG) || {
      privacyMode: "private",
      surnameMode: "current",
      showRuledOut: false,
    };
  }

  function isPhoneLayout() {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(max-width: 860px)").matches;
  }

  // Phone labels are drawn at zoom 1, not fitted into the screen.
  // One line is lineH + padY = 44, so a finger can hit the node.
  function phoneLabelMetrics() {
    return { charPx: 9.2, textMax: 180, padX: 20, padY: 26, lineH: 18, fontSize: 14 };
  }

  // Vendored Cytoscape 3.34.3 has no touchRateLimitMs and no touchBehavior init key
  // (those names are not in the library). Pinch-zoom is the two-finger touchmove
  // path; one-finger pan is userPanningEnabled. autoungrabify stops a finger-drag
  // from moving a node instead of the view. Page zoom is blocked with CSS
  // touch-action, not with a no-op option.
  function touchProfile() {
    return {
      panningEnabled: true,
      userPanningEnabled: true,
      zoomingEnabled: true,
      userZoomingEnabled: true,
      boxSelectionEnabled: false,
      autoungrabify: true,
      selectionType: "single",
      touchTapThreshold: 12,
      desktopTapThreshold: 4,
      wheelSensitivity: 0.22,
      minZoom: 0.08,
      maxZoom: 2.4,
      phoneMinZoom: 0.03,
      phonePixelRatioCap: 2,
      textureOnViewportWhenPhone: true,
    };
  }

  function lockGraphTouch(pane) {
    if (!pane) return;
    pane.style.touchAction = "none";
    const canvases = pane.querySelectorAll("canvas");
    for (let i = 0; i < canvases.length; i++) canvases[i].style.touchAction = "none";
    if (pane.dataset.gestureLock === "1") return;
    pane.dataset.gestureLock = "1";
    const stopPageZoom = (evt) => { evt.preventDefault(); };
    pane.addEventListener("gesturestart", stopPageZoom, { passive: false });
    pane.addEventListener("gesturechange", stopPageZoom, { passive: false });
    // The phone page scrolls. A finger that starts on the graph must pan or
    // pinch the tree, not the document. touch-action: none is the main switch;
    // preventDefault on touchmove is the Safari fallback once a parent scrolls.
    pane.addEventListener("touchmove", (evt) => {
      if (evt.touches && evt.touches.length) evt.preventDefault();
    }, { passive: false });
  }

  function displayName(person, config) {
    const n = person.name || {};
    const mode = config.surnameMode || "current";
    const given = [n.given, n.middle].filter(Boolean).join(" ");
    if (mode === "legal" && n.surnameLegal) return [given, n.surnameLegal].filter(Boolean).join(" ");
    if (mode === "hyphenated" && (n.surnameCurrent || n.surname) && n.surnameLegal) {
      const cur = n.surnameCurrent || n.surname;
      return [given, cur + "-" + n.surnameLegal].filter(Boolean).join(" ");
    }
    if (n.display) return n.display;
    return [given, n.surname || n.surnameCurrent].filter(Boolean).join(" ") || person.id;
  }

  function hidesLiving(person, config) {
    return config.privacyMode === "public" && person.living === true;
  }

  function yearOf(value) {
    const m = String(value ?? "").match(/\d{4}/);
    return m ? m[0] : "";
  }

  function sortKey(value) {
    const m = String(value ?? "").match(/(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
    if (!m) return null;
    return m[1] + "-" + (m[2] || "00") + "-" + (m[3] || "00");
  }

  function factLine(d, hidden) {
    if (!d) return "";
    if (hidden) return yearOf(d.date) || yearOf(d.range) || "";
    return [d.date || d.range, d.place, d.confidence, d.note].filter(Boolean).join(" · ");
  }

  function pushConflict(found, where, conflict) {
    if (!conflict || typeof conflict !== "object" || !Array.isArray(conflict.variants) || !conflict.variants.length) return;
    found.push({
      where,
      status: conflict.status || "unresolved",
      variants: conflict.variants.slice(),
      resolution: conflict.resolution || "",
    });
  }

  function recordConflicts(record) {
    const found = [];
    if (!record || typeof record !== "object") return found;
    pushConflict(found, "record", record.conflict);
    for (const key of ["birth", "death", "name", "marriage"]) {
      if (record[key]) pushConflict(found, key, record[key].conflict);
    }
    return found;
  }

  function notedConflictTexts(person) {
    const texts = [];
    const consider = (text) => {
      if (typeof text === "string" && /conflict/i.test(text)) texts.push(text);
    };
    for (const q of person.openQuestions || []) consider(q);
    consider(person.notes);
    if (person.birth) consider(person.birth.note);
    if (person.death) consider(person.death.note);
    return texts;
  }

  function personConflicts(person, relationships) {
    const structured = recordConflicts(person);
    for (const rel of relationships || []) {
      if (rel.from !== person.id && rel.to !== person.id) continue;
      for (const item of recordConflicts(rel)) {
        structured.push({ ...item, where: (rel.type || "link") + " · " + item.where, relId: rel.id });
      }
    }
    const noted = [];
    for (const text of notedConflictTexts(person)) {
      const already = structured.some((item) => item.variants.some((v) => text.includes(v) || v.includes(text)));
      if (!already) noted.push(text);
    }
    const unresolved = structured.filter((item) => item.status !== "resolved");
    const badge = person.confidence === "CONFLICT" || unresolved.length > 0 || noted.length > 0;
    return { structured, noted, unresolved, badge };
  }

  function conflictReport(data) {
    return data.persons.map((person) => ({
      id: person.id,
      ...personConflicts(person, data.relationships),
    })).filter((row) => row.badge);
  }

  function edgeKind(rel) {
    if (rel.type === "parent-child" || rel.type === "step-parent-child") return "parent";
    if (rel.type === "sibling") return "sibling";
    if (rel.type === "spouse") {
      return rel.marriage && rel.marriage.status === "divorced" ? "divorced" : "marriage";
    }
    return "other";
  }

  function edgeVisual(rel) {
    const unresolved = rel.conflict && rel.conflict.status !== "resolved";
    if (unresolved || rel.confidence === "CONFLICT") {
      return { conf: "CONFLICT", line: "solid", color: CONF_COLOR.CONFLICT };
    }
    const conf = rel.confidence || "UNKNOWN";
    const line = conf === "CONFIRMED" ? "solid" : conf === "PROBABLE" ? "dashed" : "dotted";
    return { conf, line, color: CONF_COLOR[conf] || CONF_COLOR.UNKNOWN };
  }

  function edgeAllowed(rel, config) {
    const filter = config.relFilter;
    if (!filter) return true;
    const kind = edgeKind(rel);
    if (kind === "other") return true;
    return filter[kind] !== false;
  }

  function buildElements(data, config) {
    const persons = data.persons.filter((p) => config.showRuledOut || p.status !== "ruled-out");
    const ids = new Set(persons.map((p) => p.id));
    const nodes = persons.map((p) => {
      const conf = p.confidence || "UNKNOWN";
      const report = personConflicts(p, data.relationships);
      const label = graphLabel(p, data.relationships, config);
      const aliases = (p.name && p.name.aliases) || [];
      return {
        data: {
          id: p.id,
          label,
          search: (displayName(p, config) + " " + aliases.join(" ") + " " + p.id).toLowerCase(),
          branches: (p.tags || []).join(" "),
          conf,
          ruled: p.status === "ruled-out" ? "yes" : "no",
          conflict: report.badge ? "yes" : "no",
        },
      };
    });
    const edges = data.relationships
      .filter((r) => ids.has(r.from) && ids.has(r.to) && edgeAllowed(r, config))
      .map((r) => {
        const vis = edgeVisual(r);
        const kind = edgeKind(r);
        const unresolved = r.conflict && r.conflict.status !== "resolved";
        let label = r.type === "spouse" ? (kind === "divorced" ? "div" : "m") : r.type === "sibling" ? "sib" : "";
        if (unresolved) label = label ? "⚑ " + label : "⚑";
        return {
          data: {
            id: r.id,
            source: r.from,
            target: r.to,
            label,
            line: vis.line,
            color: vis.color,
            relType: r.type,
            relKind: kind,
            conflict: unresolved ? "yes" : "no",
          },
        };
      });
    return nodes.concat(edges);
  }

  function graphLabel(person, relationships, config) {
    const hidden = hidesLiving(person, config);
    const report = personConflicts(person, relationships);
    const years = hidden
      ? (yearOf(person.birth && person.birth.date) || yearOf(person.birth && person.birth.range) || yearOf(person.lifeSpan))
      : person.lifeSpan;
    const name = displayName(person, config);
    return [report.badge ? "⚑ " + name : name, years].filter(Boolean).join("\n");
  }

  function timelineEntries(data, config) {
    const people = Object.fromEntries(data.persons.map((p) => [p.id, p]));
    const items = [];
    const marriageSeen = new Set();

    function add(item) {
      const key = sortKey(item.sort || item.dateLabel);
      if (!key) return;
      item.sort = key;
      item.year = key.slice(0, 4);
      items.push(item);
    }

    for (const event of data.events || []) {
      const ids = (event.participants || []).map((part) => part.person);
      if (event.type === "marriage") marriageSeen.add(event.date + "|" + ids.slice().sort().join("|"));
      add({
        id: event.id,
        sort: event.date,
        dateLabel: event.date,
        kind: event.type,
        place: event.place || "",
        people: ids,
        focus: ids[0],
        detail: (event.participants || []).map((part) => {
          const person = people[part.person];
          const name = person ? displayName(person, config) : part.person;
          return name + " (" + part.role + ")";
        }).join("; "),
      });
    }

    for (const person of data.persons) {
      if (!config.showRuledOut && person.status === "ruled-out") continue;
      const hidden = hidesLiving(person, config);
      const name = displayName(person, config);
      if (person.birth && (person.birth.date || person.birth.range)) {
        const label = factLine(person.birth, hidden);
        add({
          id: person.id + "-birth",
          sort: person.birth.date || person.birth.range,
          dateLabel: hidden ? (yearOf(person.birth.date) || yearOf(person.birth.range)) : (person.birth.date || person.birth.range),
          kind: "birth",
          place: hidden ? "" : (person.birth.place || ""),
          people: [person.id],
          focus: person.id,
          detail: name + " born" + (label ? " — " + label : ""),
        });
      }
      if (!hidden && person.death && (person.death.date || person.death.range)) {
        add({
          id: person.id + "-death",
          sort: person.death.date || person.death.range,
          dateLabel: person.death.date || person.death.range,
          kind: "death",
          place: person.death.place || "",
          people: [person.id],
          focus: person.id,
          detail: name + " died",
        });
      }
    }

    for (const rel of data.relationships || []) {
      if (!rel.marriage || !(rel.marriage.date || rel.marriage.range)) continue;
      const ids = [rel.from, rel.to].sort();
      const seenKey = (rel.marriage.date || "") + "|" + ids.join("|");
      if (marriageSeen.has(seenKey)) continue;
      const a = people[rel.from];
      const b = people[rel.to];
      add({
        id: rel.id,
        sort: rel.marriage.date || rel.marriage.range,
        dateLabel: rel.marriage.date || rel.marriage.range,
        kind: rel.marriage.status === "divorced" ? "marriage (later divorced)" : "marriage",
        place: rel.marriage.place || "",
        people: [rel.from, rel.to],
        focus: rel.from,
        detail: [a ? displayName(a, config) : rel.from, b ? displayName(b, config) : rel.to].join(" & "),
      });
    }

    items.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : a.id < b.id ? -1 : 1);
    return items;
  }

  function eventsForPeople(entries, ids) {
    if (ids == null) return entries.slice();
    const set = ids instanceof Set ? ids : new Set(ids);
    return entries.filter((item) => (item.people || []).some((id) => set.has(id)));
  }

  function personOnTimeline(entries, personId) {
    return (entries || []).some((item) => (item.people || []).includes(personId));
  }

  function start() {
    const config = cfg();
    if (!config.relFilter) config.relFilter = { marriage: true, divorced: true, parent: true, sibling: true };
    const status = document.getElementById("status");
    const error = document.getElementById("error");
    const detail = document.getElementById("detail");
    const q = document.getElementById("q");
    const suggest = document.getElementById("suggest");
    const familySelect = document.getElementById("family");
    const ruled = document.getElementById("ruled");
    const privacy = document.getElementById("privacy");
    const timeline = document.getElementById("timeline");
    const tlScope = document.getElementById("tl-scope");
    const conflictList = document.getElementById("conflict-list");
    ruled.checked = !!config.showRuledOut;
    privacy.checked = config.privacyMode === "public";
    document.querySelectorAll(".relf").forEach((box) => {
      box.checked = config.relFilter[box.value] !== false;
    });

    let data = null;
    let cy = null;
    let selectedId = null;
    let lastPlan = null;
    let lineageSet = null;
    let pendingFocus = null;
    let framing = false;
    let familyFilter = "all";
    let familyOptionKey = "";
    let phoneMode = isPhoneLayout();
    if (!phoneMode) timeline.hidden = true;
    const openBranches = { larry: false, nancy: false, leonard: false, elizabeth: false, wesley: false, unlinked: false };
    const byId = () => Object.fromEntries(data.persons.map((p) => [p.id, p]));

    function showError(msg) {
      error.hidden = false;
      error.textContent = msg;
    }

    function visiblePersons() {
      return data.persons.filter((p) => config.showRuledOut || p.status !== "ruled-out");
    }

    function render() {
      if (typeof cytoscape !== "function" || !globalThis.TreeLayout) {
        showError("Cytoscape did not load. Open this page from the repo root (site/index.html), not as a copied file.");
        return;
      }
      refreshFamilyOptions();
      phoneMode = isPhoneLayout();
      const plan = globalThis.TreeLayout.prepare(data.persons, data.relationships, {
        open: openBranches,
        family: familyFilter,
        showRuledOut: !!config.showRuledOut,
        metrics: phoneMode ? phoneLabelMetrics() : null,
        labelFor: (person) => graphLabel(person, data.relationships, config),
      });
      lastPlan = plan;
      const elements = graphElements(plan);
      const pane = document.getElementById("cy");
      pane.classList.add("booting");
      if (cy) cy.destroy();
      cy = null;
      try {
      const touch = touchProfile();
      const labelPx = phoneMode ? phoneLabelMetrics().fontSize : 11;
      const cyOpts = {
        container: pane,
        elements,
        wheelSensitivity: touch.wheelSensitivity,
        minZoom: phoneMode ? touch.phoneMinZoom : touch.minZoom,
        maxZoom: touch.maxZoom,
        zoomingEnabled: touch.zoomingEnabled,
        userZoomingEnabled: touch.userZoomingEnabled,
        panningEnabled: touch.panningEnabled,
        userPanningEnabled: touch.userPanningEnabled,
        boxSelectionEnabled: touch.boxSelectionEnabled,
        selectionType: touch.selectionType,
        autoungrabify: touch.autoungrabify,
        touchTapThreshold: touch.touchTapThreshold,
        desktopTapThreshold: touch.desktopTapThreshold,
        textureOnViewport: phoneMode && touch.textureOnViewportWhenPhone,
        style: [
          {
            selector: "node",
            style: {
              label: "data(label)",
              "text-wrap": "wrap",
              "text-max-width": "data(textMax)",
              "font-size": labelPx,
              "font-family": "Palatino, serif",
              "overlay-padding": phoneMode ? 8 : 3,
              "overlay-opacity": 0,
              "text-valign": "center",
              "text-halign": "center",
              color: "#1c1915",
              "background-color": "#fffdf8",
              "border-width": 2,
              "border-color": "#1f7a4d",
              shape: "round-rectangle",
              width: "data(w)",
              height: "data(h)",
              padding: 0,
            },
          },
          { selector: 'node[conf = "CONFIRMED"]', style: { "border-color": CONF_COLOR.CONFIRMED } },
          { selector: 'node[conf = "PROBABLE"]', style: { "border-color": CONF_COLOR.PROBABLE } },
          { selector: 'node[conf = "CANDIDATE"]', style: { "border-color": CONF_COLOR.CANDIDATE, "background-color": "#f3f1ec" } },
          { selector: 'node[conf = "TREE-ONLY"]', style: { "border-color": CONF_COLOR["TREE-ONLY"], "border-style": "dashed" } },
          { selector: 'node[conf = "CONFLICT"], node[conflict = "yes"]', style: { "border-color": CONF_COLOR.CONFLICT, "border-width": 3 } },
          { selector: 'node[conf = "UNKNOWN"], node[conf = "NOT-FOUND"]', style: { "border-color": CONF_COLOR.UNKNOWN, "background-color": "#f6f4ef" } },
          { selector: 'node[conf = "RULED-OUT"], node[ruled = "yes"]', style: { "border-color": "#9a948a", "background-color": "#eceae4", color: "#666", "text-decoration": "line-through" } },
          { selector: "node.selected", style: { "border-width": 4, "background-color": "#fff4d6" } },
          { selector: 'node[kind = "branch"]', style: { "background-color": "#e7f0ea", "border-color": "#1f4d3a", "border-style": "dashed", "font-size": phoneMode ? 15 : 12, color: "#1f4d3a", "text-max-width": "data(textMax)" } },
          { selector: 'node[kind = "junction"]', style: { label: "", "background-color": "#6e675c", "border-width": 0, width: 8, height: 8, padding: 0, "z-index": 0 } },
          { selector: "node.lineage", style: { "border-width": 4, "background-color": "#fff4d6" } },
          { selector: "node.lineage-root", style: { "border-width": 5, "background-color": "#ffe7a3", "border-color": "#8a5a00" } },
          {
            selector: "edge",
            style: {
              width: phoneMode ? 2.4 : 1.6,
              "overlay-padding": phoneMode ? 10 : 4,
              "overlay-opacity": 0,
              "line-color": "data(color)",
              "line-style": "data(line)",
              "target-arrow-shape": "none",
              "curve-style": "straight",
              label: "",
              "font-size": 9,
              color: "#6e675c",
            },
          },
          { selector: 'edge[role = "parent"], edge[role = "junction-up"], edge[role = "junction-down"], edge[role = "branch"]', style: { "curve-style": "taxi", "taxi-direction": "downward", "taxi-turn": "50%", "taxi-turn-min-distance": 8 } },
          { selector: 'edge[relKind = "marriage"], edge[relKind = "divorced"]', style: { width: 2.6 } },
          { selector: 'edge[role = "branch"]', style: { "line-style": "dashed", width: 1.4, "line-color": "#1f4d3a" } },
          { selector: 'edge[relType = "step-parent-child"]', style: { "line-style": "dashed" } },
          { selector: 'edge[conflict = "yes"]', style: { width: 3, "line-color": CONF_COLOR.CONFLICT } },
          { selector: "edge.lineage", style: { width: 2.8, opacity: 1 } },
          { selector: ".dim", style: { opacity: 0.12 } },
          { selector: ".lineage-dim", style: { opacity: 0.1 } },
        ],
        layout: { name: "preset", fit: false },
      };
      if (phoneMode) cyOpts.pixelRatio = Math.min(window.devicePixelRatio || 1, touch.phonePixelRatioCap);
      cy = cytoscape(cyOpts);
      lockGraphTouch(pane);
      cy.on("tap", "node", (evt) => {
        const kind = evt.target.data("kind");
        if (kind === "branch") {
          openBranches[evt.target.data("branch")] = true;
          render();
          return;
        }
        if (kind === "junction") return;
        focusPerson(evt.target.id(), false, "graph");
      });
      cy.on("tap", "edge", (evt) => {
        const d = evt.target.data();
        if (d.role === "branch" && d.branch) {
          openBranches[d.branch] = true;
          render();
          return;
        }
        if (d.relIds && d.relIds.length) showBundle(d.relIds);
        else if (d.relId) showEdge(d.relId);
      });
      cy.on("tap", (evt) => {
        if (evt.target === cy) {
          selectedId = null;
          lineageSet = null;
          detail.innerHTML = '<p class="muted">Select a person.</p>';
          setCrossNote("");
          applyFilter();
          renderTimeline();
        }
      });
      cy.on("viewport", () => { if (!framing) cy.scratch("userMoved", true); });
      applyFilter();
      frameGraph();
      const people = elements.filter((el) => el.data.kind === "person");
      const badges = people.filter((el) => el.data.conflict === "yes").length;
      const hidden = (plan.branches || []).filter((b) => !b.open).reduce((sum, b) => sum + b.count, 0);
      const openCount = (plan.branches || []).filter((b) => b.open).length;
      const mode = openCount === 0 ? "Home view. " : openCount === (plan.branches || []).length ? "Full tree. " : "Expanded. ";
      const hint = phoneMode ? " Drag to move, pinch to zoom. Scroll the page for the timeline." : "";
      if (familyFilter !== "all") {
        const chosen = familySelect && familySelect.selectedIndex >= 0 ? familySelect.options[familySelect.selectedIndex].textContent : familyFilter;
        status.textContent = chosen + ". " + people.length + " people. Home or Full tree shows every family again." +
          (badges ? " " + badges + " with an open conflict." : "") + hint;
      } else {
        status.textContent = mode + people.length + " people on screen" +
          (hidden ? ", " + hidden + " more in the dashed blocks." : ".") +
          (badges ? " " + badges + " with an open conflict." : "") + hint;
      }
      setCrossNote("");
      renderBranchBar(plan.branches || []);
      renderConflictList();
      if (phoneMode || !document.body.classList.contains("view-graph")) renderTimeline();
      syncPhoneJump();
      if (pendingFocus) {
        const next = pendingFocus;
        pendingFocus = null;
        focusPerson(next.id, next.center, next.source, next.tries || 0);
      }
      } catch (err) {
        showError("Could not draw the tree: " + err.message);
      } finally {
        pane.classList.remove("booting");
      }
    }

    function graphElements(plan) {
      const built = buildElements(data, config);
      const builtNodes = new Map(built.filter((el) => !el.data.source).map((el) => [el.data.id, el]));
      const relById = new Map(data.relationships.map((rel) => [rel.id, rel]));
      const elements = [];
      for (const n of plan.nodes) {
        if (n.kind === "person") {
          const el = builtNodes.get(n.id);
          if (!el) continue;
          el.data.w = n.w;
          el.data.h = n.h;
          el.data.textMax = n.textMax;
          el.data.kind = "person";
          el.data.rank = n.rank;
          el.position = { x: n.x, y: n.y };
          elements.push(el);
        } else if (n.kind === "branch") {
          const meta = (plan.branches || []).find((b) => b.id === n.branch);
          elements.push({
            data: {
              id: n.id,
              kind: "branch",
              branch: n.branch,
              label: (meta ? meta.label : n.branch) + "\n" + (meta ? meta.count : "") + " people \u00b7 click",
              w: n.w,
              h: n.h,
              textMax: n.textMax,
              rank: n.rank,
            },
            position: { x: n.x, y: n.y },
          });
        } else {
          elements.push({
            data: { id: n.id, kind: "junction", label: "", w: 8, h: 8, textMax: 8, rank: n.rank },
            position: { x: n.x, y: n.y },
          });
        }
      }
      for (const edge of plan.edges) {
        if (edge.role === "spouse" || edge.role === "parent") {
          const rel = relById.get(edge.relId);
          if (!rel || !edgeAllowed(rel, config)) continue;
          elements.push(styledEdge(edge, rel));
        } else if (edge.role === "junction-up" || edge.role === "junction-down") {
          if (config.relFilter && config.relFilter.parent === false) continue;
          const rels = (edge.relIds || []).map((id) => relById.get(id)).filter(Boolean);
          const rel = rels[0] || null;
          const conflict = rels.some((r) => r.conflict && r.conflict.status !== "resolved" || r.confidence === "CONFLICT");
          const step = rels.some((r) => r.type === "step-parent-child");
          const vis = rel ? edgeVisual(rel) : { line: "solid", color: "#6e675c" };
          elements.push({
            data: {
              id: edge.id,
              source: edge.source,
              target: edge.target,
              label: "",
              line: step ? "dashed" : (conflict ? "solid" : vis.line),
              color: conflict ? CONF_COLOR.CONFLICT : (edge.role === "junction-up" ? "#6e675c" : vis.color),
              relType: step ? "step-parent-child" : "parent-child",
              relKind: "parent",
              conflict: conflict ? "yes" : "no",
              role: edge.role,
              relId: edge.relId || (rels[0] && rels[0].id) || "",
              relIds: rels.map((r) => r.id),
            },
          });
        } else if (edge.role === "branch") {
          elements.push({
            data: {
              id: edge.id,
              source: edge.source,
              target: edge.target,
              label: "",
              line: "dashed",
              color: "#1f4d3a",
              relKind: "other",
              role: "branch",
              branch: edge.branch,
            },
          });
        }
      }
      return elements;
    }

    function styledEdge(edge, rel) {
      const vis = edgeVisual(rel);
      const kind = edgeKind(rel);
      const unresolved = rel.conflict && rel.conflict.status !== "resolved";
      return {
        data: {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          label: "",
          line: vis.line,
          color: vis.color,
          relType: rel.type,
          relKind: kind,
          conflict: unresolved ? "yes" : "no",
          role: edge.role,
          relId: rel.id,
        },
      };
    }

    function frameGraph(mode) {
      if (!cy) return;
      framing = true;
      const eles = cy.nodes().filter((n) => n.data("kind") !== "junction");
      const target = eles.length ? eles : cy.elements();
      cy.resize();
      cy.fit(target, phoneMode ? 16 : 32);
      if (cy.zoom() > 1.15) {
        cy.zoom(1.15);
        cy.center(target);
      }
      // Fitting the home household onto a phone makes labels unreadably small.
      // Open at zoom 1 on the focus person. Fit still zooms out to everyone.
      if (phoneMode && mode !== "all" && cy.zoom() < 1) {
        cy.zoom(1);
        const focusId = selectedId || (lastPlan && lastPlan.focusId) || "";
        const focus = focusId ? cy.getElementById(focusId) : null;
        if (focus && focus.length) cy.center(focus);
        else cy.center(target);
      }
      framing = false;
      cy.scratch("userMoved", false);
    }

    function lineageIds(id) {
      const set = new Set([id]);
      const up = [id];
      while (up.length) {
        const cur = up.pop();
        for (const rel of data.relationships) {
          if ((rel.type === "parent-child" || rel.type === "step-parent-child") && rel.to === cur && !set.has(rel.from)) {
            set.add(rel.from);
            up.push(rel.from);
          }
        }
      }
      const down = [id];
      const seen = new Set();
      while (down.length) {
        const cur = down.pop();
        if (seen.has(cur)) continue;
        seen.add(cur);
        for (const rel of data.relationships) {
          if ((rel.type === "parent-child" || rel.type === "step-parent-child") && rel.from === cur && !set.has(rel.to)) {
            set.add(rel.to);
            down.push(rel.to);
          }
        }
      }
      const extras = [];
      for (const rel of data.relationships) {
        if (rel.type !== "spouse") continue;
        if (set.has(rel.from) && !set.has(rel.to)) extras.push(rel.to);
        if (set.has(rel.to) && !set.has(rel.from)) extras.push(rel.from);
      }
      for (const extra of extras) set.add(extra);
      return set;
    }

    function renderBranchBar(branches) {
      const bar = document.getElementById("branches");
      if (!bar) return;
      const filtering = familyFilter !== "all";
      if (filtering) {
        bar.innerHTML = "";
        bar.hidden = true;
      } else {
        bar.hidden = false;
        bar.innerHTML = branches.map((b) =>
          '<button type="button" data-branch="' + esc(b.id) + '" aria-pressed="' + (b.open ? "true" : "false") + '">' +
          esc(b.label) + " (" + b.count + ")</button>"
        ).join("");
      }
      const allOpen = !filtering && branches.length > 0 && branches.every((b) => b.open);
      const allClosed = !filtering && branches.every((b) => !b.open);
      const homeBtn = document.getElementById("scope-home");
      const fullBtn = document.getElementById("scope-full");
      if (homeBtn) homeBtn.setAttribute("aria-pressed", allClosed ? "true" : "false");
      if (fullBtn) fullBtn.setAttribute("aria-pressed", allOpen ? "true" : "false");
    }

    function refreshFamilyOptions() {
      if (!familySelect || !globalThis.TreeLayout || !globalThis.TreeLayout.describeFamilies) return;
      const key = config.showRuledOut ? "ruled" : "live";
      if (familyOptionKey === key && familySelect.options.length) {
        if (familySelect.value !== familyFilter) familySelect.value = familyFilter;
        return;
      }
      familyOptionKey = key;
      const described = globalThis.TreeLayout.describeFamilies(data.persons, data.relationships, !!config.showRuledOut);
      familySelect.innerHTML = "";
      for (const line of described.lines) {
        const opt = document.createElement("option");
        opt.value = line.id;
        opt.textContent = line.label + " (" + line.members.length + ")";
        familySelect.appendChild(opt);
      }
      const known = Array.from(familySelect.options).some((opt) => opt.value === familyFilter);
      if (!known) familyFilter = "all";
      familySelect.value = familyFilter;
    }

    function describedLines() {
      return globalThis.TreeLayout.describeFamilies(data.persons, data.relationships, !!config.showRuledOut).lines;
    }

    function personInFamily(id, familyId) {
      if (!familyId || familyId === "all") return true;
      const line = describedLines().find((l) => l.id === familyId);
      return !!(line && line.members.indexOf(id) !== -1);
    }

    function lineForPerson(id) {
      const lines = describedLines();
      const specific = lines.filter((l) => l.id !== "all" && l.id !== "home" && l.members.indexOf(id) !== -1);
      if (specific.length) return specific[0].id;
      const home = lines.find((l) => l.id === "home");
      if (home && home.members.indexOf(id) !== -1) return "home";
      return "all";
    }

    function setCrossNote(text) {
      const note = document.getElementById("cross-note");
      if (!note) return;
      if (!text) {
        note.hidden = true;
        note.textContent = "";
        return;
      }
      note.hidden = false;
      note.textContent = text;
    }

    function currentView() {
      if (document.body.classList.contains("view-timeline")) return "timeline";
      if (document.body.classList.contains("view-both")) return "both";
      return "graph";
    }

    function applyFilter() {
      if (!cy) return;
      const query = q.value.trim().toLowerCase();
      const lineageOn = !!(lineageSet && lineageSet.size);
      cy.batch(() => { cy.nodes().forEach((node) => {
        const kind = node.data("kind");
        if (kind === "junction") {
          const linked = node.connectedEdges().some((edge) => {
            const other = edge.source().id() === node.id() ? edge.target() : edge.source();
            return other.data("kind") === "person" && (!lineageOn || lineageSet.has(other.id()));
          });
          node.toggleClass("lineage-dim", lineageOn && !linked);
          node.toggleClass("lineage", lineageOn && linked);
          return;
        }
        if (kind === "branch") {
          node.toggleClass("lineage-dim", lineageOn);
          node.toggleClass("dim", false);
          return;
        }
        const searchHit = !query || String(node.data("search") || "").includes(query);
        node.toggleClass("dim", !searchHit);
        const inLine = lineageOn && lineageSet.has(node.id());
        node.toggleClass("lineage", inLine);
        node.toggleClass("lineage-root", lineageOn && node.id() === selectedId);
        node.toggleClass("lineage-dim", lineageOn && !inLine);
        if (node.id() === selectedId) node.addClass("selected");
        else node.removeClass("selected");
      });
      cy.edges().forEach((edge) => {
        const searchDim = edge.source().hasClass("dim") || edge.target().hasClass("dim");
        edge.toggleClass("dim", searchDim);
        const lin = lineageOn && !edge.source().hasClass("lineage-dim") && !edge.target().hasClass("lineage-dim") &&
          edge.source().data("kind") !== "branch" && edge.target().data("kind") !== "branch";
        edge.toggleClass("lineage", lin);
        edge.toggleClass("lineage-dim", lineageOn && !lin);
      });
      });
    }

    function esc(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function scrollPageTo(id) {
      const el = document.getElementById(id);
      if (!el || typeof el.scrollIntoView !== "function") return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function syncPhoneJump() {
      const jump = document.querySelector("a.to-timeline");
      if (!jump) return;
      if (!isPhoneLayout()) {
        jump.textContent = "Scroll to timeline";
        jump.setAttribute("href", "#timeline");
        return;
      }
      const box = timeline.getBoundingClientRect();
      const seeingTimeline = box.top < window.innerHeight * 0.45 && box.bottom > 80;
      if (seeingTimeline) {
        jump.textContent = "Back to tree";
        jump.setAttribute("href", "#tree");
      } else {
        jump.textContent = "Scroll to timeline";
        jump.setAttribute("href", "#timeline");
      }
    }

    function setView(mode) {
      document.body.classList.remove("view-graph", "view-timeline", "view-both");
      document.body.classList.add("view-" + mode);
      const phone = isPhoneLayout();
      // On a phone both sections stay in the page. hidden would force
      // display:none !important and undo the document-flow timeline.
      timeline.hidden = phone ? false : mode === "graph";
      for (const id of ["graph", "both", "timeline"]) {
        const btn = document.getElementById("view-" + id);
        if (btn) btn.setAttribute("aria-pressed", id === mode ? "true" : "false");
      }
      if (phone) {
        if (cy) cy.resize();
        if (data) {
          renderTimeline();
          if (selectedId) markTimeline(selectedId);
        }
        syncPhoneJump();
        return;
      }
      if (cy) {
        cy.resize();
        frameGraph();
      }
      if (data && mode !== "graph") {
        renderTimeline();
        if (selectedId) markTimeline(selectedId);
      }
    }

    function focusPerson(id, center, source, tries) {
      source = source || "jump";
      tries = tries || 0;
      if (!personInFamily(id, familyFilter)) {
        if (tries < 2) {
          familyFilter = lineForPerson(id);
          if (familySelect) familySelect.value = familyFilter;
          if (familyFilter !== "all") {
            const branchName = lineForPerson(id);
            if (branchName && branchName !== "home" && branchName !== "all") openBranches[branchName] = true;
          }
          pendingFocus = { id, center, source, tries: tries + 1 };
          render();
          return;
        }
      } else if (familyFilter === "all") {
        const branchName = lastPlan && lastPlan.branchOf && lastPlan.branchOf[id];
        if (branchName && branchName !== "home" && !openBranches[branchName]) {
          if (tries < 2) {
            openBranches[branchName] = true;
            pendingFocus = { id, center, source, tries: tries + 1 };
            render();
            return;
          }
        }
      }
      selectedId = id;
      lineageSet = lineageIds(id);
      showPerson(id);
      const entries = timelineEntries(data, config);
      const hasTl = personOnTimeline(entries, id);
      const view = currentView();
      let locate = center !== false;
      const person = byId()[id];
      const name = person ? displayName(person, config) : id;
      if (source === "graph" && view === "graph") {
        if (hasTl) {
          setView("both");
          locate = true;
          setCrossNote("");
        } else {
          setCrossNote(name + " has no dated events on the timeline.");
        }
      } else if (view === "timeline" && source !== "graph") {
        setView("both");
        locate = true;
        setCrossNote("");
      } else if (hasTl) {
        setCrossNote("");
      } else {
        setCrossNote(name + " has no dated events on the timeline.");
      }
      renderTimeline();
      markTimeline(id);
      if (phoneMode && source !== "graph") scrollPageTo("tree");
      if (!cy) return;
      applyFilter();
      const node = cy.getElementById(id);
      if (!node || !node.length) {
        setCrossNote(name + " is not on the graph in this view.");
        return;
      }
      node.removeClass("dim");
      node.removeClass("lineage-dim");
      if (locate) {
        const floor = phoneMode ? 1 : 0.9;
        const zoom = Math.min(1.15, Math.max(cy.zoom(), floor));
        if (phoneMode) {
          framing = true;
          cy.zoom(zoom);
          cy.center(node);
          framing = false;
        } else {
          cy.animate({ center: { eles: node }, zoom }, { duration: 250 });
        }
      }
    }

    function markTimeline(id) {
      if (!timeline) return;
      const hits = [];
      timeline.querySelectorAll(".tl-item, .tl-name").forEach((el) => {
        const ids = String(el.dataset.people || el.dataset.id || "").split(/\s+/).filter(Boolean);
        const on = el.classList.contains("tl-name") ? el.dataset.id === id : ids.indexOf(id) !== -1;
        el.classList.toggle("tl-hit", on);
        if (on) hits.push(el);
      });
      if (!hits.length || timeline.hidden) return;
      const row = hits[0].closest("li") || hits[0];
      const apply = () => {
        if (timeline.hidden) return;
        // Phone timeline is in the page, not its own scroller. Setting
        // scrollTop here can move the document on some browsers.
        if (isPhoneLayout()) return;
        const top = row.getBoundingClientRect().top - timeline.getBoundingClientRect().top + timeline.scrollTop;
        timeline.scrollTop = Math.max(0, top - 28);
      };
      apply();
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
    }

    function showBundle(ids) {
      const rels = ids.map((id) => data.relationships.find((rel) => rel.id === id)).filter(Boolean);
      if (!rels.length) return;
      const people = byId();
      const bits = ["<h2>Parent link</h2>"];
      for (const rel of rels) {
        const a = people[rel.from];
        const b = people[rel.to];
        bits.push("<p>" + esc(a ? displayName(a, config) : rel.from) + " \u2192 " + esc(b ? displayName(b, config) : rel.to) +
          " <span class=\"muted\">" + esc(rel.type) + "</span></p>");
        bits.push(conflictHtml({ structured: recordConflicts(rel), noted: [], badge: false }));
      }
      detail.innerHTML = bits.join("");
    }

    function suggestions(query) {
      const needle = query.trim().toLowerCase();
      if (!needle) return [];
      return visiblePersons().filter((p) => {
        const aliases = (p.name && p.name.aliases) || [];
        const blob = (displayName(p, config) + " " + aliases.join(" ") + " " + p.id).toLowerCase();
        return blob.includes(needle);
      }).slice(0, 8);
    }

    function hideSuggest() {
      suggest.hidden = true;
      suggest.innerHTML = "";
      q.setAttribute("aria-expanded", "false");
    }

    function showSuggest() {
      const rows = suggestions(q.value);
      if (!rows.length) { hideSuggest(); return; }
      suggest.innerHTML = rows.map((p, i) =>
        '<li><button type="button" data-id="' + esc(p.id) + '" aria-selected="' + (i === 0 ? "true" : "false") + '">' +
        esc(displayName(p, config)) + "</button></li>"
      ).join("");
      suggest.hidden = false;
      q.setAttribute("aria-expanded", "true");
    }

    function renderConflictList() {
      const rows = conflictReport(data).filter((row) => config.showRuledOut || byId()[row.id].status !== "ruled-out");
      if (!rows.length) { conflictList.innerHTML = ""; return; }
      const people = byId();
      const bits = ['<h3>Open conflicts</h3>'];
      for (const row of rows) {
        bits.push('<button type="button" class="conflict-jump" data-id="' + esc(row.id) + '"><span class="badge conflict">conflict</span> ' +
          esc(displayName(people[row.id], config)) + "</button>");
      }
      conflictList.innerHTML = bits.join("");
    }

    function renderTimeline() {
      const scopeOn = tlScope.checked && selectedId;
      let items = timelineEntries(data, config);
      const members = familyFilter !== "all" && lastPlan && lastPlan.familyMembers ? lastPlan.familyMembers : null;
      if (members) items = eventsForPeople(items, members);
      if (scopeOn) items = items.filter((item) => item.people.includes(selectedId));
      const people = byId();
      if (!items.length) {
        const who = scopeOn ? "this person" : (familyFilter !== "all" ? "this family" : "this view");
        timeline.innerHTML = "<h2>Timeline</h2><p class=\"muted\">No dated events for " + who + ".</p>";
        return;
      }
      const bits = ["<h2>Timeline</h2>"];
      if (scopeOn) bits.push('<p class="muted">Selected person. Uncheck to see the rest of this view.</p>');
      else if (familyFilter !== "all") bits.push('<p class="muted">This family only. Choose All family for everyone. Click a name to show that person on the graph.</p>');
      else bits.push('<p class="muted">Whole tree, oldest first. Click a name to show that person on the graph.</p>');
      let year = "";
      let listOpen = false;
      for (const item of items) {
        if (item.year !== year) {
          if (listOpen) bits.push("</ul>");
          year = item.year;
          bits.push('<h3 class="year-label">' + esc(year) + "</h3><ul>");
          listOpen = true;
        }
        const place = item.place ? " · " + item.place : "";
        const ids = item.people || [];
        const names = ids.map((pid) =>
          '<button type="button" class="tl-name" data-id="' + esc(pid) + '">' +
          esc(people[pid] ? displayName(people[pid], config) : pid) + "</button>"
        ).join('<span class="muted"> · </span>');
        bits.push('<li><button type="button" class="tl-item" data-id="' + esc(item.focus) + '" data-people="' +
          esc(ids.join(" ")) + '"><strong>' + esc(item.dateLabel) + "</strong> · " + esc(item.kind) + place +
          "</button><span class=\"tl-who\">" + names + "</span></li>");
      }
      if (listOpen) bits.push("</ul>");
      timeline.innerHTML = bits.join("");
    }

    function conflictHtml(report) {
      if (!report.structured.length && !report.noted.length && report.badge) {
        return '<p><span class="badge conflict">conflict</span> Record confidence is CONFLICT. Variants are in the linked edges or notes.</p>';
      }
      const bits = [];
      const open = report.structured.filter((item) => item.status !== "resolved");
      const done = report.structured.filter((item) => item.status === "resolved");
      if (open.length || report.noted.length) {
        bits.push('<p><span class="badge conflict">conflict</span></p><h3>Conflict variants</h3><ul>');
        for (const item of open) {
          bits.push("<li><strong>" + esc(item.where) + "</strong> (" + esc(item.status) + ")<ul>");
          for (const variant of item.variants) bits.push("<li>" + esc(variant) + "</li>");
          bits.push("</ul></li>");
        }
        for (const text of report.noted) bits.push("<li>" + esc(text) + "</li>");
        bits.push("</ul>");
      }
      if (done.length) {
        bits.push("<h3>Resolved</h3><ul>");
        for (const item of done) {
          bits.push("<li><span class=\"badge resolved\">resolved</span> <strong>" + esc(item.where) + "</strong><ul>");
          for (const variant of item.variants) bits.push("<li>" + esc(variant) + "</li>");
          if (item.resolution) bits.push("<li>" + esc(item.resolution) + "</li>");
          bits.push("</ul></li>");
        }
        bits.push("</ul>");
      }
      return bits.join("");
    }

    function showEdge(id) {
      const rel = data.relationships.find((r) => r.id === id);
      if (!rel) return;
      const people = byId();
      const a = people[rel.from];
      const b = people[rel.to];
      const bits = ["<h2>" + esc(rel.type) + "</h2>"];
      bits.push("<p>" + esc(a ? displayName(a, config) : rel.from) + " → " + esc(b ? displayName(b, config) : rel.to) + "</p>");
      if (rel.conflict && rel.conflict.status !== "resolved") bits.push('<p><span class="badge conflict">conflict</span></p>');
      bits.push(conflictHtml({ structured: recordConflicts(rel), noted: [], badge: false }));
      if (rel.marriage) bits.push("<p>" + esc(factLine(rel.marriage, false)) + "</p>");
      if (rel.basis && config.privacyMode !== "public") bits.push("<p>" + esc(rel.basis) + "</p>");
      detail.innerHTML = bits.join("");
    }

    function showPerson(id) {
      const people = byId();
      const p = people[id];
      if (!p) return;
      const hidden = hidesLiving(p, config);
      const report = personConflicts(p, data.relationships);
      const bits = [];
      bits.push("<h2>" + esc(displayName(p, config)) + "</h2>");
      if (!personOnTimeline(timelineEntries(data, config), id)) {
        bits.push('<p class="muted">No dated events for this person on the timeline.</p>');
      }
      bits.push('<p><span class="badge">' + esc(p.confidence || "UNKNOWN") + "</span>");
      if (report.badge) bits.push(' <span class="badge conflict">conflict</span>');
      if (p.status === "ruled-out") bits.push(' <span class="badge ruled">ruled out</span>');
      if (p.living === true) bits.push(' <span class="badge">living</span>');
      bits.push("</p>");
      const aliases = (p.name && p.name.aliases) || [];
      if (aliases.length && !hidden) bits.push('<p class="muted">' + esc(aliases.join(" · ")) + "</p>");
      if (p.status === "ruled-out" && p.ruledOutReason) bits.push("<p>" + esc(p.ruledOutReason) + "</p>");
      bits.push(conflictHtml(report));
      if (p.birth) bits.push("<p><strong>Born</strong> " + esc(factLine(p.birth, hidden)) + "</p>");
      if (p.death && !hidden) bits.push("<p><strong>Died</strong> " + esc(factLine(p.death, false)) + "</p>");
      if (!hidden) {
        if (p.occupation) bits.push("<p>" + esc(p.occupation) + "</p>");
        if (p.military) bits.push("<p>" + esc(typeof p.military === "string" ? p.military : JSON.stringify(p.military)) + "</p>");
        if (p.notes) bits.push("<p>" + esc(p.notes) + "</p>");
        if (p.openQuestions && p.openQuestions.length) {
          bits.push("<h3>Open</h3><ul>");
          for (const item of p.openQuestions) bits.push("<li>" + esc(item) + "</li>");
          bits.push("</ul>");
        }
      } else if (!p.birth || !(yearOf(p.birth.date) || yearOf(p.birth.range))) {
        bits.push('<p class="muted">Public mode: exact dates, places, notes, and sources for living people are hidden.</p>');
      } else {
        bits.push('<p class="muted">Public mode: birth year only. Places, notes, and sources for living people are hidden.</p>');
      }
      const rels = data.relationships.filter((r) => (r.from === id || r.to === id) && edgeAllowed(r, config));
      if (rels.length) {
        bits.push("<h3>Links</h3><ul>");
        for (const r of rels) {
          const otherId = r.from === id ? r.to : r.from;
          const other = people[otherId];
          const otherName = other ? displayName(other, config) : otherId;
          const role = r.role ? " (" + r.role + ")" : "";
          const status = r.marriage && r.marriage.status ? ", " + r.marriage.status : "";
          const flag = r.conflict && r.conflict.status !== "resolved" ? " — conflict" : "";
          bits.push('<li><button type="button" class="jump" data-id="' + esc(otherId) + '">' +
            esc(r.type + role + status + ": " + otherName + " [" + (r.confidence || "?") + "]" + flag) + "</button>");
          if (r.conflict && Array.isArray(r.conflict.variants) && r.conflict.status !== "resolved") {
            bits.push("<ul>");
            for (const variant of r.conflict.variants) bits.push("<li>" + esc(variant) + "</li>");
            bits.push("</ul>");
          }
        }
        bits.push("</ul>");
      }
      if (!hidden) {
        const evts = data.events.filter((e) => (e.participants || []).some((part) => part.person === id));
        if (evts.length) {
          bits.push("<h3>Events</h3><ul>");
          for (const e of evts) {
            const who = (e.participants || []).map((part) => {
              const person = people[part.person];
              if (person && hidesLiving(person, config)) return "living relative";
              return (person ? displayName(person, config) : part.person) + " (" + part.role + ")";
            }).join("; ");
            bits.push("<li>" + esc([e.type, e.date, e.place].filter(Boolean).join(" — ")) +
              '<br><span class="muted">' + esc(who) + "</span></li>");
          }
          bits.push("</ul>");
        }
        const srcs = new Map(data.sources.map((s) => [s.id, s]));
        if (p.sources && p.sources.length) {
          bits.push("<h3>Sources</h3><ul>");
          for (const sid of p.sources) {
            const s = srcs.get(sid);
            if (!s) { bits.push("<li>" + esc(sid) + "</li>"); continue; }
            const link = s.url ? ' <a href="' + esc(s.url) + '" rel="noreferrer">' + esc(s.url) + "</a>" : "";
            bits.push("<li>" + esc(s.citation) + link + "</li>");
          }
          bits.push("</ul>");
        }
      }
      detail.innerHTML = bits.join("");
      if (phoneMode && detail.parentElement) detail.parentElement.scrollTop = 0;
    }

    q.addEventListener("input", () => { applyFilter(); showSuggest(); });
    q.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") { hideSuggest(); return; }
      if (evt.key !== "Enter") return;
      const first = suggest.querySelector("button");
      if (first) { evt.preventDefault(); focusPerson(first.dataset.id, true, "jump"); hideSuggest(); }
    });
    suggest.addEventListener("click", (evt) => {
      const btn = evt.target.closest("button");
      if (!btn) return;
      focusPerson(btn.dataset.id, true, "jump");
      hideSuggest();
    });
    document.addEventListener("click", (evt) => {
      if (!evt.target.closest(".search-wrap")) hideSuggest();
    });
    if (familySelect) familySelect.addEventListener("change", () => {
      familyFilter = familySelect.value || "all";
      if (selectedId && !personInFamily(selectedId, familyFilter)) {
        selectedId = null;
        lineageSet = null;
        detail.innerHTML = '<p class="muted">Select a person.</p>';
      }
      render();
    });
    ruled.addEventListener("change", () => {
      config.showRuledOut = ruled.checked;
      familyOptionKey = "";
      render();
    });
    privacy.addEventListener("change", () => {
      config.privacyMode = privacy.checked ? "public" : "private";
      render();
      if (selectedId) showPerson(selectedId);
    });
    document.querySelectorAll(".relf").forEach((box) => {
      box.addEventListener("change", () => {
        config.relFilter[box.value] = box.checked;
        render();
        if (selectedId) showPerson(selectedId);
      });
    });
    tlScope.addEventListener("change", renderTimeline);
    document.getElementById("scope-home").addEventListener("click", () => {
      familyFilter = "all";
      if (familySelect) familySelect.value = "all";
      for (const key of Object.keys(openBranches)) openBranches[key] = false;
      render();
    });
    document.getElementById("scope-full").addEventListener("click", () => {
      familyFilter = "all";
      if (familySelect) familySelect.value = "all";
      for (const key of Object.keys(openBranches)) openBranches[key] = true;
      render();
    });
    document.getElementById("fit").addEventListener("click", () => frameGraph("all"));
    document.getElementById("branches").addEventListener("click", (evt) => {
      const btn = evt.target.closest("button");
      if (!btn || !btn.dataset.branch) return;
      openBranches[btn.dataset.branch] = !openBranches[btn.dataset.branch];
      render();
    });
    document.getElementById("view-graph").addEventListener("click", () => {
      if (isPhoneLayout()) { scrollPageTo("tree"); return; }
      setView("graph");
    });
    document.getElementById("view-both").addEventListener("click", () => {
      if (isPhoneLayout()) { scrollPageTo("tree"); return; }
      setView("both");
    });
    document.getElementById("view-timeline").addEventListener("click", () => {
      if (isPhoneLayout()) { scrollPageTo("timeline"); return; }
      setView("timeline");
    });
    const phoneJump = document.querySelector("a.to-timeline");
    if (phoneJump) phoneJump.addEventListener("click", (evt) => {
      const id = (phoneJump.getAttribute("href") || "#timeline").replace(/^#/, "");
      const el = document.getElementById(id);
      if (!el) return;
      evt.preventDefault();
      scrollPageTo(id);
    });
    window.addEventListener("scroll", () => { syncPhoneJump(); }, { passive: true });
    syncPhoneJump();
    timeline.addEventListener("click", (evt) => {
      const name = evt.target.closest(".tl-name");
      if (name) {
        focusPerson(name.dataset.id, true, "timeline");
        return;
      }
      const btn = evt.target.closest(".tl-item");
      if (!btn) return;
      focusPerson(btn.dataset.id, true, "timeline");
    });
    conflictList.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".conflict-jump");
      if (!btn) return;
      focusPerson(btn.dataset.id, true, "jump");
    });
    detail.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".jump");
      if (!btn) return;
      focusPerson(btn.dataset.id, true, "jump");
    });

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const next = isPhoneLayout();
        if (next !== phoneMode) {
          phoneMode = next;
          timeline.hidden = next ? false : currentView() === "graph";
          if (data) render();
          else syncPhoneJump();
          return;
        }
        if (cy) cy.resize();
        syncPhoneJump();
      }, 150);
    });

    Promise.all(["persons", "relationships", "events", "sources"].map((name) =>
      fetch("../data/" + name + ".json").then((res) => {
        if (!res.ok) throw new Error(name + ".json HTTP " + res.status);
        return res.json();
      })
    )).then(([personsDoc, relDoc, evtDoc, srcDoc]) => {
      data = {
        persons: personsDoc.persons || [],
        relationships: relDoc.relationships || [],
        events: evtDoc.events || [],
        sources: srcDoc.sources || [],
      };
      render();
    }).catch((err) => {
      showError("Could not load data: " + err.message + ". Serve the repository root (python3 -m http.server) and open /site/.");
    });
  }

  return {
    buildElements, displayName, graphLabel, timelineEntries, eventsForPeople, personOnTimeline,
    conflictReport, personConflicts, start, isPhoneLayout, phoneLabelMetrics, touchProfile,
  };
});
