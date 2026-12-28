const { withMainActivity } = require('@expo/config-plugins');

// React Native picks the light or dark navigation bar once, when the activity is created.
// A later change of the design (chosen in the app or by the device) reaches the activity as
// a configuration change, so the bar has to be updated there.
const MARKER = '// HWB navigation bar theme';
const METHOD = `
  ${MARKER}
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    // Not newConfig: it may still hold the design of the device while the app overrides it.
    val night = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
    val light = night != android.content.res.Configuration.UI_MODE_NIGHT_YES &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      // Without the system scrim of Android 10 the color comes from the app, as in React Native's WindowUtil.kt.
      @Suppress("DEPRECATION")
      window.navigationBarColor = if (light) 0xe6ffffff.toInt() else 0x801b1b1b.toInt()
    }
    androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
      .isAppearanceLightNavigationBars = light
    // An open <Modal> has a window of its own, which keeps the bar it was created with.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val mask = android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      android.view.inspector.WindowInspector.getGlobalWindowViews().forEach {
        it.windowInsetsController?.setSystemBarsAppearance(if (light) mask else 0, mask)
      }
    }
  }
`;

function addNavigationBarTheme(contents) {
  if (contents.includes(MARKER)) return contents;
  const anchor = /super\.onCreate\((?:null|savedInstanceState)\)\n {2}\}\n/;
  if (!anchor.test(contents) || contents.includes('fun onConfigurationChanged')) {
    throw new Error('Expo MainActivity changed; review the navigation bar plugin.');
  }
  return contents.replace(anchor, (match) => `${match}${METHOD}`);
}

module.exports = function withAndroidNavigationBarTheme(config) {
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== 'kt') {
      throw new Error('The navigation bar plugin requires a Kotlin MainActivity.');
    }
    config.modResults.contents = addNavigationBarTheme(config.modResults.contents);
    return config;
  });
};

module.exports.addNavigationBarTheme = addNavigationBarTheme;
