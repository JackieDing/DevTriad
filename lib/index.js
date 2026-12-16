/**
 * dsh-devtriad bundle: 把 DevTriad 技能仓挂成 DSH 技能提供者。
 *
 * 安装后技能目录里只出现入口技能 `devtriad`（可 /devtriad 调用，也可被模型自动选中）；
 * 四个部门技能带 disable-model-invocation + user-invocable:false，不进技能目录，
 * 只能由编排方 subagent 按文件路径读取（见 orchestrator/SKILL.md）。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'devtriad'
export const inject = ['skills']

const PROVIDER_NAME = 'devtriad'
const BUNDLED_SKILL_RANK = 600
const ROOT = fileURLToPath(new URL('../', import.meta.url))

/** 入口 + 四个部门，目录名即技能目录。 */
const SKILL_DIRS = ['orchestrator', 'requirement-design', 'development', 'qa', 'review']

function parseFrontmatter(text) {
  // 有些 SKILL.md 带 UTF-8 BOM（ef bb bf），先剥掉再匹配 frontmatter
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(clean)
  if (!m) return { data: {}, body: clean }
  const data = {}
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (kv) data[kv[1]] = kv[2].trim()
  }
  return { data, body: clean.slice(m[0].length) }
}

function invocationOf(data) {
  const disableModel = String(data['disable-model-invocation'] ?? '').toLowerCase()
  const userInvocable = String(data['user-invocable'] ?? '').toLowerCase()
  return {
    modelInvocable: !(disableModel === 'true' || disableModel === '1' || disableModel === 'yes' || disableModel === 'on'),
    userInvocable: !(userInvocable === 'false' || userInvocable === '0' || userInvocable === 'no' || userInvocable === 'off'),
  }
}

async function readSkill(dir) {
  const skillDir = join(ROOT, dir)
  const path = join(skillDir, 'SKILL.md')
  let raw
  try {
    raw = await readFile(path, 'utf8')
  } catch {
    return undefined
  }
  const { data, body } = parseFrontmatter(raw)
  if (!data.name || !data.description) return undefined
  return {
    dir,
    skillDir,
    path,
    name: data.name,
    description: data.description,
    invocation: invocationOf(data),
    content: body.trim(),
  }
}

function candidateOf(skill) {
  return {
    name: skill.name,
    description: skill.description,
    invocation: skill.invocation,
    source: 'bundled',
    rank: BUNDLED_SKILL_RANK,
    provider: PROVIDER_NAME,
    locator: { dir: skill.dir },
    path: skill.path,
    resourceBase: { kind: 'directory', path: skill.skillDir },
  }
}

function definitionOf(skill) {
  return {
    name: skill.name,
    description: skill.description,
    invocation: skill.invocation,
    source: 'bundled',
    provider: PROVIDER_NAME,
    path: skill.path,
    resourceBase: { kind: 'directory', path: skill.skillDir },
    content: skill.content,
  }
}

async function listAll() {
  const out = []
  for (const dir of SKILL_DIRS) {
    const skill = await readSkill(dir)
    if (skill !== undefined) out.push(skill)
  }
  return out
}

const provider = {
  name: PROVIDER_NAME,
  async list() {
    return (await listAll()).map(candidateOf)
  },
  async get(candidate) {
    const dir = candidate.locator?.dir
    if (typeof dir !== 'string') return undefined
    const skill = await readSkill(dir)
    if (skill === undefined || skill.name !== candidate.name) return undefined
    return definitionOf(skill)
  },
}

export function apply(ctx) {
  // 与 dsh-figma-mcp 等内置插件同样的写法：在 skills 服务就绪后注册 provider
  ctx.inject(['skills'], (skillsCtx) => {
    skillsCtx.skills.registerProvider(() => provider)
  })
}
