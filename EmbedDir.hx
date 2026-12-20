import haxe.macro.Context;
import sys.FileSystem;
import sys.io.File;

class EmbedDir {
  public static macro function bundle(paths:Array<String>):haxe.macro.Expr {
    for (p in paths) addPath(p);
    return macro null;
  }

  #if macro
  static function addPath(path:String):Void {
    if (!FileSystem.exists(path)) return;
    if (FileSystem.isDirectory(path)) {
      for (entry in FileSystem.readDirectory(path)) {
        addPath(path + "/" + entry);
      }
    } else {
      var resName = "/" + StringTools.replace(path, "\\", "/");
      Context.addResource(resName, File.getBytes(path));
    }
  }
  #end
}