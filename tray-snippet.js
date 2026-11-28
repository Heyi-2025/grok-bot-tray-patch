/* __GB_TRAY_PATCH_V1__ : 关窗隐藏到系统托盘 */
;(function () {
  try {
    var el = require("electron");
    var path = require("path");
    var app = el.app;
    var Tray = el.Tray;
    var Menu = el.Menu;
    var BrowserWindow = el.BrowserWindow;
    var nativeImage = el.nativeImage;

    globalThis.__GB_TRAY = true;
    var tray = null;

    function mainWindow() {
      var ws = BrowserWindow.getAllWindows().filter(function (w) {
        return w && !w.isDestroyed() && !w.getParentWindow();
      });
      if (!ws.length) return null;
      ws.sort(function (a, b) {
        var A = a.getSize();
        var B = b.getSize();
        return B[0] * B[1] - A[0] * A[1];
      });
      return ws[0];
    }

    function show() {
      var w = mainWindow();
      if (!w) return;
      try {
        if (w.isMinimized()) w.restore();
      } catch (e) {}
      w.show();
      w.focus();
    }

    function quit() {
      globalThis.__GB_TRAY = false;
      app.quit();
    }

    function install() {
      if (tray) return;
      var p = path.join(process.resourcesPath, "tray-icon.ico");
      var img = nativeImage.createFromPath(p);
      if (img.isEmpty()) img = nativeImage.createFromPath(process.execPath);
      try {
        tray = new Tray(img);
      } catch (err) {
        console.error("[tray-patch] create tray failed", err);
        return;
      }
      tray.setToolTip("Grok Bot");
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "打开 Grok Bot", click: show },
          { type: "separator" },
          { label: "退出 Grok Bot", click: quit },
        ])
      );
      tray.on("click", show);
      tray.on("double-click", show);
    }

    if (app.isReady()) install();
    else app.once("ready", install);

    app.on("before-quit", function () {
      globalThis.__GB_TRAY = false;
    });
    // 系统关机/注销时放行，避免挡住 Windows 关机流程
    try {
      el.powerMonitor.on("shutdown", function () {
        globalThis.__GB_TRAY = false;
      });
      el.powerMonitor.on("session-end", function () {
        globalThis.__GB_TRAY = false;
      });
    } catch (e) {}
    app.on("will-quit", function () {
      try {
        if (tray) tray.destroy();
      } catch (e) {}
      tray = null;
    });
  } catch (err) {
    console.error("[tray-patch] init failed", err);
  }
})();
