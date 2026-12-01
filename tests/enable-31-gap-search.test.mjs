import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EXT, isolate, makePi, makeCtx, coreTools, skillInfo, modelAssemblyTools, modelPlan } from "./lib/mock-pi.mjs";
import { readCatalog } from "./lib/catalog.mjs";

isolate();
const m = await import(EXT);
const progress = { stage: "准备", goal: "模型的摘要", done: [], openTasks: [], blockers: [], nextSteps: ["找能力"], evidence: [] };
const need = "整理访谈的字幕，保留原时间轴";

async function fixture(t, { finders = ["find-skills", "find-skill-skillhub"], approve = true, gaps = ["字幕转写", "音频降噪", "时间轴", "校对"] } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fn-gap-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const commands = finders.map(name => ({ name: `skill:${name}`, source: "skill", sourceInfo: skillInfo(name), description: "检索" }));
  const { pi, state } = makePi({ tools: [...coreTools(), ...modelAssemblyTools()], commands });
  m.default(pi);
  const ctx = { ...makeCtx(state, { sessionId: "gap", confirms: [approve] }), model: { input: ["text"] }, cwd };
  const hook = (name, event, c = ctx) => state.handlers[name][0](event, c);
  const start = (message, skills = []) => hook("before_agent_start", { messageType: "custom", message, systemPrompt: "base", systemPromptOptions: { skills } });
  const tool = (name, p, c = ctx) => state.registeredTools.find(x => x.name === name).execute("t", p, undefined, undefined, c);
  await state.runFunction(need, ctx); start(state.modelTurns.at(-1));
  await readCatalog(page => tool("suggest_scenario", { page }));
  const result = await tool("assemble_scenario", modelPlan({ standalone: undefined, progress, gaps }));
  const searches = () => state.modelTurns.filter(x => x.customType === "function-gap-search");
  return { state, ctx, start, tool, hook, result, searches };
}

test("只有装配真正结束才发起一次独立检索，传原需求、所有缺口和目标项目的两个 finder", async t => {
  const env = await fixture(t);
  assert.equal(env.result.details.status, "applied");
  assert.equal(env.searches().length, 0);
  assert.match(env.result.content[0].text, /已确认，清单已应用/);
  assert.equal(env.hook("tool_call", { toolName: "read" }).block, true);
  env.hook("agent_settled", { aborted: false }); env.hook("agent_settled", { aborted: false });
  assert.equal(env.searches().length, 1);
  const msg = env.searches()[0];
  for (const phrase of [need, "4. 校对", "find-skills", "find-skill-skillhub", "不执行项目或安装"]) assert.ok(msg.content.includes(phrase), phrase);
  assert.ok(!msg.content.includes(msg.details.token));
  const filePath = path.join(env.ctx.cwd, "docs", "SKILL.md");
  fs.mkdirSync(path.dirname(filePath)); fs.writeFileSync(filePath, "finder instructions");
  env.start(msg, [{ name: "find-skills", filePath }]);
  assert.equal(env.hook("tool_call", { toolName: "read", input: { path: filePath } }), undefined);
  assert.equal(env.hook("tool_call", { toolName: "read", input: { path: import.meta.filename } }).block, true);
  for (const toolName of ["bash", "edit", "write", "assemble_scenario"]) assert.equal(env.hook("tool_call", { toolName }).block, true);
  assert.equal((await env.tool("assemble_scenario", modelPlan())).isError, true);
  assert.deepEqual(m.loadStore().active.custom.plan.skills, []);
  assert.deepEqual(await env.hook("input", { source: "rpc", text: "/skill:find-skills unrelated" }), { action: "handled" });
  const preSettle = (outcome = "completed") => env.hook("agent_before_settle", { outcome, context: { canContinue: true }, entries: [] });
  assert.equal(preSettle("error"), undefined, "provider failure does not trigger another model call");
  assert.equal(preSettle().continue, true); assert.equal(preSettle(), undefined, "no unbounded reminder loop");
  env.hook("agent_settled", { aborted: false });
  assert.match(env.state.messages.at(-1).content, /4\. 校对：未执行查询/);
  assert.equal(env.hook("tool_call", { toolName: "read" }), undefined);
});

test("不提前授权、不跨会话、不重放，不借过期的检索发起网络查询", async t => {
  const env = await fixture(t);
  const lookup = { lookup: { gap: 1, source: "skills.sh", query: "字幕" } };
  assert.equal((await env.tool("suggest_scenario", lookup)).isError, true);
  env.hook("agent_settled", {});
  const msg = env.searches()[0]; env.start(msg);
  const foreign = { ...env.ctx, sessionManager: { getSessionId: () => "foreign" } };
  assert.equal((await env.tool("suggest_scenario", lookup, foreign)).isError, true);
  assert.equal((await env.tool("suggest_scenario", { lookup: { ...lookup.lookup, source: "other" } })).isError, true);
  env.hook("agent_settled", {});
  env.start(msg); assert.equal((await env.tool("suggest_scenario", lookup)).isError, true);
  assert.equal(env.hook("tool_call", { toolName: "bash" }).block, true);
});

test("无缺口、拒绝、无 finder、取消或新命令替代时均不启动检索", async t => {
  for (const opts of [{ gaps: [] }, { approve: false }, { finders: ["not-a-finder"] }, { abort: true }, { supersede: true }]) {
    const env = await fixture(t, opts);
    if (opts.approve === false) assert.equal(env.result.details.status, "declined");
    if (opts.finders) assert.match(env.result.content[0].text, /没有可用的 find-skill/);
    if (opts.supersede) await env.state.runFunction("off", env.ctx);
    env.hook("agent_settled", { aborted: !!opts.abort });
    assert.equal(env.searches().length, 0, JSON.stringify(opts));
  }
});
