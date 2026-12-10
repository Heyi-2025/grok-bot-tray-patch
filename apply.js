#!/usr/bin/env node
// Grok Bot 托盘补丁 · Grok Bot tray patch
// 关闭窗口 -> 隐藏到系统托盘 / Close window -> hide to system tray
//
// 用法 / Usage:
//   node apply.js                      自动探测安装目录 / auto-detect install dir
//   node apply.js --app-dir "D:/Apps/Grok Bot"
//   node apply.js --dry-run            只看会改什么，不写盘 / preview only
//   node apply.js --force              已打过也重建 / rebuild even if patched
//
// 幂等 / idempotent：重复执行会跳过已完成的部分。
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { repack, parse, listFiles } = require("./asar.js");
const fuse = require("./fuse.js");
const { resolveAppDir, layout } = require("./paths.js");

const MARK = "__GB_TRAY_PATCH_V1__";

// 关窗处理的结构锚点 / structural anchor for the close handler.
// 上游代码形如 / upstream shape:
//   e.on("close",t=>{<guard>()&&(t.preventDefault(),<hide>(e,"mount"))})
// 压缩后的变量名每次构建都会变（1.3.0 是 pYn/pg，1.9.0 变成 zxr/My），
// 所以按结构匹配而不是死字符串，避免每次升级都要改代码。
// Minified identifiers change on every build (1.3.0: pYn/pg, 1.9.0: zxr/My),
// so match by shape instead of by literal string.
const CLOSE_RE = /\.on\("close",(\w+)=>\{(\w+)\(\)&&\(\1\.preventDefault\(\),([\w$.]+)\((\w+),"mount"\)\)\}\)/g;

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

function entryOf(buf, target) {
  const { header, base } = parse(buf);
  const f = listFiles(header).find((x) => x.path === target);
  if (!f) throw new Error("asar 内找不到 / not found in asar: " + target);
  const o = Number(f.entry.offset);
  return buf.slice(base + o, base + o + Number(f.entry.size));
}

function isPatched(asarPath) {
  if (!fs.existsSync(asarPath)) return false;
  try {
    return entryOf(fs.readFileSync(asarPath), "dist/electron-main/main.cjs")
      .toString("utf8")
      .includes(MARK);
  } catch (e) {
    return false;
  }
}

function appIsRunning() {
  if (process.platform !== "win32") return false;
  try {
    const out = require("child_process").execSync('tasklist /fi "imagename eq Grok Bot.exe"', {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.toLowerCase().includes("grok bot.exe");
  } catch (e) {
    return false;
  }
}

function appVersion(buf) {
  try {
    return JSON.parse(entryOf(buf, "package.json").toString("utf8")).version || "?";
  } catch (e) {
    return "?";
  }
}

function patchClose(appText) {
  const hits = (appText.match(CLOSE_RE) || []).length;
  if (hits !== 1) {
    throw new Error(
      `关窗处理代码匹配到 ${hits} 处（期望 1 处），该版本可能改过这段逻辑，补丁需要重新适配。\n` +
        `close-handler pattern matched ${hits} time(s), expected 1. This build probably changed that logic; the patch needs updating.`
    );
  }
  return appText.replace(
    CLOSE_RE,
    (full, ev, guard, hide, win) =>
      `.on("close",${ev}=>{(${guard}()||globalThis.__GB_TRAY===!0)&&(${ev}.preventDefault(),${hide}(${win},"mount"))})`
  );
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const di = args.indexOf("--app-dir");
  const explicit = di >= 0 ? args[di + 1] : null;

  const L = layout(resolveAppDir(explicit));
  const tag = dryRun ? "[dry-run] " : "";

  console.log("安装目录 / app dir: " + L.appDir);
  if (!dryRun && appIsRunning()) {
    console.log("");
    console.log("!! Grok Bot 正在运行。请先从托盘右键退出，再重跑本脚本。");
    console.log("!! Grok Bot is running. Quit it from the tray menu first, then re-run.");
    process.exit(2);
  }
  if (dryRun) console.log("（预览模式，不写盘 / preview only, nothing is written）\n");

  // 1) fuse：关闭 asar 完整性校验，否则改过的包会被拒绝加载
  //    Disable the asar integrity fuse, otherwise a modified asar is refused at load.
  const fuseState = fuse.readIntegrity(L.exe);
  if (fuseState === "enabled") {
    if (dryRun) {
      console.log(tag + "[1/4] asar 完整性校验: 需要关闭 / would disable");
    } else {
      if (!fs.existsSync(L.exeBak)) {
        fs.copyFileSync(L.exe, L.exeBak);
        console.log(tag + "[1/4] 已备份 exe -> " + path.basename(L.exeBak));
      }
      const r = fuse.disableIntegrity(L.exe);
      console.log(tag + "[1/4] asar 完整性校验: " + (r.changed ? "已关闭" : "本来就关着"));
    }
  } else if (fuseState === "removed") {
    console.log("[1/4] asar 完整性校验: 该 fuse 已被剥离，无需处理 / already stripped");
  } else {
    console.log("[1/4] asar 完整性校验: 已关闭，跳过 / already disabled");
  }

  // 2) 托盘图标
  const iconSrc = path.join(__dirname, "tray-icon.ico");
  if (!fs.existsSync(L.iconDst)) {
    if (!dryRun) fs.copyFileSync(iconSrc, L.iconDst);
    console.log(tag + "[2/4] 托盘图标 -> resources/tray-icon.ico");
  } else {
    console.log("[2/4] 托盘图标已存在 / icon already in place");
  }

  // 3) asar 补丁
  const patched = isPatched(L.asar);
  if (patched && !force) {
    console.log("[3/4] app.asar 已打过补丁，跳过 / already patched, skipping");
  } else {
    // 备份策略 / backup policy:
    //  - 没有备份 -> 备份当前包（全新安装）      no backup yet -> back up current asar
    //  - 有备份、当前包未打补丁且与备份不同 -> 应用升级过，刷新备份
    //    differs from backup and not patched -> app was updated, refresh backup
    //  - 有备份、当前包已打补丁（--force）-> 保留原备份作为还原源
    //    already patched + --force -> keep the existing backup as restore source
    if (!fs.existsSync(L.asarBak)) {
      if (!dryRun) fs.copyFileSync(L.asar, L.asarBak);
      console.log(tag + "[3/4] 已备份原始 app.asar");
    } else if (!patched) {
      const cur = sha(fs.readFileSync(L.asar));
      const bak = sha(fs.readFileSync(L.asarBak));
      if (cur !== bak) {
        if (!dryRun) fs.copyFileSync(L.asar, L.asarBak);
        console.log(tag + "[3/4] 检测到版本变化，已用新版原始包刷新备份");
      }
    }

    // dry-run 且还没有备份时，直接读当前包作为来源（预览不写盘）
    // In dry-run without a backup yet, read the current asar as the source.
    const srcPath = fs.existsSync(L.asarBak) ? L.asarBak : L.asar;
    const orig = fs.readFileSync(srcPath);
    const appText = entryOf(orig, "dist/electron-main/main-app.cjs").toString("utf8");
    const entryText = entryOf(orig, "dist/electron-main/main.cjs").toString("utf8");
    console.log("     Grok Bot 版本 / version: " + appVersion(orig));

    const patchedApp = patchClose(appText);
    const patchedEntry =
      entryText + "\n" + fs.readFileSync(path.join(__dirname, "tray-snippet.js"), "utf8") + "\n";

    if (dryRun) {
      console.log(tag + "[3/4] 将替换关窗逻辑并追加托盘初始化 / would patch close handler + append tray init");
    } else {
      const out = repack(
        orig,
        new Map([
          ["dist/electron-main/main-app.cjs", Buffer.from(patchedApp, "utf8")],
          ["dist/electron-main/main.cjs", Buffer.from(patchedEntry, "utf8")],
        ])
      );
      const tmp = L.asar + ".new";
      fs.writeFileSync(tmp, out);
      if (!isPatched(tmp)) throw new Error("回读校验失败，未写入 / read-back check failed");
      fs.renameSync(tmp, L.asar);
      console.log("[3/4] app.asar 补丁已写入 / patched");
    }
  }

  // 4) 校验
  if (dryRun) {
    console.log("[4/4] 预览结束 / dry-run finished");
    return;
  }
  const okFuse = fuse.readIntegrity(L.exe) !== "enabled";
  const okAsar = isPatched(L.asar);
  console.log("[4/4] 校验 / verify: fuse=" + (okFuse ? "ok" : "FAIL") + " asar=" + (okAsar ? "ok" : "FAIL"));
  if (!okFuse || !okAsar) process.exit(1);
  console.log("\n完成。启动 Grok Bot 后点关闭按钮会隐藏到托盘。");
  console.log("Done. After launch, the close button hides the app to the tray.");
}

main();
