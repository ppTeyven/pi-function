// /function 的工作流、退役场景命令与无交互项目入口。
import assert from "node:assert/strict";
import test from "node:test";
import { EXT, isolate, makePi, makeCtx, coreTools, pkgTools, tool, builtinInfo, noticeText } from "./lib/mock-pi.mjs";

isolate();
const m = await import(EXT);

function env() {
  const tools = [...coreTools(), ...pkgTools("pi-lens", ["lens_diagnostics"]), ...pkgTools("@juicesharp/rpiv-todo", ["todo"]),
    ...pkgTools("@plannotator/pi-extension", ["plannotator_submit_plan"]), tool("web_search", builtinInfo("web_search"))];
  const { pi, state } = makePi({ tools });
  m.default(pi);
  const run = (args, opts) => state.runFunction(args, makeCtx(state, opts));
  return { state, run };
}

test("独立工作流：确认后工具生效，会话记录和状态反映实际装配", async () => {
  const { state, run } = env();
  const before = [...state.active];
  await run("debug", { confirms: [true] });
  const after = state.active;
  for (const name of coreTools().map(t => t.name)) assert.ok(after.includes(name), name);
  const entry = state.entries.at(-1);
  assert.equal(entry.type, "function-scenario");
  assert.equal(entry.d.id, "workflow");
  assert.equal(entry.d.workflow, "debug");
  assert.deepEqual(entry.d.tools, after);
  const enabled = after.filter(n => !before.includes(n)).length;
  const disabled = before.filter(n => !after.includes(n)).length;
  assert.ok(noticeText(state).includes(`当前 ${after.length} 个可用（新增 ${enabled}，停用 ${disabled}）`));
  await run("status");
  assert.match(noticeText(state), /当前组合：.*排查修复/);
  assert.match(noticeText(state), /当前启用的插件工具：/);
});

test("旧命令不能绕过场景退役：不弹旧菜单、不启用工具、不发给模型", async () => {
  const { state, run } = env();
  const before = [...state.active];
  for (const [command, expected] of [["assemble", /场景预设已移除/], ["scenario plugin", /场景预设已移除/], ["debug+process", /未知工作流 ID：process/]]) {
    await run(command, { confirms: [true] });
    assert.match(state.notices.at(-1).text, expected);
  }
  assert.deepEqual(state.active, before);
  assert.equal(state.selectCalls.length, 0);
  assert.equal(state.setCalls.length, 0);
  assert.equal(state.entries.length, 0);
  assert.equal(state.modelTurns.length, 0);
});

test("显式组合：纯工作流组合仍可使用", async () => {
  const { state, run } = env();
  await run("debug+research", { confirms: [true] });
  const { d } = state.entries.at(-1);
  assert.equal(d.id, "workflow");
  assert.equal(d.workflow, "debug+research");
});

test("无确认界面时两个项目入口都只报告，不发送或装配", async () => {
  const { state, run } = env();
  const before = [...state.active];
  await run("resume", { hasUI: false });
  await run("写一个爬虫脚本", { hasUI: false });
  const reports = state.messages.filter((x) => x.customType === "function-project");
  assert.equal(reports.length, 2);
  assert.doesNotMatch(reports[0].content, /本轮需求/);
  assert.match(reports[1].content, /本轮需求：写一个爬虫脚本/);
  assert.ok(reports.every(r => !r.content.includes("阶段判断")));
  assert.deepEqual(state.active, before);
  assert.equal(state.setCalls.length, 0);
  assert.equal(state.entries.length, 0);
  assert.equal(state.modelTurns.length, 0);
});
