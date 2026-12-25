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
      const hidden = hidesLiving(p, config);
      const report = personConflicts(p, data.relationships);
      const years = hidden ? (yearOf(p.birth && p.birth.date) || yearOf(p.birth && p.birth.range) || yearOf(p.lifeSpan)) : p.lifeSpan;
      const label = [report.badge ? "⚑ " + displayName(p, config) : displayName(p, config), years].filter(Boolean).join("\n");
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

  function branchOptions(persons) {
    const tags = new Set();
    for (const p of persons) {
      for (const t of p.tags || []) if (t.startsWith("line:") || t === "unreconciled-root") tags.add(t);
    }
    return ["all", ...Array.from(tags).sort()];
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

  function start() {
    const config = cfg();
    if (!config.relFilter) config.relFilter = { marriage: true, divorced: true, parent: true, sibling: true };
    const status = document.getElementById("status");
    const error = document.getElementById("error");
    const detail = document.getElementById("detail");
    const q = document.getElementById("q");
    const suggest = document.getElementById("suggest");
    const branch = document.getElementById("branch");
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
    const byId = () => Object.fromEntries(data.persons.map((p) => [p.id, p]));

    function showError(msg) {
      error.hidden = false;
      error.textContent = msg;
    }

    function visiblePersons() {
      return data.persons.filter((p) => config.showRuledOut || p.status !== "ruled-out");
    }

    function render() {
      if (typeof cytoscape !== "function") {
        showError("Cytoscape did not load. Open this page from the repo root (site/index.html), not as a copied file.");
        return;
      }
      const elements = buildElements(data, config);
      if (cy) cy.destroy();
      cy = cytoscape({
        container: document.getElementById("cy"),
        elements,
        wheelSensitivity: 0.2,
        style: [
          {
            selector: "node",
            style: {
              label: "data(label)",
              "text-wrap": "wrap",
              "text-max-width": 150,
              "font-size": 11,
              "font-family": "Palatino, serif",
              "text-valign": "center",
              "text-halign": "center",
              color: "#1c1915",
              "background-color": "#fffdf8",
              "border-width": 2,
              "border-color": "#1f7a4d",
              shape: "round-rectangle",
              width: "label",
              height: "label",
              padding: "10px",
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
          {
            selector: "edge",
            style: {
              width: 1.5,
              "line-color": "data(color)",
              "line-style": "data(line)",
              "target-arrow-shape": "none",
              "curve-style": "bezier",
              label: "data(label)",
              "font-size": 9,
              color: "#6e675c",
              "text-background-color": "#f7f4ee",
              "text-background-opacity": 0.85,
              "text-background-padding": 2,
            },
          },
          { selector: 'edge[relKind = "marriage"], edge[relKind = "divorced"]', style: { width: 2.5 } },
          { selector: 'edge[relType = "step-parent-child"]', style: { "line-style": "dashed" } },
          { selector: 'edge[conflict = "yes"]', style: { width: 3, "line-color": CONF_COLOR.CONFLICT } },
          { selector: ".dim", style: { opacity: 0.12 } },
        ],
        layout: null,
      });
      // Rank only on generational edges (parent-child / other). Spouse and
      // sibling edges would otherwise act as rank constraints and stack
      // spouses on different generations, forcing parent edges to span ranks
      // where they get hidden behind nodes — kids then appear to have only
      // one parent. Non-generational edges still render between placed nodes.
      const rankEles = cy.elements().filter((ele) =>
        ele.isNode() || ele.data("relKind") === "parent" || ele.data("relKind") === "other"
      );
      cy.layout({ name: "dagre", rankDir: "TB", nodeSep: 24, rankSep: 70, edgeSep: 8, padding: 24, eles: rankEles }).run();
      cy.on("tap", "node", (evt) => focusPerson(evt.target.id(), false));
      cy.on("tap", "edge", (evt) => showEdge(evt.target.id()));
      cy.on("tap", (evt) => {
        if (evt.target === cy) {
          selectedId = null;
          detail.innerHTML = '<p class="muted">Select a person.</p>';
          renderTimeline();
        }
      });
      applyFilter();
      if (selectedId && cy.getElementById(selectedId).length) {
        cy.getElementById(selectedId).addClass("selected");
      }
      const n = elements.filter((e) => !e.data.source).length;
      const e = elements.length - n;
      const badges = elements.filter((el) => el.data.conflict === "yes" && !el.data.source).length;
      status.textContent = n + " people, " + e + " relationships. " + badges + " people flagged with an open conflict.";
      renderConflictList();
      renderTimeline();
    }

    function applyFilter() {
      if (!cy) return;
      const query = q.value.trim().toLowerCase();
      const want = branch.value;
      cy.nodes().forEach((node) => {
        const searchHit = !query || String(node.data("search") || "").includes(query);
        const branchHit = want === "all" || String(node.data("branches") || "").split(" ").includes(want);
        const dim = !(searchHit && branchHit) && node.id() !== selectedId;
        node.toggleClass("dim", dim);
      });
      cy.edges().forEach((edge) => {
        const dim = edge.source().hasClass("dim") || edge.target().hasClass("dim");
        edge.toggleClass("dim", dim);
      });
    }

    function esc(s) {
      return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function setView(mode) {
      document.body.classList.remove("view-graph", "view-timeline", "view-both");
      document.body.classList.add("view-" + mode);
      timeline.hidden = mode === "graph";
      for (const id of ["graph", "both", "timeline"]) {
        const btn = document.getElementById("view-" + id);
        if (btn) btn.setAttribute("aria-pressed", id === mode ? "true" : "false");
      }
      if (cy) cy.resize();
    }

    function focusPerson(id, center) {
      selectedId = id;
      showPerson(id);
      renderTimeline();
      if (!cy) return;
      cy.nodes().removeClass("selected");
      const node = cy.getElementById(id);
      if (!node || !node.length) return;
      node.addClass("selected");
      node.removeClass("dim");
      if (center !== false) {
        cy.animate({ center: { eles: node }, zoom: Math.max(cy.zoom(), 1) }, { duration: 250 });
      }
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
      if (scopeOn) items = items.filter((item) => item.people.includes(selectedId));
      if (!items.length) {
        timeline.innerHTML = '<h2>Timeline</h2><p class="muted">No dated events for this view.</p>';
        return;
      }
      const bits = ["<h2>Timeline</h2>"];
      if (scopeOn) bits.push('<p class="muted">Selected person. Uncheck to see the whole tree.</p>');
      else bits.push('<p class="muted">Whole tree, oldest first. Births, deaths, marriages, and census events.</p>');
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
        bits.push('<li><button type="button" class="tl-item" data-id="' + esc(item.focus) + '"><strong>' +
          esc(item.dateLabel) + "</strong> · " + esc(item.kind) + place + "<small>" + esc(item.detail) + "</small></button></li>");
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
    }

    q.addEventListener("input", () => { applyFilter(); showSuggest(); });
    q.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") { hideSuggest(); return; }
      if (evt.key !== "Enter") return;
      const first = suggest.querySelector("button");
      if (first) { evt.preventDefault(); focusPerson(first.dataset.id, true); hideSuggest(); }
    });
    suggest.addEventListener("click", (evt) => {
      const btn = evt.target.closest("button");
      if (!btn) return;
      focusPerson(btn.dataset.id, true);
      hideSuggest();
    });
    document.addEventListener("click", (evt) => {
      if (!evt.target.closest(".search-wrap")) hideSuggest();
    });
    branch.addEventListener("change", applyFilter);
    ruled.addEventListener("change", () => { config.showRuledOut = ruled.checked; render(); });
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
    document.getElementById("view-graph").addEventListener("click", () => setView("graph"));
    document.getElementById("view-both").addEventListener("click", () => setView("both"));
    document.getElementById("view-timeline").addEventListener("click", () => setView("timeline"));
    timeline.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".tl-item");
      if (!btn) return;
      focusPerson(btn.dataset.id, true);
    });
    conflictList.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".conflict-jump");
      if (!btn) return;
      focusPerson(btn.dataset.id, true);
    });
    detail.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".jump");
      if (!btn) return;
      focusPerson(btn.dataset.id, true);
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
      for (const tag of branchOptions(data.persons)) {
        if (tag === "all") continue;
        const opt = document.createElement("option");
        opt.value = tag;
        opt.textContent = tag.replace(/^line:/, "");
        branch.appendChild(opt);
      }
      render();
    }).catch((err) => {
      showError("Could not load data: " + err.message + ". Serve the repository root (python3 -m http.server) and open /site/.");
    });
  }

  return { buildElements, displayName, timelineEntries, conflictReport, personConflicts, start };
});
