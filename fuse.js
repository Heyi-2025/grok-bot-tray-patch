// 读写 Electron fuses（仅处理 EnableEmbeddedAsarIntegrityValidation）
// fuse wire 结构: 32 字节哨兵 + 1 字节版本 + 1 字节数量 + N 字节开关('0'=off,'1'=on)
// FuseV1Options 枚举顺序固定，索引 4 即 asar 完整性校验
const fs = require("fs");

const SENTINEL = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX", "latin1");
const INDEX_INTEGRITY = 4;

function locate(buf) {
  const at = buf.indexOf(SENTINEL);
  if (at < 0) throw new Error("未找到 fuse 哨兵，exe 可能不是 Electron 打包产物");
  const version = buf[at + SENTINEL.length];
  const count = buf[at + SENTINEL.length + 1];
  const base = at + SENTINEL.length + 2;
  if (count < INDEX_INTEGRITY + 1) throw new Error("fuse 数量异常: " + count);
  return { at, version, count, base };
}

function readIntegrity(exePath) {
  const buf = fs.readFileSync(exePath);
  const { base } = locate(buf);
  const c = String.fromCharCode(buf[base + INDEX_INTEGRITY]);
  return c === "1" ? "enabled" : c === "0" ? "disabled" : "removed";
}

function disableIntegrity(exePath) {
  const buf = fs.readFileSync(exePath);
  const { base } = locate(buf);
  const pos = base + INDEX_INTEGRITY;
  const cur = String.fromCharCode(buf[pos]);
  if (cur === "0") return { changed: false, before: "disabled" };
  if (cur !== "1") throw new Error("fuse 当前状态为 removed，无法修改");
  buf[pos] = 0x30; // '0'
  fs.writeFileSync(exePath, buf);
  return { changed: true, before: "enabled" };
}

module.exports = { readIntegrity, disableIntegrity };
