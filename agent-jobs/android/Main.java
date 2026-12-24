package test.webview;
import android.app.Activity; import android.os.Bundle; import android.util.Log; import android.view.KeyEvent; import android.webkit.*;
public class Main extends Activity {
  WebView v;
  public void onCreate(Bundle b) { super.onCreate(b); WebView.setWebContentsDebuggingEnabled(true); v = new WebView(this); v.getSettings().setJavaScriptEnabled(true); v.setWebViewClient(new WebViewClient());
    v.setFindListener((at, count, done) -> Log.i("FINDTEST", "at=" + at + " count=" + count + " done=" + done)); setContentView(v); v.loadUrl(getIntent().getStringExtra("url")); Log.i("FINDTEST", "webview " + WebView.getCurrentWebViewPackage().versionName); }
  public boolean dispatchKeyEvent(KeyEvent e) { if (e.getAction() == 0) { if (e.getKeyCode() == KeyEvent.KEYCODE_F1) { v.findAllAsync(getIntent().getStringExtra("q")); return true; } if (e.getKeyCode() == KeyEvent.KEYCODE_F2) { v.findNext(true); return true; } if (e.getKeyCode() == KeyEvent.KEYCODE_F3) { v.findNext(false); return true; } } return super.dispatchKeyEvent(e); }
}
