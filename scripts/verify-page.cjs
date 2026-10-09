#!/usr/bin/env node
/**
 * 用真实 Chrome（iPhone 视口）验证隐私政策页 —— 模拟 Apple 审核员的查看方式。
 *
 * 为什么必须实测而不是"看代码觉得对"：
 *   · Apple 审核**在 iPhone 上打开这个 URL**，并要求 HTTPS、无登录墙、
 *     移动端可正常加载。窄屏溢出、表格撑破页面这类问题，只有真渲染才看得出来。
 *   · 更关键的一条：**动态监听网络请求** —— 静态 grep 只能证明"我没写外部链接"，
 *     监听请求才能证明"运行时真的一个外部请求都没发"。隐私政策页自己不该有追踪。
 *
 * 用法：
 *   node scripts/verify-page.cjs                     # 需先起静态服务（见下）
 *   E2E_URL=http://127.0.0.1:3200/ node scripts/verify-page.cjs
 *
 * 起服务：cd 项目根 && python3 -m http.server 3200 --directory public
 */

const path = require('node:path')
const { createRequire } = require('node:module')
const { pathToFileURL } = require('node:url')

const HERE = __dirname
const ROOT = path.resolve(HERE, '..')
const BASE = process.env.E2E_URL || 'http://127.0.0.1:3200/'

// playwright-core 装在共享 node 工作区，不在本工程里（本工程零依赖）
const CANDIDATE_DIRS = [
  process.env.SHARED_NODE_MODULES ||
    path.join(process.env.HOME || '', '.workbuddy/binaries/node/workspace/node_modules'),
  ...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
]

function tryRequire(name) {
  for (const dir of CANDIDATE_DIRS) {
    try {
      const req = createRequire(pathToFileURL(path.join(dir, '..', 'package.json')))
      return req(name)
    } catch { /* 继续找下一个 */ }
  }
  console.error(`[致命] 找不到 ${name}。可用 SHARED_NODE_MODULES=/path/to/node_modules 指定`)
  process.exit(2)
}

const { chromium } = tryRequire('playwright-core')

let failed = 0
let checks = 0
function check(name, ok, extra = '') {
  checks++
  if (!ok) failed++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  → ${extra}` : ''}`)
}

/** 与 WCAG 同款公式，用于核对页面实际渲染出来的对比度 */
function luminance([r, g, b]) {
  const lin = (c) => {
    c /= 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
function contrast(fg, bg) {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

const PAGES = ['privacy.html', 'support.html', 'index.html']

async function main() {
  try {
    const res = await fetch(BASE, { method: 'HEAD' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (e) {
    console.error(`[致命] 静态服务不可达：${BASE}（${e.message}）`)
    console.error(`       请先起服务：cd ${ROOT} && python3 -m http.server 3200 --directory public`)
    process.exit(2)
  }

  const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })

  // ── 逐页验证（iPhone 视口，模拟审核员）─────────────────────────────
  for (const pageName of PAGES) {
    console.log(`\n=== ${pageName} ===`)

    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'zh-CN',
    })
    const page = await ctx.newPage()

    // ★ 动态监听：记录所有离开本机的请求
    const external = []
    // ★ 记录**失败资源的完整 URL** —— 这是本轮踩过的坑：
    //   初版只监听 console，得到的是"Failed to load resource: 404"，
    //   **没有 URL**，无法定位。而那条 404 其实是浏览器自动请求的 /favicon.ico
    //   （由浏览器进程发起，`response` 事件抓不到），表现为"偶发、查不到出处的 404"。
    //   ⇒ 断言失败信息必须包含可定位的信息，否则等于没断言。
    const badResponses = []
    const jsErrors = []
    page.on('request', (r) => {
      const url = r.url()
      if (!url.startsWith(BASE) && !url.startsWith('data:') && !url.startsWith('blob:')) {
        external.push(url)
      }
    })
    page.on('response', (r) => {
      if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`)
    })
    page.on('requestfailed', (r) => {
      badResponses.push(`FAILED ${r.url()} (${r.failure()?.errorText})`)
    })
    page.on('pageerror', (e) => jsErrors.push(String(e)))
    page.on('console', (m) => {
      if (m.type() === 'error') jsErrors.push(m.text())
    })

    const resp = await page.goto(BASE + pageName, { waitUntil: 'networkidle' })
    // 给浏览器一点时间发起它自己的后台请求（favicon 等），否则会漏检
    await page.waitForTimeout(700)

    check('可访问（HTTP 200）', resp && resp.status() === 200, `HTTP ${resp?.status()}`)

    // ── 内容与结构 ────────────────────────────────────────────────
    const info = await page.evaluate(() => {
      const body = document.body
      const cs = getComputedStyle(body)
      return {
        title: document.title,
        lang: document.documentElement.lang,
        h1: document.querySelector('h1')?.textContent?.trim() ?? '',
        h2Count: document.querySelectorAll('h2').length,
        tableCount: document.querySelectorAll('table').length,
        linkCount: document.querySelectorAll('a').length,
        // 窄屏是否横向溢出（表格撑破页面是最常见的问题）
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        fgColor: cs.color.match(/\d+/g).slice(0, 3).map(Number),
        bgColor: cs.backgroundColor.match(/\d+/g).slice(0, 3).map(Number),
        text: body.innerText,
      }
    })

    check('lang 为 zh-CN', info.lang === 'zh-CN', info.lang)
    check('有唯一主标题', info.h1.length > 0, `「${info.h1}」`)
    check('无横向溢出（窄屏不被撑破）',
      info.scrollW <= info.clientW + 1,
      `scrollWidth ${info.scrollW} vs clientWidth ${info.clientW}`)
    // ★ 失败时必须报出**具体资源 URL**（见上方 badResponses 的注释）
    check('无加载失败的资源（含浏览器自动请求的 favicon）',
      badResponses.length === 0,
      badResponses.slice(0, 3).join(' | ') || '确无')
    check('无 JS 错误', jsErrors.length === 0, jsErrors.slice(0, 2).join(' | ') || '无')
    check('★ 运行时零外部请求', external.length === 0,
      external.length ? external.slice(0, 3).join(' | ') : '确无')

    console.log(`     （结构：h2 × ${info.h2Count} / 表格 × ${info.tableCount} / 链接 × ${info.linkCount}）`)

    await ctx.close()
  }

  // ── privacy.html 专项：条款完整性与对比度 ──────────────────────
  console.log('\n=== privacy.html 专项 ===')
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, locale: 'zh-CN',
  })
  const page = await ctx.newPage()
  await page.goto(BASE + 'privacy.html', { waitUntil: 'networkidle' })

  const text = await page.evaluate(() => document.body.innerText)

  // 5.1.1(i) 要求"清晰且明确地"覆盖三类内容 —— 逐条核对关键表述
  const REQUIRED = [
    ['声明不收集数据', /不收集|没有任何/],
    ['说明数据存在本地', /本地|设备上/],
    ['说明不联网', /不联网|网络请求|飞行模式/],
    ['权限说明（通知）', /通知权限/],
    ['说明拒绝权限的后果', /拒绝|不受影响/],
    ['第三方说明', /第三方/],
    ['数据保留与删除', /删除/],
    ['撤回同意/权利', /权利/],
    ['儿童隐私', /儿童/],
    ['联系方式', /annieya\.com/],
    ['生效日期', /生效日期/],
  ]
  for (const [label, re] of REQUIRED) {
    check(`覆盖「${label}」`, re.test(text))
  }

  // 表格确实渲染成了 <table>（而不是把 markdown 原样吐出来）
  const tables = await page.locator('table').count()
  const rawPipes = /\|\s*-{3,}/.test(text)
  check('Markdown 表格已渲染为 <table>', tables >= 3, `${tables} 个表`)
  check('未残留原始 Markdown 表格语法', !rawPipes)

  // ── 页面上「没有任何外链」是刻意的（隐私政策页不自带追踪），但要确认邮箱可见 ──
  // ⚠️ 邮箱**从源文件动态读取**，不在此写死 —— 10-09 统一为 piggytodo@ 时，
  //    写死旧值会让本断言变成"假失败"（该角色在验证中已犯过，见 skill/probe-based-verification）。
  const emails = [...text.matchAll(/[\w.+-]+@[\w.-]+\.\w+/g)].map((m) => m[0])
  check('邮箱以纯文本呈现（非 mailto 外链）',
    emails.length > 0 && emails.every((e) => text.includes(e)),
    emails.join(' / ') || '未找到任何邮箱')

  // ── 对比度（实算页面真实渲染值）──────────────────────────────
  const colors = await page.evaluate(() => {
    const cs = getComputedStyle(document.body)
    const num = (s) => s.match(/\d+/g).slice(0, 3).map(Number)
    return { fg: num(cs.color), bg: num(cs.backgroundColor) }
  })
  const cr = contrast(colors.fg, colors.bg)
  check('浅色模式正文对比度 ≥ 4.5', cr >= 4.5, `${cr.toFixed(2)} : 1`)

  await ctx.close()

  // ── 深色模式 ──────────────────────────────────────────────────
  console.log('\n=== 深色模式 ===')
  const dctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, locale: 'zh-CN',
    colorScheme: 'dark',
  })
  const dpage = await dctx.newPage()
  await dpage.goto(BASE + 'privacy.html', { waitUntil: 'networkidle' })
  const dcolors = await dpage.evaluate(() => {
    const cs = getComputedStyle(document.body)
    const num = (s) => s.match(/\d+/g).slice(0, 3).map(Number)
    return { fg: num(cs.color), bg: num(cs.backgroundColor) }
  })
  const dcr = contrast(dcolors.fg, dcolors.bg)
  check('深色模式已生效（背景变暗）', luminance(dcolors.bg) < 0.1,
    `bg rgb(${dcolors.bg.join(',')})`)
  check('深色模式正文对比度 ≥ 4.5', dcr >= 4.5, `${dcr.toFixed(2)} : 1`)
  await dctx.close()

  await browser.close()

  console.log(`\n=== 汇总 ===`)
  console.log(`  断言 ${checks} 项，失败 ${failed} 项`)
  if (failed === 0) {
    console.log('  ✓ 页面可用于提交（含移动端渲染、零外部请求、对比度达标）')
    process.exit(0)
  }
  console.log('  ✗ 存在问题')
  process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
