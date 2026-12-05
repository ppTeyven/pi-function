import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { EXT, isolate, makePi, makeCtx, coreTools, skillInfo, modelAssemblyTools, modelPlan, pkgTools } from "./lib/mock-pi.mjs";

isolate();
const m = await import(EXT);
const progress = { stage: "准备", goal: "整理访谈字幕", done: [], openTasks: [], blockers: [], nextSteps: [], evidence: [] };
const plan = modelPlan({ standalone: undefined, progress, gaps: [] });
const need = "整理本项目的访谈字幕并保留时间轴";
const skillQuery = query => ({ source: "skillhub", query });
const group = (capability, ...words) => ({ capability, queries: words.map(skillQuery) });
const lookupFor = (...capabilities) => ({ lookup: { capabilities } });
const captions = group("字幕对时", "字幕时间轴", "caption timing");
const lookup = lookupFor(captions);
const compared = { ...plan, skills: ["local-captions"], coverage: [{ capability: captions.capability, resources: ["skill:local-captions"],
  evidence: "已装技能能校准逐句字幕", candidates: [{ id: "caption-aligner", fit: "目录为时码校准，未证实有可复现示例" }], gap: "" }] };

async function fixture(t, { finders = ["find-skill-skillhub"], cmd = need, approve = true, skills = [], extraTools = [] } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fn-finder-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const commands = [...finders, "local-captions", ...skills].map(name => ({ name: `skill:${name}`, source: "skill", sourceInfo: skillInfo(name), description: "Fixture" }));
  const { pi, state } = makePi({ tools: [...coreTools(), ...modelAssemblyTools(), ...extraTools], commands });
  m.default(pi);
  const ctx = { ...makeCtx(state, { sessionId: "finder" }), model: { input: ["text"] }, cwd };
  const confirmations = [];
  ctx.ui.confirm = async (_title, preview) => { confirmations.push(preview); return approve; };
  const hook = (name, event = {}, c = ctx) => state.handlers[name][0](event, c);
  const tool = (name, p, c = ctx, signal) => state.registeredTools.find(x => x.name === name).execute("t", p, signal, undefined, c);
  await state.runFunction(cmd, ctx);
  return { state, ctx, confirmations, hook, tool };
}

function skillhub(t, respond) {
  const requests = [];
  t.mock.method(https, "get", (url, options, callback) => {
    assert.equal(url.origin, "https://api.skillhub.cn");
    assert.equal(url.pathname, "/api/skills");
    assert.equal(options.agent, false);
    assert.equal(options.rejectUnauthorized, true);
    requests.push(url.searchParams.get("keyword"));
    const req = new EventEmitter(); req.destroy = error => req.emit("error", error);
    const { status = 200, skills = [] } = respond(requests.at(-1));
    const res = Readable.from([Buffer.from(JSON.stringify({ code: 0, data: { skills } }))]);
    res.statusCode = status;
    res.on("close", () => req.emit("close"));
    queueMicrotask(() => callback(res));
    return req;
  });
  return requests;
}

for (const [label, cmd, approve] of [["需求", need, true], ["resume", "resume", false]]) {
  test(`${label}：即使没有本机缺口，必须先实际发现，确认框列候选并且不代装`, async t => {
    const requests = skillhub(t, q => ({ skills: q === "字幕时间轴" ? [{ slug: "caption-aligner", description_zh: "校准字幕时码" }] : [] }));
    const env = await fixture(t, { cmd, approve });
    const original = [...env.state.active];
    const first = env.state.modelTurns[0].content;
    assert.match(first, /Find Skills.*find-skill-skillhub/);
    assert.doesNotMatch(first, /local-captions|已装能力简表（/);
    assert.equal((await env.tool("suggest_scenario", { ids: ["local-captions"] })).isError, true);
    assert.equal((await env.tool("assemble_scenario", plan)).isError, true);
    assert.deepEqual(env.confirmations, []);
    assert.deepEqual(requests, []);
    for (const toolName of ["bash", "ctx_search"]) assert.equal(env.hook("tool_call", { toolName }).block, true);
    const found = await env.tool("suggest_scenario", lookup);
    assert.equal(found.isError, undefined);
    assert.deepEqual(requests, ["字幕时间轴", "caption timing"]);
    assert.match(found.content[0].text, /校准字幕时码/);
    assert.match(found.content[0].text, /local-captions/);
    assert.equal((await env.tool("assemble_scenario", compared)).isError, true, "同一次模型答复不能未读检索结果就装配");
    env.hook("turn_end");
    assert.equal((await env.tool("suggest_scenario", { ids: ["local-captions"] })).details.items[0].id, "local-captions");
    assert.equal((await env.tool("assemble_scenario", { ...compared, skills: ["caption-aligner"] })).isError, true, "外部结果不是已装技能");
    const result = await env.tool("assemble_scenario", compared);
    assert.equal(result.details.status, approve ? "applied" : "declined");
    assert.equal(env.confirmations.length, 1);
    for (const fact of [/Find Skills/, /https:\/\/skillhub\.cn\/skills\/caption-aligner/, /无命中/, /未安装/]) assert.match(env.confirmations[0], fact);
    env.hook("agent_settled");
    assert.equal(env.state.modelTurns.length, 1, "不另起确认后检索");
    assert.deepEqual(env.state.active, original);
    assert.equal(JSON.stringify(env.state.entries).includes("caption-aligner"), false);
  });
}

test("只允许绑定回合做一次有界检索；不接收隐私路径、无关来源、旧协议或重放", async t => {
  const requests = skillhub(t, () => ({}));
  const env = await fixture(t);
  const foreign = { ...env.ctx, sessionManager: { getSessionId: () => "another" } };
  const wrongCwd = { ...env.ctx, cwd: os.tmpdir() };
  const aborted = AbortSignal.abort();
  for (const [args, ctx, signal] of [
    [lookup, foreign], [lookup, wrongCwd], [lookup, env.ctx, aborted],
    [{ lookup: { gap: 1, source: "skillhub", query: "字幕" } }],
    [lookupFor(group("字幕对时", "字幕"))],
    [lookupFor(group("字幕对时", "字幕", "字幕"))],
    [lookupFor({ ...captions, queries: [skillQuery("字幕"), { source: "skills.sh", query: "captions" }] })],
    [lookupFor(group("字幕对时", "字幕", "D:/private/project"))],
    [lookupFor(group("字幕对时", "字幕", need))],
  ]) assert.equal((await env.tool("suggest_scenario", args, ctx, signal)).isError, true);
  assert.deepEqual(requests, []);
  const first = env.tool("suggest_scenario", lookup);
  assert.equal((await env.tool("suggest_scenario", lookup)).isError, true);
  const receipt = await first;
  env.hook("turn_end");
  const system = { role: "system", content: "project instructions" };
  const folded = { role: "toolResult", toolName: "suggest_scenario", toolCallId: "t", content: [{ type: "text",
    text: 'Possible digest here.\nctx_search({queries:["suggest_scenario","caption"], source:"s7"}) searches the whole output (8604 B).' }] };
  const historical = { ...folded, toolCallId: "earlier" };
  const event = { messages: [system, historical, folded] };
  assert.deepEqual(env.hook("context_with_system", event)?.messages, [system, historical, { ...folded, content: receipt.content }]);
  assert.equal(env.hook("context_with_system", event, foreign), undefined);
  assert.equal(env.hook("context_with_system", event, wrongCwd), undefined);
  assert.equal(env.hook("context_with_system", { messages: [system, { ...folded, isError: true }] }), undefined);
  assert.equal(env.hook("context_with_system", { messages: [system, { ...folded, content: [{ type: "text", text: "filtered by another extension" }] }] }), undefined);
  assert.equal((await env.tool("suggest_scenario", lookup)).isError, true);
  env.hook("agent_settled");
  assert.equal(env.hook("context_with_system", event), undefined);
  assert.equal((await env.tool("suggest_scenario", lookup)).isError, true);
  assert.equal(requests.length, 2);
  assert.equal(env.confirmations.length, 0);
});

test("查询失败和无命中分别展示，不把它们当作无缺口", async t => {
  const requests = skillhub(t, q => ({ status: q === "字幕时间轴" ? 503 : 200 }));
  const env = await fixture(t);
  const response = await env.tool("suggest_scenario", lookup);
  assert.deepEqual(response.details.groups[0].attempts.map(a => a.status), ["error", "empty"]);
  env.hook("turn_end");
  const result = await env.tool("assemble_scenario", { ...plan, coverage: [{ capability: captions.capability,
    resources: [], evidence: "本机没有核实对时能力", candidates: [], gap: "缺逐句对时方法" }] });
  assert.equal(result.details.status, "applied");
  assert.deepEqual(result.details.plan.gaps, ["缺逐句对时方法"]);
  assert.match(env.confirmations[0], /失败（HTTP 503）/);
  assert.match(env.confirmations[0], /无命中/);
  assert.doesNotMatch(env.confirmations[0], /缺口：无/);
  assert.equal(requests.length, 2);
});

test("逐项覆盖三种交付方法，可保留超过五个必要技能与插件，只去无关项", async t => {
  const requests = skillhub(t, () => ({ skills: [{ slug: "reference", description: "Candidate, not installed" }] }));
  const areas = [group("连续分镜", "分镜", "storyboard", "镜头设计"), group("Blender 动画实作", "Blender animation", "Blender bpy", "CAD animation"),
    group("量尺与清单联动", "数据驱动动画", "motion graphics", "Remotion")];
  const skills = ["shots", "camera", "blender", "cad", "quantity", "timeline"];
  const plugins = skills.map(id => `npm:kit-${id}`), tools = skills.map(id => `do_${id}`);
  const extraTools = [...plugins.flatMap((id, i) => pkgTools(id, [tools[i]])), ...pkgTools("noise", ["irrelevant"])];
  const env = await fixture(t, { skills, extraTools });
  const found = await env.tool("suggest_scenario", lookupFor(...areas));
  assert.equal(found.isError, undefined);
  assert.deepEqual([...requests].sort(), areas.flatMap(g => g.queries.map(q => q.query)).sort());
  env.hook("turn_end");
  const coverage = areas.map((g, i) => ({ capability: g.capability, resources: [2 * i, 2 * i + 1].flatMap(j => [
    `skill:${skills[j]}`, plugins[j], `tool:${tools[j]}`,
  ]), evidence: "两项专长协作产出该项，不把能力简表当产物", candidates: [], gap: "" }));
  const complete = { ...plan, plugins, tools, skills, coverage };
  for (const incomplete of [
    { ...complete, coverage: coverage.slice(0, 2) },
    { ...complete, skills: skills.slice(0, 5) },
    { ...complete, coverage: [{ ...coverage[0], candidates: [{ id: "invented", fit: "没有查询记录" }] }, ...coverage.slice(1)] },
    { ...complete, coverage: [{ ...coverage[0], resources: [] }, ...coverage.slice(1)] },
  ]) assert.equal((await env.tool("assemble_scenario", incomplete)).isError, true);
  assert.deepEqual(env.confirmations, []);
  const result = await env.tool("assemble_scenario", complete);
  assert.equal(result.details.status, "applied");
  assert.deepEqual(result.details.plan.skills, skills);
  assert.deepEqual(result.details.plan.plugins, plugins);
  assert.ok(tools.every(name => env.state.active.includes(name)));
  assert.ok(!env.state.active.includes("irrelevant"));
  for (const g of areas) assert.ok(env.confirmations[0].includes(g.capability));
});

test("没有可用 finder、离线、模型未查询三种情况如实区别", async t => {
  const requests = skillhub(t, () => ({}));
  const absent = await fixture(t, { finders: ["not-a-finder"] });
  assert.equal((await absent.tool("assemble_scenario", plan)).details.status, "applied");
  assert.match(absent.confirmations[0], /未检索.*无可用.*不能判断/);
  const missed = await fixture(t);
  missed.hook("agent_settled");
  const card = missed.state.messages.find(m => m.customType === "function-skill-discovery");
  assert.match(card?.content ?? "", /未执行查询.*不能判断/);
  assert.equal(missed.confirmations.length, 0);
  const before = process.env.PI_OFFLINE;
  try {
    process.env.PI_OFFLINE = "1";
    const offline = await fixture(t);
    assert.equal((await offline.tool("suggest_scenario", lookup)).isError, true);
    assert.equal((await offline.tool("assemble_scenario", plan)).details.status, "applied");
    assert.match(offline.confirmations[0], /未检索.*离线模式.*不能判断/);
  } finally { if (before === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = before; }
  assert.deepEqual(requests, []);
});
