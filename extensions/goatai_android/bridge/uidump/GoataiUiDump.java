// Dump da árvore de acessibilidade como o "uiautomator dump", mas sem
// exigir que a tela fique ociosa (o original desiste em telas com animação
// contínua, ex.: contador de tempo em "Sobre o dispositivo").
//
// Roda via app_process com CLASSPATH=/system/framework/uiautomator.jar:<este jar>.
// Uso: GoataiUiDump <arquivo.xml> <rotação> <largura> <altura>
import android.app.UiAutomation;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.lang.reflect.Method;

public class GoataiUiDump {
  public static void main(String[] args) throws Exception {
    File out = new File(args.length > 0 ? args[0] : "/data/local/tmp/goatai_ui.xml");
    int rotation = args.length > 1 ? Integer.parseInt(args[1]) : 0;
    int width = args.length > 2 ? Integer.parseInt(args[2]) : 0;
    int height = args.length > 3 ? Integer.parseInt(args[3]) : 0;

    Class<?> wrapperClass = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object wrapper = wrapperClass.getConstructor().newInstance();
    wrapperClass.getMethod("connect").invoke(wrapper);
    try {
      UiAutomation automation =
          (UiAutomation) wrapperClass.getMethod("getUiAutomation").invoke(wrapper);
      try {
        automation.waitForIdle(300, 2000);
      } catch (Exception e) {
        // Tela animada: segue com o estado atual.
      }
      AccessibilityNodeInfo root = null;
      for (int i = 0; i < 10 && root == null; i++) {
        root = automation.getRootInActiveWindow();
        if (root == null) Thread.sleep(200);
      }
      if (root == null) {
        System.err.println("ERROR: null root node");
        System.exit(2);
      }
      Class<?> dumper = Class.forName("com.android.uiautomator.core.AccessibilityNodeInfoDumper");
      Method dump = dumper.getMethod("dumpWindowToFile", AccessibilityNodeInfo.class, File.class,
          int.class, int.class, int.class);
      dump.invoke(null, root, out, rotation, width, height);
      System.out.println("OK " + out);
    } finally {
      wrapperClass.getMethod("disconnect").invoke(wrapper);
    }
  }
}
