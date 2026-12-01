// 模型报出缺口后自动检索：确认装配才检索、只用本机 find-skill、不把技能混进已批准清单。
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EXT, isolate, makePi, makeCtx, coreTools, pkgTools, skillInfo, modelAssemblyTools, modelPlan } from "./lib/mock-pi.mjs";

isolate();
const m = await import(EXT);

const progress = { stage: "阶段", goal: "把录音做成字幕", done: [], openTasks: ["出字幕"], blockers: [], nextSteps: ["检索能力"], evidence: ["HANDOFF.md"] };

function fixture(t, { findSkill = true } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fn-gap-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, "HANDOFF.md"), "# 交接\n- [ ] 把录音做成字幕\n");
  const tools = [...coreTools(), ...modelAssemblyTools(), ...pkgTools("pi-lens", ["lens_diagnostics"])];
  const active = tools.map((x) => x.name);
  const commands = [
    ...(findSkill ? [{ name: "skill:find-skill-skillhub", source: "skill", sourceInfo: skillInfo("find-skill-skillhub"), description: "检索技能" }] : []),
    { name: "skill:guide-writing", source: "skill", sourceInfo: skillInfo("guide-writing"), description: "写作" },
  ];
  const { pi, state } = makePi({ tools, active, commands });
  m.default(pi);
  const ctx = (opts = {}) => ({ ...makeCtx(state, opts), model: { id: "fixture", input: ["text", "image"] }, cwd, sessionManager: { getSessionId: () => "gap-search", getBranch: () => [] } });
  const open = async (context) => {
    await state.runFunction("把录音做成字幕", context);
    const message = state.modelTurns.at(-1);
    await state.handlers.before_agent_start[0]({ messageType: "custom", message, systemPrompt: "base" }, context);
    await state.registeredTools.find((x) => x.name === "suggest_scenario").execute("t", {}, undefined, undefined, context);
    return message;
  };
  const plan = (over = {}) => modelPlan({ standalone: undefined, scenario: "docs", workflow: "direct", plugins: [], tools: [], skills: [], reason: "先装配可确定部分", gaps: ["字幕转写"], progress, ...over });
  const assemble = (context, input) => state.registeredTools.find((x) => x.name === "assemble_scenario").execute("t", input, undefined, undefined, context);
  return { state, ctx, open, plan, assemble };
}

test("确认装配后把模型报的缺口自动交给 find-skill，技能不混进批准清单", async (t) => {
  const env = fixture(t);
  const context = env.ctx({ confirms: [true] });
  await env.open(context);
  const res = await env.assemble(context, env.plan({ gaps: ["字幕转写", "音频降噪"] }));
  assert.ok(!res.isError, res.content[0].text);
  const sent = env.state.userMessages.at(-1);
  assert.match(sent.text, /^\/skill:find-skill-skillhub /);
  assert.match(sent.text, /本机缺的能力：字幕转写、音频降噪/);
  assert.match(sent.text, /等我确认再装/);
  assert.equal(sent.opts?.deliverAs, "followUp");
  assert.deepEqual(m.loadStore().active.custom.plan.skills, [], "自动检索不把技能写进已批准的装配");
});

test("只放行这一次自动检索；同技能的后续手动调用仍受项目阶段限制", async (t) => {
  const env = fixture(t);
  const context = env.ctx({ confirms: [true] });
  await env.open(context);
  await env.assemble(context, env.plan());
  const hook = env.state.handlers.input[0];
  const text = env.state.userMessages.at(-1).text;
  assert.equal(await hook({ text }, context), undefined, "扩展自己发起的检索应放行");
  assert.deepEqual(await hook({ text }, context), { action: "handled" }, "同技能再调一次仍被拦下");
});

test("没有缺口、用户拒绝或没有 find-skill 时都不发起检索", async (t) => {
  const empty = fixture(t);
  const approved = empty.ctx({ confirms: [true] });
  await empty.open(approved);
  await empty.assemble(approved, empty.plan({ gaps: [] }));
  assert.equal(empty.state.userMessages.length, 0, "没有缺口不检索");

  const declined = fixture(t);
  const refused = declined.ctx({ confirms: [false] });
  await declined.open(refused);
  const res = await declined.assemble(refused, declined.plan());
  assert.equal(res.details.cancelled, true);
  assert.equal(declined.state.userMessages.length, 0, "取消装配不检索");

  const missing = fixture(t, { findSkill: false });
  const context = missing.ctx({ confirms: [true] });
  await missing.open(context);
  await missing.assemble(context, missing.plan());
  assert.equal(missing.state.userMessages.length, 0);
  assert.match(missing.state.notices.at(-1).text, /没有可用的 find-skill 技能/);
});
