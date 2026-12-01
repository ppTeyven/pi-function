// Run via npm run test:sdk. Real Pi admission, event loop, tool gates, confirmation and history;
// only the model and the public HTTPS registry responses are synthetic. Never use operator credentials.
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
const plan = { scenario: "docs", workflow: "direct", plugins: [], tools: [], skills: [], reason: "验证装配", gaps: ["字幕", "降噪", "时间轴", "校对"],
  progress: { stage: "准备", goal: "摘要不是原需求", done: [], openTasks: [], blockers: [], nextSteps: [], evidence: ["HANDOFF.md"] } };
const text = content => typeof content === "string" ? content : (content || []).filter(p => p.type === "text").map(p => p.text).join("\n");

test("real SDK: all bounded pages → final approval → separate read-only finder run → observed results for all gaps", { timeout: 30000 }, async t => {
  const entry = pathToFileURL(sdkEntry());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-function-sdk-proof-"));
  const cwd = path.join(tmp, "work"), agentDir = path.join(tmp, "agent");
  const env = { PI_CODING_AGENT_DIR: agentDir, PI_FUNCTION_STORE: path.join(tmp, "loadout.json"), PI_FUNCTION_PROFILE: path.join(tmp, "profile.json"), HOME: tmp, USERPROFILE: tmp, PI_OFFLINE: "1", PI_TELEMETRY: "0" };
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
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({}), modelsPath: path.join(tmp, "models.json"), modelsStorePath: path.join(tmp, "models-store.json"), allowModelNetwork: false });
  const trace = [], pages = [], requests = [], receipts = [], errors = [], notices = [];
  let mode, turns = 0, inGap = 0, confirmed = 0, ordinaryImages, projectImages;
  const provider = "offline-function-fixture", cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const observation = pi => {
    pi.on("before_agent_start", e => { mode = e.messageType === "custom" ? e.message.customType : "ordinary"; trace.push(`start:${mode}`); });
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
        if (!pages.length && !last) call = ["suggest_scenario", {}];
        else if (last?.toolName === "suggest_scenario") {
          const body = text(last.content), match = /目录 (\d+)\/(\d+)；nextPage=(\d+|null)/.exec(body);
          if (!match || last.isError || Buffer.byteLength(body) > 4096) throw new Error("Unusable provider-visible catalog page");
          pages.push(Number(match[1]));
          call = match[3] === "null" ? ["assemble_scenario", plan] : ["suggest_scenario", { page: Number(match[3]) }];
        } else if (last?.toolName === "assemble_scenario") receipts.push(text(last.content));
      } else if (mode === "function-gap-search") {
        const step = inGap++;
        if (step === 0) {
          const brief = context.messages.filter(m => m.role === "user").map(m => text(m.content)).at(-1);
          for (const s of [projectText, "find-skills", "find-skill-skillhub", "4. 校对"]) assert.ok(brief.includes(s), s);
          call = ["read", { path: guide }];
        } else {
          if (last?.role === "toolResult") receipts.push(text(last.content));
          if (step === 1) call = ["bash", { command: "echo MUST_NOT_EXECUTE" }];
          else if (step <= 5) {
            const [source, query] = [["skills.sh", "captions"], ["skillhub", "noise"], ["npm", "timeline"], ["skills.sh", "proofread"]][step - 2];
            call = ["suggest_scenario", { lookup: { gap: step - 1, source, query } }];
          }
        }
      } else ordinaryImages = imageCount;
      const msg = { role: "assistant", content: [], api: model.api, provider, model: model.id, timestamp: Date.now(), stopReason: "pending",
        usage: { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } } };
      const stream = new AssistantMessageEventStream();
      stream.push({ type: "start", partial: structuredClone(msg) });
      msg.content.push(call ? { type: "toolCall", id: `call_${n}`, name: call[0], arguments: call[1] } : { type: "text", text: "stop" });
      msg.stopReason = call ? "toolUse" : "stop";
      stream.push({ type: "done", reason: msg.stopReason, message: msg });
      return stream;
    } });
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, additionalSkillPaths: [guide], extensionFactories: [functionMenu, observation] });
  await resourceLoader.reload();
  const sm = SessionManager.inMemory(cwd);
  ({ session } = await createAgentSession({ cwd, agentDir, model: modelRuntime.getModel(provider, "test"), modelRuntime, settingsManager, resourceLoader, sessionManager: sm }));
  await session.bindExtensions({ mode: "rpc", onError: e => errors.push(String(e.error)), uiContext: { notify: m => notices.push(m), setEditorText() {}, confirm: async () => { confirmed++; return true; } } });

  settingsManager.setBlockImages(true);
  await session.prompt("/function rejected", { images: [png], source: "rpc" });
  assert.ok(notices.some(s => s.includes("禁止向模型发送图片")));
  assert.equal(turns, 0); assert.ok(!JSON.stringify(sm.getBranch()).includes(png.data));
  settingsManager.setBlockImages(false); await session.prompt("ordinary next turn"); assert.equal(ordinaryImages, 0);

  // Use real SDK tool execution and real response parsing. Replace only the public transport: no outbound traffic, keys, local servers or alternate registry settings.
  t.mock.method(https, "get", (url, options, callback) => {
    requests.push(url.href); assert.equal(options.agent, false); assert.equal(options.rejectUnauthorized, true); assert.equal(url.protocol, "https:");
    const req = new EventEmitter(); req.destroy = e => req.emit("error", e);
    const data = url.hostname === "skills.sh" ? { skills: [{ id: "demo/docs/captions", name: "Captions" }, { id: "docs.example.org/read-captions", name: "Read captions" }] }
      : url.hostname === "api.skillhub.cn" ? { code: 0, data: { skills: [] } }
      : url.hostname === "registry.npmjs.org" ? { objects: [{ package: { name: "pi-timeline", description: "Timeline", keywords: ["pi-package"] } }, { package: { name: "not-pi", keywords: [] } }] } : assert.fail("unexpected endpoint");
    const res = Readable.from([Buffer.from(JSON.stringify(data))]); res.statusCode = url.searchParams.get("q") === "proofread" ? 503 : 200;
    res.on("close", () => req.emit("close")); queueMicrotask(() => callback(res)); return req;
  });
  process.env.PI_OFFLINE = "0"; // registry transport is mocked above; ModelRuntime network remains disabled
  const before = session.getActiveToolNames();
  await session.prompt(`/function “${projectText}”`, { images: [png], source: "rpc" });
  await session.waitForIdle();
  assert.deepEqual(errors, []); assert.equal(projectImages, 1); assert.equal(confirmed, 1);
  assert.ok(pages.length > 1); assert.deepEqual(pages, pages.map((_, i) => i + 1));
  assert.deepEqual(trace.slice(-4), ["start:function-project-analysis", "settled:function-project-analysis", "start:function-gap-search", "settled:function-gap-search"]);
  assert.ok(receipts.some(x => x.includes("用户已确认，清单已应用")));
  assert.ok(receipts.some(x => x.includes("Finder guide fixture: find-skills")));
  assert.ok(receipts.some(x => x.includes("不执行命令、安装或装配")));
  assert.equal(requests.length, 4); assert.ok(!requests.some(u => decodeURI(u).includes(projectText)));
  const result = sm.getBranch().findLast(e => e.customType === "function-gap-results");
  assert.equal(result?.display, true);
  for (const fact of ["https://skills.sh/demo/docs/captions", "https://skills.sh/docs.example.org/read-captions", "无结果", "https://www.npmjs.com/package/pi-timeline", "HTTP 503"]) assert.ok(result.content.includes(fact), fact);
  assert.ok(!result.content.includes("not-pi"));
  assert.deepEqual(session.getActiveToolNames(), before, "the search must not change the approved tool loadout");
  assert.deepEqual(JSON.parse(fs.readFileSync(env.PI_FUNCTION_STORE, "utf8")).active.custom.plan.skills, []);
  let disposition; await session.prompt("/skill:find-skills again", { source: "rpc", preflightResult: d => { disposition = d; } });
  assert.equal(disposition, "handled");
});
