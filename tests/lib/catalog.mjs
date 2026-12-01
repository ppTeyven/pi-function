import assert from "node:assert/strict";

// Consume only what reaches the model, not an unbounded details side channel.
export async function readCatalog(read) {
  let page = 1, body = "";
  const seen = new Set();
  do {
    assert.ok(!seen.has(page) && seen.size < 240, "pagination must terminate");
    seen.add(page);
    const response = await read(page);
    const text = response.content[0].text;
    assert.ok(!response.isError, text);
    assert.ok(Buffer.byteLength(text) <= 4096, "must stay below context-mode's default replacement threshold");
    const header = text.slice(0, text.indexOf("\n"));
    const [, n, total, next] = /目录 (\d+)\/(\d+)；nextPage=(null|\d+)/.exec(header) || [];
    assert.equal(Number(n), page, header);
    assert.deepEqual(response.details, { page, totalPages: Number(total), nextPage: JSON.parse(next) });
    body += text.slice(text.indexOf("\n") + 1);
    page = JSON.parse(next);
  } while (page !== null);
  const facts = { scenarios: [], workflows: [], inventory: { tools: [], plugins: [], skills: [] } };
  for (const line of body.trimEnd().split("\n")) {
    if (line.startsWith("工具列：")) continue;
    const split = line.indexOf(" ");
    const item = JSON.parse(line.slice(split + 1));
    switch (line.slice(0, split)) {
      case "项目": facts.project = { ...item, documents: [] }; break;
      case "文档": facts.project.documents.push(item); break;
      case "能力角色": facts.roles = item; break;
      case "角色边界": facts.roleBoundaries = item; break;
      case "场景": facts.scenarios.push(item); break;
      case "工作流": facts.workflows.push(item); break;
      case "插件": facts.inventory.plugins.push(item); break;
      case "技能": facts.inventory.skills.push(item); break;
      case "工具": {
        const [name, owner, active, isProtected, selectable, description] = item;
        facts.inventory.tools.push({ name, owner, active: !!active, protected: !!isProtected, selectable: !!selectable, description });
        break;
      }
      default: assert.fail(`unknown catalog section: ${line.slice(0, split)}`);
    }
  }
  return facts;
}
