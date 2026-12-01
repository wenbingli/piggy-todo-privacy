# 小猪待办 · 法务页（隐私政策 / 支持）

> 为 **App Store 上架**准备的公开页面。当前内容对应 **iOS 原生版**（原生版零网络请求、零第三方 SDK）。
> **本工程与 PWA 工程（`~/projects/piggy-todo`）分离** —— 理由见「为什么单独一个工程」。

## 目录

```
content/                    ★ 唯一权威源（Markdown）
├── privacy.zh-CN.md        隐私政策
└── support.zh-CN.md        支持与帮助（对应 App Store 的 App Support URL）
docs/                       构建产物（HTML，**不要手工编辑**）
├── index.html
├── privacy.html            ← 提交给 App Store 的 Privacy Policy URL
└── support.html            ← 提交给 App Store 的 Support URL
scripts/
├── build.py                MD → HTML（含样式与内联图标）
├── verify-page.cjs         真实浏览器验证（iPhone 视口）
└── check-urls.sh           ★ 提审前检查两个 URL 是否真的能打开
```

## 常用命令

```bash
# 构建（需要 markdown 库，见下）
python3 scripts/build.py
python3 scripts/build.py --check      # 只校验产物是否最新

# ★ 提审当天必跑：确认两个 URL 真的能打开
./scripts/check-urls.sh               # 用默认的 GitHub Pages 地址
./scripts/check-urls.sh <隐私URL> <支持URL>   # 或指定别的地址

# 本地预览
python3 -m http.server 3200 --directory docs
# 然后浏览器打开 http://127.0.0.1:3200/privacy.html

# 真实浏览器验证（需先起上面的服务）
E2E_URL=http://127.0.0.1:3200/ node scripts/verify-page.cjs
```

**依赖**：`markdown`（构建）与 `playwright-core`（验证）。
两者都**不是运行时依赖** —— 页面本身是纯静态 HTML。

若本机没有 `markdown`，可用隔离环境安装：

```bash
/Users/liwenbing/.workbuddy/binaries/python/versions/3.13.12/bin/python3 \
  -m venv /Users/liwenbing/.workbuddy/binaries/python/envs/default
/Users/liwenbing/.workbuddy/binaries/python/envs/default/bin/pip install markdown
```

## 三条硬约束（改动时不要破坏）

### 1. Markdown 是唯一权威源

HTML 由脚本生成。**不要手工编辑 `docs/*.html`** —— 下次构建会覆盖它。

隐私政策的内容必须与另外两处**一致**：

| 位置 | 内容 |
|---|---|
| **本页面** | 完整说明 |
| **App Store Connect → App 隐私** | 结构化摘要（"营养标签"） |
| **`PrivacyInfo.xcprivacy`** | 隐私清单（声明所用 API 与数据类型） |

三处不一致会被 Apple 以 **5.1.1** 拒审。单源是保证一致的前提。

### 2. 页面不引用任何外部资源

没有 CDN、没有外部字体、没有外部脚本、**没有任何分析或追踪代码**。

理由有两层：
- **正当性**：一个隐私政策页自己去追踪访客，是自相矛盾的
- **审核**：Apple 审核员要在 iPhone 上打开这个 URL，外部资源是额外的失败点，而它们本来就不必要

favicon 用**内联 data URI**（不产生网络请求）。

> ⚠️ 顺带一个坑：`<svg xmlns='http://www.w3.org/2000/svg'>` 会让"扫描外部域名"的 `grep` 出现**假阳性**。
> XML 命名空间只是标识符，**浏览器永远不会请求它**。要判断是否真的零外部请求，
> 看运行时网络监听（`verify-page.cjs`），不要只看 grep。

### 3. 构建必须是确定性的

同样的源文件 → 逐字节相同的产物。**不写入构建时间戳**（那会破坏确定性）。
页面上的「生效日期」是**文档内容**，需要人工维护。

## 为什么单独一个工程

法务页**不放在 PWA 工程里**，理由：

| 理由 | 说明 |
|---|---|
| **生命周期不同** | PWA 是过渡形态（原生上线后逐步冻结），而**隐私政策 URL 要长期存活** —— Apple 每次提审都会访问它。放在一起会让"PWA 下线"与"政策链接失效"绑在一起 |
| **构建耦合** | PWA 的 `build-static.sh` 会**重新生成整个部署目录**，放在那里的文件会被抹掉 |
| **依赖更少** | 本工程只依赖 `markdown`；PWA 工程有整套前端工具链 |

## 与 App Store 的对应关系

| App Store Connect 字段 | 填什么 |
|---|---|
| **Privacy Policy URL** | `<站点>/privacy.html` |
| **Support URL** | `<站点>/support.html` |

**Apple 对 Privacy Policy URL 的硬要求** —— 后三项是实测/经验中最容易踩的：

1. **必须 HTTPS**
2. 不得有登录墙
3. **必须在移动端正常加载**（审核员用 iPhone 看）→ 已由 `verify-page.cjs` 覆盖
4. 必须**直接显示政策本身**，不能是首页或法务索引页 → 所以 URL 要带文件名，不要只给根路径
5. 域名要稳定 —— 临时文档链接几个月后可能失效

## 待办

- [x] ~~**部署前必须先让 Michael 审阅正文**~~ —— **2026-10-09 已完成**：
      生效日期定为 2026-10-09，编辑用的括号备注全部去掉，他确认「内容可以」。
- [x] ~~**邮箱待定**~~ —— **2026-10-09 已定**：`piggytodo@annieya.com`
      （阿里云企业邮箱子账号，实测 `RCPT TO → 250 Rcpt Ok`）。⚠️ 这两个地址是**转发到个人邮箱**的，
      公开出来的产品名不构成风险（App Store 开发者名是法定姓名，不是邮箱前缀）。
- [x] ~~**确定托管位置**~~ —— **2026-10-09 定为 GitHub Pages**。
      ⚠️ **必须是公开仓库**：GitHub 官方明确「使用 GitHub Free 时仓库必须为public」
      （免费账号不能用私有仓库开 Pages，Pro 需 ¥4/月）。
      本仓库已确认无敏感信息（邮箱本身即公开的对外联系方式）。
- [x] **GitHub Pages 已启用并实测可用** —— 2026-10-09 部署完成，
      `privacy.html` / `support.html` 均返回 **200**，内容已读回核实（生效日期 / 邮箱 / 零外部资源）。
      ⚠️ 部署踩了一个**静默失败**的坑，见下方「部署要点（2026-10-09 实测）」。
- [ ] **把两个 URL 填入 App Store Connect**（Privacy Policy URL / Support URL）
      —— URL 已实测可用，**但要等Mac mini 到手、账号建成、有App 记录后才能填**（C3）。
- [ ] ⚠️ **提审当天必跑 `./scripts/check-urls.sh`** —— GitHub Pages 国内可达性不稳定，
      URL 打不开是 Apple **直接拒审**且**不提前通知**的触发条件。

---

## 部署要点（2026-10-09 实测，踩过一个静默失败的坑）

线上地址：

```
隐私政策https://wenbingli.github.io/piggy-todo-privacy/privacy.html
支持页    https://wenbingli.github.io/piggy-todo-privacy/support.html
```

### ⚠️ 坑一：目录只有 `/ (root)` 与 `/docs` 两个选项（不是自定义子目录）

第一次部署把 Source 目录设成了 `/ (root)`，于是：

- **站点根 = 仓库根**
- GitHub **默认跑 Jekyll**，把仓库根的 `README.md` 渲染成了首页
- 真正的页面在 `/public/` 下面，而 Apple 需要的是 `/privacy.html` → **404**

⇒ **这是静默失败**：GitHub 不报错、站点也能打开（返回 200），只是打开了错的东西。
**只看"站点能不能打开"会得出"部署成功了"的错误结论。**

**正确做法**：Source 选 `Deploy from a branch`、分支 `main`、目录 **`/docs`**。
因此产物目录叫 `docs/` 而非 `public/` —— 这是被GitHub 的选项逼出来的，不是命名偏好。
另有 `docs/.nojekyll`，作用是让 GitHub **不跑 Jekyll**、原样发布 HTML（双保险）。

### ⚠️ 坑二：`raw.githubusercontent.com` 在国内连不通

实测 `SSL_ERROR_SYSCALL`（而 `github.io` 同时可用 0.78s）⇒ **GitHub 各域名在国内表现不一致**。
所以验证内容时**不要用 raw 域名**，用 `github.io` 的真实页面 URL，或GitHub API。

### 判断部署是否真的成功（不要只看状态码）

```bash
./scripts/check-urls.sh
```

它做两件事：① 测能否连通；② **读回内容并确认是政策页而非 404 页**。
两个页面用**不同**的特征词（隐私政策 = `生效日期`，支持页 = `联系我们`）——
第一版对两页用同一个词，导致支持页被误判失败。

### 以后怎么更新

```bash
# 改 content/*.md 之后
python3 scripts/build.py     # 生成到 docs/
python3 scripts/build.py --check   # 确认产物与源文件一致
git add -A && git commit -m "..." && git push   # 推完等 1~10 分钟自动部署
```

⚠️ **改完 `content/` 一定要重跑 `build.py` 再提交** —— 仓库里提交的是构建产物，
不重跑就会出现"源文件新、线上页面旧"。

---

## 例外：`docs/share.html`（分享落地页，手工维护）

`share.html` **不走 `build.py`**，是手写的静态页。理由：

- 它存在的目的**不是给人读条款，而是给 IM 抓 og 标签**：微信/QQ 分享卡片上的
  配图、标题、描述全部来自被分享页面的 `og:*`，而不是 App 传过去的预览信息。
- App Store 页面自己的 `og:image` 是 Apple 的占位图（`Placeholder.mill/1200x630wa.jpg`），
  落到微信里会显示成 **App Store 的图标**；描述也是一句模板文案。
  ⇒ 想让卡片显示小猪的图标和我们自己的介绍，只能让分享链接指向我们自己的页面。
- 法务页的模板（纯正文、无外链、无图）不适合它：这个页需要图标、按钮和 og 元信息。

改动它之后**不需要**跑 `build.py`，但**必须**重新验证线上：

```bash
curl -s "https://wenbingli.github.io/piggy-todo-privacy/share.html?x=$(date +%s)" \
  | grep -E 'og:(title|description|image)'
```

⚠️ 微信会缓存卡片信息。改了 `og:*` 之后若真机上仍是旧样式，把分享链接加一个
`?v=2` 这样的查询串即可绕过缓存（App 侧改 `Compliance.shareURL` 一处）。
