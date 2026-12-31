# 研发中心 Agent 协作方案

五个 agent：**编排 agent 是全流程唯一入口**，从用户给出原始 PRD 那一刻就接管；它按门禁调度需求设计部 → 开发部 → 测试部 → 评审部四个部门（各为独立上下文的 subagent）。部门之间交接靠磁盘上的文件，编排 agent 只读各部门的 JSON 回执、只传文件路径——这样测试部确实不知道开发部"希望它过"，评审部确实没参与过测试。

> 本文以 **DSH** 为参考实现来写工具名（`subagent`、`ask_user_question`、`customSkillDirs` 等）；流程与契约是工具无关的，换平台时的能力对照见 §10「跨工具使用（非 DSH）」。

**唯一入口**：PRD 一进来，第一个被加载的必须是 `orchestrator/SKILL.md`，不是任何部门。什么时候进入设计、什么时候进入开发、测试、评审，都由编排 agent 按门禁裁决。四个部门的 SKILL 只由编排方按路径交给 subagent 读文件，不能作为用户入口，也不进技能目录（见 §10「挂成技能」）。**用户绕过编排直接让某个部门开工（比如直接贴 PRD 说"设计一下"）就是绕过入口**——实际发生过一次：设计部和开发部在同一个会话里做完，测试部、评审部、编排 agent 从头到尾没启动（`devtriad` 在会话里出现 0 次）。

**快速开始**：加载 `devtriad`（或读 `orchestrator/SKILL.md`）→ 给它 PRD 路径 + 仓库路径。就这一步，剩下的由它调度。

## 0. 项目规则与入口路由

**项目规则采集（所有部门）**：目标项目与用户级的各类 agent 规则文件**必须被显式读取**——DSH 的 `agent-instructions` 只自动注入「会话 cwd 所在项目」的 `AGENTS.md`/`CLAUDE.md` 链和用户级 `~/.dsh/AGENTS.md`；当会话 cwd 是 `E:\Agent\develop-dep`、目标仓库在别处时，目标仓库的规则不会被自动注入到部门子代理。要读的不止 `AGENTS.md`：还有 `CLAUDE.md`、`GEMINI.md`、`.cursor/rules/`、`.cursor/skills/`、`.trae/rules/`、`.claude/`、`.codex/`、`.github/copilot-instructions.md`、`.serena/memories/`，以及用户级 `~/.codex/AGENTS.md`（这份常有跨项目的硬规则，DSH 不会注入）、`~/.claude/CLAUDE.md`。完整清单与冲突处理见 `references/project-rules.md`。所以：

- 编排 agent 在入口检查时找到目标仓库的规则文件路径（`ruleFiles`），传路径给每个 subagent
- 设计部按 `references/project-rules.md` 采集规则，完整规则表记入仓库级缓存 `repo-notes.md` 第 7 节，需求级 `codebase-notes.md` 第 8 节只列本需求适用条目（均标来源文件:行），把可判定的规则转成 AC / R
- 开发部动手前读第 8 节并打开来源文件确认；测试部增加「项目规则符合性」一维并写进验证报告第 10 节专节（违反强制规则记 P1）；评审部核对测试报告第 10 节是否逐条覆盖第 8 节

**入口路由（AGENTS.md）**：仓库根有 `AGENTS.md`：收到原始 PRD 或**已交付后的问题反馈**时先加载 `devtriad`（或读 `orchestrator/SKILL.md`），不要直接加载部门 SKILL 开工；部门只由编排 agent 用 `subagent` 派发。DSH 会把工作区 `AGENTS.md` 注入到上下文，作为技能没注册时的兜底入口。（这个 `AGENTS.md` 只面向入口会话；部门子代理收到的是部门 SKILL 路径，按那个执行。）

## 1. 目录与产物

```
<repo>/.rd/_repo/             # 建议目标仓库把 .rd/ 加入 .gitignore；这里是本机跨 slug 记忆，换机器不自动同步
├── repo-notes.md            # 仓库级缓存（跨 slug 共享）：模块地图、既有定义索引、测试命令、规则表；recordedCommit/updatedAt；只由设计部增量更新
├── lessons.md               # 项目级缺陷教训（纯 append-only 只追加新行，跨 slug）；只由测试部写（见 references/skill-feedback.md）
└── skill-proposals.md       # 通用级技能改进提案（SP-xx，纯追加新行、提案不生效；只由测试部写，人在技能仓库确认后才合入并回写状态）

<repo>/.rd/<slug>/
├── pipeline-state.json      # 编排状态：slug/repo/rulesVersion(规则内容哈希)/status(RUNNING|PAUSED|DONE|ABORTED)/ruleFiles/round(design,dev,qa,review)/log(含 dispatcher、dispatchStart、generatedAt、receipt)/userCorrections/basedOn 等
├── 01-prd/
│   ├── prd.md              # 输入：原始 PRD 快照。设计部读取时复制并记指纹，后续所有部门只读这份快照
│   └── post-delivery-feedback.md # 仅交付后新 slug：本次反馈原文（不改动复制来的 prd.md 快照）
├── 02-design/
│   ├── codebase-notes.md   # 需求级代码侦察笔记（本 slug 用；第 8 节=本需求适用的项目规则；recon=false 未侦察时可不存在）
│   ├── design.md           # 详细设计（含业务要点 + 可能出现的问题 + 影响面 + 决策记录；第 5 章是 DEC/Q/AS 唯一权威）
│   └── split-map.md        # 子需求拆分表 + 编号段分配（拆了才建，在父 slug 的 02-design 下）
├── 03-dev/
│   ├── baseline.txt        # 开工前基线：git 为 HEAD + status --porcelain 全量；非 git 为 non-git + 排除 .rd 的「路径 SHA-256」清单
│   ├── dev-report.md       # 变更清单 / AC 对照 / 自测证据 / 假设与偏离 / 缺陷根因
│   ├── design-gaps.md      # 设计缺口（回流用，有才建）
│   ├── design-change-requests.md # 契约变更请求 DCR-xx（设计本身变了，回流设计部，有才建）
│   └── decisions-needed.md # 开发部无法决策的点（NEED_DECISION 时才建）
├── 04-qa/
│   ├── verification-report.md # 含第 10 节「项目规则符合性」专节
│   ├── defects.json        # 机器可读缺陷单，每条带受影响 AC 集合（交付后 ROUTE_DEV 分诊也写）
│   ├── retro.md            # 缺陷复盘：按轮次追加小节、绝不覆盖前轮（缺陷 id / 根因层 / 哪道门 / 通用还是项目级 / 去向）
│   └── triage.md           # 交付后分诊（仅交付后反馈的新 slug 有：反馈 → 归类 → 依据）
├── 05-review/
│   └── review.json         # 评审部回执（由评审部自己写入）
└── 99-delivery/
    ├── delivery-note.md    # 交付说明（人最终拿到的，由编排方生成）
    ├── delivery.patch      # git 仓库：交付时 git diff HEAD --binary（排除 .rd）的原始字节快照，不自动 git commit
    └── untracked/          # git 仓库：交付时未跟踪新增文件的原始副本（保持相对路径）
```

约定：**下游只读上游产物，不修改**。谁的东西谁改，改完重新走门禁。

## 2. 职责边界

| | 编排 agent | 需求设计部 | 开发部 | 测试部 | 评审部 |
|---|---|---|---|---|---|
| 核心问题 | 下一步该谁、回执过没过门禁 | 做成什么样 | 怎么做到 | 做到了没有 | 测试的结论站不站得住 |
| 产出物 | `pipeline-state.json` + `99-delivery/`（说明与快照） | `codebase-notes.md` + `design.md` + `split-map.md`（+ `repo-notes.md` 增量维护） | 代码 + `dev-report.md` 等 `03-dev/` 产物 | `verification-report.md` + `defects.json` + `retro.md`（+ 两份 `_repo` 反哺文件追加） | `review.json` |
| 可写范围 | `pipeline-state.json`、`99-delivery/`（含快照），以及入口明确许可的 PRD/基线**原样复制**（不创作内容） | `01-prd/`（交付后基线模式不改已复制的 `prd.md`）、`02-design/`，以及 `_repo/repo-notes.md`（仅增量合并） | 业务代码 + `03-dev/` | `04-qa/` + `_repo/lessons.md`、`_repo/skill-proposals.md`（**仅追加新行、不改旧行**） | **仅 `05-review/review.json`（自己写入）** |
| 不可写 | 02~05 下的部门正文产物、业务代码（`review.json` 由评审写） | 代码、`03-dev/`、`04-qa/`、`05-review/`、`_repo/lessons.md` 与 `_repo/skill-proposals.md`、**技能文件** | 设计与测试产物、`_repo/`、**技能文件** | 业务代码、设计、开发报告、`_repo/repo-notes.md`、**技能文件** | 除自己的 `review.json` 外一切 |
| 决定权 | 调度顺序、何时暂停转交人 | 需求口径、AC、风险、拆分 | 实现方式 | 缺陷定级、ACCEPT/REJECT | 交付前放行 |
| 不许做 | 读产物正文、复述内容进 prompt、替部门判断 | 技术选型、编造业务规则、重新提问已决策项、**把项目特例写进通用提案/技能文件** | 自行裁决设计矛盾、绕着已 PASS 的 AC 打补丁、**直接改技能文件** | 凭读代码就给 PASS、跳过 diff、跳过假设核验、**直接改技能文件** | 重做测试、审设计合不合理 |

边界一句话：**编排 agent 管「下一步该谁」，设计部管「该是什么」，开发部管「怎么实现」，测试部管「是不是真的」，评审部管「真的证明了吗」。**

## 3. 主流程与门禁

```
PRD ──► [编排 agent]（唯一入口；每个节点由它用 subagent 派发）
            │  入口检查：PRD 可读 / 仓库路径 / slug；建 .rd/<slug>/ 与 pipeline-state.json
            ▼
      [需求设计部]（subagent）
            │  HOLD ──► 人裁决 ──► 回设计部续做
            │  READY（Gate 1 通过）
            ▼
      [开发部]（subagent）
            │  BLOCKED / DESIGN_CHANGE ──► 回设计部
            │  NEED_DECISION ──► 人裁决 ──► 追加 DEC ──► 回开发部
            │  DONE（Gate 2 通过）
            ▼
      [测试部]（subagent）
            │  REJECT_DEV ──► 回开发部
            │  REJECT_DESIGN ──► 回设计部
            │  ACCEPT（Gate 3 通过）
            ▼
      [评审部]（subagent）
            │  REJECT_QA ──► 回测试部
            │  APPROVE（Gate 4 通过）
            ▼
         交付（编排 agent 落盘 delivery.patch/untracked 快照并生成 delivery-note.md）
            │
            └─ 交付后出现 BUG / 真实环境问题 / 口径变更 ──► [编排 agent] 新开 <原slug>-fixN / -vN
                                                              │  原 slug 只读；复制原 prd/design/codebase-notes 为新 slug 基线
                                                              │  先派 [测试部] 分诊（04-qa/triage.md）
                                                              ├─ ROUTE_DEV → 测试部写 defects.json；基线过 Gate 1 → 开发部返工 → Gate 2/3/4（不重做设计）
                                                              ├─ ROUTE_DESIGN / REQUIREMENT_CHANGE → 设计部在新 slug 基线 design 上修订（继承原 DEC/AC 对照）→ Gate 1~4
                                                              └─ OUT_OF_SCOPE → 新 slug 记 ABORTED，回报用户，不启动流水线
```

说明：所有方括号节点都是编排 agent 通过 `subagent` 派发的独立子代理，不是主对话直接执行；用户只与编排 agent 对话。

四道门禁，全自动可判：

- **Gate 1（设计→开发）**：`status=READY` 且 `blockingQuestions=0`；`design.md` 含第 2 章业务要点、第 3 章可能出现的问题、第 4 章影响面、A10、A11、第 7 章变更记录；涉及界面/图表（回执 `hasUi=true` 或 A13 非不适用）还须有非「不适用」的 A13。`recon=true` 时还须有 `codebase-notes.md` 第 8 节与 `_repo/repo-notes.md`。`recon=false`（未侦察）**默认 HOLD**，仅当用户已明确拍板豁免（第 5 章有含「用户原话」的 DEC）才可 READY，且影响面仍写「未知（未侦察）」并加未侦察高 R、豁免 `codebase-notes` 检查。第 5 章 DEC 不含「用户原话/用户确认」却写「设计推荐值/用户未反对」的，机械核对打回改 AS。
- **Gate 2（开发→测试）**：`status=DONE` 且 `assumptions<=3`，`unverified` 为空或已在 dev-report 第 5 节逐条列明原因，`acCovered`（**累计全量**，非本轮增量）去重数量 `>=` 最新设计回执 `acCount`。**dev-report 必须是最终状态的报告**：一旦改动了代码，第 1 节变更清单、第 2 节 AC 对照、第 3 节自测证据都要按最终代码填写；「打样完成、本轮无代码改动」这类阶段性结论不能留作最终报告。**编排方在 Gate 2 做机械核对（只比文件名与计数）**：用 `git status --porcelain`（含未跟踪新建文件）或基线快照比对拿实际改动集，**统一剔除 `.rd/` 产物和 `baseline.txt` 里开工前已存在的未提交文件**（开发自己在 `changedFiles` 认领的仍核对），与回执 `changedFiles`（同样剔除 `.rd/`）排序去重后完全一致；非 git 目录按 baseline.txt 的「路径 SHA-256」清单比对新增/变化/删除。对不上就打回开发按最终代码重出报告。**设计里严重度「高」、归属「开发」的 R 没有自测证据的不算 DONE**，验不了只能 BLOCKED。
- **Gate 3（测试→评审）**：`verdict=ACCEPT` 且 `p0=0` 且 `p1=0` 且 `scopeMismatch=false`；若回了 ACCEPT 却不满足这些条件，按测试结论自相矛盾同轮最多重出 1 次（不加 `round.qa`），仍矛盾则暂停交人。
- **Gate 4（评审→交付）**：`review.verdict=APPROVE` 且 `severe!=true`（评审部自己写入 `05-review/review.json` 并返回同内容回执）；`severe=true` 立即暂停交人核查。

任一不满足即卡住，不靠人肉口头判断。`status=NEED_DECISION` 不是门禁失败，是等待人工输入的暂停态。

### 收尾、中断与审计

- **Gate 4 通过之前不算完成**。只有 `99-delivery/delivery-note.md` 存在且 `pipeline-state.json` 的 `status=DONE` 才算走完流水线。用户中途结束时写 `status=ABORTED`，并记 `abortedAtStage` 和 `missingStages`（如 `["qa","review","delivery"]`）。
- **怎么判断一次运行是否走了完整流水线**：看 `.rd/<slug>/` 里有没有 `pipeline-state.json`（`status=DONE`）、`04-qa/verification-report.md`、`04-qa/defects.json`、`04-qa/retro.md`、`05-review/review.json`、`99-delivery/delivery-note.md` 与交付快照——缺一个就是没走完（并用 `log` 的 stage/dispatcher 记录核对）。
- **断点续跑与旧产物区分**：`rulesVersion` 用包内各 SKILL.md 与 `references/*.md` 的内容 SHA-256 前 12 位计算（不依赖 `.git` 或 `package.json.version`）。目录有 `pipeline-state.json` 且 `status=RUNNING/PAUSED`（或中断遗留）→ **断点续跑**，保留 `round` 和 `log`；`rulesVersion` 变了先备份 `pipeline-state.prev-<旧版本>.json` 再迁移 `rulesVersion` 续跑（默认不作废暂停中的任务）。目录有产物但**没有 `pipeline-state.json`** 才是旧流程产物，不覆盖不续用，建议换 slug（例如上次 `e98a1f21` 的 `.rd/leaf-similarity-stack`）。`status=DONE` 的 slug 是**已交付基线，只读不改**；交付后反馈新开 `<slug>-fixN` / `<slug>-vN`。

### 交付说明的生成

Gate 4 通过后，**先核对验证链是否完整**：`04-qa/verification-report.md`、`04-qa/defects.json`、`04-qa/retro.md`、`05-review/review.json`（评审部已写入且 `verdict=APPROVE`）必须都存在，且 `pipeline-state.json` 的 log 里有 qa 和 review 的调度记录。**缺任何一项不得生成交付说明**，如实告诉用户缺什么。

完整后**先用 shell 落盘交付快照（不把补丁内容读进编排上下文）**：git 仓库记录 `deliveredCommit`（当前 HEAD）与 `deliveredAt`，把 `git diff HEAD --binary -- . ":!.rd"` 原始字节写入 `99-delivery/delivery.patch`（不经 PowerShell 文本重编码），把 `git ls-files --others --exclude-standard` 里非 `.rd/` 的新增文件按相对路径复制到 `99-delivery/untracked/`，并记 `deliveryStatusHash`（剔除 `.rd` 后的 `git status --porcelain` SHA-256）。**流水线不自动 `git commit`**，所以真实交付内容 = `deliveredCommit` + `delivery.patch` + `untracked/`；非 git 目录 `deliveredCommit` 记 `non-git` 并记录变更清单与快照哈希。

快照落盘后由**编排方**汇总生成 `99-delivery/delivery-note.md`，只读这些指定章节：`design.md` 第 5 章（AS + DEC）与 A12、`dev-report.md` 第 4 节、`verification-report.md` 第 5/7/8 节、`05-review/review.json`（含 `assumptionsForDelivery` 假 DEC 条目），并统计 `04-qa/retro.md` 各轮累计复盘条数与各轮 QA 回执 `lessons`/`proposals` 之和。交付后新 slug 还在第 1 节写 `basedOn`/`basedOnCommit`。第 3 节必须写入验证链证据路径与快照路径。生成后把 `pipeline-state.json` 的 `status` 置为 `DONE`。

评审部只写自己的 `review.json`，测试部也不写交付说明，所以**交付说明必须由编排方生成，不得跳过**——它是「假设确认」和「上线决定」这两个人工介入点的载体。

### 子需求拆分

PRD 太大时设计部在 Gate 1 之前拆：`split=true`，`children` 列出子 slug 和依赖关系（`slug-02` 依赖 `slug-01`）。

**提问、仓库级侦察与整体方案在父级一次完成；每个子需求仍派一次「子设计部」（子需求模式）产出本子需求编号段的 `design.md`，再走开发、测试、评审。** 子需求模式见 `requirement-design/SKILL.md`：子设计部直接复制父级 PRD 快照（指纹一致）、引用父级 `codebase-notes.md` 与 `_repo/repo-notes.md`（不重新全仓侦察）、继承父级第 5 章全部 DEC，**禁止重新提问父级已答事项**（只允许就子需求特有的新阻塞疑点提一次）。子 `design.md` 完整落盘本 slug 的 AC / R / DEC，保证下游开发、测试、评审只读本 `<childWorkdir>` 就能拿到完整契约。父 slug 在拆分点记 `status=PAUSED`、`splitParent=true`（父级不是交付代码基线）。

**调度默认串行**，按依赖顺序，每个子 slug 各自走完 Gate 1~4 并产出自己的 `99-delivery/delivery-note.md`，全部完成后父 `status` 才置 `DONE`。

确需并行（**仅限用户明确要求，且目标仓库是 git 仓库**）时：每个子需求用独立 `git worktree` / 分支（子 workdir 仍统一放在主仓库 `<repo>/.rd/<子slug>/`，`pipeline-state.json` 记 `codeRepo` 为对应 worktree 路径，门禁 git 命令在 `codeRepo` 执行）——baseline.txt 基于工作区快照，两个开发 agent 共用一个工作树会把对方的在途改动算进自己的基线/变更里。并行时各子需求先各自走到 Gate 2（不单独出 QA/评审结论），再由开发部把子分支合并回主工作区 `<repo>`；**合并后的代码必须重新过完整验证链**：开发部在合并后的主工作区更新 `baseline.txt`（以首个子需求开工前的主仓库快照为基线）与 `dev-report.md` 过 Gate 2，再派测试部对合并整体做完整验证（覆盖全部子需求 AC 全集与交叉影响面，过 Gate 3）、评审部复核（过 Gate 4），最后由编排方生成整体交付说明。

拆分阈值：REQ > 8，或跨 3 个以上模块，或涉及多个服务。拆或不拆都要写理由。

**编号段分配**：拆分时在父目录写 `split-map.md`，给每个子 slug 分配编号段——**REQ、DEC、AS、Q 都要分段**（如 slug-01 用 REQ-01~04 / DEC-01~05，slug-02 用 REQ-05~08 / DEC-06~10）。子需求的设计必须用分配到的编号段，不从 01 起，否则各子需求的 `DEC-01` 会撞车，返工轮「先读全部 DEC」时分不清是哪条，PRD 改版时比对哪些 DEC 失效也没法做。多子需求时所有编号寻址带 slug 前缀（`slug-02/AC-05.1`），单子需求可省略。

## 4. 流转格式契约

交接用「人读的 md + 机器读的 JSON 回执」。回执 JSON 出现在 agent 回答末尾；落盘文件以 md 为主（`defects.json` 和 `review.json` 例外，它们本身就是机器读的——`defects.json` 由测试部写入，`review.json` 由**评审部自己写入** `05-review/review.json` 并在回答末尾附上同一段 JSON）。

| 交接 | 载体 | 关键字段 |
|---|---|---|
| 设计 → 开发/测试 | `codebase-notes.md` + `design.md`（REQ / AC / R / 影响面 / DEC） | 每个 REQ 有 PRD 依据、至少一条可判定 AC；字段标新增/复用；用户决策全部落为 DEC 条目 |
| 开发 → 测试 | `dev-report.md` + 实际 diff | 每个 AC 指到 `文件:行`；证据按编号引用、含正常路径 + 反例；AC 对照表标「本轮是否变动」；基线确认过 |
| 测试 → 开发 | `defects.json` | `id/severity/route/location/repro/expected/actual/affectedAcs`，`symptom` 开头标「设计有/无规定」 |
| 测试 → 评审 | `verification-report.md` + `defects.json` | AC 逐条结论 + 假设核验 + 未验证项 + PRD 抽查记录 |
| 评审 → 测试 | `review.json` | `verdict/issues[].item/spotChecked/rerun` |
| 交付 | `delivery-note.md` | 模板见 `references/delivery-note-template.md` |

编号是跨阶段的共享坐标，**一经产出不得改动**，重做只能新增版本或新增编号。DEC 条目（用户决策）同样不得改动。

**回执新鲜度与格式重派（有上限，不死循环）**：所有部门的回执模板（含设计追加模式、交付后分诊模式）都带 `generatedAt`（当前 ISO 时间）。每次调度编排方记下 `dispatchStart`，回执必须带 `generatedAt` 且不早于 `dispatchStart`，并具备该回执类型的必需字段（特殊模式如 `DEC_APPENDED` / `post_delivery_triage` 按各自精简字段集判定，不强求常规字段）。缺字段、解析失败或时间过期 → **同轮最多重派 1 次**（只让重出回执，不改无关内容，**不计入 `round` 回流计数**）；重派后仍不合格 → `status=PAUSED` 暂停交人，不无限重派。

## 5. 提问规则（所有 agent 共用）

**问题一次问完，过程中只在无法决策时才打断。**

- **设计部**：读完 PRD 和代码后，把所有疑点攒成一批，**一次性提问**。阻塞性的必须答；取舍性的附推荐值，用户不答就按推荐值走并标 `[假设]`。**用户的回答逐条落为 design.md 第 5 章的 DEC 条目**，下游靠文件而不是对话记忆来知道「这是用户拍板的」。
  **DEC 的判定标准只有一个：用户本人明确回答过**，内容必须写「用户原话：…」并照抄。设计部自己的推荐值、复用的现有行为、用户「没反对」的——一律是 AS，不是 DEC。写成 DEC 的假决策会绕过交付说明的假设确认，把没人拍过板的东西直接带上线（真实跑的时候出现过 3 条「设计推荐值，用户未反对」被标成 DEC）
- **开发部 / 测试部**：过程中**不主动提问**。发现的新疑点按最保守的合理值处理，标 `[假设: 待确认]`，汇总到交付说明让用户一次性确认
- **唯一例外**：开发部同时满足 (a) 设计/笔记/既有代码都给不出合理默认值、(b) 两个方向没有明显更保守的、(c) 猜错代价高（数据、权限、对外接口）—— 满足全部三条时**不在对话里提问**，而是写 `03-dev/decisions-needed.md` 并回执 `status=NEED_DECISION`，由编排方暂停流水线交给人。**人答完后由需求设计部把回答落为 design.md 第 5 章的 DEC**（开发部没有 `02-design/` 的写权，编排方也没有——这是设计部的一个轻量步骤，不走完整设计流程），然后唤醒开发部
- **人工介入点只有三处**：设计部一次性提问、开发部 `NEED_DECISION`、上线决定（含交付说明里的假设确认）

这条规则的目的是：**用户在开头集中回答一次，后面流程自己跑完**，不被切成十几次打断。所有人工决策都落盘，返工轮不重新问。

## 6. 异常分支与回流

| 触发 | 判定方 | 回流目标 | 携带什么 | 重做范围 |
|---|---|---|---|---|
| `status=HOLD`，有阻塞性开放问题 | 需求设计部 | **人** | design.md 第 5 章的阻塞 Q | 人补充信息后重回设计部 |
| `status=BLOCKED`，设计缺口 | 开发部 | 需求设计部 | `design-gaps.md` | 只补缺口章节，不推翻全文 |
| `status=DESIGN_CHANGE`，契约变更（设计本身变了） | 开发部 | 需求设计部 | `design-change-requests.md`（DCR-xx，含用户/设计部原话） | 设计部改 design.md 第 5/7 章与受影响 REQ/AC；然后开发部只按变更的 REQ 继续。**这不是「偏离设计」**，不能只在 dev-report 里记一行——否则设计文档和代码永久不一致 |
| `status=NEED_DECISION`，无法决策 | 开发部 | **人** | `decisions-needed.md` | 人答后 → 需求设计部追加模式落 DEC（只写 DEC，不计 `round.design`）→ 唤醒开发部；同一需求最多 1 次，第二次按 `BLOCKED` 回流 |
| `REJECT_DEV`，P0/P1 实现缺陷 | 测试部 | 开发部 | `defects.json` | `round.dev+1`；只修缺陷，不动已通过的 AC（公共函数根因除外，须声明影响面） |
| `REJECT_DESIGN`，设计缺失/自相矛盾/AC 不可验证/PRD 抽查偏差 | 测试部 | 需求设计部 | `defects.json` 中 `route=design` 的条目 | `round.design+1`；修订 design.md 后，开发按受影响 REQ 同步改代码（不重复加 `round.dev`），再回测试 |
| `REJECT_QA`，测试结论证据不足 | 评审部（已自己写入 `05-review/review.json`） | **测试部** | `review.json` | `round.qa+1`；补验被指出的 AC，不重跑全部；`severe=true` 时先暂停交人 |
| **PRD 外部改版** | 测试部发现外部 PRD 与 `01-prd/prd.md` 快照不一致（回执 `prdChanged=true`，报告只记观察项不直接驳回） | **先暂停问人** → 选改才回需求设计部 | 新旧 PRD 差异说明 | 编排方优先于 verdict 暂停并让用户选：①按原快照继续本次交付（改版另开新需求）；②按新 PRD 改版——旧快照备份 `01-prd/prd.prev.md`、更新快照并 diff，只重审受影响 REQ；已有 DEC 被波及的必须转为第 5 章 Q 让用户重新确认。**外部改版不计 3 轮上限**（记 `prdRevision`）。**交付之后发现的改版另走交付后入口新 slug**，不回溯已交付内容 |
| 设计修订后已有代码失效 | 需求设计部 | 开发部 | design.md 变更记录 + 变更的 REQ | 只改受影响的 REQ |
| **交付时假设被否** | 人（在 delivery-note 第 4 节） | 按性质：业务口径回需求设计部，纯实现取值回开发部 | delivery-note 第 4 节的否决记录 | 属交付后口径/取值修正：若原 slug 已 `DONE`，按交付后入口新开 `<原slug>-fixN` / `<原slug>-vN`（原 slug 只读）；未交付前的暂停修正重走受影响 Gate，不计 3 轮上限 |
| 仅 P2/P3 | 测试部 | ACCEPT | 报告「交付后待办」 | 不阻塞交付 |
| **交付后 BUG / 真实环境问题 / 口径变更** | 测试部先分诊（`triage.md`；`ROUTE_DEV` 时还写新 slug 的 `defects.json`） | 新 slug（原 slug 只读，基线文件已复制进新 slug）：`ROUTE_DEV`→基线过 Gate 1 后直接开发部返工 `<原slug>-fixN`；`ROUTE_DESIGN`/`REQUIREMENT_CHANGE`→设计部在新 slug 基线 design 上修订后走 Gate 1~4；`OUT_OF_SCOPE`→新 slug 记 `ABORTED` 回报用户 | 原交付说明 + `deliveredCommit` + 交付快照 + `01-prd/post-delivery-feedback.md` | 回归基线 = 原已交付 AC 全集（`basisAcs`）+ 本次缺陷 `affectedAcs` + 本轮变动 |

回流规则：

1. **回流必须带证据**，说清「哪条 AC/R 没过、怎么复现」。不带证据的返工请求视为无效。
2. **只回退受影响部分**，不整轮重跑。每条缺陷带 `affectedAcs`；返工后测试部只回归「上轮 FAIL 的 AC + 受影响 AC + 开发报告标『本轮变动』的 AC + 本次 diff 触及符号的引用方」，其余可沿用上轮 PASS——沿用的前提是开发报告 AC 对照表明确标了「本轮未变动」且不在 `affectedAcs` 内，**且同一 AC 最多连续沿用 1 轮**（第 3 轮起强制回归，防止某条 AC 连续几轮没人真跑过）。
3. **轮次上限**：三条回流路径分别由 `round.design`（设计被返工：BLOCKED / DESIGN_CHANGE / REJECT_DESIGN / Gate 1 机械打回）、`round.dev`（开发被返工：REJECT_DEV / Gate 2 机械打回）、`round.qa`（测试被驳回补验：REJECT_QA）计数；`round.review` 只记评审执行次数用于审计。任一计数 **> 3（即第 4 次打回同一目标环节）** → `status=PAUSED` 停止自动继续，附各轮失败原因摘要升级给人（用户明确放行才继续）。**不计入这 3 次的情形**：HOLD 首次提问与答后续做、`NEED_DECISION` 追加 DEC（且 `NEED_DECISION` 同一需求最多 1 次，第二次按 BLOCKED 计 `round.design`）、回执格式/新鲜度重派（每个调度点最多重派 1 次，仍失败即暂停）、Gate 3 自相矛盾重出（同轮最多 1 次）、外部 PRD 改版（记 `prdRevision`）。
4. **同一缺陷不重复回同一处**：连续两轮同一 AC 因同类原因失败，第二次必须走 `REJECT_DESIGN`，因为那多半不是开发的问题。
5. 开发部对设计有异议时**不裁决**，写进 `design-gaps.md` 回流，由设计部或人定。
6. 开发部 `[假设]` 超过 3 条，视为设计有系统性缺口，走 `BLOCKED` 回流而不是继续堆假设。
7. **返工轮先读 DEC**：任何部门回流重做前，先读 design.md 第 5 章全部 DEC 条目和第 7 章变更记录。已决策的不许重新提问，已变更的 REQ 按新口径做。
8. **允许动已 PASS 的实现，但必须声明**：开发部返工时如果修复必须改到上轮 PASS 的 AC 对应实现（比如根因在公共函数），直接改，不许绕着打补丁；但必须在 dev-report 第 6 节「回归影响面」列出可能受影响的 AC，测试部据此回归。
9. **缺陷要复盘反哺，且分项目级/通用级（防止跨项目污染）**：`04-qa/retro.md` **按轮次追加 `## 第 N 轮` 小节、绝不覆盖前轮**（防止最后一轮 ACCEPT「无新教训」抹掉前面的真复盘），每条 P0/P1 写根因层、本可拦住的那道门、**通用级还是项目级**。**只有测试部写 `_repo/` 两份反哺文件，且纯 append-only 只追加新行、不改旧行**：**项目级** → `<repo>/.rd/_repo/lessons.md`（先查重，同类已存在不重复追加）；**通用级** → `<repo>/.rd/_repo/skill-proposals.md`（`SP-xx` 提案，**不自动生效**，设计/开发/测试都不把提案当现行规则执行；由人在技能仓库确认合入后才由人回写状态为「已合入」）。设计部/开发部发现流程缺口不直接写 `_repo/`，只在 `design.md` 变更记录 / `dev-report` 第 5/6 节写「通用流程建议：…」交测试部统一收录。用户说「以后不要这样」的纠正由编排方记入 `pipeline-state.json` 的 `userCorrections`，测试部收录后通过回执 `consumedCorrections` 报告消费条数。**绝不直接改技能文件**；判不准级别就按项目级。详见 `references/skill-feedback.md`。设计/开发/测试开工前都读 `lessons.md` 避免重复踩坑。
10. **交付后不再是死路**：交付后有 BUG/口径变更时由编排方新开 `<原slug>-fixN` / `<原slug>-vN`，复制原 `prd.md` / `design.md` / `codebase-notes.md` 为新 slug 基线副本（反馈原文单独存 `01-prd/post-delivery-feedback.md`），先由测试部分诊（`04-qa/triage.md`），原 slug 产物只读不改。才算「线上问题也能走一遍流水线」。

## 7. 代码侦察：两层笔记（仓库级缓存 + 需求级笔记）

三部各自扫一遍仓库是最浪费 token 的。按 `requirement-design/references/code-recon.md` 做两层笔记：

- **仓库级缓存** `<repo>/.rd/_repo/repo-notes.md`（**跨 slug 共享**）：模块地图、技术栈/构建/测试命令、既有定义索引、权限模型、通用组件/工具、项目规则表。由设计部维护，**开发部/测试部只读不改**。带 `recordedCommit`（上次核对时的 HEAD）、`updatedAt`、`updatedBy`、`rulesHash`。
- **需求级笔记** `<slug>/02-design/codebase-notes.md`（本 slug）：本需求相关位置、影响面、本次确认的行为；引用 repo-notes，不重复抄。

**新需求怎么用缓存（见 code-recon §1.1）**：设计部先做新鲜度检查——`recordedCommit == HEAD` 且工作区干净 → 跳过第 0 层定向，直接按本 PRD 定位（`cacheUsed=full`）；commit 变了 → 用 `git diff --name-only <recordedCommit>..HEAD` + `git status --porcelain` 找受影响模块，**只重查受影响模块、更新 repo-notes 对应条目并推进 recordedCommit**（`cacheUsed=incremental`，未提交改动不写入缓存）；缓存不存在 / commit 不可比 / 仓库路径不符 → 整份重建（`cacheUsed=none`）；`updatedAt` 超过 30 天对本次涉及模块重查；规则文件 hash 变了只重采集规则表。

**复用不是只读——新需求要补全缓存（见 code-recon §1.3）**：每次侦察探到的仓库级事实（新模块、新既有定义/权限/组件、新相似实现、新规则）都按「按 key 去重、只追加/更新不删别人条目、冲突并列、原子写」合并进 `repo-notes.md`，并在 `## 8` 补一行补全记录（时间/slug/类型/新增条目）。需求级事实（本次要改的符号、影响面、确认到的行为）只留在 `codebase-notes.md`。这样缓存会随使用逐步覆盖更多模块，而不是每做一次需求仍是同一个初始子集。

**不变的原则**：笔记只做定向，不做结论。要改/要验的符号仍必须现查（`find_referencing_symbols` + 字面量 `grep`），开发部对笔记里标「可复用」的项**用前必须打开确认**签名和行为。

**笔记管定向，现查管结论，用前必确认。**

## 8. 控制成本的硬约束

- **只做当前阶段的事**：设计部不做技术选型，开发部不做架构升级，测试部不做代码重构，评审部不审设计。发现范围外的优化点，记一行「建议」即可，不展开。
- **不做无关重构**：改动范围严格对齐 REQ，不顺手格式化、不顺手重命名、不顺手抽公共方法。
- **不扫盘**：侦察按预算走漏斗，超预算停下写开放问题，够用即停。
- **不重复读**：上游产物读一次、按章引用。评审部只读 6 份工作文件的指定章节（外加按需只读核对 `_repo/lessons.md`、`_repo/skill-proposals.md` 是否存在对应条目），design.md 用 grep 定位后按行段读；唯一写的是自己的 `05-review/review.json`。返工轮只重读 DEC 和变更记录。
- **回归只跑受影响的**：返工后按 `affectedAcs` + 「本轮变动」回归，不重跑全部 AC。
- **分批实现分批自测**：≥ 3 个 REQ 或 ≥ 4 个文件时，开发部每批实现完立刻自测，不一次性写完再统一测。
- **证据只写一遍**：自测证据在第 3 节按编号写一次，AC 对照表只引用编号。
- **风险条数按规模分级**：REQ ≤ 2 → 至少 4 条、覆盖 3 类；REQ 3~8 → 至少 8 条、覆盖 6 类；REQ > 8 先拆分按子需求算。够用即可，不写「可能网络抖动」这类放之四海皆准的废话，也不为凑条数编内容。
- **缺陷清单不凑数**：P2/P3 只记真实观察到的，不为显得严谨而罗列。
- **模板分必填/按需**：小需求的 A1 业务目标、A9 可用性写「不适用」，不为填表编内容。
- **不做流程表演**：不为走流程而产出空模板、不写「本文档旨在……」这类填充段。
- **产物按需产出**：`design-gaps.md`、`design-change-requests.md`、`split-map.md`、`decisions-needed.md` 没有内容就不建文件，不建空壳。
- **不把「设计本身变了」写成「偏离设计」**：开发中确认的契约变更（范围挪到宿主、接口归属变化、场景改由宿主实现）走 DCR 回流设计部改契约，不能在 dev-report 里记一行了事——设计文档和代码会永久不一致。打样（spike）同理：打样结论写报告，打样本身不是交付。
- **不双写**：DEC/Q/AS 只在 design.md 第 5 章；缺陷明细只在 `defects.json`；自测证据只在 dev-report 第 3 节。同一信息出现两处，改一处漏一处就漂移，下游也不知道该信哪个。

## 9. 人工介入点

只有三处需要人：

1. 设计部的一次性提问 —— 需求本身有缺口，只有人能补。答完落为 DEC
2. 开发部 `NEED_DECISION` —— 猜错代价高又没合理默认值的点，一次性答完落为 DEC
3. 回流超过 3 轮 / 交付说明里的假设确认 + 上线决定 —— 前者说明问题在需求或口径；后者 agent 只交付到「可交付」，没人确认的假设不许静默上线。**假设被否不是终点**：按第 6 节「交付时假设被否」回流，业务口径回设计部、纯实现取值回开发部，改完重走 Gate 2/3/4

其余环节全自动流转。

## 10. 怎么用

### 隔离是怎么来的（硬规则）

部门之间不共享上下文，靠两件事：**每个部门是独立 `subagent`**，只装自己那份 SKILL.md 的系统提示词；**编排 agent 只看回执 JSON、只传路径**，不读产物正文。

**上下文隔离是硬规则，不是建议**：

- 部门必须用 `subagent` 工具派发，**一个部门一个独立子代理**。**不能用 `subagent_fork`**——fork 继承编排的对话历史，部门会互相可见，隔离失效。
- **编排 agent 不许在自己的上下文里加载部门 SKILL 自己干活**。同一上下文里顺序加载四个部门 SKILL = 没隔离（上次 `e98a1f21` 就是这样：一个会话 66 轮 1488 步，subagent 字段为空、没派生过任何子会话，设计开发和"验收"全在同一上下文里——所以测试部根本没有独立性可言）。
- 判断标准：**这一步的产物是谁写的？** 必须是 subagent 写的。编排方唯一允许自己写的是 `pipeline-state.json` 和 `99-delivery/delivery-note.md`（外加用 shell 直接落盘的交付快照 `delivery.patch` / `untracked/`，以及入口许可的 PRD 原样复制与交付后基线原样复制——都不创作部门内容）；`05-review/review.json` 由评审部自己写。
- 没有 subagent 回执 = 没调度过，重新派发；不自己补写回执。
- **每次调度必须在 `pipeline-state.json` 的 log 里记 `dispatcher: "subagent:<名字>"`**，没有这个字段的调度不算数。**当前环境没有 `subagent` 工具 → 停下告诉用户，不启动流水线**，不许退化成同上下文自己干。

### 跑流水线（从原始 PRD 起就是编排 agent）

**原始 PRD 一进来就加载 `orchestrator/SKILL.md`，把 PRD 路径和仓库路径给它。** 不是先加载设计部、也不是先自己贴给设计部——入口只有一个。它会：

1. 做入口检查（PRD 可读性、仓库路径、slug），建 `.rd/<slug>/` 工作目录
2. 调设计部；设计部回 `HOLD` → 把问题转给你，你答完它把回答原文交回设计部续做
3. 设计部回 `READY` 通过 Gate 1 → 由编排 agent 调开发部；开发部回 `DONE` 通过 Gate 2 → 调测试部；测试部回 `ACCEPT` 通过 Gate 3 → 调评审部
4. 任何部门回 `REJECT_*` / `BLOCKED` / `DESIGN_CHANGE` → 按第 6 节路由回对应部门，轮次 +1
5. 评审部回 `APPROVE` → 生成交付说明，提示你确认假设
6. 任一路径超 3 轮、或评审部标 `severe` → 停下汇报

你全程只需回应：设计部的一次性提问、开发部 `NEED_DECISION`、最后的假设确认。

### 交付之后（线上 BUG / 真实环境问题 / 需求变更）

**交付完不是终点，但已交付的 slug 不能改。** 交付后出现 BUG 或需求变更时，仍然把「已交付后反馈」交给编排 agent（唯一入口）：

1. 编排 agent 不修改原 slug 的任何产物（交付说明、design、报告是只读基线），新开 `<原slug>-fixN` / `<原slug>-vN`（N 取未占用的最小整数），`pipeline-state.json` 记 `basedOn`、`basedOnCommit`。同时**用 shell 把原 slug 的 `01-prd/prd.md`、`02-design/design.md`（及 `codebase-notes.md`）复制到新 slug 对应位置作基线副本**，把用户反馈原文写进新 slug 的 `01-prd/post-delivery-feedback.md`（不改复制来的 `prd.md`，保留原快照指纹）。
2. 先派**测试部**做交付后分诊（产出 `04-qa/triage.md`，见 `qa/SKILL.md` 交付后分诊模式）：
   - `ROUTE_DEV`（契约写清了但实现没做到）：测试部同时在新 slug 写好标准 `04-qa/defects.json`；编排方对基线 `design.md` 做 **Gate 1 基线机械核对**（通过后**不派设计部**）→ 直接派开发部读 `defects.json` 与 `triage.md` 返工 → Gate 2/3/4。
   - `ROUTE_DESIGN`（契约缺失/矛盾）/ `REQUIREMENT_CHANGE`（业务口径要改）：派设计部用**交付后基线续作模式**在新 slug 的基线 `design.md` 上修订（不重快照、不推翻重写；继承原 DEC/已交付 AC 作对照，反馈里已明确拍板的落 DEC，未拍板的按规则 AS 或一次性提问；被替代的旧 DEC 不静默删，注明替代关系）→ Gate 1 → 开发 → Gate 2 → 测试 → Gate 3 → 评审 → Gate 4。
   - `OUT_OF_SCOPE`（不属于已交付内容）：新 slug `status=ABORTED`（记 `abortedAtStage:"triage"`），回报用户，不启动修复。
   **回归基线** = 原已交付 AC 全集（分诊回执 `basisAcs`）+ 本次缺陷 `affectedAcs` + 本轮变动，测试部正式验证时不得漏掉 `basisAcs`。
3. 修复/变更完成同样落盘 `delivery.patch` / `untracked/` 快照并生成新交付说明（第 1 节写 `basedOn`/`basedOnCommit`）；**复盘反哺照常**（`retro.md` 按轮追加 → 测试部统一追加项目级 `lessons.md` / 通用级 `skill-proposals.md`，通用提案待人在技能仓库确认合入）。

**为什么必须从 PRD 起就交给编排 agent，而不是直接找设计部**：测试部、评审部只有在编排 agent 调度时才会出现。没有编排 agent，设计完就直接接着开发、开发完就直接等你验收，中间没有任何人检查"该叫测试部了"——测试部就被跳过了。上一轮任务就是这样：`e98a1f21` 会话从头到尾没加载过编排 agent 和任何部门技能（全 0 次），`.rd/` 下也没有 `04-qa/`。

### 各 agent 定义

- [orchestrator/SKILL.md](orchestrator/SKILL.md) —— 编排 agent：调度、门禁判定、回流路由、暂停转交
- [requirement-design/SKILL.md](requirement-design/SKILL.md) —— 需求设计部：一次性提问、DEC 落盘、代码侦察、拆分与编号段、影响面、自审、追加模式
- [development/SKILL.md](development/SKILL.md) —— 开发部：基线、分批实现、反例自测、NEED_DECISION、假设上限、根因、回归影响面声明
- [qa/SKILL.md](qa/SKILL.md) —— 测试部：环境确认、范围核对、diff 必读、PRD 抽查、假设核验、只回归受影响 AC、缺陷复盘、交付后分诊
- [review/SKILL.md](review/SKILL.md) —— 评审部：独立复核测试结论，复跑抽检

模板与指南在：

- [requirement-design/references/code-recon.md](requirement-design/references/code-recon.md) —— 代码侦察四层漏斗（第 0 层含项目规则采集）
- [requirement-design/references/design-template.md](requirement-design/references/design-template.md) —— 详细设计文档模板
- [qa/references/verification-checklist.md](qa/references/verification-checklist.md) —— 交付前验证清单 + 报告骨架
- [references/project-rules.md](references/project-rules.md) —— 项目规则采集约定（读哪些规则文件、怎么记、怎么验）
- [references/skill-feedback.md](references/skill-feedback.md) —— 缺陷复盘与技能改进：通用级 vs 项目级分类、`lessons.md` / `skill-proposals.md`、交付后入口，防跨项目污染
- [references/delivery-note-template.md](references/delivery-note-template.md) —— 交付说明模板

### 安装（DSH bundle 插件）

本仓库同时是一个 DSH bundle 插件（`dsh-devtriad`），直接从 GitHub 公开仓库安装，一行命令：

```bash
# 从 GitHub 公开仓库安装
dsh plugin --profile desktop add github:JackieDing/DevTriad

# 固定到某个 commit / tag（避免装到 main 的最新改动）
dsh plugin --profile desktop add github:JackieDing/DevTriad#<commit-sha 或 tag>
```

`dsh plugin ... add` 会把参数原样转给 profile 目录的 pnpm 安装（等价于在 profile 里 `pnpm add github:JackieDing/DevTriad`），再把声明了 `dsh.bundle` 的 `dsh-devtriad` 记进 profile `package.json` 的 `dsh.profile.bundles`。安装需要本机有 git、能访问 github.com。

安装后 DSH 会自动识别包里的 `dsh.bundle`（`cordis.patch.yml`）并加载 `lib/index.js`——它通过 `ctx.skills.registerProvider` 注册 5 个技能：入口 `devtriad` + 四个部门 `devtriad-requirement-design` / `devtriad-development` / `devtriad-qa` / `devtriad-review`。**DSH 需重启一次生效**。

> `github:` 版本锁在安装时的 commit，不会自动跟 main 走；上游更新后重新执行一次 `add` 即可。只有维护/贡献本技能时才需要 `link:` 指向本地工作副本（见 AGENTS.md），普通使用不需要本地目录。

- **技能目录里只会出现 `devtriad`**：四个部门 SKILL 的 frontmatter 设了 `disable-model-invocation: true` + `user-invocable: false`，模型不会自动加载它们、用户也不能用 `/devtriad-requirement-design` 之类直接调用，`skill` 工具同样加载不到。它们只能由编排 agent 按路径交给 subagent 去读文件。
- 插件加载时会把技能目录的 `resourceBase` 指向包内对应目录（如 `.../dsh-devtriad/orchestrator`），所以编排 SKILL 中引用资源要用**相对技能目录**的路径（如 `../references/project-rules.md`）。
- 若插件未安装（或没重启 DSH），兜底是：把 `E:\Agent\develop-dep` 加入 preset `cordis.patch.yml` 的 `skill-filesystem.customSkillDirs`（**当前未加**，避免与插件重复注册）；兜底时 `README.md`/`AGENTS.md` 因无 frontmatter 会被忽略，四个部门因 `disable-model-invocation` 不进目录。

用法：`/devtriad` 起头，后面跟 PRD 路径和仓库路径；或让模型自动按 `devtriad` 的 description 选中它。用户贴原始 PRD 时，应加载的是 `devtriad`。

### 跨工具使用（非 DSH）

上面「挂成技能」一段是 DSH 专属。**流程、门禁、回执格式、`.rd/` 产物、项目规则采集都是工具无关的**；绑平台的只是能力名和技能发现机制。换平台时：

| 能力 | DSH | 其它平台怎么做 |
|---|---|---|
| 独立上下文子代理 | `subagent` 工具（禁用 `subagent_fork`） | 平台的独立子代理/Task 能力；同样禁用继承历史的 fork；**没有独立子代理能力就不启动流水线** |
| 向用户提问 | `ask_user_question` | 平台的提问能力；没有就结束本轮等用户回复 |
| 读文件 | `read` 工具 | 平台的文件读取工具 |
| 加载技能 | `skill` 工具（对 `devtriad`） | 平台自己的技能方式；部门 SKILL 按文件路径读 |
| 符号引用查询 | Serena `find_referencing_symbols` | 有则用；没有用 grep 近似或标「未能查询引用」 |

- **入口唯一性**：DSH/Claude Code 用 `disable-model-invocation` + `user-invocable` 让四个部门 SKILL 不被自动发现；**不认这两个字段的平台会把部门 SKILL 也扫进技能目录** → 把四个部门目录放到不会被自动扫描的位置（或统一收进 `orchestrator/` 子目录），只暴露 `devtriad` 为入口。
- **注册/触发**：按平台自己的技能目录和调用方式（DSH 用 `customSkillDirs` + `/devtriad`）。
- **规则自动注入不同**：各平台只自动注入自己认的规则文件；`references/project-rules.md` 的清单不依赖自动注入——所有规则文件都按绝对路径显式读（见 §0）。
- **`~/.dsh/AGENTS.md` 自动注入**在任何平台都不依赖（DSH 里也是"上下文有就用，没有就按路径补读"）。
