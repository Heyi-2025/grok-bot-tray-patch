/* __GB_TRAY_PATCH_V1__ : 关窗隐藏到系统托盘 */
;(function () {
  try {
    var el = require("electron");
    var path = require("path");
    var app = el.app;
    var Menu = el.Menu;
    var BrowserWindow = el.BrowserWindow;
    var nativeImage = el.nativeImage;

    var OrigTray = el.Tray;

    globalThis.__GB_TRAY = true;

    // 托盘图标策略 / tray icon policy
    //   auto   : 按版本自动判断（默认）/ decide by app version
    //   always : 总是用我们自己的图标 / always add our own icon
    //   never  : 从不加图标，只做关窗隐藏 / never add an icon, only handle close-to-hide
    //
    // 1.3.x 官方只有 macOS 托盘，Windows 上需要我们自己装一个；
    // 1.9.0 起官方在 Windows 上也会装托盘（带未读角标），我们就不再重复添加。
    // 1.3.x had a macOS-only tray, so Windows needs ours; from 1.9.0 the app
    // installs its own Windows tray (with unread badge), so ours would duplicate it.
    function resolveIconMode() {
      var env = process.env.GROK_TRAY_ICON;
      if (env === "always" || env === "never" || env === "auto") return env;
      var v = String(app.getVersion() || "0.0.0")
        .split(".")
        .map(function (n) {
          return parseInt(n, 10) || 0;
        });
      var hasOfficialTray = v[0] > 1 || (v[0] === 1 && v[1] >= 9);
      return hasOfficialTray ? "never" : "always";
    }

    var ICON_MODE = resolveIconMode();

    var ownTray = null;
    var officialSeen = false;

    function dropOwn(reason) {
      if (!ownTray) return;
      try {
        ownTray.destroy();
      } catch (e) {}
      ownTray = null;
      console.log("[tray-patch] 官方托盘已存在，移除自带图标 / official tray detected, own icon removed (" + reason + ")");
    }

    // 拦截 electron.Tray 的构造，判断官方有没有自己装托盘。
    // Hook the Tray constructor to notice the official tray being created.
    // Grok Bot 自身的托盘代码用的是同一个 electron 模块对象（`As.Tray`），
    // 所以在模块上替换即可被观察到。/ The app builds its tray via the same
    // electron module object, so patching the export is observable.
    if (typeof OrigTray === "function") {
      var ProxyTray = function () {
        officialSeen = true;
        dropOwn("late");
        var Ctor = Function.prototype.bind.apply(
          OrigTray,
          [null].concat(Array.prototype.slice.call(arguments))
        );
        return new Ctor();
      };
      ProxyTray.prototype = OrigTray.prototype;
      try {
        el.Tray = ProxyTray;
      } catch (e) {
        console.warn("[tray-patch] 无法挂钩 Tray 构造 / cannot hook Tray", e);
      }
    }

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

    function installOwnTray() {
      if (ownTray || officialSeen) return;
      var p = path.join(process.resourcesPath, "tray-icon.ico");
      var img = nativeImage.createFromPath(p);
      if (img.isEmpty()) img = nativeImage.createFromPath(process.execPath);
      try {
        ownTray = new OrigTray(img);
      } catch (err) {
        console.error("[tray-patch] create tray failed", err);
        return;
      }
      ownTray.setToolTip("Grok Bot");
      ownTray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "打开 Grok Bot", click: show },
          { type: "separator" },
          { label: "退出 Grok Bot", click: quit },
        ])
      );
      ownTray.on("click", show);
      ownTray.on("double-click", show);
    }

    function scheduleOwnTray() {
      if (ICON_MODE === "never") return;
      if (ICON_MODE === "always") {
        installOwnTray();
        return;
      }
      // 等官方托盘先出来。它的初始化是异步的（要等特性开关/账号态），
      // 所以给一个宽限期；期间若官方托盘创建，ProxyTray 会直接把我们的收掉。
      // Give the official tray a grace period; if it shows up later, ProxyTray
      // tears ours down immediately.
      setTimeout(installOwnTray, 8000);
    }

    if (app.isReady()) scheduleOwnTray();
    else app.once("ready", scheduleOwnTray);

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
        if (ownTray) ownTray.destroy();
      } catch (e) {}
      ownTray = null;
    });
  } catch (err) {
    console.error("[tray-patch] init failed", err);
  }
})();
