// 定位 Grok Bot 安装目录，供 apply.js / restore.js 共用
const fs = require("fs");
const path = require("path");

const APP_NAME = "Grok Bot";
const EXE_NAME = "Grok Bot.exe";
const BAK_SUFFIX = ".bak-traypatch";

function looksLikeAppDir(dir) {
  try {
    return (
      fs.statSync(path.join(dir, EXE_NAME)).isFile() &&
      fs.statSync(path.join(dir, "resources", "app.asar")).isFile()
    );
  } catch (e) {
    return false;
  }
}

// 常见安装位置：用户级安装优先，其次全局安装
function candidates() {
  const env = process.env;
  const out = [];
  const add = (p) => {
    if (p && !out.includes(p)) out.push(p);
  };
  if (env.LOCALAPPDATA) add(path.join(env.LOCALAPPDATA, "Programs", APP_NAME));
  if (env.LOCALAPPDATA) add(path.join(env.LOCALAPPDATA, APP_NAME));
  if (env.PROGRAMFILES) add(path.join(env.PROGRAMFILES, APP_NAME));
  if (env["ProgramFiles(x86)"]) add(path.join(env["ProgramFiles(x86)"], APP_NAME));
  return out;
}

function resolveAppDir(explicit) {
  if (explicit) {
    const abs = path.resolve(explicit);
    if (!looksLikeAppDir(abs)) {
      throw new Error(
        `指定的目录不像 Grok Bot 安装目录（需要同时存在 ${EXE_NAME} 和 resources/app.asar）：${abs}`
      );
    }
    return abs;
  }
  const hit = candidates().find(looksLikeAppDir);
  if (hit) return hit;
  throw new Error(
    "没能自动找到 Grok Bot 安装目录。请用 --app-dir 手动指定，例如：\n" +
      '  node apply.js --app-dir "D:/Apps/Grok Bot"\n' +
      "已尝试的位置：\n  " +
      candidates().join("\n  ")
  );
}

function layout(appDir) {
  const res = path.join(appDir, "resources");
  return {
    appDir,
    res,
    exe: path.join(appDir, EXE_NAME),
    exeBak: path.join(appDir, EXE_NAME + BAK_SUFFIX),
    asar: path.join(res, "app.asar"),
    asarBak: path.join(res, "app.asar" + BAK_SUFFIX),
    iconDst: path.join(res, "tray-icon.ico"),
  };
}

module.exports = { resolveAppDir, layout, looksLikeAppDir, candidates, APP_NAME, EXE_NAME, BAK_SUFFIX };
