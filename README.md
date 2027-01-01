# DeskGuard（旺财守护）

一款基于 **Tauri 2 + Rust + React 19 + TypeScript + Tailwind CSS v4** 打造的 macOS 桌面与下载文件智能整理工具，融合原生暗色磨砂玻璃质感、3D 动态柴犬守护图标与星河轨迹交互。

## 终端一键安装（macOS）

### 方式一：Homebrew 极简命令（推荐）

```bash
brew install --cask iostimor/tap/deskguard
```

- **更新**：`brew upgrade --cask deskguard`
- **卸载**：`brew uninstall --cask deskguard`

### 方式二：无 Homebrew 环境下使用脚本安装

```bash
curl -fsSL https://raw.githubusercontent.com/IOSTimor/deskguard/main/install.sh | bash
```

- **强制源码构建安装**：`curl -fsSL https://raw.githubusercontent.com/IOSTimor/deskguard/main/install.sh | bash -s -- --from-source`
- **脚本卸载**：`curl -fsSL https://raw.githubusercontent.com/IOSTimor/deskguard/main/install.sh | bash -s -- --uninstall`

## 核心特性

- **3D 动态柴犬悬浮守护图标**：纯透明无背景置顶浮窗，手持实时计数骨头铭牌，支持右键快捷菜单、拖放文件直接归类及整理完成庆祝星辉特效。
- **双分区实时管理（桌面 + 下载）**：原生 `FSEvents` 毫秒级监听 `~/Desktop` 与 `~/Downloads`，内置「今日下载」与专业顺序分类导航（文件夹 / 文档 / 截图 / 图片 / 音视频 / 代码与配置 / 压缩包 / 安装包 / 其他）。
- **macOS 原生液态磨砂面板**：基于 `NSVisualEffectMaterial::HudWindow` 深色磨砂，搭配可折叠访达风侧边栏、常驻星河循环流光边框与错峰星尘闪烁，支持全屏展开（自动避开菜单栏与 Dock）及 3–6 列自适应网格虚拟滚动。
- **星河轨迹双向跟随**：拖动面板或小狗松手后，另一端沿平滑丝带轨迹柔和滑行并绘制全屏鼠标穿透星河尾迹。
- **底层白名单强保护**：支持自定义受保护文件/文件夹名称及关键词/后缀规则，自动跳过整理与拖放，并从后端禁止移至废纸篓。
- **高效预览与批量操作**：支持 `Space` 快捷预览（图片 / PDF / 视频 / 文本 / 真实缩略图）、`⌘+Click` 多选、一键清理陈旧大文件与安装包、一键撤销（Undo）、菜单栏托盘与全局快捷键 `⌘⇧D`。

## 本地开发与手动打包

```bash
# 1. 安装前端依赖
pnpm install

# 2. 启动 Tauri macOS 桌面端（开发模式）
pnpm tauri dev

# 3. 打包 macOS 正式版 (.app / .dmg)
pnpm tauri build
```

## 权限说明

首次扫描 `~/Desktop` 与 `~/Downloads` 时，macOS 会弹出系统权限提示，点击**允许**即可正常使用。
