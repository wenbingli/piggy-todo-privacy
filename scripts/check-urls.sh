#!/usr/bin/env bash
#
# 上架前的 URL 存活检查（提审当天必跑）
#
# 为什么需要它：
#   GitHub Pages 在国内的可达性**不是稳定的**。而隐私政策 URL 打不开
#   是 Apple **直接拒审**的触发条件，且**不会提前收到任何警告** ——
#   审核员打不开 → 2.1 信息不完整 / 5.1.1 → 拒。你这边毫无感知。
#
#   => 唯一的防线就是"提审前自己先打开一次"。
#
# 用法：
#   ./scripts/check-urls.sh                      # 检查默认两个 URL
#   ./scripts/check-urls.sh <隐私URL> <支持URL>    # 检查自定义 URL
#
# 退出码：0 = 全部可达；1 = 有问题（不要提审）
set -uo pipefail

# 站点地址（部署后由 GitHub Pages 分配；若换托管位置，改这里）
PRIVACY_URL="${1:-https://wenbingli.github.io/piggy-todo-privacy/privacy.html}"
SUPPORT_URL="${2:-https://wenbingli.github.io/piggy-todo-privacy/support.html}"

# GitHub Pages 首次部署需 1~10 分钟，之后才快
TIMEOUT=12
fail=0

check_one() {
  label="$1"
  url="$2"
  # 期望出现在正文里的特征词 —— ⚠️ 两个页面的特征词必须分别给：
  #    隐私政策有「生效日期」但支持页**没有**（它不是政策，无生效日期）。
  #    第一版对两个页面用同一个特征词 => 支持页被误判失败（实测发现）。
  expect="$3"
  printf '%-10s %s\n' "$label" "$url"

  # 分开测「能不能连」与「内容对不对」——
  # 200 只说明服务器应答了，不说明拿到的是隐私政策而不是 404 页
  tmp="$(mktemp)"
  code="$(curl -sS --max-time "$TIMEOUT" -o "$tmp" -w '%{http_code}' "$url" 2>/dev/null)"

  if [ "$code" != "200" ]; then
    echo "           X HTTP $code  (0 = 连不上/超时) -> 不要提审"
    rm -f "$tmp"
    fail=1
    return
  fi

  if grep -q "$expect" "$tmp"; then
    echo "           OK 200，含特征词「${expect}」"
  else
    echo "           ! HTTP 200 但正文不含「${expect}」-> 可能拿到的是错误页/占位页，请手动确认"
    fail=1
  fi

  if grep -qi 'Page not found' "$tmp"; then
    echo "           X 内容像是 GitHub 404 页"
    fail=1
  fi

  rm -f "$tmp"
}

echo "=== 隐私政策 / 支持页URL 检查 ==="
echo
check_one "隐私政策" "$PRIVACY_URL" "生效日期"
echo
check_one "支持页" "$SUPPORT_URL" "联系我们"
echo

if [ "$fail" -ne 0 ]; then
  echo "!! 有问题，不要提审。"
  echo
  echo "若 GitHub Pages 不通，两个备选（按实测速度）："
  echo "  1. WorkBuddy 站点   0.48s（已在线，但与 PWA 生命周期耦合）"
  echo "  2. Cloudflare Pages 1.19s（需另建账号）"
  echo
  echo "换 URL 不必发版 —— App Store Connect 里改 Privacy Policy URL / Support URL"
  echo "属于**元数据修改**，保存即生效，几分钟可换回来。"
  exit 1
fi

echo "OK 两个 URL 均可达且内容正确 —— 可以提审"