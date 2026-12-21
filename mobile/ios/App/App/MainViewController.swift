import Capacitor
import UIKit
import WebKit

/**
 * The app's own bridge view controller (Main.storyboard). Capacitor only loads the plugins
 * that come from npm packages by itself (packageClassList in capacitor.config.json); the ones that
 * live in the app are registered here, or the page finds none of them.
 *
 * The web view always starts on the bundled shell (capacitor://localhost, mobile/shell): the
 * server picker on the first start, afterwards a short hop to the saved server, or, when the phone
 * runs on its own, the bundled on-phone app (OnRouter). Everything the person sees on a server is
 * their own openNutrition server, with the native plugins reachable through window.Capacitor
 * (src/lib/client/native.ts on the server side), as in the Android app (MainActivity.java).
 */
class MainViewController: CAPBridgeViewController {
    override open func router() -> Router {
        return OnRouter()
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(OnServerPlugin())
        bridge?.registerPluginInstance(OnHealthPlugin())
        bridge?.registerPluginInstance(OnFilesPlugin())
        bridge?.registerPluginInstance(OnScanPlugin())
        stopFocusZoom()
        undoStuckZoom()
    }

    /**
     * If the page got zoomed in anyway (an app or server from before the cap, a field focused
     * before the cap landed), the cap then also stops the pinch that would undo it: the page stayed
     * about 15% too big, cut on the right, with the tab bar sliding sideways (TestFlight, Dec 8).
     * The page never wants to be bigger than 1, so whenever the keyboard goes away or the app comes
     * back to the front, a zoom above 1 goes back to 1.
     */
    private func undoStuckZoom() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(resetZoom), name: UIResponder.keyboardDidHideNotification, object: nil)
        center.addObserver(self, selector: #selector(resetZoom), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func resetZoom() {
        guard let scroll = webView?.scrollView, scroll.zoomScale > 1.01 else { return }
        scroll.setZoomScale(1, animated: true)
    }

    /**
     * iOS zooms in on a text field under 16px and stays zoomed (#65, TestFlight): the page slid
     * under the status bar and was cut on the right. The page caps the viewport itself
     * (stopIosFocusZoom in src/lib/client/display.ts), but a server on an older version does not,
     * and React may put its own viewport tag back after hydration. So the app adds
     * maximum-scale=1 to every viewport tag on every page, and keeps doing it when the tag changes.
     */
    private func stopFocusZoom() {
        let js = """
        (function () {
          function cap() {
            var tags = document.querySelectorAll('meta[name="viewport"]');
            if (!tags.length && document.head) {
              var m = document.createElement('meta');
              m.name = 'viewport';
              m.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
              document.head.appendChild(m);
              tags = [m];
            }
            for (var i = 0; i < tags.length; i++) {
              var c = tags[i].getAttribute('content') || '';
              if (!/maximum-scale/.test(c)) tags[i].setAttribute('content', c ? c + ', maximum-scale=1' : 'width=device-width, initial-scale=1, maximum-scale=1');
            }
          }
          cap();
          if (document.head) new MutationObserver(cap).observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
        })();
        """
        let script = WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        webView?.configuration.userContentController.addUserScript(script)
    }
}
