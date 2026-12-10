# Grok Bot 托盘补丁 · Grok Bot Tray Patch

让 Windows 上的 Grok Bot 在点关闭按钮后**留在系统托盘继续运行**，而不是整个退出。
Make **Grok Bot** on Windows stay alive in the **system tray** after you hit the close button, instead of quitting entirely.

![托盘图标 / tray icon in Windows 11 taskbar](docs/tray-in-taskbar.png)

> 已在 Grok Bot for Windows **1.3.0** 和 **1.9.0** 上实测（Electron，`package.json` 内部名 `sand`）。补丁按代码结构匹配，不依赖压缩后的变量名，所以跨版本通常无需改代码；若上游改了这段逻辑，脚本会直接报「匹配到 0 处」而不是写出坏包。
> Tested on Grok Bot for Windows **1.3.0** and **1.9.0** (Electron, internal package name `sand`). The patch matches by code shape rather than by minified identifiers, so it usually survives version bumps; if upstream restructures that logic, the script aborts with "matched 0 time(s)" instead of writing a broken bundle.

---

## 目录 · Contents

- [问题 · The problem](#问题--the-problem)
- [根因 · Root cause](#根因--root-cause)
- [方案 · What this patch does](#方案--what-this-patch-does)
- [安装 · Install](#安装--install)
- [使用 · Usage](#使用--usage)
- [应用更新后 · After an app update](#应用更新后--after-an-app-update)
- [还原 · Restore](#还原--restore)
- [文件说明 · Files](#文件说明--files)
- [技术细节 · Technical notes](#技术细节--technical-notes)
- [免责声明 · Disclaimer](#免责声明--disclaimer)

---

## 问题 · The problem

**中文**　在 Windows 上点 Grok Bot 右上角的 `X`，整个程序直接退出，托盘里什么都不剩。它没有「关闭到托盘 / 最小化到托盘 / 后台运行」这类设置项 —— 因为这**不是配置问题，是功能缺失**。

**English**　On Windows, clicking the window's `X` button terminates the whole app; nothing is left in the tray. There is no "close to tray / minimize to tray / run in background" setting — because this is **not a configuration issue, it's a missing feature**.

---

## 根因 · Root cause

**中文**　拆开 `resources/app.asar` 后可以定位到三处代码：

**English**　Unpacking `resources/app.asar` reveals three things:

**1. 关窗即退出 / quit on last window closed**

```js
// dist/electron-main/main-core.cjs
app.on("window-all-closed", () => {
  process.platform !== "darwin" && TC.quitFor("last_window_closed");
});
```

**中文**　非 macOS 平台，最后一个窗口关闭就直接退出。

**English**　On anything that isn't macOS, losing the last window means quitting.

**2. 托盘归属随版本变过 / the tray story changed across versions**

**中文**　**1.3.x** 的托盘是 macOS 专用的，代码里直接按平台掐掉：

```js
// dist/electron-main/main-app.cjs (1.3.0)
function jkt(e) { return process.platform === "darwin" ? qvt(e) : void 0; }
```

**1.9.0 起官方把 Windows 也纳入了**，平台判断换成了「特性开关（`sand_menubar_tray`）+ 托盘宿主探测（`hasTrayHost`）」，所以在 Windows 上也能看到它自己的托盘图标——就是那枚**黑底、带未读红点角标**的图标。但**关窗逻辑没有跟着改**：它只在「有活动的 mount 会话」时才拦截关闭，正常使用时点 `X` 依然会走 `window-all-closed` 直接退出。

**English**　In **1.3.x** the tray was macOS-only, gated by a platform check:

```js
// dist/electron-main/main-app.cjs (1.3.0)
function jkt(e) { return process.platform === "darwin" ? qvt(e) : void 0; }
```

**Since 1.9.0 the app ships its own Windows tray** — the platform check was replaced by a feature gate (`sand_menubar_tray`) plus a tray-host probe (`hasTrayHost`). That is the **dark icon with a red unread badge** you see in the tray. But **the close handler was not updated**: it only intercepts closing while an active "mount" session exists, so clicking `X` during normal use still hits `window-all-closed` and quits.

**3. 所以补丁现在的职责 / what the patch is for now**

**中文**　1.3.x 时代它既要补托盘图标、又要改关窗；1.9.0 之后托盘由官方提供，补丁只负责**把关窗改成隐藏**，并且**不再添加自己的图标**（避免出现两个）。判断按版本自动做，`GROK_TRAY_ICON=always` 可强制用自带图标（比如官方托盘哪天又关掉了）。

**English**　On 1.3.x the patch had to supply both the icon and the close handler. From 1.9.0 the official tray does the icon part, so the patch only **turns close into hide** and **stops adding its own icon** (no duplicates). The decision is made by version; set `GROK_TRAY_ICON=always` to force our own icon back (e.g. if the official tray is ever gated off again).

---

## 方案 · What this patch does

**中文**　`apply.js` 做四件事：

**English**　`apply.js` does four things:

| # | 中文 | English |
|---|---|---|
| 1 | 关闭 exe 里的 `EnableEmbeddedAsarIntegrityValidation` fuse | Disables the `EnableEmbeddedAsarIntegrityValidation` fuse inside the exe |
| 2 | 改写关窗逻辑：托盘模式下拦截关闭并隐藏窗口 | Rewrites the close handler: in tray mode, intercept the close and hide the window |
| 3 | 在入口文件末尾追加托盘初始化代码（1.9.0+ 只挂钩、不加图标） | Appends tray init to the entry file (1.9.0+ only hooks, adds no icon) |
| 4 | 把多尺寸 `tray-icon.ico` 放进 `resources/`，作为官方托盘缺席时的备用 | Drops a multi-size `tray-icon.ico` into `resources/` as a fallback for builds without an official tray |

**中文**　第 1 步是必须的：Electron 从 28 起默认校验 asar 的完整性，改了包不改 fuse 会被直接拒绝加载（表现是「点了没反应」，不会崩溃）。

**English**　Step 1 is required: since Electron 28 the asar integrity fuse is on by default, and a modified asar is simply refused at load time (it just doesn't start — it doesn't crash).

**中文**　补丁后的关窗逻辑：

**English**　The patched close handler:

```js
// before  (1.3.0 的变量名 / identifiers as of 1.3.0)
e.on("close", t => { pYn() && (t.preventDefault(), pg.hide(e, "mount")) });

// after
e.on("close", t => {
  (pYn() || globalThis.__GB_TRAY === true) && (t.preventDefault(), pg.hide(e, "mount"));
});
```

**中文**　压缩后的变量名每次构建都不同（1.3.0 是 `pYn` / `pg`，1.9.0 变成 `zxr` / `My`），所以脚本**按代码结构匹配**：

```
.on("close", <ev> => { <guard>() && (<ev>.preventDefault(), <hide>(<win>, "mount")) })
```

只把 `<guard>() &&` 替换成 `(<guard>() || globalThis.__GB_TRAY === true) &&`，其余原样保留。匹配数必须正好 1 处，否则报错退出、不写盘。

**English**　Minified identifiers differ between builds (1.3.0 used `pYn` / `pg`, 1.9.0 uses `zxr` / `My`), so the script matches **by code shape**:

```
.on("close", <ev> => { <guard>() && (<ev>.preventDefault(), <hide>(<win>, "mount")) })
```

It only rewrites `<guard>() &&` into `(<guard>() || globalThis.__GB_TRAY === true) &&`, leaving everything else untouched. Exactly one match is required; otherwise it aborts without writing anything.

**中文**　`__GB_TRAY` 由追加的托盘脚本置为 `true`；在 `before-quit`、`will-quit` 以及系统的 `shutdown` / `session-end` 事件里会被置回 `false`，所以**从托盘菜单退出、以及关机/注销都能正常走完**，不会被隐藏逻辑卡住。

**English**　`__GB_TRAY` is set to `true` by the appended tray script and reset to `false` on `before-quit`, `will-quit`, and the power monitor's `shutdown` / `session-end` events — so **quitting from the tray menu, plus system shutdown / logoff, all complete normally** and never get stuck on the hide logic.

---

## 安装 · Install

**前置条件 · Requirements**：Node.js 16+、Grok Bot for Windows。

**中文**

1. 先从托盘图标右键退出 Grok Bot（或任务管理器结束 `Grok Bot.exe`）。
2. 在本目录执行：

```bash
node apply.js
```

3. 搞定。启动 Grok Bot 后点 `X` 试试。

**English**

1. Quit Grok Bot first — right-click the tray icon → quit, or end `Grok Bot.exe` in Task Manager.
2. From this directory:

```bash
node apply.js
```

3. Done. Launch Grok Bot and hit `X`.

**安装目录自动探测 · install dir auto-detection**：脚本会依次尝试 `%LOCALAPPDATA%\Programs\Grok Bot`、`%LOCALAPPDATA%\Grok Bot`、`%PROGRAMFILES%\Grok Bot`、`%ProgramFiles(x86)%\Grok Bot`。装在别处就手动指定：

```bash
node apply.js --app-dir "D:/Apps/Grok Bot"
```

**其他参数 · other flags**：

```bash
node apply.js --dry-run    # 只看会改什么，不写盘 / preview, write nothing
node apply.js --force      # 已打过补丁也重建 / rebuild even if already patched
```

**托盘图标策略 · tray icon mode**（环境变量，可选 / optional env var）：

```bash
GROK_TRAY_ICON=auto     # 默认：1.9.0+ 用官方托盘，更早版本用自带的
GROK_TRAY_ICON=always   # 强制加自己的图标
GROK_TRAY_ICON=never    # 从不加图标，只做关窗隐藏
```

**中文**　Windows 用户也可以直接双击 `重新打补丁.bat`。

**English**　On Windows you can also just double-click `重新打补丁.bat`.

---

## 使用 · Usage

| 操作 · Action | 结果 · Result |
|---|---|
| 点右上角 `X` / click the `X` | 窗口隐藏，程序留在托盘 / window hides, app stays in tray |
| 左键或双击托盘图标 / left-click or double-click the tray icon | 唤回窗口 / window restored |
| 右键托盘图标 / right-click the tray icon | 打开 / 退出（官方菜单，1.9.0+ 还带快速对话、未读计数） |
| 关机 / 注销 · shutdown / logoff | 正常结束，不阻塞 / terminates normally |

**中文**　1.9.0+ 用的是**官方托盘**，所以图标外观、未读角标、右键菜单都跟着官方走；补丁只负责「关窗别退出」这一件事。1.3.x 上则是补丁自带的托盘（白底图标 + 两个菜单项）。

**English**　On 1.9.0+ the icon is the **official tray**, so its look, unread badge and context menu all come from the app; the patch only makes closing hide instead of quit. On 1.3.x you get the patch's own tray instead (white icon, two menu items).

**Windows 11 提示 · Windows 11 tip**：新出现的托盘图标默认被折叠进 `^` 溢出区。想让它常驻，把图标从溢出区拖到任务栏上，或设置 → 个性化 → 任务栏 → 其他系统托盘图标 → 打开 Grok Bot。

**English**　New tray icons are collapsed into the `^` overflow by default on Windows 11. To pin it, drag the icon out of the overflow onto the taskbar, or go to Settings → Personalization → Taskbar → Other system tray icons → turn on Grok Bot.

---

## 应用更新后 · After an app update

**中文**　Grok Bot 自动更新会**覆盖掉补丁**（新的 `app.asar` 和 exe 会替换掉改过的文件）。表现就是点 `X` 又开始整个退出。

**处理：退出程序，再跑一次 `重新打补丁.bat`（或 `node apply.js`）就行。**

脚本会自动识别版本变化：把新版原始包重新备份成 `app.asar.bak-traypatch`，然后重新打补丁。不需要手动删备份，也不需要重装。

**English**　An automatic update **overwrites the patch** (both `app.asar` and the exe get replaced). The symptom is that `X` quits the app again.

**Fix: quit the app and run `重新打补丁.bat` (or `node apply.js`) once more.**

The script detects the version change, re-backs-up the new pristine asar as `app.asar.bak-traypatch`, and re-applies the patch. No manual cleanup, no reinstall.

**中文**　如果更新后出现**两枚托盘图标**，说明官方新版也带托盘了。本补丁按版本自动判断（1.9.0+ 默认不再添加自己的图标），跑一次 `重新打补丁.bat` 就会回到一枚。

**English**　If you ever end up with **two tray icons**, the new build ships its own tray. The patch decides by version (1.9.0+ adds no icon of its own); re-running `重新打补丁.bat` brings it back to one.

**中文**　如果哪天脚本报错说「关窗处理代码匹配到 0 处」，说明官方改动了这段逻辑，需要重新适配匹配字符串 —— 提个 issue 就行。

**English**　If the script ever fails with "close-handler pattern matched 0 time(s)", the vendor changed that code path and the match string needs updating — just open an issue.

---

## 还原 · Restore

**中文**　退出程序后执行：

```bash
node restore.js
```

或双击 `还原原版.bat`。它会从 `*.bak-traypatch` 备份恢复 `app.asar` 和 exe，并删掉加进去的 `tray-icon.ico`。

**English**　Quit the app, then:

```bash
node restore.js
```

Or double-click `还原原版.bat`. It restores `app.asar` and the exe from the `*.bak-traypatch` backups and removes the added `tray-icon.ico`.

**中文**　实在不行，重装 Grok Bot 也能回到原版。

**English**　As a last resort, reinstalling Grok Bot also gets you back to stock.

---

## 文件说明 · Files

| 文件 · File | 作用 · Purpose |
|---|---|
| `apply.js` | 主程序，打补丁 / main patcher |
| `restore.js` | 还原原版 / restore originals |
| `asar.js` | asar 读写与重打包（字节级 roundtrip 校验通过）/ asar read & repack (byte-identical roundtrip verified) |
| `fuse.js` | 直接读写 Electron fuse 开关，不依赖 `@electron/fuses` / patch the Electron fuse flag without extra deps |
| `paths.js` | 安装目录探测 / install dir resolution |
| `tray-snippet.js` | 追加进主进程的托盘逻辑；1.9.0+ 只做关窗隐藏，不再加图标 / injected tray logic; on 1.9.0+ it only hides, no icon |
| `tray-icon.ico` | 16–64px 多尺寸托盘图标 / multi-size tray icon |
| `重新打补丁.bat` | Windows 一键打补丁 / one-click patch |
| `还原原版.bat` | Windows 一键还原 / one-click restore |

---

## 技术细节 · Technical notes

**中文**

- **asar 重打包**：`asar.js` 按原包的文件顺序重写数据区并重算每个文件的 SHA256 完整性字段。原始包「原样重打包」后 SHA256 与原文件**逐字节一致**，所以除了被替换的两个文件，其余内容没有任何偏移错乱。
- **一个坑**：asar 头里 `offset` 和 `size` 是**字符串**，`buf.slice(base + e.offset, ...)` 会静默算出 0 长度而不报错。必须 `Number()` 转换。
- **fuse 结构**：32 字节哨兵 `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX` + 1 字节版本 + 1 字节数量 + N 字节开关（`'0'` 关 / `'1'` 开）。`FuseV1Options` 枚举顺序固定，索引 4 就是 asar 完整性校验。`fuse.js` 直接定位哨兵改这一个字节。
- **不走 `NODE_OPTIONS`**：这条路被 `EnableNodeCliInspectArguments` 类 fuse 封了，注入不进去。所以选择「改 fuse + 改 asar」这条更直接的路。
- **官方托盘探测不到，只能按版本判断**：1.9.0 的托盘不是主进程直接 `new Tray()` 建的（主进程里 `new Tray(` 出现 0 次），在别的进程里创建 —— 所以在主进程 hook `electron.Tray` 看不到它。判定依据只能是版本号，而不是运行时探测。

**English**

- **Asar repacking**: `asar.js` rewrites the data region in the original file order and recomputes each file's SHA256 integrity entry. Repacking the pristine archive with zero replacements yields a file **byte-identical** to the original — so apart from the two replaced files, nothing shifts or corrupts.
- **Gotcha**: `offset` and `size` in the asar header are **strings**. `buf.slice(base + e.offset, ...)` silently produces a zero-length slice instead of throwing. Always `Number()` them.
- **Fuse layout**: a 32-byte sentinel `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX`, then 1 byte version, 1 byte count, then N bytes of `'0'`/`'1'` flags. `FuseV1Options` has a fixed order and index 4 is the asar integrity check. `fuse.js` locates the sentinel and flips that single byte.
- **No `NODE_OPTIONS` injection**: that route is closed off by the Node CLI inspect fuse, so patching the fuse + the asar is the more direct path.
- **The official tray is not detectable from the main process**: on 1.9.0 it isn't built by a main-process `new Tray()` (zero occurrences there) — it lives in another process, so hooking `electron.Tray` in the main process never sees it. The version number is the only reliable signal.

---

## 免责声明 · Disclaimer

**中文**　本项目修改的是**你自己电脑上已安装的** Grok Bot 副本，用于恢复它在你所在平台上缺失的托盘行为。它**不绕过任何授权、订阅或付费校验**，不包含任何官方代码或资源分发。

修改后程序的 asar 完整性校验处于关闭状态 —— 这意味着任何人改动该安装目录下的 `app.asar` 都不会再被拦截。如果你对这一点敏感，请勿使用本补丁，改用第三方最小化到托盘的窗口工具。

使用风险自负。请先使用正版软件。

**English**　This project modifies the copy of Grok Bot **already installed on your own machine**, to restore tray behaviour that is missing on your platform. It **does not bypass any licensing, subscription, or payment check**, and it redistributes no vendor code or assets.

After patching, the app's asar integrity verification is disabled — meaning any modification of `app.asar` in that install directory will no longer be rejected. If that trade-off bothers you, don't use this patch; use a third-party minimize-to-tray utility instead.

Use at your own risk. Buy the software.

---

## 搜索关键词 · Search terms

**中文**　Grok Bot 在 Windows 上没有「关闭到托盘」「最小化到托盘」「后台运行」这类选项，点右上角的 × 会直接整个退出，托盘里什么都不剩。本仓库是 Grok Bot 的托盘补丁：关窗后隐藏到系统托盘、托盘图标常驻任务栏、左键唤回窗口、右键菜单退出、关机注销正常放行，并且支持官方自动更新后一键重新打补丁。

如果你正在找 **Grok Bot 关窗不退出**、**Grok Bot 托盘图标**、**Grok Bot 后台常驻**、**Grok Bot 最小化到托盘** 这类方案，就是这里。

**English**　Grok Bot for Windows has no "close to tray", "minimize to tray", or "run in background" option — clicking the `×` button quits the whole app and leaves nothing in the tray. This repo patches Grok Bot so that closing the window hides it to the system tray: the tray icon stays pinned, left-click restores the window, the right-click menu quits, system shutdown and logoff are let through, and a one-shot script re-applies the patch after an official auto-update.

If you're looking for **Grok Bot keeps quitting when I close the window**, **Grok Bot tray icon on Windows**, **Grok Bot run in background**, or **Grok Bot minimize to tray**, this is it.

Other phrasings this covers: *Grok Bot close to tray*, *Grok Bot minimize to tray*, *Grok Bot hide to tray on Windows*, *Grok Bot run in the background*, *Grok Bot tray icon missing*, *Grok Bot quits on close*, *Grok Bot background app*, *Grok Bot 关闭窗口后程序退出*, *Grok Bot 点叉就退出*.

**技术标签 · Technical tags**

`grok` `grok-bot` `grok-app` `xai` `tray` `system-tray` `tray-icon` `tray-app` `windows-tray` `close-to-tray` `minimize-to-tray` `hide-to-tray` `background-running` `electron` `electron-fuses` `electron-patch` `asar` `app-asar` `windows` `windows-11` `patch` `patcher` `menubar-tray` `托盘` `关闭到托盘` `最小化到托盘` `后台运行` `关窗不退出` `悬浮窗`

<!-- topics: grok-bot, grok, grok-app, xai, tray, system-tray, tray-app, tray-icon, windows-tray, close-to-tray, minimize-to-tray, hide-to-tray, background-running, electron, electron-fuses, electron-patch, asar, windows, windows-11, patcher -->
