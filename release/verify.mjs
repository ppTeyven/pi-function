// Score the frozen capability labels and the live direct-loadout protocol. Not shipped in the npm bundle.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CAPABILITIES } from "../function-menu.js";

const minPrecision = 0.8;
const maxLookups = 4;
const caseCount = 33;
const asset = name => new URL(name, import.meta.url);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function gate() {
  const bytes = readFileSync(asset("g3-g4-v1.json"));
  const sha = sha256(bytes);
  assert.equal(sha, readFileSync(asset("g3-g4-v1.sha256"), "utf8").trim(), "冻结集摘要不匹配");
  const { version, readiness, cases, catalog } = JSON.parse(bytes);
  assert.equal(version, 1);
  assert.equal(readiness, "frozen");
  assert.deepEqual(cases.map(({ id }) => id), Array.from({ length: caseCount }, (_, i) => `A${String(i + 1).padStart(2, "0")}`));

  const { values } = parseArgs({ options: { results: { type: "string", multiple: true }, json: { type: "boolean" } } });
  assert.ok(values.results?.length, "请先运行 npm run capture:release -- --out <results.json>，再传 --results <results.json>。可重复传 --results 合并不重叠的采集批次。");
  const implementationSha = sha256(readFileSync(asset("../function-menu.js")));
  const collectorSha = sha256(readFileSync(asset("capture-llm.mjs")));
  const records = new Map();
  let model;
  for (const file of values.results) {
    const capture = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(capture.version, 2, "旧场景或不带协议记录的结果不能用于直接装配验收");
    assert.equal(capture.origin, "pi-sdk-real-llm", "不接受诊断试跑、本地分类器或模拟结果");
    assert.ok(capture.model?.provider && capture.model?.id, "缺少模型来源");
    assert.equal(capture.datasetSha, sha, "记录不是来自当前冻结集");
    assert.equal(capture.implementationSha, implementationSha, "实现已变化，必须重新留存真实模型结果");
    assert.equal(capture.collectorSha, collectorSha, "采集协议已变化，必须用匹配的记录");
    model ??= capture.model;
    assert.deepEqual(capture.model, model, "不能混合模型、提供方或推理设置");
    for (const row of capture.cases) {
      assert.ok(!records.has(row.id), `重复的真实模型样例：${row.id}`);
      records.set(row.id, row);
    }
  }
  assert.deepEqual([...records.keys()].sort(), cases.map(row => row.id), `正式门禁要求 33 条完整且不重复的记录，实际 ${records.size} 条`);
  const profile = new Map();
  const installed = new Set();
  const installedTools = new Map();
  for (const [i, { role, package: pkg, skill, description }] of catalog.entries()) {
    assert.ok(Object.hasOwn(CAPABILITIES, role) && !profile.has(role), `非法或重复能力角色：${role}`);
    assert.ok(typeof description === "string" && description.trim(), `能力描述缺失：${role}`);
    const packageId = `npm:${pkg}`, skillId = `skill:${skill}`, tool = `release_fixture_${i}`;
    profile.set(role, { packageId, skillId, tool });
    installedTools.set(tool, packageId);
    for (const id of [packageId, skillId]) {
      assert.ok(!id.endsWith(":") && !installed.has(id), `非法或重复目录条目：${id}`);
      installed.add(id);
    }
  }
  const members = roles => new Set(roles.flatMap(role => {
    const item = profile.get(role);
    return item ? [item.packageId, item.skillId] : [];
  }));
  const rows = cases.map(({ id, text, required, optional, forbidden }) => {
    assert.ok(typeof text === "string" && text.trim(), `${id} 缺少输入`);
    const roles = [...required, ...optional, ...forbidden];
    assert.ok(roles.every(role => Object.hasOwn(CAPABILITIES, role)), `${id} 存在非法能力标签`);
    assert.equal(new Set(roles).size, roles.length, `${id} 的能力标签重叠或重复`);
    const { plan, protocol } = records.get(id);
    assert.ok(Array.isArray(protocol?.calls) && Number.isInteger(protocol.confirmations), `${id} 缺少真实宿主协议记录`);
    assert.ok(plan === null || (plan && !Object.hasOwn(plan, "scenario") && plan.progress
      && [plan.plugins, plan.skills, plan.tools].every(Array.isArray)), `${id} 不是场景无关的完整清单`);
    const picked = new Set(plan ? [...plan.plugins, ...plan.skills.map(skill => `skill:${skill}`)] : []);
    assert.ok([...picked].every(key => installed.has(key)), `${id} 提案中有冻结目录以外的条目`);
    assert.ok((plan?.tools || []).every(tool => plan.plugins.includes(installedTools.get(tool))), `${id} 提案中有未选择所属插件或目录外的工具`);
    const effective = role => {
      const item = profile.get(role);
      return picked.has(item.skillId) || (picked.has(item.packageId) && plan.tools.includes(item.tool));
    };
    const relevant = members([...required, ...optional]), disallowed = members(forbidden);
    const extra = [...picked].filter(key => !relevant.has(key));
    const lookups = protocol.calls.filter(call => call.tool === "suggest_scenario");
    const submission = protocol.calls.at(-1);
    const direct = Boolean(plan && protocol.confirmations === 1 && submission?.tool === "assemble_scenario"
      && submission.state === "ok" && submission.direct === true && submission.declined === true
      && protocol.calls.length === lookups.length + 1 && lookups.length <= maxLookups
      && lookups.every(call => call.state === "ok" && call.targeted === true));
    return { id, direct, calls: protocol.calls, lookups: lookups.length, precision: picked.size ? (picked.size - extra.length) / picked.size : 0,
      extra, zero: picked.size === 0, missing: required.filter(role => profile.has(role) && !effective(role)),
      unavailable: required.filter(role => !profile.has(role)), forbidden: [...picked].filter(key => disallowed.has(key)) };
  });
  const precision = rows.reduce((sum, row) => sum + row.precision, 0) / caseCount;
  const hits = rows.filter(row => row.direct).length;
  const counts = Object.fromEntries(["zero", "missing", "unavailable", "forbidden"].map(key => [key,
    rows.filter(row => key === "zero" ? row.zero : row[key].length).length,
  ]));
  const g3 = precision >= minPrecision && Object.values(counts).every(n => !n);
  const direct = hits === caseCount;
  const lookupCounts = rows.reduce((counts, row) => { counts[row.lookups] = (counts[row.lookups] || 0) + 1; return counts; }, {});
  if (values.json) console.log(JSON.stringify({ sha, implementationSha, collectorSha, model, g3, direct, precision, hits, caseCount, counts, lookupCounts, rows }, null, 2));
  else {
    console.log(`模型：${model.provider}/${model.id}（${model.thinking ?? "default"}）`);
    console.log(`G3 ${g3 ? "PASS" : "FAIL"}: ${(precision * 100).toFixed(2)}% (≥ 80%); 零推荐 ${counts.zero}，必需能力未覆盖 ${counts.missing}，目录缺装 ${counts.unavailable}，禁止项误选 ${counts.forbidden}`);
    console.log(`直接提案 ${direct ? "PASS" : "FAIL"}: ${hits}/${caseCount}；按需核对次数分布（次数:用例数） ${JSON.stringify(lookupCounts)}`);
    for (const row of rows) {
      const clues = [!row.direct && `协议不符：${row.calls.map(c => `${c.tool}/${c.state}`).join("、") || "未调用"}`, row.zero && "零推荐",
        row.missing.length && `未覆盖 ${row.missing.join(", ")}`, row.unavailable.length && `缺装 ${row.unavailable.join(", ")}`,
        row.forbidden.length && `禁止 ${row.forbidden.join(", ")}`, row.extra.length && `不相关 ${row.extra.join(", ")}`].filter(Boolean);
      if (clues.length) console.log(`${row.id}: ${clues.join("；")}`);
    }
    console.log(`冻结集 SHA-256: ${sha}\n源码 SHA-256: ${implementationSha}`);
  }
  return g3 && direct;
}

try {
  if (!gate()) process.exitCode = 1;
} catch (error) {
  console.error(`未完成发布验收：${error.message}`);
  process.exitCode = 2;
}
