#!/usr/bin/env bash
set -euo pipefail

REPO="IOSTimor/deskguard"
APP_NAME="旺财守护.app"
INSTALL_DIR="/Applications"
TARGET_APP="${INSTALL_DIR}/${APP_NAME}"

info() { printf "\033[1;34m[DeskGuard]\033[0m %s\n" "$*"; }
ok()   { printf "\033[1;32m[DeskGuard]\033[0m %s\n" "$*"; }
err()  { printf "\033[1;31m[DeskGuard]\033[0m %s\n" "$*" >&2; exit 1; }

if [[ "$(uname -s)" != "Darwin" ]]; then
  err "DeskGuard 仅支持 macOS 系统。"
fi

if [[ "${1:-}" == "--uninstall" ]]; then
  info "正在卸载 ${APP_NAME}..."
  pkill -x deskguard 2>/dev/null || true
  pkill -x deskguard 2>/dev/null || true
pkill -x mymac-desk-tidy 2>/dev/null || true
  rm -rf "${TARGET_APP}"
  ok "已卸载 ${TARGET_APP}"
  exit 0
fi

ARCH="$(uname -m)"
TMP_DIR="$(mktemp -d)"
MOUNT_POINT=""

cleanup() {
  if [[ -n "${MOUNT_POINT}" && -d "${MOUNT_POINT}" ]]; then
    hdiutil detach "${MOUNT_POINT}" -quiet 2>/dev/null || true
  fi
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

install_from_source() {
  info "准备从源码构建安装 DeskGuard..."
  command -v git >/dev/null 2>&1 || err "缺少 git，请先安装 Xcode Command Line Tools。"
  command -v pnpm >/dev/null 2>&1 || err "缺少 pnpm，请先安装 Node.js 与 pnpm。"
  command -v cargo >/dev/null 2>&1 || err "缺少 Rust 工具链，请先运行: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"

  git clone --depth 1 "https://github.com/${REPO}.git" "${TMP_DIR}/src"
  cd "${TMP_DIR}/src"
  pnpm install
  pnpm tauri build

  BUILT_APP="${TMP_DIR}/src/src-tauri/target/release/bundle/macos/${APP_NAME}"
  [[ -d "${BUILT_APP}" ]] || err "构建完成但未找到 ${BUILT_APP}"

  pkill -x deskguard 2>/dev/null || true
  pkill -x deskguard 2>/dev/null || true
pkill -x mymac-desk-tidy 2>/dev/null || true
  rm -rf "${TARGET_APP}"
  cp -R "${BUILT_APP}" "${TARGET_APP}"
  xattr -cr "${TARGET_APP}" 2>/dev/null || true
  ok "已安装到 ${TARGET_APP}"
  open "${TARGET_APP}"
}

if [[ "${1:-}" == "--from-source" ]]; then
  install_from_source
  exit 0
fi

info "正在查询最新版本 (${REPO}, 架构: ${ARCH})..."

DMG_PATTERN="aarch64\\.dmg"
if [[ "${ARCH}" == "x86_64" ]]; then
  DMG_PATTERN="x64\\.dmg"
fi

DMG_URL="$(
  curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" \
    | grep -Eo "https://[^\"]+${DMG_PATTERN}" \
    | head -n 1 || true
)"

if [[ -z "${DMG_URL}" ]]; then
  if [[ "${ARCH}" == "arm64" ]]; then
    info "未获取到预编译安装包，切换为从源码构建..."
  else
    info "当前架构 (${ARCH}) 暂无预编译安装包，自动切换为从源码构建..."
  fi
  install_from_source
  exit 0
fi

DMG_FILE="${TMP_DIR}/DeskGuard.dmg"
info "正在下载正式版安装包..."
curl -fL --progress-bar "${DMG_URL}" -o "${DMG_FILE}"

MOUNT_POINT="${TMP_DIR}/mount"
mkdir -p "${MOUNT_POINT}"
info "正在挂载安装包..."
hdiutil attach "${DMG_FILE}" -mountpoint "${MOUNT_POINT}" -nobrowse -quiet

FOUND_APP="$(find "${MOUNT_POINT}" -maxdepth 2 -name "*.app" -print -quit)"
[[ -n "${FOUND_APP}" && -d "${FOUND_APP}" ]] || err "安装包中未找到 .app 文件。"

info "正在安装到 ${TARGET_APP}..."
pkill -x deskguard 2>/dev/null || true
pkill -x mymac-desk-tidy 2>/dev/null || true
sleep 0.3
rm -rf "${TARGET_APP}"
cp -R "${FOUND_APP}" "${TARGET_APP}"
xattr -cr "${TARGET_APP}" 2>/dev/null || true

ok "安装完成！正在启动 旺财守护..."
open "${TARGET_APP}"
