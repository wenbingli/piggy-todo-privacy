#!/usr/bin/env python3
"""
构建静态站点：`content/*.md` → `docs/*.html`

设计要点（都有理由，勿随手改）：

1. **Markdown 是唯一权威源** —— HTML 由本脚本生成，不手工编辑。
   否则"改了 HTML 忘了改 MD"或反之，而隐私政策的内容必须与 App Store 里的
   隐私标签、隐私清单三处一致。单源是保证一致的前提。

2. **页面不引用任何外部资源** —— 没有 CDN、没有外部字体、没有外部 CSS/JS、没有分析代码。
   ⚠️ 理由有两层：
     · 现实层：隐私政策页自己若引入追踪，是自相矛盾的
     · 审核层：Apple 审核员要在 iPhone 上打开这个页面；引入外部资源会增加
       加载失败的风险（而这些资源本来就不必要）

3. **不写入构建时间** —— 会破坏确定性（同样的输入应产出同样的输出）。
   页面上的"生效日期"是**文档内容**，不是构建产物。
   需要追溯改动看 git 历史。

4. **不生成站点地图 / RSS / 首页索引** —— Apple 明确要求隐私政策 URL
   "显示政策本身，而不是首页或法律索引页"。多余的导航反而增加被误判的风险。

用法：
    python3 scripts/build.py            # 生成到 docs/
    python3 scripts/build.py --check    # 只校验产物是否为最新（不写文件）
"""

import argparse
import pathlib
import re
import sys

try:
    import markdown
except ImportError:
    sys.exit('缺少依赖：markdown。安装：pip install markdown')

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONTENT = ROOT / 'content'

# 输出目录名，**必须是 `docs` 而不能是 `public`**（2026-10-09 实测）：
# GitHub Pages 免费版在Settings → Pages 里，Deploy from a branch 的目录
# **只提供两个预设选项** —— `/ (root)` 与 `/docs`，**没有任意子目录的自定义项**。
# ⇒ 要么产物在仓库根，要么在 `docs/`。选 `docs` 的原因：
# 产物（HTML）放根目录会与README、content/、scripts/ 混在一起，
# 且根目录一旦被当作站点根，GitHub 会**默认跑 Jekyll**去渲染 README。
OUT = ROOT / 'docs'
# 旧名兼容：2026-10-09 之前叫 `public/`
LEGACY_OUT = ROOT / 'public'

# 输出名 → (源文件, 页面标题, 页面描述)
PAGES = {
    'privacy': (
        'privacy.zh-CN.md',
        '小猪待办 · 隐私政策',
        '小猪待办不收集任何数据，全部内容保存在你的设备上。',
    ),
    'support': (
        'support.zh-CN.md',
        '小猪待办 · 支持',
        '小猪待办的使用帮助与联系方式。',
    ),
}

# ── 样式 ────────────────────────────────────────────────────────────────
# 内置为字符串而不是外部 .css 文件：少一次请求、少一个失败点。
# 同时支持浅色/深色，并保证窄屏（iPhone）可读。
STYLE = """
:root {
  --bg: #ffffff;
  --fg: #1f2328;
  --muted: #656d76;
  --line: #d8dee4;
  --accent: #3f3f46;
  --code-bg: #f6f8fa;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1117;
    --fg: #e6edf3;
    --muted: #8b949e;
    --line: #30363d;
    --accent: #d4d4d8;
    --code-bg: #161b22;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  padding: 0 20px 80px;
  background: var(--bg);
  color: var(--fg);
  font: 16px/1.75 -apple-system, BlinkMacSystemFont, "Segoe UI",
        "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  max-width: 720px;
  margin-inline: auto;
  word-wrap: break-word;
}
h1 {
  font-size: 1.6em;
  line-height: 1.35;
  margin: 40px 0 8px;
  letter-spacing: -0.01em;
}
h2 {
  font-size: 1.2em;
  line-height: 1.4;
  margin: 40px 0 12px;
  padding-top: 20px;
  border-top: 1px solid var(--line);
}
h3 { font-size: 1.05em; margin: 28px 0 8px; }
p { margin: 14px 0; }
ul, ol { padding-left: 1.4em; margin: 14px 0; }
li { margin: 6px 0; }
a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
strong { font-weight: 600; }
hr { border: 0; border-top: 1px solid var(--line); margin: 40px 0; }
blockquote {
  margin: 16px 0;
  padding: 2px 16px;
  border-left: 3px solid var(--line);
  color: var(--muted);
}
code {
  background: var(--code-bg);
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 0.9em;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
/* 表格：窄屏时允许横向滚动，而不是把页面撑破 */
table {
  border-collapse: collapse;
  width: 100%;
  margin: 18px 0;
  font-size: 0.95em;
  display: block;
  overflow-x: auto;
}
th, td {
  border: 1px solid var(--line);
  padding: 8px 10px;
  text-align: left;
  vertical-align: top;
}
th { background: var(--code-bg); font-weight: 600; white-space: nowrap; }
/* 长邮箱等不换行的内容不撑破窄屏 */
td { word-break: break-word; }
"""

TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{description}">
<meta name="robots" content="index, follow">
<link rel="icon" href="{favicon}">
<style>{style}</style>
</head>
<body>
{body}
</body>
</html>
"""

# 内联 SVG 图标（data URI）。
#
# ⚠️ 为什么必须有：浏览器会**自动**请求 `/favicon.ico`，站点上不存在该文件 →
# 控制台留下一条 404。该请求由**浏览器进程**发起，`response` 事件常常抓不到，
# 只在 console 里可见 —— 表现为"偶发的、查不到出处的 404"。
#
# 用内联 data URI 而不是放一个 favicon.ico 文件，是为了维持
# **"零外部资源"**：data URI 不产生任何网络请求。
#
# 图形说明：深灰圆角方块 + 浅色对勾（"待办已完成"的通用符号）。
# 与 App 图标（另出 1024×1024）是两回事 —— 这里只需在 16px 下可辨认。
#
# ⚠️ 注意：下面的 `xmlns='http://www.w3.org/2000/svg'` 会让"扫描外部域名"的
#    grep 出现**假阳性**。XML 命名空间只是一个标识符，**浏览器永远不会去请求它**。
#    判断是否真的零外部请求，要看运行时网络监听（scripts/verify-page.cjs），
#    不要只看 grep。
FAVICON = (
    "data:image/svg+xml,"
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>"
    "<rect width='32' height='32' rx='7' fill='%233f3f46'/>"
    "<path d='M9 16.5l5 5 9-11' fill='none' stroke='%23f4f4f5' "
    "stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/>"
    "</svg>"
)


def render(md_text: str) -> str:
    """Markdown → HTML 片段。

    只启用实际用到的扩展：
      · tables        —— 政策里的对照表
      · sane_lists    —— 避免列表在缺少空行时被吞
      · attr_list     —— 便于将来给个别元素加属性
    不启用 raw HTML（内容由我们控制，但缩小能力面总是好的）。
    """
    return markdown.markdown(
        md_text,
        extensions=['tables', 'sane_lists', 'attr_list'],
        output_format='html5',
    )


def build_page(name: str, check_only: bool) -> tuple[bool, str]:
    src_name, title, description = PAGES[name]
    src = CONTENT / src_name
    if not src.exists():
        return False, f'缺少源文件：{src.relative_to(ROOT)}'

    md_text = src.read_text(encoding='utf-8')
    html = TEMPLATE.format(
        title=title,
        description=description,
        favicon=FAVICON,
        style=STYLE,
        body=render(md_text).rstrip(),
    )

    out = OUT / f'{name}.html'
    if check_only:
        if not out.exists():
            return False, f'{out.relative_to(ROOT)} 不存在（需运行构建）'
        if out.read_text(encoding='utf-8') != html:
            return False, f'{out.relative_to(ROOT)} 与源文件不一致（需重新构建）'
        return True, f'{out.relative_to(ROOT)} 为最新'

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding='utf-8')
    return True, f'{out.relative_to(ROOT)}  ({len(html)} 字节)'


def write_index(check_only: bool) -> tuple[bool, str]:
    """根路径的极简入口。

    ⚠️ 这里**刻意不做成"法律索引页"** —— Apple 要求提交的隐私政策 URL
    必须直接显示政策本身。根路径只是给人访问时的一个落点，
    真正提交给 App Store 的是 `/privacy`。
    """
    html = TEMPLATE.format(
        title='小猪待办',
        description='小猪待办 —— 月历、农历与待办三合一。',
        favicon=FAVICON,
        style=STYLE,
        body=(
            '<h1>小猪待办</h1>\n'
            '<p>月历、农历与待办三合一。</p>\n'
            '<ul>\n'
            '<li><a href="privacy.html">隐私政策</a></li>\n'
            '<li><a href="support.html">支持与帮助</a></li>\n'
            '</ul>'
        ),
    )
    out = OUT / 'index.html'
    if check_only:
        if not out.exists():
            return False, f'{out.relative_to(ROOT)} 不存在（需运行构建）'
        if out.read_text(encoding='utf-8') != html:
            return False, f'{out.relative_to(ROOT)} 与源文件不一致（需重新构建）'
        return True, f'{out.relative_to(ROOT)} 为最新'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding='utf-8')
    return True, f'{out.relative_to(ROOT)}  ({len(html)} 字节)'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true',
                    help='只校验产物是否最新，不写文件')
    args = ap.parse_args()

    print('=== 构建静态站点 ===' if not args.check else '=== 校验产物是否最新 ===')
    ok_all = True
    for name in PAGES:
        ok, msg = build_page(name, args.check)
        ok_all = ok_all and ok
        print(f'  {"✓" if ok else "✗"} {msg}')
    ok, msg = write_index(args.check)
    ok_all = ok_all and ok
    print(f'  {"✓" if ok else "✗"} {msg}')

    if not ok_all:
        return 1
    print('  ✓ 全部就绪' if not args.check else '  ✓ 产物与源文件一致')
    return 0


if __name__ == '__main__':
    sys.exit(main())
