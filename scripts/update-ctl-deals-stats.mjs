#!/usr/bin/env node
// 把 site/ctl-deals/index.md 中的手写统计数字更新为 ctl-deals-kb 数据仓的实际值。
// 用法: node scripts/update-ctl-deals-stats.mjs [--kb <ctl-deals-kb 路径>]
// 数据仓路径默认 ~/workspace/ctl-deals-kb，也可用环境变量 CTL_DEALS_KB 覆盖。
// 每处替换都要求恰好命中一次；页面文案若改动导致不命中，脚本报错退出、不写文件。
// 数字无变化时不写文件并以退出码 0 结束（供每周自动任务判断是否需要提交）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const kbArgIndex = process.argv.indexOf('--kb')
const kbDir =
  (kbArgIndex >= 0 && process.argv[kbArgIndex + 1]) ||
  process.env.CTL_DEALS_KB ||
  path.join(os.homedir(), 'workspace', 'ctl-deals-kb')
const pagePath = path.join(root, 'site', 'ctl-deals', 'index.md')

if (!existsSync(path.join(kbDir, '2026', 'index.json'))) {
  console.error(`ctl-deals-kb 数据仓不存在或结构不对: ${kbDir}`)
  process.exit(1)
}

const years = ['2022', '2023', '2024', '2025', '2026']
const yearCounts = {}
const status = {}
const board = {}
const changeType = {}
const completeness = {}
let total = 0
const bump = (obj, key) => {
  const k = key == null || key === '' ? '未标注' : String(key)
  obj[k] = (obj[k] || 0) + 1
}

for (const year of years) {
  const index = JSON.parse(readFileSync(path.join(kbDir, year, 'index.json'), 'utf8'))
  yearCounts[year] = index.count
  total += index.count
  for (const deal of index.deals) {
    bump(status, deal.status)
    bump(board, deal.board)
    bump(changeType, deal.change_type)
    const record = JSON.parse(readFileSync(path.join(kbDir, year, deal.file), 'utf8'))
    bump(completeness, record.completeness)
  }
}

const fmt = (n) => n.toLocaleString('en-US')
const maxYear = Math.max(...Object.values(yearCounts))
const pct = (n) => {
  const v = Math.round((n / maxYear) * 1000) / 10
  return Number.isInteger(v) ? String(v) : v.toFixed(1)
}

let page = readFileSync(pagePath, 'utf8')
const original = page

function replaceOnce(label, pattern, replacement) {
  const matches = page.match(new RegExp(pattern.source, 'g'))
  if (!matches || matches.length !== 1) {
    console.error(`替换失败（命中 ${matches ? matches.length : 0} 次，应为 1 次）: ${label}`)
    process.exit(1)
  }
  page = page.replace(pattern, replacement)
}

replaceOnce('description 总数', /共 [\d,]+ 单 A 股/, `共 ${fmt(total)} 单 A 股`)
replaceOnce('概览总数', /全库共 \*\*[\d,]+ 单\*\*/, `全库共 **${fmt(total)} 单**`)
for (const year of years) {
  replaceOnce(
    `年度表 ${year}`,
    new RegExp(`\\| ${year} \\| \\d+ \\|`),
    `| ${year} | ${yearCounts[year]} |`
  )
  replaceOnce(
    `条形图 ${year}`,
    new RegExp(
      `<span>${year}</span><div class="ctl-bar"><i style="width:[\\d.]+%"></i></div><strong>\\d+</strong>`
    ),
    `<span>${year}</span><div class="ctl-bar"><i style="width:${pct(yearCounts[year])}%"></i></div><strong>${yearCounts[year]}</strong>`
  )
}
replaceOnce('合计行', /\| \*\*合计\*\* \| \*\*[\d,]+\*\* \|/, `| **合计** | **${fmt(total)}** |`)
replaceOnce(
  '交易状态分布',
  /过户完成 \d+ 单、进行中 \d+ 单、已终止 \d+ 单（另有 \d+ 单索引未标注状态）/,
  `过户完成 ${status['过户完成'] || 0} 单、进行中 ${status['进行中'] || 0} 单、已终止 ${status['已终止'] || 0} 单（另有 ${status['未标注'] || 0} 单索引未标注状态）`
)
replaceOnce(
  '上市板块分布',
  /深主板 \d+ 单、创业板 \d+ 单、沪主板 \d+ 单、科创板 \d+ 单、北交所 \d+ 单（另有 \d+ 单索引未标注板块）/,
  `深主板 ${board['深主板'] || 0} 单、创业板 ${board['创业板'] || 0} 单、沪主板 ${board['沪主板'] || 0} 单、科创板 ${board['科创板'] || 0} 单、北交所 ${board['北交所'] || 0} 单（另有 ${board['未标注'] || 0} 单索引未标注板块）`
)
replaceOnce(
  '变更方式分布',
  /直接协议转让 \d+ 单、间接收购 \d+ 单/,
  `直接协议转让 ${changeType['直接协议转让'] || 0} 单、间接收购 ${changeType['间接收购'] || 0} 单`
)
replaceOnce(
  '变更方式未标注',
  /（\d+ 单索引未标注变更方式）/,
  `（${changeType['未标注'] || 0} 单索引未标注变更方式）`
)
replaceOnce(
  '协议披露完整性分布',
  /全库 [\d,]+ 单中，协议全文已披露 \d+ 单、仅摘要条款 \d+ 单、未披露协议条款 \d+ 单（另有 \d+ 单未标注）/,
  `全库 ${fmt(total)} 单中，协议全文已披露 ${completeness['协议全文已披露'] || 0} 单、仅摘要条款 ${completeness['仅摘要条款'] || 0} 单、未披露协议条款 ${completeness['未披露协议条款'] || 0} 单（另有 ${completeness['未标注'] || 0} 单未标注）`
)

const summary =
  `ctl-deals 全库 ${fmt(total)} 单（` +
  years.map((y) => `${y}:${yearCounts[y]}`).join(' / ') +
  '）'

if (page === original) {
  console.log(`${summary}；页面数字已是最新，无变化`)
} else {
  writeFileSync(pagePath, page)
  console.log(`${summary}；已更新 site/ctl-deals/index.md`)
}
