import haxe.Resource;
import haxe.io.Bytes;
import sys.FileSystem;
import sys.net.Host;
import sys.net.Socket;
import sys.thread.Thread;
import sys.io.Process;

class Main {
  static inline var PORT = 47891;
  static inline var APP_URL = "http://127.0.0.1:47891/";

  static function getMime(path:String):String {
    if (StringTools.endsWith(path, ".html")) return "text/html; charset=utf-8";
    if (StringTools.endsWith(path, ".css")) return "text/css; charset=utf-8";
    if (StringTools.endsWith(path, ".js") || StringTools.endsWith(path, ".mjs")) return "application/javascript; charset=utf-8";
    if (StringTools.endsWith(path, ".webmanifest")) return "application/manifest+json; charset=utf-8";
    if (StringTools.endsWith(path, ".svg")) return "image/svg+xml";
    if (StringTools.endsWith(path, ".json")) return "application/json; charset=utf-8";
    return "application/octet-stream";
  }

  static function isRunning():Bool {
    var s = new Socket();
    try {
      s.setTimeout(0.2);
      s.connect(new Host("127.0.0.1"), PORT);
      s.close();
      return true;
    } catch (_:Dynamic) {
      try { s.close(); } catch (_:Dynamic) {}
      return false;
    }
  }

  static function launchPWA():Void {
    var os = Sys.systemName();
    var candidates:Array<String> = switch (os) {
      case "Windows": [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
      ];
      case "Mac": [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
      ];
      default: [
        "/usr/bin/google-chrome",
        "/usr/bin/microsoft-edge",
        "/usr/bin/chromium"
      ];
    };

    for (bin in candidates) {
      if (FileSystem.exists(bin)) {
        new Process(bin, ["--app=" + APP_URL]);
        return;
      }
    }

    if (os == "Windows") Sys.command("cmd", ["/c", "start", "", APP_URL]);
    else if (os == "Mac") new Process("open", [APP_URL]);
    else new Process("xdg-open", [APP_URL]);
  }

  static function handleClient(c:Socket):Void {
    try {
      var line = c.input.readLine();
      while (c.input.readLine() != "") {} // drain headers

      var parts = line.split(" ");
      var path = parts.length >= 2 ? parts[1].split("?")[0] : "/";
      if (path == "/") path = "/index.html";

      var data:Bytes = Resource.getBytes(path);
      if (data != null) {
        var extra = (path == "/sw.js") ? "Cache-Control: no-cache\r\n" : "";
        var hdr = 'HTTP/1.1 200 OK\r\nContent-Type: ${getMime(path)}\r\nContent-Length: ${data.length}\r\n${extra}Connection: close\r\n\r\n';
        c.output.writeString(hdr);
        c.output.writeBytes(data, 0, data.length);
      } else {
        c.output.writeString("HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found");
      }
      c.output.flush();
    } catch (_:Dynamic) {}
    try { c.close(); } catch (_:Dynamic) {}
  }

  static function main():Void {
    EmbedDir.bundle(["index.html", "styles.css", "sw.js", "manifest.webmanifest", "icons", "src"]);

    if (isRunning()) {
      launchPWA();
      return;
    }

    var srv = new Socket();
    srv.bind(new Host("127.0.0.1"), PORT);
    srv.listen(64);
    Sys.println('RefInk running at $APP_URL');
    launchPWA();

    while (true) {
      var client = srv.accept();
      Thread.create(() -> handleClient(client));
    }
  }
}