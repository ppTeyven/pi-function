// 两个入口共享证据和显式模型提案；本地不替模型判断项目阶段或选能力。
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EXT, isolate, makePi, makeCtx, coreTools, pkgTools, skillInfo, modelAssemblyTools, modelPlan } from "./lib/mock-pi.mjs";

isolate();
const m = await import(EXT);

function fixture(t, { model = { id: "fixture", input: ["text", "image"] }, enabled = true, settings } = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "fn-project-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.writeFileSync(path.join(cwd, "HANDOFF.md"), "# 交接\n- [x] 已跑过初版转换和 LSP 调试\n- [ ] 把多音字说明写完\n## 阻塞\n- 样例还需要确认\n");
  const tools = [...coreTools(), ...modelAssemblyTools(), ...pkgTools("pi-lens", ["lens_diagnostics"]), ...pkgTools("manual-kit", ["manual_render", "manual_upload"])];
  const active = [...coreTools().map(t => t.name), ...(enabled ? modelAssemblyTools().map(t => t.name) : []), "lens_diagnostics", "manual_upload"];
  const commands = ["pi-lens-lsp-navigation", "guide-writing"].map(name => ({ name: `skill:${name}`, source: "skill", sourceInfo: skillInfo(name), description: `${name} doc` }));
  const { pi, state } = makePi({ tools, active, commands, settings });
  m.default(pi);
  const entries = [{ type: "compaction", summary: "上次停在初版测试" }];
  const ctx = (opts = {}) => ({ ...makeCtx(state, opts), model, cwd, sessionManager: { getSessionId: () => "same", getBranch: () => entries } });
  const run = (cmd, context = ctx()) => state.runFunction(cmd, context);
  const tool = (name, input, context = ctx(), signal) => state.registeredTools.find(t => t.name === name).execute("fixture", input, signal, undefined, context);
  return { cwd, tools, commands, active, pi, state, ctx, run, tool, entries };
}

const replayOldTrigger = (env, message, context) => env.state.handlers.before_agent_start[0]({ messageType: "custom", message, systemPrompt: "base" }, context);
async function openRequest(env, cmd, context = env.ctx()) {
  await env.run(cmd, context);
  const message = env.state.modelTurns.at(-1);
  assert.ok(message?.content, "必须交给模型，不可退回本地提案");
  assert.equal(message.details?.userMessage, true);
  assert.doesNotMatch(message.content, /requestId|装配请求 ID/);
  return message;
}

const progress = { stage: "模型判断：交付说明阶段", goal: "写供用户验收的说明", done: ["转换测试完成"], openTasks: ["收尾文档"], blockers: ["尚无最终样例"], nextSteps: ["补例并校对"], evidence: ["HANDOFF.md"] };
const docsPlan = () => modelPlan({ standalone: undefined, workflow: "research", plugins: ["npm:manual-kit"], tools: ["manual_render"], skills: ["guide-writing"], gaps: ["生成无障碍 PDF"], progress });
const factsIn = (message, key) => JSON.parse(message.content.split("\n").findLast(line => line.startsWith(key)).slice(key.length));
const persisted = () => [process.env.PI_FUNCTION_STORE, process.env.PI_FUNCTION_PROFILE].map(file => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

test("resume 与需求读取同一份证据，并不预判进度、工作流或能力", async (t) => {
  const env = fixture(t);
  const before = persisted();
  const a = await openRequest(env, "resume");
  env.state.handlers.agent_settled[0]({}, env.ctx());
  const need = "把多音字处理结果整理给新同事";
  const b = await openRequest(env, need);
  const aData = factsIn(a, "项目证据："), bData = factsIn(b, "项目证据：");
  assert.match(a.content, /无额外需求/);
  assert.ok(!a.content.includes(need));
  assert.ok(b.content.includes(`需求：${need}`));
  assert.match(b.content, /直接从交付物与用户约束推导所需插件、技能、工具，不选预设场景/);
  assert.match(b.content, /不得把用户要验收的可运行功能降成只写文档或规则/);
  assert.doesNotMatch(b.content, /nextPage|manualPreset|首场景/);
  assert.match(b.content, /先提交能确定的最小装配；把未取得的材料列为执行前阻塞/);
  assert.match(b.content, /主要目标、核心能力或必要授权未定/);
  assert.match(b.content, /只用普通回复问一个会改变装配的问题；不调用 assemble_scenario，不为提问启用 ask/);
  assert.match(b.content, /只用装配工具，不用其他工具搜索或试做任务/);
  assert.ok(!JSON.stringify(bData).includes(b.details.token));
  for (const tool of env.state.registeredTools) assert.ok(!Object.hasOwn(tool.parameters.properties, "requestId"));
  assert.deepEqual(aData, bData);
  assert.match(bData.documents[0].excerpt, /\[x\].*转换.*\[ \].*多音字/s);
  assert.match(aData.recentSession, /初版测试/);
  assert.ok(!("stage" in aData));
  const brief = factsIn(b, "已装能力简表（optionalTools 行：[名称,所属插件,已启用]；total 为实际条目数）：");
  assert.ok(brief.plugins.items.includes("npm:manual-kit"));
  assert.ok(brief.skills.items.includes("guide-writing"));
  assert.deepEqual(brief.optionalTools.items.find(row => row[0] === "manual_render"), ["manual_render", "npm:manual-kit", false]);
  assert.equal(env.state.selectCalls.length, 0, "不先用本地工作流选择覆盖模型判断");
  assert.equal(env.state.setCalls.length, 0);
  assert.deepEqual(persisted(), before);
});

test("首条项目请求保留为原样的用户消息，不用卡片、改名或回填代替", async t => {
  const env = fixture(t);
  const titles = [];
  env.pi.setSessionName = name => titles.push(name);
  const ctx = env.ctx();
  ctx.sessionManager.getBranch = () => [];
  const draft = `  /pi-function “逐字保留\n  第二行不折叠\n${"甲".repeat(400)} 尾部”  `;
  await env.state.submit(draft, ctx);
  assert.deepEqual(env.state.messages[0], { role: "user", content: draft });
  assert.equal(env.state.userMessages[0].opts.expandPromptTemplates, false);
  assert.ok(!env.state.messages.some(m => m.customType === "function-request"));
  assert.doesNotMatch(env.state.messages.find(m => m.customType === "function-project").content, /尾部/);
  assert.equal((await env.tool("assemble_scenario", docsPlan(), ctx)).details.cancelled, true);
  assert.equal(env.state.editorWrites, 0);

  // A refusal is recorded locally, not passed to the model or reported as sent.
  ctx.sessionManager.getSessionName = () => "手动标题";
  await env.state.submit(draft, { ...ctx, model: null });
  assert.deepEqual(titles, []);
  assert.equal(env.state.messages.find(m => m.customType === "function-request").content, draft);
  assert.equal(env.state.modelTurns.length, 1);
  const system = { role: "system", content: "prompt" }, user = env.state.messages[0];
  const refused = { role: "custom", customType: "function-request", content: draft };
  assert.deepEqual(env.state.handlers.context_with_system[0]({ messages: [system, refused, user] }).messages, [system, user]);
});

const attachedImage = { type: "image", mimeType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIioAAAAASUVORK5CYII=" };

test("/function 的 RPC 图文请求进入已绑定的模型回合，取消不改变组合", async (t) => {
  const env = fixture(t);
  const context = env.ctx();
  const draft = '/function “按截图整理操作说明”';
  await env.state.submit(draft, context, { images: [attachedImage], source: "rpc", deferUserTurn: true });
  assert.ok(!JSON.stringify(env.state.messages).includes(attachedImage.data), "入队还不是接收附图");
  const message = await env.state.startUserTurn(env.state.userMessages.at(-1), context);
  assert.match(String(message?.content ?? ""), /需求：按截图整理操作说明/);
  const card = env.state.messages.find(m => m.customType === "function-project");
  assert.ok(card.display && Array.isArray(card.content), "只有绑定回合的可见卡片携带图片");
  assert.match(card.content[0].text, /本轮需求：按截图整理操作说明/);
  assert.match(card.content[0].text, /本轮附有 1 张需求图片/);
  assert.deepEqual(card.content.filter(part => part.type === "image"), [attachedImage], "卡片里能看到提交的图片");
  assert.equal(typeof message.content, "string", "图片只随卡片进入上下文，不在触发消息里重复");
  assert.match(factsIn(message, "项目证据：").documents[0].path, /HANDOFF\.md/);
  assert.ok(!message.content.includes(attachedImage.data), "不把图片复制进项目证据或能力简表");
  assert.equal((await env.tool("assemble_scenario", docsPlan(), context)).details.cancelled, true);
  assert.equal(env.state.editorWrites, 0);
  assert.deepEqual(env.state.messages.filter(m => m.role === "user"), [{ role: "user", content: draft }]);
  assert.match(env.state.notices.at(-1).text, /原文仍在聊天记录.*重新附图/);
  assert.deepEqual(env.state.active, env.active);
  assert.deepEqual(env.state.entries, []);
});

test("/function 附图但无文字仍进入需求分析，不打开菜单", async (t) => {
  const env = fixture(t);
  await env.state.submit("/function", env.ctx(), { images: [attachedImage] });
  const message = env.state.modelTurns.at(-1);
  assert.match(String(message?.content ?? ""), /需求在随附图片中/);
  const card = env.state.messages.find(m => m.customType === "function-project");
  assert.match(card.content[0].text, /本轮需求：见附图（1 张）/);
  assert.deepEqual(card.content.filter(part => part.type === "image"), [attachedImage]);
  assert.equal(env.state.selectCalls.length, 0);
});

test("拒收附图：保留本地文字，卡片/历史/回合均不含被拒的图片字节", async (t) => {
  for (const [config, ctxOptions, overrides, reason] of [
    [{ model: { id: "text-only", input: ["text"] } }, {}, {}, /不支持图片输入/],
    [{ settings: { images: { blockImages: true } } }, {}, {}, /禁止向模型发送图片/],
    [{}, { hasUI: false }, {}, /没有确认界面/],
    [{ model: null }, {}, {}, /不可用/], [{ enabled: false }, {}, {}, /不可用/],
    [{}, {}, { isIdle: () => false }, /不可用/], [{}, {}, { sessionManager: {} }, /不可用/],
  ]) {
    const env = fixture(t, config);
    const draft = '/function "按截图补充说明"';
    await env.state.submit(draft, { ...env.ctx(ctxOptions), ...overrides }, { images: [attachedImage] });
    assert.match(env.state.notices.at(-1).text, reason);
    assert.match(env.state.messages.at(-1).content, /1 张图片未接收/);
    assert.ok(!JSON.stringify([env.state.messages, env.state.entries, env.state.notices]).includes(attachedImage.data));
    assert.equal(env.state.messages.find(m => m.customType === "function-request").content, draft);
    assert.equal(env.state.editorWrites, 0);
    assert.equal(env.state.modelTurns.length, 0);
    assert.equal(env.state.setCalls.length, 0);
  }
});

test("附图在触发消息重放、错会话或模型在入队后切换时不进入历史", async t => {
  const env = fixture(t), ctx = env.ctx();
  await env.state.submit("/function 按图改版", ctx, { images: [attachedImage], deferUserTurn: true });
  const sent = env.state.userMessages.at(-1);
  assert.equal(await env.state.startUserTurn(sent, ctx, "changed by another extension"), undefined);
  assert.equal(await env.state.startUserTurn(sent, { ...ctx, sessionManager: { getSessionId: () => "other" } }), undefined);
  let aborted = false;
  assert.equal(await env.state.startUserTurn(sent, { ...ctx, model: { input: ["text"] }, abort() { aborted = true; } }), undefined);
  assert.ok(aborted); assert.equal(await env.state.startUserTurn(sent, ctx), undefined);
  assert.ok(!JSON.stringify(env.state.messages).includes(attachedImage.data));
});

test("缺模型、工具或 UI 时只展示证据；不猜测、不自动补开", async (t) => {
  for (const [config, options] of [[{ model: null }, {}], [{ enabled: false }, {}], [{}, { hasUI: false }]]) {
    const env = fixture(t, config);
    const before = persisted();
    for (const cmd of ["resume", "把原文留在输入框，不发送"]) await env.run(cmd, env.ctx(options));
    assert.equal(env.state.messages.filter(m => m.customType === "function-project").length, 2);
    assert.match(env.state.messages.filter(m => m.customType === "function-project")[1].content, /本轮需求：把原文留在输入框，不发送/, "预览要显示用户提交了什么");
    assert.equal(env.state.modelTurns.length, 0);
    assert.equal(env.state.setCalls.length, 0);
    assert.equal(env.state.entries.length, 0);
    assert.deepEqual(persisted(), before);
  }
});

test("两种入口按完整模型提案确认启停，取消时不保存也不改工具", async (t) => {
  for (const cmd of ["resume", "编写文档使用手册"]) {
    const env = fixture(t);
    const before = persisted();
    for (const approve of [false, true]) {
      const current = env.ctx();
      await openRequest(env, cmd, current);
      const plan = docsPlan();
      current.ui.confirm = async (_title, text) => {
        assert.match(text, /模型判断：交付说明阶段/);
        assert.match(text, /工具将新增启用：manual_render/);
        assert.match(text, /工具将停用：.*lens_diagnostics.*manual_upload/);
        assert.match(text, /插件工具将全部停用：npm:pi-lens/);
        assert.match(text, /会话技能将停用：pi-lens-lsp-navigation/);
        assert.match(text, /生成无障碍 PDF/);
        assert.deepEqual(env.state.active, env.active);
        const concurrent = await env.tool("assemble_scenario", plan, current);
        assert.match(concurrent.content[0].text, /已提交/, "等待确认期间不能再打开一次确认");
        return approve;
      };
      const res = await env.tool("assemble_scenario", plan, current);
      assert.equal((await env.tool("assemble_scenario", plan, current)).isError, true, "禁止重放已提交提案");
      if (!approve) {
        assert.equal(res.details.cancelled, true);
        assert.deepEqual(persisted(), before);
        assert.equal(env.state.setCalls.length, 0);
        assert.equal(env.state.entries.length, 0);
        assert.equal(env.state.editorWrites, 0);
        continue;
      }
      assert.ok(!res.isError, res.content[0].text);
      assert.equal(res.details.workflow, "research");
      assert.deepEqual(res.details.enabled, ["manual_render"]);
      assert.deepEqual(res.details.disabled, ["lens_diagnostics", "manual_upload"]);
      assert.deepEqual(res.details.disabledSkills, ["pi-lens-lsp-navigation"]);
      assert.deepEqual(env.state.entries.at(-1).d.tools, env.state.active);
      assert.deepEqual(m.loadStore().active.custom.plan.tools, ["manual_render"]);
      const prompt = { systemPrompt: "base", systemPromptOptions: { skills: env.commands.map(c => ({ name: c.name.slice(6) })) } };
      await env.state.handlers.before_agent_start[0](prompt, current);
      assert.deepEqual(prompt.systemPromptOptions.skills.map(s => s.name), ["guide-writing"]);
      assert.deepEqual(await env.state.handlers.input[0]({ text: "/skill:pi-lens-lsp-navigation" }, current), { action: "handled" });
      await env.run("off", current);
      assert.equal(await env.state.handlers.input[0]({ text: "/skill:pi-lens-lsp-navigation" }, current), undefined);
    }
  }
});

test("每轮由模型区分通用和专项，确认后通用保留、无关专项停用", async t => {
  for (const cmd of ["写一本操作手册", "resume"]) {
    const env = fixture(t), ctx = env.ctx();
    const prompt = await openRequest(env, cmd, ctx);
    const brief = factsIn(prompt, "当前已启用资源（只列事实，不预判通用）：");
    assert.ok(brief.plugins.items.some(([id]) => id === "npm:pi-lens"));
    assert.ok(brief.skills.items.some(([id]) => id === "pi-lens-lsp-navigation"));
    const retainGeneral = [
      { id: "npm:pi-lens", reason: "代码、文档和自动化任务都可能需要独立核对源文件" },
      { id: "skill:pi-lens-lsp-navigation", reason: "同一套定位与验证方法可用于不同项目" },
    ];
    const retainedPlan = { ...docsPlan(), retainGeneral, plugins: ["npm:manual-kit", "npm:pi-lens"],
      tools: ["manual_render", "lens_diagnostics"], skills: ["guide-writing", "pi-lens-lsp-navigation"] };
    let confirmations = 0;
    ctx.ui.confirm = async (_title, body) => {
      confirmations++;
      assert.match(body, /跨任务通用保留/);
      assert.match(body, /npm:pi-lens.*独立核对源文件/);
      assert.match(body, /本轮专项插件：npm:manual-kit/);
      assert.match(body, /工具将停用：manual_upload/);
      assert.doesNotMatch(body, /工具将停用：.*lens_diagnostics|会话技能将停用：.*pi-lens-lsp-navigation/);
      assert.deepEqual(env.state.active, env.active, "未确认前不改变工具");
      return true;
    };
    for (const invalid of [
      { ...retainedPlan, retainGeneral: undefined },
      { ...retainedPlan, tools: ["manual_render"] },
      { ...retainedPlan, skills: ["guide-writing"] },
      { ...retainedPlan, retainGeneral: [{ id: "npm:manual-kit", reason: "旧工具将被停用，不能用新启用的工具冒充保留" }] },
      { ...retainedPlan, retainGeneral: [{ id: "skill:external-candidate", reason: "非本机资源" }] },
    ]) assert.equal((await env.tool("assemble_scenario", invalid, ctx)).isError, true);
    assert.equal(confirmations, 0);
    const result = await env.tool("assemble_scenario", retainedPlan, ctx);
    assert.equal(result.details.status, "applied");
    assert.equal(confirmations, 1);
    assert.match(env.state.messages.findLast(m => m.customType === "function-assembled").content, /跨任务通用保留/);
    assert.ok(env.state.active.includes("lens_diagnostics"));
    assert.ok(!env.state.active.includes("manual_upload"));
    await env.state.handlers.agent_settled[0]({}, ctx);
    const normal = { systemPrompt: "base", systemPromptOptions: { skills: env.commands.map(c => ({ name: c.name.slice(6) })) } };
    await env.state.handlers.before_agent_start[0](normal, ctx);
    assert.deepEqual(normal.systemPromptOptions.skills.map(s => s.name), ["pi-lens-lsp-navigation", "guide-writing"]);
    // A later model can make a different determination: there is no permanent allow-list.
    ctx.ui.confirm = async () => true;
    await openRequest(env, cmd, ctx);
    const updated = await env.tool("assemble_scenario", docsPlan(), ctx);
    assert.equal(updated.details.status, "applied");
    assert.ok(!env.state.active.includes("lens_diagnostics"));
    assert.ok(updated.details.disabledSkills.includes("pi-lens-lsp-navigation"));
    await env.state.handlers.agent_settled[0]({}, ctx);
    await openRequest(env, cmd, ctx);
    assert.match((await env.tool("assemble_scenario", retainedPlan, ctx)).content[0].text, /retainGeneral 只能列.*已启用/, "不能借保留恢复上轮停用的资源");
  }
});

test("显式排除项不进入通用候选，且不能用通用标签绕过排除", async t => {
  const env = fixture(t), ctx = env.ctx();
  const ids = ["npm:pi-lens", "skill:pi-lens-lsp-navigation"];
  let confirmations = 0;
  ctx.ui.confirm = async () => { confirmations++; return false; };
  try {
    for (const id of ids) await env.run(`assign ${id} none`, ctx);
    const prompt = await openRequest(env, "resume", ctx);
    const brief = factsIn(prompt, "当前已启用资源（只列事实，不预判通用）：");
    assert.ok(!brief.plugins.items.some(([id]) => id === ids[0]));
    assert.ok(!brief.skills.items.some(([id]) => `skill:${id}` === ids[1]));
    const plan = { ...docsPlan(), plugins: [ids[0]], tools: ["lens_diagnostics"], skills: ["pi-lens-lsp-navigation"],
      retainGeneral: ids.map(id => ({ id, reason: "不能因通用而覆盖排除设置" })) };
    assert.equal((await env.tool("assemble_scenario", plan, ctx)).isError, true);
    assert.equal(confirmations, 0);
    assert.deepEqual(env.state.active, env.active);
  } finally { for (const id of ids) await env.run(`assign ${id} auto`, ctx); }
});

test("有数百项工具也能直接提交需求清单，不选预设且不用翻目录", async t => {
  const env = fixture(t), ctx = env.ctx({ confirms: [true] });
  fs.appendFileSync(path.join(env.cwd, "HANDOFF.md"), "长文档中的验收证据📷\n".repeat(300));
  env.state.tools.push(...pkgTools("large-kit", Array.from({ length: 480 }, (_, i) => `kit_${i}`)));
  await openRequest(env, "用手册渲染工具交付操作说明", ctx);
  const { workflow, ...plan } = docsPlan();
  const result = await env.tool("assemble_scenario", plan, ctx);
  assert.equal(result.details.status, "applied", result.content[0].text);
  assert.equal(result.details.workflow, "direct");
  assert.deepEqual(result.details.enabled, ["manual_render"]);
  assert.doesNotMatch(result.content[0].text, /使用手册.*场景|预设/);
});

test("按需查得到简表外的工具，宽查询只返回限额内的完整记录", async t => {
  const env = fixture(t); const old = process.env.CTX_REPLACE_TRIGGER_BYTES;
  t.after(() => { if (old === undefined) delete process.env.CTX_REPLACE_TRIGGER_BYTES; else process.env.CTX_REPLACE_TRIGGER_BYTES = old; });
  process.env.CTX_REPLACE_TRIGGER_BYTES = "1024";
  const extra = pkgTools("large-kit", Array.from({ length: 160 }, (_, i) => `kit_${i}`));
  for (const tool of extra) tool.description = "工具说明与核对证据📷".repeat(22);
  env.state.tools.push(...extra);
  const trigger = await openRequest(env, "核对一项专业能力");
  assert.ok(!trigger.content.includes("kit_159"), "不把无关工具的全量目录塞进提示");
  const broad = await env.tool("suggest_scenario", { query: "kit_", kind: "tool" });
  assert.ok(!broad.isError);
  const body = broad.content[0].text, { total, items } = JSON.parse(body);
  assert.equal(total, 160);
  assert.ok(items.length > 0 && items.length < total);
  assert.ok(Buffer.byteLength(body) <= 1024);
  assert.doesNotMatch(body, /nextPage|manualPreset|�/);
  const exact = JSON.parse((await env.tool("suggest_scenario", { ids: ["kit_159"] })).content[0].text);
  assert.equal(exact.total, 1);
  assert.deepEqual(exact.items.map(({ id, owner, active }) => [id, owner, active]), [["kit_159", "npm:large-kit", false]]);
  const missing = await env.tool("suggest_scenario", { query: "不存在的专业能力" });
  assert.deepEqual(JSON.parse(missing.content[0].text), { total: 0, items: [] });
});

test("宿主必须启动真实回合：错标记、跨会话、跨工作区和取消信号不授权读取或提案", async (t) => {
  const env = fixture(t);
  const current = env.ctx();
  const foreign = { ...current, sessionManager: { getSessionId: () => "different" } };
  const otherCwd = { ...current, cwd: path.join(env.cwd, "other") };
  await env.state.submit("/function resume", current, { deferUserTurn: true });
  const sent = env.state.userMessages.at(-1);
  assert.ok(sent);
  assert.equal((await env.tool("suggest_scenario", {}, current)).isError, true, "入队不等于启动模型回合");
  await replayOldTrigger(env, { customType: "function-project-analysis", details: { token: "wrong" } }, current);
  assert.equal((await env.tool("suggest_scenario", {}, current)).isError, true);
  assert.equal((await env.tool("assemble_scenario", modelPlan(), current)).isError, true, "旧标记不能降级为独立装配");
  await env.state.startUserTurn(sent, current);
  for (const wrong of [foreign, otherCwd]) {
    assert.equal((await env.tool("suggest_scenario", {}, wrong)).isError, true);
    assert.equal((await env.tool("assemble_scenario", docsPlan(), wrong)).isError, true);
  }
  assert.equal((await env.tool("assemble_scenario", modelPlan(), current)).isError, true);
  const aborted = AbortSignal.abort();
  assert.equal((await env.tool("suggest_scenario", {}, current, aborted)).isError, true);
  assert.equal((await env.tool("assemble_scenario", docsPlan(), current, aborted)).isError, true);
  assert.equal(env.state.handlers.tool_call[0]({ toolName: "bash" }, current).block, true);
  assert.deepEqual(env.state.active, env.active);
});

test("目录变化拒绝旧计划；回合结束或触发消息重放均不能再次装配", async (t) => {
  const env = fixture(t);
  const current = env.ctx();
  const message = await openRequest(env, "resume", current);
  current.ui.confirm = async () => { env.state.tools.splice(env.state.tools.findIndex(t => t.name === "manual_render"), 1); return true; };
  const res = await env.tool("assemble_scenario", docsPlan(), current);
  assert.equal(res.details.cancelled, true);
  env.state.handlers.agent_settled[0]({}, current);
  assert.doesNotMatch((await env.tool("suggest_scenario", {}, current)).content[0].text, /HANDOFF\.md/, "普通调用不再看到过期项目证据");
  assert.equal((await env.tool("assemble_scenario", docsPlan(), current)).isError, true);
  assert.equal((await env.tool("assemble_scenario", { ...docsPlan(), standalone: true }, current)).isError, true);
  await replayOldTrigger(env, message, current);
  assert.equal((await env.tool("suggest_scenario", {}, current)).isError, true);
  assert.equal((await env.tool("assemble_scenario", modelPlan(), current)).isError, true);
  assert.equal(env.state.handlers.tool_call[0]({ toolName: "bash" }, current).block, true);
  env.state.handlers.agent_settled[0]({}, current);
  assert.equal(env.state.handlers.tool_call[0]({ toolName: "bash" }, current), undefined);
  assert.deepEqual(env.state.active, env.active);
  assert.equal(env.state.setCalls.length, 0);
});

test("恢复只应用存档里确认过的模型清单，不用新文档或分类器补选", async (t) => {
  const env = fixture(t);
  const ctx = env.ctx({ confirms: [true] });
  await openRequest(env, "resume", ctx);
  const applied = await env.tool("assemble_scenario", docsPlan(), ctx);
  assert.ok(!applied.isError, applied.content[0].text);
  const last = env.state.entries.at(-1).d;
  fs.writeFileSync(path.join(env.cwd, "HANDOFF.md"), "- [ ] 开发 Pi 插件，分析 LSP 错误");
  const legacy = { ...last, id: "docs", custom: { ...last.custom, plan: { ...last.custom.plan, scenario: "docs" } } };
  for (const saved of [last, legacy]) {
    const { pi, state } = makePi({ tools: env.tools, active: env.active, commands: env.commands });
    m.default(pi);
    const reload = { ...makeCtx(state), cwd: env.cwd, sessionManager: { getSessionId: () => "same", getBranch: () => [{ type: "custom", customType: "function-scenario", data: saved }] } };
    await state.handlers.before_agent_start[0]({ systemPrompt: "base" }, reload);
    assert.deepEqual(state.active, applied.details.tools);
    assert.equal(state.entries.length, 0, "恢复不重新提交或增加统计");
  }
});
