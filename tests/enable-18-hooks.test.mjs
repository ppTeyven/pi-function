// 宿主事件使用反馈，以及候选建议的面向用户选项。
import assert from "node:assert/strict";
import test from "node:test";
import { EXT, isolate, makePi, makeCtx, coreTools, pkgTools } from "./lib/mock-pi.mjs";

isolate();
const m = await import(EXT);

function env() {
  const tools = [...coreTools(), ...pkgTools("pi-lens", ["lens_diagnostics"])];
  const { pi, state } = makePi({ tools });
  m.default(pi);
  const hook = (name) => state.handlers[name][0];
  const run = (args, opts) => state.runFunction(args, makeCtx(state, opts));
  return { state, hook, run };
}

test("工具反馈：关闭前落盘，三种宿主事件都记到所属插件，未装配时不计数", async () => {
  const { hook, run } = env();
  const call = hook("tool_call");
  call({ toolName: "lens_diagnostics" });
  await run("debug", { confirms: [true] });
  call({ toolName: "lens_diagnostics" });
  call({ tool: { name: "lens_diagnostics" } });
  call({ name: "lens_diagnostics" });
  call({ toolName: "not_a_tool" });
  hook("session_shutdown")();
  const after = m.loadStore().itemUse;
  assert.equal(after.workflow?.["pi-lens"], 3);
  hook("session_shutdown")();
  assert.deepEqual(m.loadStore().itemUse, after);
});

test("模型按关键词核对本机能力：只回匹配资源，不返回预设、排名或分页", async () => {
  const { state } = env();
  const read = state.registeredTools.find(t => t.name === "suggest_scenario");
  const before = [...state.active];
  const result = await read.execute("read", { query: "LENS" });
  const report = JSON.parse(result.content[0].text);
  assert.deepEqual(report.items.map(({ kind, id }) => [kind, id]), [["plugin", "npm:pi-lens"], ["tool", "lens_diagnostics"]]);
  assert.deepEqual(report.items[1], { kind: "tool", id: "lens_diagnostics", description: "tool lens_diagnostics", owner: "npm:pi-lens", active: true, protected: false, selectable: true });
  assert.doesNotMatch(result.content[0].text, /manualPreset|nextPage|ranked/);
  assert.ok(!Object.hasOwn(read.parameters.properties, "page"));
  const assemble = state.registeredTools.find(t => t.name === "assemble_scenario");
  assert.ok(!Object.hasOwn(assemble.parameters.properties, "scenario"));
  assert.deepEqual(state.active, before);
  assert.equal(state.setCalls.length, 0);
});
