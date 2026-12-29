# 研发中心 Agent 流水线

本目录是研发中心 Agent 技能体系。**唯一入口是编排 agent**（`orchestrator/SKILL.md`，技能名 `devtriad`）。

> 如果你是被编排 agent 派发的**部门子代理**（收到的提示词里指定了部门 SKILL 的路径），**忽略本文件**，按收到的部门 SKILL 执行。本文件只约束入口会话和编排 agent。

收到原始 PRD / 需求清单 / 原型说明，或**已交付后的问题反馈**（线上 BUG、真实环境问题、验收后口径变更）时：

1. 先加载 `devtriad`（或读 `orchestrator/SKILL.md`），按它的系统提示词工作，由它做入口检查并调度后续阶段（交付后反馈由它新开 `<原slug>-fixN` / `<原slug>-vN` 并先派测试部分诊，原已交付 slug 只读不改）。
2. 不要自己直接加载 `requirement-design/`、`development/`、`qa/`、`review/` 的 SKILL 开工——这四个部门只由编排 agent 用 `subagent` 派发，不由用户直接触发。
3. 部门必须用平台的独立上下文子代理能力派发（DSH：`subagent` 工具），一个部门一个独立子代理；不要用会继承历史的 fork 模式（DSH：`subagent_fork`），也不要同一上下文顺序加载部门 SKILL 自己干活。平台没有独立子代理能力就不启动流水线——能力对照见 `README.md` §10「跨工具使用」。
4. 编排 agent 不代写部门产物（`05-review/review.json` 由评审部自己写入），也不自动执行 `git commit`；交付版本以交付说明里的 `deliveredCommit` + `delivery.patch` + `untracked/` 快照为准。

**目标项目的规则文件**（`<repo>/AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`.cursor/rules`、`.trae/rules`、`.claude`、`.codex` 等，以及用户级 `~/.codex/AGENTS.md`、`~/.claude/CLAUDE.md`）不在这里：它们不在本目录的 cwd 下时 DSH 不会自动注入，由编排 agent 采集路径传给部门、部门按绝对路径读（见 `references/project-rules.md`）。

完整的流程、门禁、产物目录见 `README.md`。
