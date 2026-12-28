// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addNavigationBarTheme } = require('../plugins/with-android-navigation-bar-theme');

const mainActivity = `class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }
}
`;

describe('Android navigation bar plugin', () => {
  it('updates the navigation bar on configuration changes, only once', () => {
    const contents = addNavigationBarTheme(mainActivity);
    expect(contents.match(/override fun onConfigurationChanged/g)).toHaveLength(1);
    expect(contents).toContain('super.onConfigurationChanged(newConfig)');
    expect(contents.indexOf('super.onConfigurationChanged')).toBeLessThan(contents.indexOf('isAppearanceLightNavigationBars'));
    // newConfig may still hold the design of the device while the app overrides it.
    expect(contents).toContain('resources.configuration.uiMode');
    // Open modals have windows of their own.
    expect(contents).toContain('WindowInspector.getGlobalWindowViews()');
    expect(addNavigationBarTheme(contents)).toBe(contents);
  });

  it('fails the prebuild when the generated activity changes', () => {
    expect(() => addNavigationBarTheme('class MainActivity {}')).toThrow('MainActivity changed');
    expect(() => addNavigationBarTheme(mainActivity.replace(/\}\n$/, '  override fun onConfigurationChanged() {}\n}\n')))
      .toThrow('MainActivity changed');
  });
});
