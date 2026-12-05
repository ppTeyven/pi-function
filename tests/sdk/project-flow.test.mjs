// Run via npm run test:sdk. Real Pi session and tool loop, with a synthetic model and registry.
// Set PI_FUNCTION_TEST_CONTEXT_MODE to the installed context-mode pi/index.js to run its real folding hook.
// On Windows also pass an isolated PI_FUNCTION_TEST_ARTIFACTS directory; remove it after Node releases SQLite.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

function sdkEntry() {
  if (process.env.PI_FUNCTION_TEST_SDK) return path.resolve(process.env.PI_FUNCTION_TEST_SDK);
  const name = "@earendil-works/pi-coding-agent";
  try { return fileURLToPath(import.meta.resolve(name)); } catch { /* Local package or pi-web installation */ }
  const web = process.env.APPDATA && path.join(process.env.APPDATA, "npm/node_modules/@agegr/pi-web/node_modules", name, "dist/index.js");
  if (web && fs.existsSync(web)) return web;
  throw new Error("Set PI_FUNCTION_TEST_SDK to the installed Pi SDK dist/index.js; nothing is downloaded by this test.");
}

const projectText = "按访谈原文整理字幕，保留时间轴";
const png = { type: "image", mimeType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIioAAAAASUVORK5CYII=" };
const query = (source, query) => ({ source, query });
const capabilities = [
  { capability: "字幕对时", queries: [query("skills.sh", "captions"), query("skillhub", "caption timing"), query("npm", "timeline")] },
  { capability: "音频降噪", queries: [query("skillhub", "noise reduction"), query("skills.sh", "audio cleanup"), query("skillhub", "audio filter")] },
  { capability: "人工校对", queries: [query("skills.sh", "proofread"), query("skillhub", "caption quality"), query("skillhub", "caption review")] },
];
const plan = { plugins: [], tools: [], skills: ["find-skill-skillhub"], reason: "验证装配", gaps: [],
  retainGeneral: [{ id: "skill:find-skill-skillhub", reason: "可供视频、文档等无关任务分别查找缺失技能" }],
  coverage: capabilities.map(({ capability }, i) => ({ capability, resources: [], evidence: "本机没有经核实的专项资源", gap: `待补：${capability}`,
    candidates: i === 0 ? [{ id: "demo/docs/captions", fit: "目录介绍字幕，未验证校时示例" }, { id: "pi-timeline", fit: "目录介绍时间轴，未验证兼容性" }] : [] })),
  progress: { stage: "准备", goal: "摘要不是原需求", done: [], openTasks: [], blockers: [], nextSteps: [], evidence: ["HANDOFF.md"] } };
const text = content => typeof content === "string" ? content : (content || []).filter(p => p.type === "text").map(p => p.text).join("\n");

const foldAt = 4096;
const foldingFixture = pi => pi.on("tool_result", event => {
  if (Buffer.byteLength(text(event.content)) > foldAt) {
    return { content: [{ type: "text", text: `ctx_search({queries:["suggest_scenario"], source:"fixture"}) searches the whole output (${Buffer.byteLength(text(event.content))} B).` }] };
  }
});

test("real SDK: a folded Find Skills receipt reaches the proposal model in the same run", { timeout: 30000 }, async t => {
  const entry = pathToFileURL(sdkEntry());
  const folderPath = process.env.PI_FUNCTION_TEST_CONTEXT_MODE;
  const artifacts = process.env.PI_FUNCTION_TEST_ARTIFACTS;
  if (folderPath && process.platform === "win32") assert.ok(artifacts, "Set PI_FUNCTION_TEST_ARTIFACTS to an existing temporary directory for the real SQLite hook.");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-function-sdk-proof-"));
  const cwd = path.join(tmp, "work"), agentDir = path.join(tmp, "agent");
  const contextData = folderPath && artifacts ? fs.mkdtempSync(path.join(path.resolve(artifacts), "context-mode-")) : path.join(tmp, "context-mode");
  const env = { PI_CODING_AGENT_DIR: agentDir, PI_FUNCTION_STORE: path.join(tmp, "loadout.json"), PI_FUNCTION_PROFILE: path.join(tmp, "profile.json"),
    HOME: tmp, USERPROFILE: tmp, PI_OFFLINE: "1", PI_TELEMETRY: "0", CONTEXT_MODE_DATA_DIR: contextData, CTX_REPLACE_TRIGGER_BYTES: String(foldAt) };
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  let session, shutdown;
  t.after(async () => {
    try { if (session) { await session.abort(); await shutdown(session.extensionRunner, { type: "session_shutdown", reason: "quit" }); session.dispose(); } }
    finally {
      for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });
  const guide = path.join(cwd, ".agents/skills/find-skills/SKILL.md");
  for (const [file, id] of [[guide, "find-skills"], [path.join(agentDir, "skills/find-skill-skillhub/SKILL.md"), "find-skill-skillhub"]]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `---\nname: ${id}\ndescription: Local finder fixture\n---\nFinder guide fixture: ${id}.`);
  }
  fs.writeFileSync(path.join(cwd, "HANDOFF.md"), "# Handoff\n" + "- [ ] 核对字幕🎞️\n".repeat(500));
  const { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager } = await import(entry.href);
  const { AuthStorage } = await import(new URL("core/auth-storage.js", entry));
  ({ emitSessionShutdownEvent: shutdown } = await import(new URL("core/extensions/runner.js", entry)));
  const ai = createRequire(entry).resolve.paths("@earendil-works/pi-ai").map(dir => path.join(dir, "@earendil-works/pi-ai/dist/index.js")).find(f => fs.existsSync(f));
  assert.ok(ai, "expected pi-ai beside the installed SDK");
  const { AssistantMessageEventStream } = await import(pathToFileURL(ai));
  const { default: functionMenu } = await import("../../function-menu.js");
  const foldToolOutput = folderPath ? (await import(pathToFileURL(path.resolve(folderPath)))).default : foldingFixture;
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), modelsPath: path.join(tmp, "models.json"), modelsStorePath: path.join(tmp, "models-store.json"), allowModelNetwork: false });
  const trace = [], requests = [], receipts = [], errors = [], notices = [], projectCalls = [];
  let mode, turns = 0, confirmed = 0, ordinaryImages, projectImages, projectPrompt, preview, modelLookup, ordinaryLookup;
  const originalRequest = `/function “${projectText}”`;
  const provider = "offline-function-fixture", cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const observation = pi => {
    pi.on("before_agent_start", e => {
      mode = e.messageType === "custom" ? e.message.customType : e.prompt === originalRequest ? "function-project-analysis" : "ordinary";
      trace.push(`start:${mode}`);
    });
    pi.on("agent_settled", () => { trace.push(`settled:${mode}`); });
  };
  modelRuntime.registerProvider(provider, { baseUrl: "http://127.0.0.1:1", api: "offline-function-api", apiKey: "fixture", models: [
    { id: "test", name: "Offline", reasoning: false, input: ["text", "image"], cost, contextWindow: 131072, maxTokens: 2048 }],
    streamSimple(model, context) {
      const n = ++turns;
      if (n > 65) throw new Error("Offline fixture exceeded its 65-request hard limit");
      const last = context.messages.findLast(m => m.role === "toolResult"), imageCount = context.messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(p => p.type === "image") : []).length;
      let call;
      if (mode === "function-project-analysis") {
        projectImages ??= imageCount;
        assert.equal(context.messages.filter(m => m.role === "user" && text(m.content) === originalRequest).length, 1, "the actual user prompt appears once in this run");
        if (last) receipts.push(text(last.content));
        if (!projectCalls.length) {
          projectPrompt = context.messages.map(m => text(m.content)).find(t => t.includes("\n项目证据：") && t.includes(projectText));
          call = ["assemble_scenario", plan]; // Prove that ignoring discovery cannot open confirmation.
        } else if (projectCalls.length === 1) {
          assert.ok(last.isError);
          call = ["suggest_scenario", { lookup: { capabilities } }];
        } else if (projectCalls.length === 2) {
          assert.equal(last.toolName, "suggest_scenario");
          modelLookup = text(last.content);
          if (modelLookup.startsWith("{") && !modelLookup.includes("ctx_search(")) call = ["assemble_scenario", plan];
        }
        if (call) projectCalls.push(call[0]);
      } else {
        ordinaryImages = imageCount;
        if (confirmed) ordinaryLookup = text(context.messages.findLast(m => m.role === "toolResult" && m.toolName === "suggest_scenario")?.content);
      }
      const msg = { role: "assistant", content: [], api: model.api, provider, model: model.id, timestamp: Date.now(), stopReason: "pending",
        usage: { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } } };
      const stream = new AssistantMessageEventStream();
      stream.push({ type: "start", partial: structuredClone(msg) });
      msg.content.push(call ? { type: "toolCall", id: `call_${n}`, name: call[0], arguments: call[1] } : { type: "text", text: "stop" });
      msg.stopReason = call ? "toolUse" : "stop";
      stream.push({ type: "done", reason: msg.stopReason, message: msg });
      return stream;
    } });
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, additionalSkillPaths: [guide], extensionFactories: [functionMenu, foldToolOutput, observation] });
  await resourceLoader.reload();
  const sm = SessionManager.inMemory(cwd);
  ({ session } = await createAgentSession({ cwd, agentDir, model: modelRuntime.getModel(provider, "test"), modelRuntime, settingsManager, resourceLoader, sessionManager: sm }));
  await session.bindExtensions({ mode: "rpc", onError: e => errors.push(String(e.error)), uiContext: { notify: m => notices.push(m), setEditorText() {}, confirm: async (_title, body) => {
    assert.equal(requests.length, 9, "first confirmation is shown only after all nine queries across three capabilities");
    preview = body; confirmed++; return true;
  } } });

  settingsManager.setBlockImages(true);
  await session.prompt("/function rejected", { images: [png], source: "rpc" });
  assert.ok(notices.some(s => s.includes("禁止向模型发送图片")));
  assert.equal(turns, 0); assert.ok(!JSON.stringify(sm.getBranch()).includes(png.data));
  settingsManager.setBlockImages(false); await session.prompt("ordinary next turn"); assert.equal(ordinaryImages, 0);

  // Use real SDK tool execution and real response parsing. Replace only the public transport: no outbound traffic, keys, local servers or alternate registry settings.
  t.mock.method(https, "get", (url, options, callback) => {
    requests.push(url.href); assert.equal(options.agent, false); assert.equal(options.rejectUnauthorized, true); assert.equal(url.protocol, "https:");
    const req = new EventEmitter(); req.destroy = e => req.emit("error", e);
    const notes = "可按每条素材的时间轴建立标记并逐项复查".repeat(7);
    const found = ["caption timing", "audio filter", "caption quality"].includes(url.searchParams.get("keyword"));
    const data = url.hostname === "skills.sh" ? { skills: [{ id: "demo/docs/captions", name: "Captions" }, { id: "docs.example.org/read-captions", name: notes }] }
      : url.hostname === "api.skillhub.cn" ? { code: 0, data: { skills: found ? [1, 2, 3].map(n => ({ slug: `skillhub-${n}-transcript-timing-filter-for-isolated-regression`, description_zh: notes })) : [] } }
      : url.hostname === "registry.npmjs.org" ? { objects: [{ package: { name: "pi-timeline", description: "Timeline", keywords: ["pi-package"] } }, { package: { name: "not-pi", keywords: [] } }] } : assert.fail("unexpected endpoint");
    const res = Readable.from([Buffer.from(JSON.stringify(data))]); res.statusCode = url.searchParams.get("q") === "proofread" ? 503 : 200;
    res.on("close", () => req.emit("close")); queueMicrotask(() => callback(res)); return req;
  });
  process.env.PI_OFFLINE = "0"; // registry transport is mocked above; ModelRuntime network remains disabled
  const before = session.getActiveToolNames();
  let unsubscribe;
  const settled = new Promise(resolve => {
    unsubscribe = session.subscribe(event => { if (event.type === "agent_settled") resolve(); });
  });
  // The slash input starts a nested SDK user run; context-mode can make its admission asynchronous.
  try { await Promise.all([settled, session.prompt(originalRequest, { images: [png], source: "rpc" })]); }
  finally { unsubscribe(); }
  assert.deepEqual(sm.getBranch().filter(e => e.type === "custom_message" && e.customType === "function-request" && e.display).map(e => e.content), ["/function rejected"]);
  assert.deepEqual(sm.getBranch().filter(e => e.type === "message" && e.message.role === "user").map(e => text(e.message.content)), ["ordinary next turn", originalRequest],
    `accepted request history; ${JSON.stringify({ trace, errors, notices, calls: projectCalls })}`);
  const storedLookup = sm.getBranch().find(e => e.type === "message" && e.message.role === "toolResult" && e.message.toolName === "suggest_scenario");
  assert.match(text(storedLookup?.message.content), /ctx_search\(/, "the tool-result hook really folded the receipt");
  assert.ok(modelLookup?.startsWith("{") && !modelLookup.includes("ctx_search("),
    `the next model received only a folded pointer: ${(modelLookup || "").slice(0, 350)}`);
  assert.ok(Buffer.byteLength(modelLookup) > foldAt);
  const { groups, installed, activeResources } = JSON.parse(modelLookup);
  assert.deepEqual(groups.map(g => g.capability), capabilities.map(g => g.capability));
  assert.deepEqual(groups.map(g => g.attempts.map(a => a.status)), [
    ["candidates", "candidates", "candidates"], ["empty", "candidates", "candidates"], ["error", "candidates", "empty"],
  ]);
  assert.deepEqual(groups.map(g => g.attempts.flatMap(a => a.candidates || []).length), [6, 5, 3]);
  assert.ok(groups.at(-1).attempts[1].candidates.at(-1).description.includes("逐项复查"));
  assert.ok(installed.skills.items.includes("find-skill-skillhub"));
  assert.ok(activeResources.skills.items.some(([id]) => id === "find-skill-skillhub"));
  assert.deepEqual(errors, []); assert.equal(projectImages, 1); assert.equal(confirmed, 1);
  assert.deepEqual(projectCalls, ["assemble_scenario", "suggest_scenario", "assemble_scenario"]);
  assert.match(projectPrompt, /HANDOFF\.md.*核对字幕🎞️/);
  assert.match(projectPrompt, /Find Skills.*find-skill-skillhub/);
  assert.doesNotMatch(projectPrompt, /nextPage|manualPreset|已装能力简表（/);
  assert.deepEqual(trace, ["start:ordinary", "settled:ordinary", "start:function-project-analysis", "settled:function-project-analysis"]);
  assert.ok(receipts.some(x => x.includes("首次提案前必须先用")));
  assert.ok(receipts.some(x => x.includes("用户已确认，清单已应用")));
  assert.equal(requests.length, 9); assert.ok(!requests.some(u => [...new URL(u).searchParams.values()].some(p => p.includes(projectText))));
  const proposal = sm.getBranch().findLast(e => e.customType === "function-proposal");
  assert.equal(proposal?.display, true);
  assert.equal(proposal.content, preview);
  for (const fact of ["跨任务通用保留", "可供视频、文档等无关任务", "字幕对时", "音频降噪", "人工校对", "https://skills.sh/demo/docs/captions", "无命中", "https://www.npmjs.com/package/pi-timeline", "HTTP 503", "未验证校时示例"]) assert.ok(preview.includes(fact), fact);
  assert.ok(!preview.includes("not-pi"));
  assert.deepEqual(session.getActiveToolNames(), before, "discovered candidates never become active tools");
  assert.deepEqual(JSON.parse(fs.readFileSync(env.PI_FUNCTION_STORE, "utf8")).active.custom.plan.skills, ["find-skill-skillhub"]);
  await session.prompt("ordinary after project");
  assert.match(ordinaryLookup, /ctx_search\(/, "ordinary model calls still see the folded history, not the temporary receipt");
  let disposition; await session.prompt("/skill:find-skills again", { source: "rpc", preflightResult: d => { disposition = d; } });
  assert.equal(disposition, "handled");
});
