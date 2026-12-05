<div align="center">
  <img src="assets/banner.gif?v=20261123" alt="Pi-function" width="100%">
  <h1>Pi-function</h1>
  <p><strong>根据需求选择插件、Skill 和工具，由你确认后启停。</strong></p>
  <p>
    <a href="https://github.com/ppTeyven/pi-function/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ppTeyven/pi-function?style=flat-square&color=F1BE58"></a>
    <a href="https://www.npmjs.com/package/pi-function"><img alt="npm" src="https://img.shields.io/npm/v/pi-function?style=flat-square&color=CB3837"></a>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/ppTeyven/pi-function?style=flat-square&color=4D9ABF"></a>
    <img alt="Pi 扩展" src="https://img.shields.io/badge/pi-extension-F09082?style=flat-square">
    <img alt="Node >= 20" src="https://img.shields.io/badge/node-20%2B-339933?style=flat-square&logo=node.js&logoColor=white">
  </p>
  <p><a href="#安装">安装</a> · <a href="#使用">使用</a> · <a href="#工作流">工作流</a> · <a href="README.md">English</a></p>
</div>

告诉 Pi-function 你要做什么，当前 Pi 模型就根据需求、项目进度和实际可用能力，提出本次要用的清单。**不用挑场景，不用翻目录；确认前不改工具也不执行任务。**

## 安装

```sh
pi install npm:pi-function
```

本地开发可用 `pi install ./path/to/pi-function`，也可把 `function-menu.js` 与旁边的 `resources/` 目录复制到 `~/.pi/agent/extensions/`（`resources/` 用于斜杠菜单补全）。两种方法选一种。已打开的会话空闲后用 `/reload` 加载改动。

需 Node 20+ 和支持扩展输入、工具启停、技能发现的 Pi 宿主。扩展无额外运行时依赖、无遥测，使用当前会话模型，不另配提供方。

## 使用

```text
/function "做一个产品官网，并写一篇发布公告。"
/function resume
```

| 命令 | 用途 |
|---|---|
| `/function "需求"` | 按本轮目标提出插件、技能和逐个工具的清单。 |
| `/function resume` | 分析整个项目的进度、阻塞和下一步，再给出清单。 |
| `/function` | 打开子功能菜单：项目续接、工作流、画像、重扫、状态、统计、还原。 |
| `/function workflow` | 独立选择工作流。 |
| `/function debug+research` | 直接指定工作流组合，确认后启用。 |
| `/function status` | 查看当前组合、工具与技能，以及未启用的可选工具。 |
| `/function profile` / `/function scan` | 查看能力角色，或重新扫描已装资源。 |
| `/function stats` / `/function stats reset` | 查看使用记录，或显式清零。 |
| `/function off` | 恢复宿主默认工具并解除会话技能限制。 |

`/pi-function` 是别名。Pi Web 支持把截图粘贴或上传到 `/function "需求"` 的**同一条消息**；也可以只输入 `/function` 并附图。当前模型必须支持图片输入；被拒收的图片不写入会话，也不会发给模型。终端里的本地路径不等于附件，取消后再次提交需重新附图。

项目请求提交后会像日常聊天一样显示为用户消息气泡；原文完整保留在历史里。证据卡单独显示简短预览。若它是未命名新会话的第一条消息，左栏显示用户输入的预览，不再显示 `(no messages)`。取消不会应用清单，也不会把已经发出的消息填回输入框。

**Pi Web 侧聊：** Pi Web 0.20.0 默认不给侧聊加载扩展工具。要在侧聊确认装配，需另用 [单独的宿主兼容补丁](https://github.com/ppTeyven/pi-function/tree/main/compat/pi-web-0.20.0)；也可以直接在主聊用 `/function`。只更新 npm 扩展不会修改 Pi Web。

### 装配怎么走

1. 需求和 `resume` 使用同一份有上限的项目证据：当前工作区的交接、决策、路线图等文档，Git 状态，以及最近会话或摘要。需求入口额外结合本轮原文和附图。
2. **先用 Find Skills。** 有可用 finder（`find-skills`、`find-skill-skillhub` 或 `skill-finder`）时，从交付验收拆出关键能力，每项换多个关键词只读检索，而不是等本机先报缺口。收到逐项回执才对照本机。无命中、查询失败和未查各自标明；离线或没有 finder 不等于没有缺口。
3. **先覆盖，再精简。** 确认框逐项交代本机资源及覆盖依据、候选能补哪一环、仍缺什么。漏交已检索能力的核对行、引用没保留的本机资源或冒充已查候选，都不会进入确认。必要 Skill、插件和工具要保留，只去无关或重复项。确认才应用，取消不改动；没有模型、装配工具或确认界面时只显示证据。
4. 「已装配」就是已经确认并生效。检索不会安装或执行候选；确认后不再另起检索。

**跨任务通用能力不按本轮无关项处理。** 每轮项目装配由当前模型从已启用的 Skill、插件里判断哪些值得跨任务保留，并在确认框单列理由。不设固定名单；通用保留不能打开尚未启用的能力，也不覆盖显式排除或宿主限制。它不替代本轮专项能力的核对。

装配只调整本会话的可选工具及技能，不改全局配置、不卸载插件、不执行项目工作。未选技能不进入模型技能目录，`/skill:` 调用也会暂停，重新装配或 `/function off` 可解除。这不是文件访问控制。若使用云端模型，需求、接收的附图和证据摘录会发给当前模型；公开目录只接收模型归纳的简短能力关键词，不接收项目文件、附图或需求原文。

### 从旧版升级

`/function assemble` 和 `/function scenario …` 不再打开场景选择器。用 `/function "需求"` 装配。旧场景 ID 不再直达预设，重载也不重新构建旧的场景组合；已经确认的精确模型清单与独立工作流仍可恢复。需要清掉现有组合时用 `/function off`。

## 工作流

工作流只定义**怎么执行**。手动选择时，按本机能力画像解析工作流套餐；模型提案里指定工作流时，不会在显式清单之外自动补插件、技能或工具。

| ID | 用途 |
|---|---|
| `direct` | 直接产出并自检。 |
| `outline` | 先确认结构、方案或最小原型。 |
| `research` | 先取证、交叉核对，再给结论。 |
| `debug` | 复现、定位、最小修复、回归验证。 |
| `parallel` | 确实需要并行时拆分独立工作。 |
| `review-gate` | 评审后只修关键差距，再复验。 |
| `phased` | 按规格和阶段计划逐项推进验收。 |
| `process-design` | 定义可复用流程的输入、输出、职责和验收。 |
| `offline` | 用本地资源完成，明确哪些步骤需要联网。 |

`/function profile` 用于查看工作流套餐引用的能力角色，不替需求装配选资源。未归类但实际注册的资源仍可按需选择。需手动排除时，可用 `/function assign <资源ID> none` 让资源不再进入之后的提案和套餐，`auto` 恢复可选。`infra` 只排除自动工作流套餐。

## 开发

```sh
npm test
npm run test:sdk
```

SDK 测试使用本机真实 Pi 宿主与离线模型夹具。见 [CONTRIBUTING.md](CONTRIBUTING.md) 和包含真实模型验收的 [TEST-PLAN.md](https://github.com/ppTeyven/pi-function/blob/main/TEST-PLAN.md)。

## 许可

[MIT](LICENSE)
