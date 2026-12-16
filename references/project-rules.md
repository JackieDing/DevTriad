# 项目规则采集（project-rules）

> 所有部门共用。**这是 code-recon 第 0 层的强制前置**：侦察之前先确认目标项目有哪些规则文件，把它们当硬约束对待。
> 为什么必须单列：项目规则不是“读一读就好”的参考资料。DSH 只会自动注入**当前会话 cwd 所在项目**的规则和用户级全局规则；当会话 cwd 是技能仓（如 `E:\Agent\develop-dep`）而目标仓库在 `D:\09Git\xxx` 时，**目标项目的 AGENTS.md 不会被自动注入到部门子代理**。不显式按绝对路径读，部门根本不知道项目有这些约束。

## 1. 要读哪些文件

先扫**目标仓库根**和**用户全局规则目录**，再读内容。**规则文件正文通常几十到几百行，不按“最多 3 个”硬卡**——按优先级读完所有存在的强制规则；只有特别大的参考文档（如整本指南）才节选。

### A. 目标仓库内（存在就列出来）

| 工具族 | 文件 / 目录 | 说明 |
|---|---|---|
| DSH / Claude / Codex / 通用 | `AGENTS.md`、`CLAUDE.md`、`AGENTS.local.md`、`CLAUDE.local.md` | 第一优先；`CLAUDE.md` 与 AGENTS.md 内容重复时读一份即可 |
| DSH / Claude / Codex / 通用 | 从目标模块目录到仓库根路径上的 `AGENTS.md` | 子目录补充规则，逐级找，存在才读 |
| Gemini | `GEMINI.md` | Gemini Agent 的项目指南，常与 AGENTS.md 互补（如加密组件不可改、架构说明） |
| Cursor | `.cursor/rules/*.mdc`、`.cursor/rules/*.md`、`.cursor/skills/*/SKILL.md` | 逐文件读；`.mdc` frontmatter 有 `alwaysApply` / `globs` 时按适用性挑，不适用可跳过 |
| Trae | `.trae/rules/*.md` | 如 `git-commit-message.md` 这类强制格式 |
| Claude Code | `.claude/CHANGELOG_GUIDE.md`、`.claude/settings.json`、`.claude/settings.local.json` | 项目约定 + hook 配置（settings 里有 hook 说明哪些动作会被记录/拦截） |
| Codex | `.codex/config.toml`、`.codex/hooks.json`、`.codex/agents/`、`.codex/hooks/` | 配置文件/自定义 agent/钩子；有 agent 定义时，其指令也要看 |
| Copilot | `.github/copilot-instructions.md`、`.github/instructions/*.md` | 若存在 |
| Serena | `.serena/memories/*.md` | 记忆条目里可能有项目约定（有就扫一眼） |
| Windsurf 等其它 | `.windsurfrules`、`.windsurf/rules/` | 若存在 |
| 被 AGENTS.md 显式引用的 | 如 `I18N.md`、`.cursor/rules/*.mdc`、`docs/xxx.md` | 只读被标为“强制”的；AGENTS.md 引用了但上表没列到的，按引用路径打开 |

### B. 用户级全局规则（DSH 不会注入这些，必须显式读）

| 文件 | 说明 |
|---|---|
| `~/.dsh/AGENTS.md`、`~/.agents/AGENTS.md` | DSH 自己的用户级规则——DSH 会自动注入 main 和 subagent；**若部门上下文里没有，再按这两个路径补读** |
| `~/.codex/AGENTS.md` | Codex 的用户级规则——**DSH 不会注入**。这份常常包含跨项目、很具体的开发规则（如“先出方案等批准”“BUG 先写复现测试”“改超 3 个文件先拆分”），必须显式读 |
| `~/.claude/CLAUDE.md` | Claude Code 的用户级规则（如 CodeGraph 用法），存在就读 |
| `~/.gemini/GEMINI.md`（或 `GEMINI.md`） | 若存在 |
| `~/.cursor/rules/`、`~/.cursorrules`、`~/.trae/rules/`、`~/.aider.conf.yml` | 存在就读 |

> 本仓库自身的 `E:\Agent\develop-dep\AGENTS.md` 只面向入口会话（“先读 orchestrator”）。**部门子代理不要执行它**——它收到的是编排方给的部门 SKILL 路径，按那个执行。

### 优先级与冲突

1. 目标仓库的 `AGENTS.md` / `CLAUDE.md` > 项目内其它工具规则（`GEMINI.md`、`.cursor/rules`、`.trae/rules`、`.claude`、`.codex`）> 被引用的强制文档 > 用户级全局（`~/.codex/AGENTS.md`、`~/.claude/CLAUDE.md`、`~/.dsh/AGENTS.md`）
2. 同一件事两处规则不一致时 → **取更严格的那条**，并在 `repo-notes.md` 第 7 节和 `codebase-notes.md` 第 8 节里把冲突记下来，交设计部/用户裁决
3. 项目规则 > 通用编码习惯（以项目为准）

## 2. 从规则里提取什么

只提取**可执行、可判定**的条目，按类归并：

| 类别 | 例子 |
|---|---|
| 国际化 / 文案 | 用户可见中文必须 `tr()`；新增 key 要补 zh/en/ru 三套；禁止重复 key；模板插值写法 |
| 命名 / 代码风格 | 2 空格、camelCase、组件 PascalCase、目录约定、不许新造抽象 |
| 测试要求 | bug fix / 行为变更必须补回归测试；测试放在哪、怎么跑（`yarn jest <path>`） |
| 构建 / 校验 | 提交前必须跑的 lint/类型检查/构建命令 |
| 提交 / 流程 | commit message 格式、分支/MR 规则、是否禁止直接改某目录 |
| 禁止事项 | 禁止直接写裸中文、禁止改某文件、禁止引入新依赖 |

每条都要记 **来源文件:行**，否则没法追溯到原规则、返工时也说不清依据。

## 3. 记到哪、给谁用

**两层存放**（与 code-recon 的两层笔记一致）：

- **完整规则表 → 仓库级缓存** `<repo>/.rd/_repo/repo-notes.md` 第 7 节（跨需求复用）。每条带 来源文件:行、类别、怎么落地/怎么验；同时记一份**规则文件清单 + 各自 hash/最后修改时间**（供失效判断）。
- **需求级适用条目 →** `02-design/codebase-notes.md` 第 8 节：只列本需求改到的相关条目 + 引用 repo-notes，不重复抄完整表（见 code-recon §4）。

```markdown
## 8. 项目规则（本次适用）
| 规则 | 来源（文件:行） | 类别 | 怎么落地/怎么验 |
|---|---|---|---|
| 用户可见中文必须 tr('…') 包裹，新增 key 补 zh/en/ru | AGENTS.md:9-20 | i18n | 设计 A10 挂 AC；开发自测查 tr；测试抽查裸中文 |
| 新增 key 前先 grep 重复 | AGENTS.md:22-30 | i18n | 开发提交前跑文档里的查重命令 |
```

**缓存与失效**：规则文件 hash 未变时，**直接复用 repo-notes 第 7 节的规则表**，不重新读一遍所有规则文件；hash 变了（或 repo-notes 不存在/整份失效）→ 只重采集「项目规则」这一节（重新读规则文件、更新 hash 与规则表），不重跑其它侦察。规则文件里改了规则，必须把新条目合并进 repo-notes 并在 `codebase-notes.md` 第 8 节列出本次适用项。

- **设计部**：把可判定的规则变成 AC（挂到相关 REQ）或风险项 R；不能变成 AC 的（如“提交前跑 lint”）写进验证入口建议。
- **开发部**：动手前读 `codebase-notes.md` 第 8 节（需要完整规则表时读 `repo-notes.md` 第 7 节，只读不改）+ 原始规则文件里与自己改动相关的条目；自测里逐条确认对应的项目规则（例：查一遍新增的 `tr()` key 是否补了三套翻译、是否重复）。
- **测试部**：单独一维「项目规则符合性」——按 `codebase-notes.md` 第 8 节（需要时按 repo-notes 第 7 节）逐条验，比如 grep 改动文件里的裸中文、检查翻译 key 是否齐全且不重复、检查是否补了回归测试。
- **评审部**：核对测试报告是否覆盖了 `codebase-notes.md` 第 8 节的强制项；必要时核对 repo-notes 第 7 节。

## 4. 没找到 / 读不到时

- 目标仓库和用户级都没有任何规则文件 → 在 **repo-notes `## 7` 与 `codebase-notes.md` 第 8 节**写「目标仓库无规则文件」，不要写“无规则”。
- 规则文件存在但读不了（权限、加密）→ 写进没查清楚的地方并说明，让编排方/用户补。
- 只找到部分工具族（比如有 `GEMINI.md` 没有 `AGENTS.md`）→ 读有的那些，并注明「已找到的来源：…；未发现：…」。
- **不要**因为“读规则不在预算里”就跳过——规则正文一般只有几十到几百行，属于第 0 层的核心输入。
