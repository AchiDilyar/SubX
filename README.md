<h1 align="center">SubX</h1>

<p align="center">支持多轨打轴、ASS 样式实时预览和双语交付的桌面字幕编辑器。</p>

<p align="center">
  <a href="https://github.com/AchiDilyar/SubX/releases/download/v0.1.0-dev.1/SubX-0.1.0-dev.1-macos-arm64.dmg"><img alt="下载 macOS DMG" src="https://img.shields.io/badge/Download-macOS%20DMG-b26338?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://achidilyar.github.io/SubX/">产品官网</a>
  · <a href="https://github.com/AchiDilyar/SubX/releases/tag/v0.1.0-dev.1">v0.1.0-dev.1 发布说明</a>
</p>

<p align="center">
  <a href="./docs/site-assets/workspace.png"><img src="./docs/site-assets/workspace.png" width="100%" alt="SubX 工作区，包括视频预览、样式管理和多轨字幕时间轴"></a>
</p>

## 功能

- **多轨时间轴**：拖拽、裁剪、分割、框选、吸附、批量编辑，同一条轨道内的重叠字幕也能清楚区分。
- **SRT / ASS / WebVTT**：导入、编辑、导出；SSA v4 样式兼容；ASS 样式与内联标签尽量保持原样。
- **实时预览**：基于 libass 的字幕渲染，编辑样式时即时查看效果。
- **文稿打轴与双语交付**：从「文件」导入普通或双语交替 TXT，在「待打轴」按住 J 逐行打轴。双语字幕自动分到两轨并链接，支持合并双行、批量导出可见轨道和编码预设。
- **时间码**：毫秒/非丢帧/丢帧显示；帧率转换功能已移除。
- **样式与字体**：项目内样式名称唯一，缺失字体在对应样式的字体选择框中标记。
- **视频合成**：把字幕烧录进视频，默认沿用源容器，可自定义码率、重编码或复制音频；HDR 可保留或转 SDR。
- **桌面体验**：macOS / Windows，深色界面，项目保存为 `.subx` 文件；自动保存与崩溃恢复。

## 安装开发预览版

在搭载 Apple 芯片的 Mac 上打开 DMG，将 SubX 拖入「应用程序」。这是临时签名的开发预览版，尚未经过 Apple 公证。校验文件和首次启动说明见 [发布说明](https://github.com/AchiDilyar/SubX/releases/tag/v0.1.0-dev.1)。

公开 DMG 的字幕编辑和预览可直接使用。音频波形、帧索引与视频合成需另装 FFmpeg 和 FFprobe。使用 Homebrew 可运行 `brew install ffmpeg-full`，随后重新打开 SubX。

## 从源码运行

需要 Node.js 22.13 或更高版本。

```bash
git clone https://github.com/AchiDilyar/SubX.git
cd SubX
npm install
npm start
```

首次合成视频前，下载内置的 FFmpeg / FFprobe：

```bash
npm run fetch:ffmpeg
```

打包应用：

```bash
npm run package   # 输出到 out/
SUBX_SKIP_BUNDLED_FFMPEG=1 npm run make -- --platform=darwin --arch=arm64   # 公开预览版 DMG
npm run make -- --platform=win32 --arch=x64   # Windows 安装程序
```

## 快捷键

- `Space`：播放 / 暂停
- `⌘N` / `⌘O` / `⌘S`：新建 / 打开 / 保存
- `⌘I` / `⌘E`：导入 / 导出字幕
- `⌘Z` / `⇧⌘Z`：撤销 / 重做
- `⌘A` / `⌘C` / `⌘V` / `Delete`：全选当前轨道 / 复制 / 粘贴 / 删除
- `←` / `→`，`Shift + ←` / `→`：移动 / 快速移动播放头
- `+` / `−`：缩放时间轴

完整列表见应用内「关于 → 快捷键一览」；Windows 上把 `⌘` 换成 `Ctrl`。

## 系统要求

- 当前下载：macOS Apple Silicon，已在 macOS 15.8.3 验证
- Windows：x64 源码构建，暂无公开安装包
- 源码开发：Node.js 22.13 或更高

## 反馈

遇到导入/导出错误、字幕错位或合成失败，请在 [GitHub Issues](https://github.com/AchiDilyar/SubX/issues) 附上项目文件、原始字幕和错误日志；Windows 实机问题请注明系统版本。

## 开发

```bash
npm test              # 单元测试
npm run test:desktop  # Electron 桌面回归
SUBX_SKIP_BUNDLED_FFMPEG=1 npm run release:check  # 检查公开 macOS 预览包
npm run release:manifest # 生成发布文件 SHA-256 清单
```

## 说明

- 项目仍在快速迭代，接口和项目格式可能变化。
- 预览优先使用本机字体；缺少字体时回退到内置的 Noto Sans SC。
- 字幕渲染基于 [@jellyfin/libass-wasm](https://github.com/jellyfin/libass-wasm)。

## 致谢

Electron · libass · FFmpeg
