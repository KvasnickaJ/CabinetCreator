#!/bin/sh
set -eu
CHECK_MODE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK_MODE=1 ;;
    --help|-h) echo "Usage: sh refresh_progress.sh [--check]"; exit 0 ;;
    *) echo "[refresh_progress] ERROR: Unknown argument '$1'" >&2; exit 2 ;;
  esac
  shift
done

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

CORE_JS='
const VALID_STATUS = Object.assign(Object.create(null), { pending: 1, in_progress: 1, passed: 1, awaiting_human: 1, needs_amendment: 1, blocked: 1 });
const VALID_TIER = Object.assign(Object.create(null), { Heavy: 1, Balanced: 1, Fast: 1 });
const VALID_EFFORT = Object.assign(Object.create(null), { Min: 1, Medium: 1, Max: 1 });
const VALID_OUTCOME = Object.assign(Object.create(null), { passed: 1, awaiting_human: 1, blocked: 1, needs_amendment: 1 });
const VALID_PLAN_STATE = Object.assign(Object.create(null), { staged: 1, complete: 1 });
const VALID_DOMAIN = Object.assign(Object.create(null), { software: 1, hardware: 1, firmware: 1, mixed: 1 });
const KEYS = ["ai_credits", "tokens_in", "tokens_out", "tokens_total", "ai_minutes", "human_minutes"];
const DEC_KEYS = Object.assign(Object.create(null), { ai_credits: 1, ai_minutes: 1, human_minutes: 1 });
const DEC_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function hasKey(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}
function isPlainObj(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function fmtVal(v) {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") { try { return JSON.stringify(v); } catch (e) {} }
  return String(v);
}
function readJson(p, d) {
  if (!io.existsFile(p)) return d;
  let parsed;
  try { parsed = JSON.parse(io.readText(p)); }
  catch (e) { throw new Error("Invalid JSON in " + p + ": " + e.message); }
  if (!isPlainObj(parsed)) {
    throw new Error("Expected JSON object in " + p);
  }
  return parsed;
}
function checkSchemaVersion(obj, label, warnings) {
  if (!hasKey(obj, "schema_version")) return;
  const sv = obj.schema_version;
  if (typeof sv !== "number" || !Number.isInteger(sv) || (sv !== 1 && sv !== 2)) {
    warnings.push(label + ": unsupported schema_version \x27" + fmtVal(sv) + "\x27 (expected 1 or 2)");
  }
}
function numOrNull(v) {
  if (v === null || v === undefined || typeof v === "boolean" || typeof v === "object") return null;
  if (typeof v === "string") {
    const s = v.trim();
    if (!s || !DEC_RE.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function nonNegOrNull(v, label, warnings) {
  const n = numOrNull(v);
  if (n === null) {
    if (warnings && v !== undefined && v !== null) warnings.push(label + ": invalid number \x27" + fmtVal(v) + "\x27 ignored");
    return null;
  }
  if (n < 0) {
    if (warnings) warnings.push(label + ": negative value \x27" + fmtVal(v) + "\x27 ignored");
    return null;
  }
  return n === 0 ? 0 : n;
}
function effTok(t) {
  const tot = nonNegOrNull(t.tokens_total);
  if (tot !== null) return tot;
  const tIn = nonNegOrNull(t.tokens_in), tOut = nonNegOrNull(t.tokens_out);
  return (tIn !== null || tOut !== null) ? (tIn || 0) + (tOut || 0) : null;
}
function round2(n) {
  if (!Number.isFinite(n) || Math.abs(n) >= 1e14) return n === 0 ? 0 : n;
  const s = n < 0 ? -1 : 1;
  const r = Math.round((Math.abs(n) + 1e-9) * 100) / 100;
  return r === 0 ? 0 : s * r;
}
function isReservedDir(name) {
  return !name || name.startsWith(".") || name === "scripts" || name === "assets" || name === "handovers" || /^part-/i.test(name);
}
function hasSubplanContent(dirPath, depth) {
  if (depth > 12 || !io.existsDir(dirPath)) return false;
  if (io.existsFile(dirPath + "/project.json") || io.existsFile(dirPath + "/plan.md")) return true;
  const subs = io.listDirs(dirPath);
  for (const d of subs) {
    if (/^part-/i.test(d)) return true;
    if (!isReservedDir(d) && hasSubplanContent(dirPath + "/" + d, depth + 1)) return true;
  }
  return false;
}
function encodeToken(subRel) {
  return subRel ? subRel.replace(/\//g, "__") : "__root__";
}
function decodeToken(tok) {
  return tok === "__root__" ? "" : tok.replace(/__/g, "/");
}
function resolveDep(dep, currentSub) {
  if (typeof dep !== "string") return null;
  const s = dep.trim();
  if (!s) return null;
  const idx = s.indexOf(":");
  if (idx !== -1) {
    if (s.indexOf(":", idx + 1) !== -1) return null;
    const dSub = s.slice(0, idx);
    const dPart = s.slice(idx + 1);
    if (!dPart) return null;
    return dSub ? (dSub + ":" + dPart) : dPart;
  }
  return currentSub ? (currentSub + ":" + s) : s;
}
function sumTotalsFromParts(parts) {
  const out = Object.create(null);
  for (const k of KEYS) {
    const vals = parts.map(p => (k === "tokens_total" ? effTok(p.totals || {}) : nonNegOrNull((p.totals || {})[k]))).filter(v => v !== null);
    if (!vals.length) out[k] = null;
    else {
      const s = vals.reduce((a, b) => a + b, 0);
      out[k] = DEC_KEYS[k] ? round2(s) : s;
    }
  }
  return out;
}
function main(root, checkMode) {
  const baseName = root.split(/[/\\]/).filter(Boolean).pop() || "project";
  const project = readJson(root + "/project.json", { schema_version: 1, project_slug: baseName, project_name: baseName });
  const warnings = [], partsMap = Object.create(null), partPathByQid = Object.create(null), partRecords = [], partList = [], inProgressBySub = Object.create(null);
  checkSchemaVersion(project, "project.json", warnings);
  if (!hasKey(project, "schema_version")) project.schema_version = 1;
  const rawSlug = typeof project.project_slug === "string" ? project.project_slug.trim() : "";
  if (rawSlug && rawSlug !== baseName) {
    warnings.push("project.json: project_slug \x27" + rawSlug + "\x27 does not match folder \x27" + baseName + "\x27");
  }
  project.project_slug = rawSlug || baseName;
  const rawName = typeof project.project_name === "string" ? project.project_name.trim() : "";
  project.project_name = rawName || project.project_slug;

  function processPart(nodeDir, relPath, dir) {
    const pPrefix = relPath ? (relPath + "/" + dir) : dir;
    const rawP = readJson(nodeDir + "/" + dir + "/status.json", {});
    const rawPid = rawP.part_id;
    const pid = (typeof rawPid === "string" && rawPid.trim()) ? rawPid.trim() : dir;
    const qid = relPath ? (relPath + ":" + pid) : pid;
    if (rawPid !== pid || pid !== dir) {
      warnings.push(pPrefix + ": part_id \x27" + fmtVal(rawPid) + "\x27 does not match folder \x27" + dir + "\x27");
    }
    if (!io.existsFile(nodeDir + "/" + dir + "/" + dir + ".md")) {
      warnings.push(pPrefix + ": missing spec file \x27" + pPrefix + "/" + dir + ".md\x27");
    }
    if (hasKey(partsMap, qid)) {
      warnings.push(pPrefix + ": duplicate part_id \x27" + qid + "\x27 (collides with \x27" + partPathByQid[qid] + "\x27)");
      return null;
    }
    partPathByQid[qid] = pPrefix;
    checkSchemaVersion(rawP, qid, warnings);
    if (typeof rawP.status !== "string" || !VALID_STATUS[rawP.status]) warnings.push(qid + ": invalid status \x27" + fmtVal(rawP.status) + "\x27");
    if (typeof rawP.tier !== "string" || !VALID_TIER[rawP.tier]) warnings.push(qid + ": invalid tier \x27" + fmtVal(rawP.tier) + "\x27");
    if (typeof rawP.effort !== "string" || !VALID_EFFORT[rawP.effort]) warnings.push(qid + ": invalid effort \x27" + fmtVal(rawP.effort) + "\x27");
    if (rawP.status === "in_progress") {
      const sKey = relPath || "<root>";
      if (!inProgressBySub[sKey]) inProgressBySub[sKey] = [];
      inProgressBySub[sKey].push(qid);
    }
    if (rawP.status === "passed" && (typeof rawP.verified_cmd !== "string" || !rawP.verified_cmd.trim())) {
      warnings.push(qid + ": status is \x27passed\x27 but verified_cmd is missing");
    }

    const rawHrs = rawP.est_human_hours;
    let hrs = nonNegOrNull(rawHrs, qid + ".est_human_hours", warnings);
    if (rawHrs === undefined || rawHrs === null) {
      warnings.push(qid + ": missing est_human_hours (expected > 0)");
      hrs = 0;
    } else {
      const hrsR = hrs === null ? 0 : round2(hrs);
      if (hrs !== null && hrsR <= 0) {
        warnings.push(qid + ": est_human_hours must be >= 0.01 (got " + hrs + ")");
      }
      hrs = hrsR;
    }

    let hasPassedAtt = false, latestAttNum = 0, latestOutcome = null;
    if (rawP.attempts !== undefined && rawP.attempts !== null) {
      if (!Array.isArray(rawP.attempts)) {
        warnings.push(qid + ": attempts must be an array");
      } else {
        const seenAtt = Object.create(null);
        for (let i = 0; i < rawP.attempts.length; i++) {
          const a = rawP.attempts[i], ap = qid + ".attempts[" + i + "]";
          if (!isPlainObj(a)) {
            warnings.push(ap + ": must be an object");
            continue;
          }
          if (typeof a.attempt !== "number" || !Number.isInteger(a.attempt) || a.attempt < 1) {
            warnings.push(ap + ": invalid attempt number \x27" + fmtVal(a.attempt) + "\x27");
          } else {
            if (seenAtt[String(a.attempt)]) {
              warnings.push(ap + ": duplicate attempt number \x27" + a.attempt + "\x27");
            } else {
              seenAtt[String(a.attempt)] = 1;
            }
            if (a.attempt >= latestAttNum) {
              latestAttNum = a.attempt;
              latestOutcome = a.outcome;
            }
          }
          if (typeof a.outcome !== "string" || !VALID_OUTCOME[a.outcome]) {
            warnings.push(ap + ": invalid outcome \x27" + fmtVal(a.outcome) + "\x27");
          } else if (a.outcome === "passed") {
            hasPassedAtt = true;
          }
          if (typeof a.timestamp !== "string" || !a.timestamp.trim()) {
            warnings.push(ap + ": missing or invalid timestamp");
          }
          const aMetrics = Object.create(null);
          for (const k of KEYS) aMetrics[k] = nonNegOrNull(a[k], ap + "." + k, warnings);
          const aSplit = (aMetrics.tokens_in || 0) + (aMetrics.tokens_out || 0);
          if (aMetrics.tokens_total !== null && (aMetrics.tokens_in !== null || aMetrics.tokens_out !== null) && aMetrics.tokens_total < aSplit - 1e-9) {
            warnings.push(ap + ": tokens_total (" + aMetrics.tokens_total + ") < tokens_in + tokens_out (" + aSplit + ")");
          }
        }
      }
    }
    const attValidShape = rawP.attempts === undefined || rawP.attempts === null || Array.isArray(rawP.attempts);
    if (rawP.status === "passed" && attValidShape) {
      if (!hasPassedAtt) {
        warnings.push(qid + ": status is \x27passed\x27 but no attempt has outcome \x27passed\x27");
      } else if (latestAttNum > 0 && latestOutcome !== "passed") {
        warnings.push(qid + ": status is \x27passed\x27 but latest attempt #" + latestAttNum + " has outcome \x27" + fmtVal(latestOutcome) + "\x27");
      }
    }
    if (rawP.status === "pending" && typeof rawP.verified_cmd === "string" && rawP.verified_cmd.trim()) {
      warnings.push(qid + ": status is \x27pending\x27 but verified_cmd is still set");
    }
    if (rawP.status === "pending" && Array.isArray(rawP.handover_ids) && rawP.handover_ids.length > 0) {
      warnings.push(qid + ": status is \x27pending\x27 but handover_ids is non-empty");
    }
    const partFiles = io.listFiles(nodeDir + "/" + dir).slice().sort();
    const upstreamFixFiles = partFiles.filter(fn => /^UPSTREAM_FIX-.*\.md$/.test(fn));
    if (typeof rawP.status === "string" && VALID_STATUS[rawP.status] && rawP.status !== "needs_amendment") {
      for (const fn of upstreamFixFiles) {
        warnings.push(pPrefix + "/" + fn + ": unresolved UPSTREAM_FIX file while status is \x27" + rawP.status + "\x27");
      }
    }
    if (rawP.status === "needs_amendment" && upstreamFixFiles.length === 0) {
      warnings.push(qid + ": status is \x27needs_amendment\x27 but no UPSTREAM_FIX-*.md file exists");
    }

    let rawTot = {};
    if (rawP.totals !== undefined && rawP.totals !== null) {
      if (!isPlainObj(rawP.totals)) {
        warnings.push(qid + ": totals must be an object");
      } else {
        rawTot = rawP.totals;
      }
    }
    const cleanTot = Object.create(null);
    for (const k of KEYS) {
      const v = nonNegOrNull(rawTot[k], qid + ".totals." + k, warnings);
      cleanTot[k] = (v !== null && DEC_KEYS[k]) ? round2(v) : v;
    }
    const splitSum = (cleanTot.tokens_in || 0) + (cleanTot.tokens_out || 0);
    if (cleanTot.tokens_total !== null && (cleanTot.tokens_in !== null || cleanTot.tokens_out !== null) && cleanTot.tokens_total < splitSum - 1e-9) {
      warnings.push(qid + ": totals.tokens_total (" + cleanTot.tokens_total + ") < tokens_in + tokens_out (" + splitSum + ")");
    }

    const copyP = Object.assign({}, rawP, { part_id: pid, subplan: relPath || null, qualified_id: qid, est_human_hours: hrs, totals: cleanTot });
    partsMap[qid] = copyP;
    partList.push(copyP);
    partRecords.push({ dir: dir, subplan: relPath, qid: qid, partDirPath: nodeDir + "/" + dir, part: copyP });
    return copyP;
  }

  function walkNode(dirPath, relPath, parentDecl, hasDiskDir) {
    const label = relPath ? (relPath + "/project.json") : "project.json";
    const hasDiskProj = hasDiskDir && io.existsFile(dirPath + "/project.json");
    let diskCfg = null;
    if (hasDiskProj) {
      diskCfg = (relPath === "") ? project : readJson(dirPath + "/project.json", {});
      if (relPath !== "") checkSchemaVersion(diskCfg, label, warnings);
    }
    const cfg = diskCfg || parentDecl || {};
    const rawPs = cfg.plan_state;
    let planState = hasDiskProj ? "complete" : "staged";
    if (rawPs !== undefined && rawPs !== null) {
      if (typeof rawPs !== "string" || !VALID_PLAN_STATE[rawPs]) {
        warnings.push(label + ": invalid plan_state \x27" + fmtVal(rawPs) + "\x27 (expected staged or complete)");
      } else {
        planState = rawPs;
      }
    }
    let domain = null;
    const rawDom = hasKey(cfg, "domain") ? cfg.domain : (parentDecl ? parentDecl.domain : null);
    if (rawDom !== undefined && rawDom !== null) {
      if (typeof rawDom !== "string" || !VALID_DOMAIN[rawDom]) {
        warnings.push(label + ": invalid domain \x27" + fmtVal(rawDom) + "\x27");
      } else {
        domain = rawDom;
      }
    }
    let budgetHrs = null;
    if (hasKey(cfg, "est_budget_hours") && cfg.est_budget_hours !== undefined && cfg.est_budget_hours !== null) {
      const b = nonNegOrNull(cfg.est_budget_hours, label + ".est_budget_hours", warnings);
      if (b !== null) {
        const bR = round2(b);
        if (bR <= 0) warnings.push(label + ": est_budget_hours must be >= 0.01 (got " + b + ")");
        else budgetHrs = bR;
      }
    }
    let declSubs = Object.create(null);
    const rawSubs = (diskCfg && hasKey(diskCfg, "subplans")) ? diskCfg.subplans : (parentDecl ? parentDecl.subplans : null);
    if (rawSubs !== undefined && rawSubs !== null) {
      if (!isPlainObj(rawSubs)) {
        warnings.push(label + ": subplans must be an object");
      } else {
        declSubs = rawSubs;
      }
    }
    const rawTitle = (typeof cfg.title === "string" && cfg.title.trim()) ? cfg.title.trim()
      : ((typeof cfg.project_name === "string" && cfg.project_name.trim()) ? cfg.project_name.trim()
      : (parentDecl && typeof parentDecl.title === "string" && parentDecl.title.trim() ? parentDecl.title.trim()
      : (relPath ? relPath.split("/").pop() : project.project_name)));

    const directParts = [];
    const diskSubMap = Object.create(null);
    if (hasDiskDir) {
      const rawDirs = io.listDirs(dirPath).slice().sort();
      for (const d of rawDirs) {
        if (/^part-/i.test(d) && !/^part-(\d{2,})$/.test(d)) {
          warnings.push((relPath ? relPath + "/" + d : d) + ": invalid part folder name (expected part-XX with 2+ digits and no suffix)");
        }
      }
      const allPartDirs = rawDirs
        .map(d => ({ d: d, m: d.match(/^part-(\d{2,})$/) }))
        .filter(x => x.m)
        .sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
      for (const x of allPartDirs) {
        const pPath = relPath ? (relPath + "/" + x.d) : x.d;
        if (io.existsFile(dirPath + "/" + x.d + "/status.json")) {
          const pObj = processPart(dirPath, relPath, x.d);
          if (pObj) directParts.push(pObj);
        } else {
          warnings.push(pPath + ": directory missing status.json (skipped)");
        }
      }
      for (const d of rawDirs) {
        if (isReservedDir(d)) continue;
        const subPath = dirPath + "/" + d;
        const declared = hasKey(declSubs, d);
        if (declared || io.existsFile(subPath + "/project.json") || io.existsFile(subPath + "/plan.md") || hasSubplanContent(subPath, 1)) {
          diskSubMap[d] = 1;
        }
      }
    }

    const childNames = [];
    const seenChild = Object.create(null);
    for (const k of Object.keys(declSubs)) {
      if (!k || k.indexOf("/") !== -1 || k.indexOf("\\") !== -1 || isReservedDir(k)) {
        warnings.push(label + ": invalid declared subplan key \x27" + fmtVal(k) + "\x27");
        continue;
      }
      if (k.indexOf("__") !== -1) {
        warnings.push(label + ": subplan name \x27" + k + "\x27 must not contain \x27__\x27");
      }
      if (!seenChild[k]) { seenChild[k] = 1; childNames.push(k); }
    }
    for (const d of Object.keys(diskSubMap).sort()) {
      if (d.indexOf("__") !== -1) {
        warnings.push((relPath ? relPath + "/" + d : d) + ": subplan folder name must not contain \x27__\x27");
      }
      if (!seenChild[d]) { seenChild[d] = 1; childNames.push(d); }
    }

    const children = [];
    const nodeAllParts = directParts.slice();
    for (const cname of childNames) {
      const subRel = relPath ? (relPath + "/" + cname) : cname;
      const subDirPath = dirPath + "/" + cname;
      const childDisk = hasDiskDir && !!diskSubMap[cname];
      const childDecl = hasKey(declSubs, cname) && isPlainObj(declSubs[cname]) ? declSubs[cname] : null;
      if (hasKey(declSubs, cname) && declSubs[cname] !== null && !isPlainObj(declSubs[cname])) {
        warnings.push(label + ".subplans." + cname + ": must be an object");
      }
      if (childDisk) {
        if (!io.existsFile(subDirPath + "/plan.md")) warnings.push(subRel + ": missing subplan plan.md");
        if (!io.existsFile(subDirPath + "/project.json")) warnings.push(subRel + ": missing subplan project.json");
      }
      const childRes = walkNode(subDirPath, subRel, childDecl, childDisk);
      children.push(childRes.node);
      for (const cp of childRes.parts) nodeAllParts.push(cp);
    }

    const isUndecomposed = !hasDiskDir || (directParts.length === 0 && children.length === 0);
    if (relPath !== "" && hasDiskDir && planState === "complete" && directParts.length === 0 && children.length === 0) {
      warnings.push(relPath + ": subplan has plan_state \x27complete\x27 but contains no parts or child subplans");
    }
    for (const ch of children) {
      if (planState === "complete" && ch.is_staged) {
        warnings.push(label + ": plan_state is \x27complete\x27 while subplan \x27" + ch.path + "\x27 is staged/undecomposed");
      }
    }

    const directHrs = directParts.reduce((s, p) => s + p.est_human_hours, 0);
    const childrenHrs = children.reduce((s, c) => s + c.total_est_human_hours, 0);
    const definedHrs = directHrs + childrenHrs;
    const isNodeStaged = (planState === "staged") || (relPath !== "" && isUndecomposed) || children.some(c => c.is_staged);
    const ownUnplanned = ((planState === "staged" || (relPath !== "" && isUndecomposed)) && budgetHrs !== null && budgetHrs > definedHrs)
      ? round2(budgetHrs - definedHrs) : 0;
    const totalHrs = round2(definedHrs + ownUnplanned);
    const unplannedTotal = round2(ownUnplanned + children.reduce((s, c) => s + c.unplanned_reserved_hours, 0));
    const directPassed = directParts.filter(p => p.status === "passed");
    const passedHrs = round2(directPassed.reduce((s, p) => s + p.est_human_hours, 0) + children.reduce((s, c) => s + c.passed_est_human_hours, 0));
    const totalParts = directParts.length + children.reduce((s, c) => s + c.total_parts, 0);
    const passedParts = directPassed.length + children.reduce((s, c) => s + c.passed_parts, 0);
    const awaitingParts = directParts.filter(p => p.status === "awaiting_human").length + children.reduce((s, c) => s + c.awaiting_human_parts, 0);
    const rawPct = totalHrs > 0 ? (passedHrs / totalHrs) * 100 : (totalParts > 0 ? (passedParts / totalParts) * 100 : 0);
    let pct = round2(rawPct);
    if ((passedParts < totalParts || isNodeStaged) && pct >= 100) pct = 99.99;

    const nodeObj = {
      path: relPath,
      key: relPath ? relPath.split("/").pop() : "",
      title: rawTitle,
      domain: domain,
      plan_state: planState,
      is_staged: isNodeStaged,
      undecomposed: relPath !== "" ? isUndecomposed : false,
      est_budget_hours: budgetHrs,
      unplanned_reserved_hours: unplannedTotal,
      total_parts: totalParts,
      passed_parts: passedParts,
      awaiting_human_parts: awaitingParts,
      total_est_human_hours: totalHrs,
      passed_est_human_hours: passedHrs,
      progress_pct: pct,
      totals: sumTotalsFromParts(nodeAllParts),
      children: children
    };
    return { node: nodeObj, parts: nodeAllParts };
  }

  const rootTree = walkNode(root, "", null, true).node;

  for (const sKey of Object.keys(inProgressBySub).sort()) {
    if (inProgressBySub[sKey].length > 1) {
      warnings.push("Multiple Parts have status \x27in_progress\x27 in \x27" + sKey + "\x27 (" + inProgressBySub[sKey].join(", ") + "); strictly sequential execution allows at most one per leaf subplan");
    }
  }

  for (const rec of partRecords) {
    const dir = rec.dir, p = rec.part, qid = rec.qid, sPath = rec.subplan;
    if (p.depends_on !== undefined && p.depends_on !== null && !Array.isArray(p.depends_on)) {
      warnings.push(qid + ": depends_on must be an array");
    } else {
      for (const dep of (Array.isArray(p.depends_on) ? p.depends_on : [])) {
        const targetDep = resolveDep(dep, sPath);
        if (!targetDep || !hasKey(partsMap, targetDep)) {
          warnings.push(qid + ": unknown depends_on \x27" + fmtVal(dep) + "\x27");
        } else if ((p.status === "passed" || p.status === "in_progress" || p.status === "awaiting_human" || p.status === "blocked" || p.status === "needs_amendment") && partsMap[targetDep].status !== "passed") {
          warnings.push(qid + ": status is \x27" + p.status + "\x27 while dependency \x27" + targetDep + "\x27 is \x27" + fmtVal(partsMap[targetDep].status) + "\x27");
        }
      }
    }
    if (p.handover_ids !== undefined && p.handover_ids !== null) {
      if (!Array.isArray(p.handover_ids)) {
        warnings.push(qid + ": handover_ids must be an array");
      } else {
        const seenH = Object.create(null);
        const srcM = p.part_id.match(/^part-(\d{2,})$/);
        const srcDigits = srcM ? srcM[1] : null;
        for (const hid of p.handover_ids) {
          if (typeof hid !== "string" || !hid.trim()) {
            warnings.push(qid + ": invalid handover_id \x27" + fmtVal(hid) + "\x27");
            continue;
          }
          if (hid.endsWith(".md")) {
            warnings.push(qid + ": handover_id \x27" + hid + "\x27 must not include .md extension");
            continue;
          }
          if (seenH[hid]) {
            warnings.push(qid + ": duplicate handover_id \x27" + hid + "\x27");
            continue;
          }
          seenH[hid] = 1;
          const hm = hid.match(/^HO-P(\d{2,})-to-P(\d{2,})-([^/\\]+)$/);
          const cm = hm ? null : hid.match(/^HO-(.+?)-P(\d{2,})-to-(.+?)-P(\d{2,})-([^/\\]+)$/);
          let targetQid = null;
          if (hm) {
            if (srcDigits && hm[1] !== srcDigits) {
              warnings.push(qid + ": handover_id \x27" + hid + "\x27 source \x27P" + hm[1] + "\x27 does not match \x27" + qid + "\x27");
            }
            const tPart = "part-" + hm[2];
            targetQid = sPath ? (sPath + ":" + tPart) : tPart;
          } else if (cm) {
            const expSrcTok = encodeToken(sPath);
            if (cm[1] !== expSrcTok) {
              warnings.push(qid + ": handover_id \x27" + hid + "\x27 source subplan \x27" + cm[1] + "\x27 does not match \x27" + expSrcTok + "\x27");
            }
            if (srcDigits && cm[2] !== srcDigits) {
              warnings.push(qid + ": handover_id \x27" + hid + "\x27 source \x27P" + cm[2] + "\x27 does not match \x27" + qid + "\x27");
            }
            const dstSub = decodeToken(cm[3]);
            const tPart = "part-" + cm[4];
            targetQid = dstSub ? (dstSub + ":" + tPart) : tPart;
          } else {
            warnings.push(qid + ": invalid handover_id format \x27" + hid + "\x27");
            continue;
          }
          if (targetQid === qid) {
            warnings.push(qid + ": handover_id \x27" + hid + "\x27 targets self (\x27" + targetQid + "\x27)");
          }
          if (!hasKey(partsMap, targetQid)) {
            warnings.push(qid + ": handover_id \x27" + hid + "\x27 targets unknown part \x27" + targetQid + "\x27");
          } else if (!io.existsFile(root + "/" + partPathByQid[targetQid] + "/handovers/" + hid + ".md")) {
            warnings.push(qid + ": missing handover file \x27" + partPathByQid[targetQid] + "/handovers/" + hid + ".md\x27");
          }
        }
      }
    }
    const hFiles = io.listFiles(rec.partDirPath + "/handovers").filter(f => f.endsWith(".md")).sort();
    for (const fn of hFiles) {
      const hid = fn.slice(0, -3);
      const relFn = (sPath ? sPath + "/" : "") + dir + "/handovers/" + fn;
      const fm = hid.match(/^HO-P(\d{2,})-to-P(\d{2,})-([^/\\]+)$/);
      const cf = fm ? null : hid.match(/^HO-(.+?)-P(\d{2,})-to-(.+?)-P(\d{2,})-([^/\\]+)$/);
      let srcQid = null, dstQid = null;
      if (fm) {
        dstQid = sPath ? (sPath + ":part-" + fm[2]) : ("part-" + fm[2]);
        srcQid = sPath ? (sPath + ":part-" + fm[1]) : ("part-" + fm[1]);
      } else if (cf) {
        const dstSub = decodeToken(cf[3]), srcSub = decodeToken(cf[1]);
        dstQid = dstSub ? (dstSub + ":part-" + cf[4]) : ("part-" + cf[4]);
        srcQid = srcSub ? (srcSub + ":part-" + cf[2]) : ("part-" + cf[2]);
      } else {
        warnings.push(relFn + ": invalid handover filename format");
        continue;
      }
      if (dstQid !== qid) {
        warnings.push(relFn + ": target \x27" + dstQid + "\x27 does not match \x27" + qid + "\x27");
      }
      const srcObj = hasKey(partsMap, srcQid) ? partsMap[srcQid] : null;
      const srcHids = (srcObj && Array.isArray(srcObj.handover_ids)) ? srcObj.handover_ids : [];
      if (!srcObj || srcHids.indexOf(hid) === -1) {
        warnings.push(relFn + ": orphaned handover not listed in " + srcQid + ".handover_ids");
      }
    }
  }
  const state = Object.create(null);
  function dfs(node) {
    state[node] = 1;
    const nodeSub = partsMap[node].subplan || "";
    const deps = Array.isArray(partsMap[node].depends_on) ? partsMap[node].depends_on : [];
    for (const dep of deps) {
      const targetDep = resolveDep(dep, nodeSub);
      if (!targetDep || !hasKey(partsMap, targetDep)) continue;
      if (state[targetDep] === 1) warnings.push("Cycle detected in depends_on involving \x27" + node + "\x27 -> \x27" + targetDep + "\x27");
      else if (!state[targetDep]) dfs(targetDep);
    }
    state[node] = 2;
  }
  for (const qid of Object.keys(partsMap)) if (!state[qid]) dfs(qid);

  const stageNote = rootTree.is_staged ? " \u2014 staged" : "";
  if (checkMode) {
    const msg = warnings.length
      ? "[refresh_progress] CHECK FAILED: " + project.project_slug + ": " + warnings.length + " warning(s)"
      : "[refresh_progress] CHECK OK: " + project.project_slug + ": " + rootTree.passed_parts + "/" + rootTree.total_parts + " passed (" + rootTree.progress_pct.toFixed(2) + "%" + stageNote + ")";
    return { msg: msg, warnings: warnings };
  }

  const hasSubplans = rootTree.children.length > 0;
  const payload = Object.assign({}, project, {
    generated_at: new Date().toISOString().slice(0, 19) + "Z",
    summary: {
      total_parts: rootTree.total_parts,
      passed_parts: rootTree.passed_parts,
      awaiting_human_parts: rootTree.awaiting_human_parts,
      total_est_human_hours: rootTree.total_est_human_hours,
      passed_est_human_hours: rootTree.passed_est_human_hours,
      unplanned_reserved_hours: rootTree.unplanned_reserved_hours,
      progress_pct: rootTree.progress_pct,
      plan_state: rootTree.plan_state,
      is_staged: rootTree.is_staged,
      has_subplans: hasSubplans,
      totals: rootTree.totals,
      warnings: warnings
    },
    parts: partsMap
  });
  if (hasSubplans) payload.subplans = rootTree.children;

  const jsonStr = JSON.stringify(payload, null, 2);
  const dataHeader = "/* eslint-disable */\n/* prettier-ignore */\n// @ts-nocheck\n";
  io.writeText(root + "/status.json", jsonStr + "\n");
  io.writeText(root + "/progress-data.js", dataHeader + "window.__AI_WORKFLOW_DATA__ = " + jsonStr + ";\n");
  return { msg: "[refresh_progress] " + project.project_slug + ": " + rootTree.passed_parts + "/" + rootTree.total_parts + " passed (" + rootTree.progress_pct.toFixed(2) + "%" + stageNote + ")", warnings: warnings };
}
'

run_ps_fallback() {
  PS_PATH="$SCRIPT_DIR/refresh_progress.ps1"
  if command -v cygpath >/dev/null 2>&1; then
    PS_PATH="$(cygpath -w "$PS_PATH")"
  elif command -v wslpath >/dev/null 2>&1; then
    PS_PATH="$(wslpath -w "$PS_PATH")"
  fi
  if [ "$CHECK_MODE" -eq 1 ]; then
    exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PS_PATH" -Check
  else
    exec powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PS_PATH"
  fi
}

UNAME_S="$(uname -s 2>/dev/null || echo '')"
case "$UNAME_S" in
  MINGW*|MSYS*|CYGWIN*)
    if command -v powershell.exe >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/refresh_progress.ps1" ]; then
      run_ps_fallback
    fi
    if command -v cygpath >/dev/null 2>&1; then
      ROOT="$(cygpath -m "$ROOT")"
    fi
    ;;
esac

if command -v osascript >/dev/null 2>&1; then
  osascript -l JavaScript - "$ROOT" "$CORE_JS" "$CHECK_MODE" <<'EOF'
function run(argv) {
  ObjC.import("Foundation");
  ObjC.import("stdlib");
  const fm = $.NSFileManager.defaultManager;
  const io = {
    existsFile: function(p) { const d = Ref(); return fm.fileExistsAtPathIsDirectory(p, d) && !d[0]; },
    existsDir: function(p) { const d = Ref(); return fm.fileExistsAtPathIsDirectory(p, d) && !!d[0]; },
    listDirs: function(dir) {
      const items = ObjC.unwrap(fm.contentsOfDirectoryAtPathError(dir, null)) || [];
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const name = ObjC.unwrap(items[i]), d = Ref();
        if (fm.fileExistsAtPathIsDirectory(dir + "/" + name, d) && d[0]) out.push(name);
      }
      return out;
    },
    listFiles: function(dir) {
      const d = Ref();
      if (!fm.fileExistsAtPathIsDirectory(dir, d) || !d[0]) return [];
      const items = ObjC.unwrap(fm.contentsOfDirectoryAtPathError(dir, null)) || [];
      const out = [];
      for (let i = 0; i < items.length; i++) {
        const name = ObjC.unwrap(items[i]), fd = Ref();
        if (fm.fileExistsAtPathIsDirectory(dir + "/" + name, fd) && !fd[0]) out.push(name);
      }
      return out;
    },
    readText: function(p) {
      const s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
      if (!s || s.isNil()) throw new Error("Failed to read " + p);
      return ObjC.unwrap(s).replace(/^\uFEFF/, "");
    },
    writeText: function(p, txt) {
      if (!$(txt).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null)) throw new Error("Failed to write " + p);
    }
  };
  const checkMode = argv[2] === "1";
  const res = new Function("root", "checkMode", "io", argv[1] + "\nreturn main(root, checkMode);")(argv[0], checkMode, io);
  const stderr = $.NSFileHandle.fileHandleWithStandardError;
  for (const w of res.warnings) stderr.writeData($("[refresh_progress] WARNING: " + w + "\n").dataUsingEncoding($.NSUTF8StringEncoding));
  if (checkMode && res.warnings.length) {
    $.NSFileHandle.fileHandleWithStandardOutput.writeData($(res.msg + "\n").dataUsingEncoding($.NSUTF8StringEncoding));
    $.exit(1);
  }
  return res.msg;
}
EOF
elif command -v node >/dev/null 2>&1; then
  node -e '
    const fs = require("fs"), path = require("path");
    const io = {
      existsFile: p => { try { return fs.statSync(p).isFile(); } catch { return false; } },
      existsDir: p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
      listDirs: d => { try { return fs.readdirSync(d).filter(n => { try { return fs.statSync(path.join(d, n)).isDirectory(); } catch { return false; } }); } catch { return []; } },
      listFiles: d => { try { return fs.readdirSync(d).filter(n => { try { return fs.statSync(path.join(d, n)).isFile(); } catch { return false; } }); } catch { return []; } },
      readText: p => fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""),
      writeText: (p, t) => fs.writeFileSync(p, t, "utf8")
    };
    const checkMode = process.argv[3] === "1";
    const res = new Function("root", "checkMode", "io", process.argv[2] + "\nreturn main(root, checkMode);")(process.argv[1], checkMode, io);
    for (const w of res.warnings) console.warn("[refresh_progress] WARNING: " + w);
    console.log(res.msg);
    if (checkMode && res.warnings.length) process.exitCode = 1;
  ' "$ROOT" "$CORE_JS" "$CHECK_MODE"
elif command -v python3 >/dev/null 2>&1; then
  python3 - "$ROOT" "$CHECK_MODE" <<'PY'
import datetime, json, math, os, re, sys

VALID_STATUS = {"pending", "in_progress", "passed", "awaiting_human", "needs_amendment", "blocked"}
VALID_TIER = {"Heavy", "Balanced", "Fast"}
VALID_EFFORT = {"Min", "Medium", "Max"}
VALID_OUTCOME = {"passed", "awaiting_human", "blocked", "needs_amendment"}
VALID_PLAN_STATE = {"staged", "complete"}
VALID_DOMAIN = {"software", "hardware", "firmware", "mixed"}
KEYS = ["ai_credits", "tokens_in", "tokens_out", "tokens_total", "ai_minutes", "human_minutes"]
DEC_KEYS = {"ai_credits", "ai_minutes", "human_minutes"}
DEC_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")

def clean_num(n):
    return int(n) if isinstance(n, float) and n.is_integer() else n

def round2(n):
    if not math.isfinite(n) or abs(n) >= 1e14:
        return 0 if n == 0 else clean_num(n)
    s = -1 if n < 0 else 1
    r = s * (math.floor((abs(n) + 1e-9) * 100.0 + 0.5) / 100.0)
    return 0 if r == 0 else clean_num(r)

def is_int_num(v):
    if isinstance(v, bool):
        return False
    if isinstance(v, int):
        return True
    return isinstance(v, float) and math.isfinite(v) and v.is_integer()

def fmt_val(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (dict, list)):
        try:
            return json.dumps(v, ensure_ascii=False, separators=(",", ":"))
        except (TypeError, ValueError):
            pass
    return str(v)

def _reject_json_const(c):
    raise ValueError(f"Invalid JSON constant '{c}'")

def read_json(path, default):
    if not os.path.isfile(path):
        return dict(default)
    with open(path, "r", encoding="utf-8-sig") as f:
        parsed = json.load(f, parse_constant=_reject_json_const)
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object in {path}")
    return parsed

def check_schema_version(obj, label, warnings):
    if "schema_version" not in obj:
        return
    sv = obj["schema_version"]
    if not is_int_num(sv) or int(sv) not in (1, 2):
        warnings.append(f"{label}: unsupported schema_version '{fmt_val(sv)}' (expected 1 or 2)")

def non_neg(val, label=None, warnings=None):
    if val is None or isinstance(val, (bool, list, dict)):
        if warnings is not None and val is not None:
            warnings.append(f"{label}: invalid number '{fmt_val(val)}' ignored")
        return None
    raw_val = val
    if isinstance(val, str):
        s = val.strip()
        if not s or not DEC_RE.match(s):
            if warnings is not None:
                warnings.append(f"{label}: invalid number '{raw_val}' ignored")
            return None
        val = s
    try:
        n = float(val)
    except (TypeError, ValueError, OverflowError):
        if warnings is not None:
            warnings.append(f"{label}: invalid number '{raw_val}' ignored")
        return None
    if not math.isfinite(n):
        if warnings is not None:
            warnings.append(f"{label}: invalid number '{raw_val}' ignored")
        return None
    if n < 0:
        if warnings is not None:
            warnings.append(f"{label}: negative value '{raw_val}' ignored")
        return None
    return clean_num(n)

def eff_tok(tot_obj):
    tot = non_neg(tot_obj.get("tokens_total"))
    if tot is not None:
        return tot
    t_in, t_out = non_neg(tot_obj.get("tokens_in")), non_neg(tot_obj.get("tokens_out"))
    return clean_num((t_in or 0) + (t_out or 0)) if (t_in is not None or t_out is not None) else None

def is_reserved_dir(name):
    return (not name) or name.startswith(".") or name in ("scripts", "assets", "handovers") or bool(re.match(r"^part-", name, re.I))

def has_subplan_content(dir_path, depth=0):
    if depth > 12 or not os.path.isdir(dir_path):
        return False
    if os.path.isfile(os.path.join(dir_path, "project.json")) or os.path.isfile(os.path.join(dir_path, "plan.md")):
        return True
    for name in os.listdir(dir_path):
        sub_p = os.path.join(dir_path, name)
        if not os.path.isdir(sub_p):
            continue
        if re.match(r"^part-", name, re.I):
            return True
        if not is_reserved_dir(name) and has_subplan_content(sub_p, depth + 1):
            return True
    return False

def encode_token(sub_rel):
    return sub_rel.replace("/", "__") if sub_rel else "__root__"

def decode_token(tok):
    return "" if tok == "__root__" else tok.replace("__", "/")

def resolve_dep(dep, current_sub):
    if not isinstance(dep, str):
        return None
    s = dep.strip()
    if not s:
        return None
    if ":" in s:
        parts = s.split(":")
        if len(parts) != 2 or not parts[1]:
            return None
        return f"{parts[0]}:{parts[1]}" if parts[0] else parts[1]
    return f"{current_sub}:{s}" if current_sub else s

def sum_totals_from_parts(parts):
    totals = {}
    for k in KEYS:
        vals = [eff_tok(p["totals"]) if k == "tokens_total" else non_neg(p["totals"].get(k)) for p in parts]
        vals = [v for v in vals if v is not None]
        if not vals:
            totals[k] = None
        else:
            s = sum(vals)
            totals[k] = round2(s) if k in DEC_KEYS else clean_num(s)
    return totals

root = sys.argv[1]
check_mode = sys.argv[2] == "1"
base_name = os.path.basename(root.rstrip("/\\")) or "project"
project = read_json(os.path.join(root, "project.json"), {"schema_version": 1, "project_slug": base_name, "project_name": base_name})
warnings, parts_map, part_path_by_qid, part_records, part_list, in_progress_by_sub = [], {}, {}, [], [], {}
check_schema_version(project, "project.json", warnings)
if "schema_version" not in project:
    project["schema_version"] = 1
raw_slug = project.get("project_slug")
raw_slug_clean = raw_slug.strip() if isinstance(raw_slug, str) else ""
if raw_slug_clean and raw_slug_clean != base_name:
    warnings.append(f"project.json: project_slug '{raw_slug_clean}' does not match folder '{base_name}'")
project["project_slug"] = raw_slug_clean or base_name
raw_name = project.get("project_name")
project["project_name"] = raw_name.strip() if isinstance(raw_name, str) and raw_name.strip() else project["project_slug"]

def process_part(node_dir, rel_path, d):
    p_prefix = f"{rel_path}/{d}" if rel_path else d
    raw_p = read_json(os.path.join(node_dir, d, "status.json"), {})
    raw_pid = raw_p.get("part_id")
    pid = raw_pid.strip() if isinstance(raw_pid, str) and raw_pid.strip() else d
    qid = f"{rel_path}:{pid}" if rel_path else pid
    if raw_pid != pid or pid != d:
        warnings.append(f"{p_prefix}: part_id '{fmt_val(raw_pid)}' does not match folder '{d}'")
    if not os.path.isfile(os.path.join(node_dir, d, f"{d}.md")):
        warnings.append(f"{p_prefix}: missing spec file '{p_prefix}/{d}.md'")
    if qid in parts_map:
        warnings.append(f"{p_prefix}: duplicate part_id '{qid}' (collides with '{part_path_by_qid[qid]}')")
        return None
    part_path_by_qid[qid] = p_prefix
    check_schema_version(raw_p, qid, warnings)
    if not isinstance(raw_p.get("status"), str) or raw_p.get("status") not in VALID_STATUS:
        warnings.append(f"{qid}: invalid status '{fmt_val(raw_p.get('status'))}'")
    if not isinstance(raw_p.get("tier"), str) or raw_p.get("tier") not in VALID_TIER:
        warnings.append(f"{qid}: invalid tier '{fmt_val(raw_p.get('tier'))}'")
    if not isinstance(raw_p.get("effort"), str) or raw_p.get("effort") not in VALID_EFFORT:
        warnings.append(f"{qid}: invalid effort '{fmt_val(raw_p.get('effort'))}'")
    if raw_p.get("status") == "in_progress":
        s_key = rel_path or "<root>"
        in_progress_by_sub.setdefault(s_key, []).append(qid)
    vcmd = raw_p.get("verified_cmd")
    if raw_p.get("status") == "passed" and (not isinstance(vcmd, str) or not vcmd.strip()):
        warnings.append(f"{qid}: status is 'passed' but verified_cmd is missing")
    raw_hrs = raw_p.get("est_human_hours")
    hrs = non_neg(raw_hrs, f"{qid}.est_human_hours", warnings)
    if raw_hrs is None:
        warnings.append(f"{qid}: missing est_human_hours (expected > 0)")
        hrs = 0
    else:
        hrs_r = 0 if hrs is None else round2(hrs)
        if hrs is not None and hrs_r <= 0:
            warnings.append(f"{qid}: est_human_hours must be >= 0.01 (got {hrs})")
        hrs = hrs_r

    raw_attempts = raw_p.get("attempts")
    has_passed_att, latest_att_num, latest_outcome = False, 0, None
    if raw_attempts is not None:
        if not isinstance(raw_attempts, list):
            warnings.append(f"{qid}: attempts must be an array")
        else:
            seen_att = set()
            for i, a in enumerate(raw_attempts):
                ap = f"{qid}.attempts[{i}]"
                if not isinstance(a, dict):
                    warnings.append(f"{ap}: must be an object")
                    continue
                att_num = a.get("attempt")
                if not is_int_num(att_num) or int(att_num) < 1:
                    warnings.append(f"{ap}: invalid attempt number '{fmt_val(att_num)}'")
                else:
                    att_key = int(att_num)
                    if att_key in seen_att:
                        warnings.append(f"{ap}: duplicate attempt number '{att_key}'")
                    else:
                        seen_att.add(att_key)
                    if att_key >= latest_att_num:
                        latest_att_num = att_key
                        latest_outcome = a.get("outcome")
                if not isinstance(a.get("outcome"), str) or a.get("outcome") not in VALID_OUTCOME:
                    warnings.append(f"{ap}: invalid outcome '{fmt_val(a.get('outcome'))}'")
                elif a.get("outcome") == "passed":
                    has_passed_att = True
                ts = a.get("timestamp")
                if not isinstance(ts, str) or not ts.strip():
                    warnings.append(f"{ap}: missing or invalid timestamp")
                a_metrics = {k: non_neg(a.get(k), f"{ap}.{k}", warnings) for k in KEYS}
                a_split = clean_num((a_metrics["tokens_in"] or 0) + (a_metrics["tokens_out"] or 0))
                if a_metrics["tokens_total"] is not None and (a_metrics["tokens_in"] is not None or a_metrics["tokens_out"] is not None) and a_metrics["tokens_total"] < a_split - 1e-9:
                    warnings.append(f"{ap}: tokens_total ({a_metrics['tokens_total']}) < tokens_in + tokens_out ({a_split})")
    if raw_p.get("status") == "passed" and (raw_attempts is None or isinstance(raw_attempts, list)):
        if not has_passed_att:
            warnings.append(f"{qid}: status is 'passed' but no attempt has outcome 'passed'")
        elif latest_att_num > 0 and latest_outcome != "passed":
            warnings.append(f"{qid}: status is 'passed' but latest attempt #{latest_att_num} has outcome '{fmt_val(latest_outcome)}'")
    if raw_p.get("status") == "pending" and isinstance(vcmd, str) and vcmd.strip():
        warnings.append(f"{qid}: status is 'pending' but verified_cmd is still set")
    if raw_p.get("status") == "pending" and isinstance(raw_p.get("handover_ids"), list) and len(raw_p.get("handover_ids")) > 0:
        warnings.append(f"{qid}: status is 'pending' but handover_ids is non-empty")
    part_path = os.path.join(node_dir, d)
    upstream_fix_files = [
        fn for fn in sorted(os.listdir(part_path))
        if re.match(r"^UPSTREAM_FIX-.*\.md$", fn) and os.path.isfile(os.path.join(part_path, fn))
    ]
    if isinstance(raw_p.get("status"), str) and raw_p.get("status") in VALID_STATUS and raw_p.get("status") != "needs_amendment":
        for fn in upstream_fix_files:
            warnings.append(f"{p_prefix}/{fn}: unresolved UPSTREAM_FIX file while status is '{raw_p.get('status')}'")
    if raw_p.get("status") == "needs_amendment" and not upstream_fix_files:
        warnings.append(f"{qid}: status is 'needs_amendment' but no UPSTREAM_FIX-*.md file exists")

    raw_tot_val = raw_p.get("totals")
    if raw_tot_val is not None and not isinstance(raw_tot_val, dict):
        warnings.append(f"{qid}: totals must be an object")
        raw_tot = {}
    else:
        raw_tot = raw_tot_val or {}
    clean_tot = {}
    for k in KEYS:
        v = non_neg(raw_tot.get(k), f"{qid}.totals.{k}", warnings)
        clean_tot[k] = round2(v) if (v is not None and k in DEC_KEYS) else v
    split_sum = clean_num((clean_tot["tokens_in"] or 0) + (clean_tot["tokens_out"] or 0))
    if clean_tot["tokens_total"] is not None and (clean_tot["tokens_in"] is not None or clean_tot["tokens_out"] is not None) and clean_tot["tokens_total"] < split_sum - 1e-9:
        warnings.append(f"{qid}: totals.tokens_total ({clean_tot['tokens_total']}) < tokens_in + tokens_out ({split_sum})")
    copy_p = dict(raw_p, part_id=pid, subplan=(rel_path or None), qualified_id=qid, est_human_hours=hrs, totals=clean_tot)
    parts_map[qid] = copy_p
    part_list.append(copy_p)
    part_records.append((d, rel_path, qid, part_path, copy_p))
    return copy_p

def walk_node(dir_path, rel_path, parent_decl, has_disk_dir):
    label = f"{rel_path}/project.json" if rel_path else "project.json"
    has_disk_proj = has_disk_dir and os.path.isfile(os.path.join(dir_path, "project.json"))
    disk_cfg = None
    if has_disk_proj:
        disk_cfg = project if rel_path == "" else read_json(os.path.join(dir_path, "project.json"), {})
        if rel_path != "":
            check_schema_version(disk_cfg, label, warnings)
    cfg = disk_cfg if disk_cfg is not None else (parent_decl or {})
    raw_ps = cfg.get("plan_state")
    plan_state = "complete" if has_disk_proj else "staged"
    if raw_ps is not None:
        if not isinstance(raw_ps, str) or raw_ps not in VALID_PLAN_STATE:
            warnings.append(f"{label}: invalid plan_state '{fmt_val(raw_ps)}' (expected staged or complete)")
        else:
            plan_state = raw_ps
    domain = None
    raw_dom = cfg.get("domain") if "domain" in cfg else (parent_decl.get("domain") if parent_decl else None)
    if raw_dom is not None:
        if not isinstance(raw_dom, str) or raw_dom not in VALID_DOMAIN:
            warnings.append(f"{label}: invalid domain '{fmt_val(raw_dom)}'")
        else:
            domain = raw_dom
    budget_hrs = None
    if cfg.get("est_budget_hours") is not None:
        b = non_neg(cfg.get("est_budget_hours"), f"{label}.est_budget_hours", warnings)
        if b is not None:
            b_r = round2(b)
            if b_r <= 0:
                warnings.append(f"{label}: est_budget_hours must be >= 0.01 (got {b})")
            else:
                budget_hrs = b_r
    decl_subs = {}
    raw_subs = disk_cfg.get("subplans") if (disk_cfg is not None and "subplans" in disk_cfg) else (parent_decl.get("subplans") if parent_decl else None)
    if raw_subs is not None:
        if not isinstance(raw_subs, dict):
            warnings.append(f"{label}: subplans must be an object")
        else:
            decl_subs = raw_subs
    raw_title = cfg.get("title") if isinstance(cfg.get("title"), str) and cfg.get("title").strip() else (
        cfg.get("project_name") if isinstance(cfg.get("project_name"), str) and cfg.get("project_name").strip() else (
            parent_decl.get("title") if (parent_decl and isinstance(parent_decl.get("title"), str) and parent_decl.get("title").strip()) else (
                rel_path.split("/")[-1] if rel_path else project["project_name"]
            )
        )
    )
    raw_title = raw_title.strip()

    direct_parts = []
    disk_sub_set = set()
    if has_disk_dir:
        raw_dirs = sorted([n for n in os.listdir(dir_path) if os.path.isdir(os.path.join(dir_path, n))])
        cand = []
        for name in raw_dirs:
            m = re.match(r"^part-(\d{2,})$", name)
            if m:
                cand.append((int(m.group(1)), name))
            elif re.match(r"^part-", name, re.I):
                p_name = f"{rel_path}/{name}" if rel_path else name
                warnings.append(f"{p_name}: invalid part folder name (expected part-XX with 2+ digits and no suffix)")
        for _, d in sorted(cand):
            p_name = f"{rel_path}/{d}" if rel_path else d
            if os.path.isfile(os.path.join(dir_path, d, "status.json")):
                p_obj = process_part(dir_path, rel_path, d)
                if p_obj is not None:
                    direct_parts.append(p_obj)
            else:
                warnings.append(f"{p_name}: directory missing status.json (skipped)")
        for d in raw_dirs:
            if is_reserved_dir(d):
                continue
            sub_p = os.path.join(dir_path, d)
            if (d in decl_subs) or os.path.isfile(os.path.join(sub_p, "project.json")) or os.path.isfile(os.path.join(sub_p, "plan.md")) or has_subplan_content(sub_p, 1):
                disk_sub_set.add(d)

    child_names = []
    seen_child = set()
    for k in decl_subs.keys():
        if not isinstance(k, str) or not k or "/" in k or "\\" in k or is_reserved_dir(k):
            warnings.append(f"{label}: invalid declared subplan key '{fmt_val(k)}'")
            continue
        if "__" in k:
            warnings.append(f"{label}: subplan name '{k}' must not contain '__'")
        if k not in seen_child:
            seen_child.add(k)
            child_names.append(k)
    for d in sorted(disk_sub_set):
        if "__" in d:
            s_name = f"{rel_path}/{d}" if rel_path else d
            warnings.append(f"{s_name}: subplan folder name must not contain '__'")
        if d not in seen_child:
            seen_child.add(d)
            child_names.append(d)

    children = []
    node_all_parts = list(direct_parts)
    for cname in child_names:
        sub_rel = f"{rel_path}/{cname}" if rel_path else cname
        sub_dir_path = os.path.join(dir_path, cname)
        child_disk = has_disk_dir and (cname in disk_sub_set)
        raw_cd = decl_subs.get(cname) if cname in decl_subs else None
        if cname in decl_subs and raw_cd is not None and not isinstance(raw_cd, dict):
            warnings.append(f"{label}.subplans.{cname}: must be an object")
            child_decl = None
        else:
            child_decl = raw_cd
        if child_disk:
            if not os.path.isfile(os.path.join(sub_dir_path, "plan.md")):
                warnings.append(f"{sub_rel}: missing subplan plan.md")
            if not os.path.isfile(os.path.join(sub_dir_path, "project.json")):
                warnings.append(f"{sub_rel}: missing subplan project.json")
        c_node, c_parts = walk_node(sub_dir_path, sub_rel, child_decl, child_disk)
        children.append(c_node)
        node_all_parts.extend(c_parts)

    is_undecomposed = (not has_disk_dir) or (len(direct_parts) == 0 and len(children) == 0)
    if rel_path != "" and has_disk_dir and plan_state == "complete" and len(direct_parts) == 0 and len(children) == 0:
        warnings.append(f"{rel_path}: subplan has plan_state 'complete' but contains no parts or child subplans")
    for ch in children:
        if plan_state == "complete" and ch["is_staged"]:
            warnings.append(f"{label}: plan_state is 'complete' while subplan '{ch['path']}' is staged/undecomposed")

    direct_hrs = sum(p["est_human_hours"] for p in direct_parts)
    children_hrs = sum(c["total_est_human_hours"] for c in children)
    defined_hrs = direct_hrs + children_hrs
    is_node_staged = (plan_state == "staged") or (rel_path != "" and is_undecomposed) or any(c["is_staged"] for c in children)
    own_unplanned = round2(budget_hrs - defined_hrs) if ((plan_state == "staged" or (rel_path != "" and is_undecomposed)) and budget_hrs is not None and budget_hrs > defined_hrs) else 0
    total_hrs = round2(defined_hrs + own_unplanned)
    unplanned_total = round2(own_unplanned + sum(c["unplanned_reserved_hours"] for c in children))
    direct_passed = [p for p in direct_parts if p.get("status") == "passed"]
    passed_hrs = round2(sum(p["est_human_hours"] for p in direct_passed) + sum(c["passed_est_human_hours"] for c in children))
    total_parts = len(direct_parts) + sum(c["total_parts"] for c in children)
    passed_parts = len(direct_passed) + sum(c["passed_parts"] for c in children)
    awaiting_parts = sum(1 for p in direct_parts if p.get("status") == "awaiting_human") + sum(c["awaiting_human_parts"] for c in children)
    raw_pct = (passed_hrs / total_hrs * 100.0) if total_hrs > 0 else ((passed_parts / total_parts * 100.0) if total_parts > 0 else 0.0)
    pct = round2(raw_pct)
    if (passed_parts < total_parts or is_node_staged) and pct >= 100.0:
        pct = 99.99

    node_obj = {
        "path": rel_path,
        "key": rel_path.split("/")[-1] if rel_path else "",
        "title": raw_title,
        "domain": domain,
        "plan_state": plan_state,
        "is_staged": is_node_staged,
        "undecomposed": is_undecomposed if rel_path != "" else False,
        "est_budget_hours": budget_hrs,
        "unplanned_reserved_hours": unplanned_total,
        "total_parts": total_parts,
        "passed_parts": passed_parts,
        "awaiting_human_parts": awaiting_parts,
        "total_est_human_hours": total_hrs,
        "passed_est_human_hours": passed_hrs,
        "progress_pct": pct,
        "totals": sum_totals_from_parts(node_all_parts),
        "children": children,
    }
    return node_obj, node_all_parts

root_tree, _ = walk_node(root, "", None, True)

for s_key in sorted(in_progress_by_sub.keys()):
    if len(in_progress_by_sub[s_key]) > 1:
        warnings.append(f"Multiple Parts have status 'in_progress' in '{s_key}' ({', '.join(in_progress_by_sub[s_key])}); strictly sequential execution allows at most one per leaf subplan")

for d_dir, s_path, qid, p_dir_path, p in part_records:
    deps = p.get("depends_on")
    if deps is not None and not isinstance(deps, list):
        warnings.append(f"{qid}: depends_on must be an array")
    else:
        for dep in (deps or []):
            t_dep = resolve_dep(dep, s_path)
            if not t_dep or t_dep not in parts_map:
                warnings.append(f"{qid}: unknown depends_on '{fmt_val(dep)}'")
            elif p.get("status") in ("passed", "in_progress", "awaiting_human", "blocked", "needs_amendment") and parts_map[t_dep].get("status") != "passed":
                warnings.append(f"{qid}: status is '{p.get('status')}' while dependency '{t_dep}' is '{fmt_val(parts_map[t_dep].get('status'))}'")
    hids = p.get("handover_ids")
    if hids is not None:
        if not isinstance(hids, list):
            warnings.append(f"{qid}: handover_ids must be an array")
        else:
            seen_h = set()
            src_m = re.match(r"^part-(\d{2,})$", p["part_id"])
            src_digits = src_m.group(1) if src_m else None
            for hid in hids:
                if not isinstance(hid, str) or not hid.strip():
                    warnings.append(f"{qid}: invalid handover_id '{fmt_val(hid)}'")
                    continue
                if hid.endswith(".md"):
                    warnings.append(f"{qid}: handover_id '{hid}' must not include .md extension")
                    continue
                if hid in seen_h:
                    warnings.append(f"{qid}: duplicate handover_id '{hid}'")
                    continue
                seen_h.add(hid)
                hm = re.match(r"^HO-P(\d{2,})-to-P(\d{2,})-([^/\\]+)$", hid)
                cm = None if hm else re.match(r"^HO-(.+?)-P(\d{2,})-to-(.+?)-P(\d{2,})-([^/\\]+)$", hid)
                target_qid = None
                if hm:
                    if src_digits and hm.group(1) != src_digits:
                        warnings.append(f"{qid}: handover_id '{hid}' source 'P{hm.group(1)}' does not match '{qid}'")
                    t_part = f"part-{hm.group(2)}"
                    target_qid = f"{s_path}:{t_part}" if s_path else t_part
                elif cm:
                    exp_src_tok = encode_token(s_path)
                    if cm.group(1) != exp_src_tok:
                        warnings.append(f"{qid}: handover_id '{hid}' source subplan '{cm.group(1)}' does not match '{exp_src_tok}'")
                    if src_digits and cm.group(2) != src_digits:
                        warnings.append(f"{qid}: handover_id '{hid}' source 'P{cm.group(2)}' does not match '{qid}'")
                    dst_sub = decode_token(cm.group(3))
                    t_part = f"part-{cm.group(4)}"
                    target_qid = f"{dst_sub}:{t_part}" if dst_sub else t_part
                else:
                    warnings.append(f"{qid}: invalid handover_id format '{hid}'")
                    continue
                if target_qid == qid:
                    warnings.append(f"{qid}: handover_id '{hid}' targets self ('{target_qid}')")
                if target_qid not in parts_map:
                    warnings.append(f"{qid}: handover_id '{hid}' targets unknown part '{target_qid}'")
                else:
                    t_rel = part_path_by_qid[target_qid]
                    if not os.path.isfile(os.path.join(root, t_rel, "handovers", hid + ".md")):
                        warnings.append(f"{qid}: missing handover file '{t_rel}/handovers/{hid}.md'")
    h_dir = os.path.join(p_dir_path, "handovers")
    if os.path.isdir(h_dir):
        for fn in sorted(os.listdir(h_dir)):
            if not fn.endswith(".md") or not os.path.isfile(os.path.join(h_dir, fn)):
                continue
            hid = fn[:-3]
            rel_fn = f"{s_path}/{d_dir}/handovers/{fn}" if s_path else f"{d_dir}/handovers/{fn}"
            fm = re.match(r"^HO-P(\d{2,})-to-P(\d{2,})-([^/\\]+)$", hid)
            cf = None if fm else re.match(r"^HO-(.+?)-P(\d{2,})-to-(.+?)-P(\d{2,})-([^/\\]+)$", hid)
            if fm:
                dst_qid = f"{s_path}:part-{fm.group(2)}" if s_path else f"part-{fm.group(2)}"
                src_qid = f"{s_path}:part-{fm.group(1)}" if s_path else f"part-{fm.group(1)}"
            elif cf:
                dst_sub, src_sub = decode_token(cf.group(3)), decode_token(cf.group(1))
                dst_qid = f"{dst_sub}:part-{cf.group(4)}" if dst_sub else f"part-{cf.group(4)}"
                src_qid = f"{src_sub}:part-{cf.group(2)}" if src_sub else f"part-{cf.group(2)}"
            else:
                warnings.append(f"{rel_fn}: invalid handover filename format")
                continue
            if dst_qid != qid:
                warnings.append(f"{rel_fn}: target '{dst_qid}' does not match '{qid}'")
            src_obj = parts_map.get(src_qid)
            src_hids = src_obj.get("handover_ids") if (src_obj and isinstance(src_obj.get("handover_ids"), list)) else []
            if not src_obj or hid not in src_hids:
                warnings.append(f"{rel_fn}: orphaned handover not listed in {src_qid}.handover_ids")

state = {}
def dfs(node):
    state[node] = 1
    node_sub = parts_map[node].get("subplan") or ""
    deps = parts_map[node].get("depends_on")
    for dep in (deps if isinstance(deps, list) else []):
        t_dep = resolve_dep(dep, node_sub)
        if not t_dep or t_dep not in parts_map:
            continue
        if state.get(t_dep) == 1:
            warnings.append(f"Cycle detected in depends_on involving '{node}' -> '{t_dep}'")
        elif not state.get(t_dep):
            dfs(t_dep)
    state[node] = 2

for qid in list(parts_map.keys()):
    if not state.get(qid):
        dfs(qid)

for w in warnings:
    sys.stderr.write(f"[refresh_progress] WARNING: {w}\n")

stage_note = " — staged" if root_tree["is_staged"] else ""
if check_mode:
    if warnings:
        print(f"[refresh_progress] CHECK FAILED: {project['project_slug']}: {len(warnings)} warning(s)")
        sys.exit(1)
    print(f"[refresh_progress] CHECK OK: {project['project_slug']}: {root_tree['passed_parts']}/{root_tree['total_parts']} passed ({root_tree['progress_pct']:.2f}%{stage_note})")
    sys.exit(0)

has_subplans = len(root_tree["children"]) > 0
payload = dict(project)
payload["generated_at"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
payload["summary"] = {
    "total_parts": root_tree["total_parts"],
    "passed_parts": root_tree["passed_parts"],
    "awaiting_human_parts": root_tree["awaiting_human_parts"],
    "total_est_human_hours": root_tree["total_est_human_hours"],
    "passed_est_human_hours": root_tree["passed_est_human_hours"],
    "unplanned_reserved_hours": root_tree["unplanned_reserved_hours"],
    "progress_pct": root_tree["progress_pct"],
    "plan_state": root_tree["plan_state"],
    "is_staged": root_tree["is_staged"],
    "has_subplans": has_subplans,
    "totals": root_tree["totals"],
    "warnings": warnings,
}
payload["parts"] = parts_map
if has_subplans:
    payload["subplans"] = root_tree["children"]

json_str = json.dumps(payload, indent=2, ensure_ascii=False, allow_nan=False)
data_header = "/* eslint-disable */\n/* prettier-ignore */\n// @ts-nocheck\n"
with open(os.path.join(root, "status.json"), "w", encoding="utf-8") as f:
    f.write(json_str + "\n")
with open(os.path.join(root, "progress-data.js"), "w", encoding="utf-8") as f:
    f.write(data_header + "window.__AI_WORKFLOW_DATA__ = " + json_str + ";\n")
print(f"[refresh_progress] {project['project_slug']}: {root_tree['passed_parts']}/{root_tree['total_parts']} passed ({root_tree['progress_pct']:.2f}%{stage_note})")
PY
elif command -v powershell.exe >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/refresh_progress.ps1" ]; then
  run_ps_fallback
else
  echo "[refresh_progress] ERROR: No supported runtime found (osascript, node, python3, or sibling refresh_progress.ps1 via powershell.exe)." >&2
  exit 1
fi
