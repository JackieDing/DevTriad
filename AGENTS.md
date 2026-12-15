# 研发中心 Agent 流水线

本目录是研发中心 Agent 技能体系。**唯一入口是编排 agent**（`orchestrator/SKILL.md`，技能名 `rd-orchestrator`）。

收到原始 PRD / 需求清单 / 原型说明时：

1. 先读 `orchestrator/SKILL.md`，按它的系统提示词工作，由它做入口检查并调度后续阶段。
2. 不要自己直接加载 `requirement-design/`、`development/`、`qa/`、`review/` 的 SKILL 开工——这四个部门只由编排 agent 用 `subagent` 派发，不由用户直接触发。
3. 部门必须走 `subagent` 工具，一个部门一个独立子代理；不要用 `subagent_fork`。

完整的流程、门禁、产物目录见 `README.md`。
