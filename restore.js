#!/usr/bin/env node
// 还原为原版 / Restore original files
//
// 用法 / Usage:
//   node restore.js
//   node restore.js --app-dir "D:/Apps/Grok Bot"
//
// 从 *.bak-traypatch 备份还原 app.asar 与 exe，并删除补丁加入的托盘图标。
// Restores app.asar / exe from the *.bak-traypatch backups and removes the added tray icon.
const fs = require("fs");
const path = require("path");
const { resolveAppDir, layout } = require("./paths.js");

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

function main() {
  const args = process.argv.slice(2);
  const di = args.indexOf("--app-dir");
  const explicit = di >= 0 ? args[di + 1] : null;

  const L = layout(resolveAppDir(explicit));
  console.log("安装目录 / app dir: " + L.appDir);

  if (appIsRunning()) {
    console.log("");
    console.log("!! Grok Bot 正在运行。请先从托盘右键「退出 Grok Bot」，再重跑本脚本。");
    console.log("!! Grok Bot is running. Use the tray menu to quit it first, then re-run.");
    process.exit(2);
  }

  let restored = 0;

  if (fs.existsSync(L.asarBak)) {
    fs.copyFileSync(L.asarBak, L.asar);
    console.log("[1/3] 已还原 app.asar / restored");
    restored++;
  } else {
    console.log("[1/3] 没有 app.asar 备份，跳过 / no backup, skipped");
  }

  if (fs.existsSync(L.exeBak)) {
    fs.copyFileSync(L.exeBak, L.exe);
    console.log("[2/3] 已还原 exe / restored");
    restored++;
  } else {
    console.log("[2/3] 没有 exe 备份，跳过 / no backup, skipped");
  }

  if (fs.existsSync(L.iconDst)) {
    try {
      fs.unlinkSync(L.iconDst);
      console.log("[3/3] 已删除托盘图标 / tray icon removed");
    } catch (e) {
      console.log("[3/3] 删除托盘图标失败，可手动删 resources/tray-icon.ico");
    }
  } else {
    console.log("[3/3] 托盘图标不存在，跳过 / no icon, skipped");
  }

  if (!restored) {
    console.log("\n没有找到任何备份，无法还原。可考虑重新安装 Grok Bot。");
    console.log("No backups found. Reinstalling Grok Bot is the fallback.");
    process.exit(1);
  }
  console.log("\n还原完成，现在点关闭按钮会直接退出程序。");
  console.log("Restored. The close button now quits the app again.");
}

main();
