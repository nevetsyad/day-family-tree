#!/usr/bin/env node
/**
 * validate.mjs — tiny schema validator for day-family-tree data files.
 * Usage: node scripts/validate.mjs   (exit 0 = pass, 1 = errors)
 *
 * Validates two independent pools:
 *   - "sample": data/*.sample.json  (schema demo files)
 *   - "real":   data/persons.json, data/relationships.json, data/events.json,
 *               data/sources.json  (M2 data entry)
 *
 * Checks (per DATA-MODEL.md):
 *   - JSON parses
 *   - unique ids within a pool per entity type
 *   - required fields + controlled vocabularies (confidence, precision,
 *     relationship type, event type, source kind, person status)
 *   - referential integrity: relationship.from/to, event participants[].person,
 *     and every sources[] reference must resolve within the SAME pool
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");

const CONFIDENCE = new Set([
  "CONFIRMED", "PROBABLE", "CANDIDATE", "TREE-ONLY", "CONFLICT",
  "UNKNOWN", "NOT-FOUND", "RULED-OUT",
]);
const PRECISION = new Set(["day", "month", "year", "decade", "circa", "unknown"]);
const REL_TYPES = new Set(["parent-child", "spouse", "sibling", "step-parent-child"]);
const STRENGTH = new Set(["strong", "weak"]);
const MARITAL_STATUS = new Set(["married", "divorced", "ended-unknown"]);
const CONFLICT_STATUS = new Set(["unresolved", "resolved"]);
const EVENT_TYPES = new Set([
  "birth", "death", "marriage", "census", "residence", "military",
  "occupation", "immigration", "burial", "obituary-published", "other",
]);
const SRC_KINDS = new Set([
  "obituary", "vital-index", "census", "certificate", "ssdi", "tree-only",
  "interview", "dna", "record-transcription", "compiled-research", "other",
]);
const PERSON_STATUS = new Set(["active", "ruled-out"]);
const SEX = new Set(["M", "F", "U"]);

const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

const newPool = () => ({ persons: [], relationships: [], events: [], sources: [] });
const pools = { sample: newPool(), real: newPool() };

// ---- pass 1: parse + collect ----
let files;
try {
  files = readdirSync(DATA_DIR).filter((f) => f.endsWith(".json"));
} catch (e) {
  console.error(`FATAL: cannot read ${DATA_DIR}: ${e.message}`);
  process.exit(1);
}
for (const f of files) {
  const path = join(DATA_DIR, f);
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    err(f, `JSON parse error: ${e.message}`);
    continue;
  }
  const poolName = f.endsWith(".sample.json") ? "sample" : "real";
  let foundAny = false;
  for (const kind of ["persons", "relationships", "events", "sources"]) {
    if (Array.isArray(doc[kind])) {
      foundAny = true;
      for (const rec of doc[kind]) {
        if (!rec || typeof rec.id !== "string" || !rec.id) {
          err(`${f} (${kind})`, `record missing string id: ${JSON.stringify(rec).slice(0, 80)}`);
        } else {
          pools[poolName][kind].push({ ...rec, __file: f });
        }
      }
    }
  }
  if (!foundAny) err(f, "no persons/relationships/events/sources array found");
}

// ---- pass 2: id uniqueness + field checks ----
const idIndex = { sample: {}, real: {} }; // pool -> {type -> Map(id -> file)}
for (const poolName of ["sample", "real"]) {
  idIndex[poolName] = {};
  for (const kind of ["persons", "relationships", "events", "sources"]) {
    const map = new Map();
    idIndex[poolName][kind] = map;
    for (const rec of pools[poolName][kind]) {
      const where = `${rec.__file}#${rec.id}`;
      if (map.has(rec.id)) err(where, `duplicate id (also in ${map.get(rec.id)})`);
      map.set(rec.id, rec.__file);
      validateRec(where, kind, rec);
    }
  }
}

function validateRec(where, kind, rec) {
  const enumChk = (obj, field, set) => {
    if (obj[field] !== undefined && obj[field] !== null && !set.has(obj[field]))
      err(where, `${field}="${obj[field]}" not in vocabulary`);
  };
  const srcChk = (obj) => {
    if (obj.sources !== undefined) {
      if (!Array.isArray(obj.sources)) err(where, "sources must be an array");
      else for (const s of obj.sources)
        if (typeof s !== "string" || !s) err(where, `sources entry not a non-empty string: ${s}`);
    }
  };
  if (kind === "persons") {
    if (!rec.name || typeof rec.name !== "object") err(where, "person missing name object");
    else if (!rec.name.display && !rec.name.given) err(where, "person.name needs display or given");
    if (rec.sex !== undefined) enumChk(rec, "sex", SEX);
    for (const k of ["birth", "death"]) {
      const d = rec[k];
      if (d && typeof d === "object") {
        if (d.precision !== undefined) enumChk(d, "precision", PRECISION);
        if (d.confidence !== undefined) enumChk(d, "confidence", CONFIDENCE);
        if (d.date === undefined && d.precision === undefined && d.note === undefined && d.confidence === undefined)
          err(where, `${k} object has neither date, precision, note, nor confidence`);
      }
    }
    if (rec.confidence !== undefined) enumChk(rec, "confidence", CONFIDENCE);
    if (rec.status !== undefined) enumChk(rec, "status", PERSON_STATUS);
    if (rec.status === "ruled-out" && !rec.ruledOutReason)
      err(where, 'status "ruled-out" requires ruledOutReason');
    if (rec.living !== undefined && typeof rec.living !== "boolean")
      err(where, "living must be boolean");
    srcChk(rec);
  } else if (kind === "relationships") {
    enumChk(rec, "type", REL_TYPES);
    if (rec.type === "parent-child" && !rec.role) err(where, "parent-child edge needs role");
    if (rec.confidence !== undefined) enumChk(rec, "confidence", CONFIDENCE);
    if (rec.strength !== undefined) enumChk(rec, "strength", STRENGTH);
    if (rec.marriage && typeof rec.marriage === "object") {
      if (rec.marriage.precision !== undefined) enumChk(rec.marriage, "precision", PRECISION);
      if (rec.marriage.confidence !== undefined) enumChk(rec.marriage, "confidence", CONFIDENCE);
      if (rec.marriage.status !== undefined) enumChk(rec.marriage, "status", MARITAL_STATUS);
    }
    if (rec.conflict && typeof rec.conflict === "object") {
      if (!Array.isArray(rec.conflict.variants)) err(where, "conflict.variants must be an array");
      if (rec.conflict.status !== undefined) enumChk(rec.conflict, "status", CONFLICT_STATUS);
    }
    srcChk(rec);
  } else if (kind === "events") {
    enumChk(rec, "type", EVENT_TYPES);
    if (rec.precision !== undefined) enumChk(rec, "precision", PRECISION);
    if (rec.confidence !== undefined) enumChk(rec, "confidence", CONFIDENCE);
    if (rec.participants !== undefined) {
      if (!Array.isArray(rec.participants)) err(where, "participants must be an array");
      else for (const p of rec.participants) {
        if (!p || typeof p.person !== "string" || !p.person)
          err(where, `participant missing person id: ${JSON.stringify(p)}`);
        if (!p || typeof p.role !== "string" || !p.role)
          err(where, `participant missing role: ${JSON.stringify(p)}`);
      }
    }
    srcChk(rec);
  } else if (kind === "sources") {
    if (!rec.citation || typeof rec.citation !== "string")
      err(where, "source missing citation string");
    if (rec.kind !== undefined) enumChk(rec, "kind", SRC_KINDS);
  }
}

// ---- pass 3: referential integrity (within each pool) ----
for (const poolName of ["sample", "real"]) {
  const P = idIndex[poolName].persons;
  const S = idIndex[poolName].sources;
  for (const r of pools[poolName].relationships) {
    for (const side of ["from", "to"]) {
      if (typeof r[side] !== "string" || !r[side]) err(`${r.__file}#${r.id}`, `relationship.${side} missing`);
      else if (!P.has(r[side])) err(`${r.__file}#${r.id}`, `relationship.${side}="${r[side]}" not found in persons (${poolName} pool)`);
    }
    for (const s of r.sources || []) if (!S.has(s)) err(`${r.__file}#${r.id}`, `source ref "${s}" not found (${poolName} pool)`);
  }
  for (const e of pools[poolName].events) {
    for (const p of e.participants || [])
      if (p.person && !P.has(p.person)) err(`${e.__file}#${e.id}`, `event participant "${p.person}" not found in persons (${poolName} pool)`);
    for (const s of e.sources || []) if (!S.has(s)) err(`${e.__file}#${e.id}`, `source ref "${s}" not found (${poolName} pool)`);
  }
  for (const p of pools[poolName].persons)
    for (const s of p.sources || []) if (!S.has(s)) err(`${p.__file}#${p.id}`, `person source ref "${s}" not found (${poolName} pool)`);
}

// ---- report ----
for (const poolName of ["sample", "real"]) {
  const c = pools[poolName];
  console.log(
    `[${poolName}] persons=${c.persons.length} relationships=${c.relationships.length} events=${c.events.length} sources=${c.sources.length}`
  );
}
if (errors.length) {
  console.error(`\nFAIL — ${errors.length} error(s):`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log("\nPASS — all data files valid.");
process.exit(0);