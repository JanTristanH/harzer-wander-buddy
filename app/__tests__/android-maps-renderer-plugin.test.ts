// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addLegacyRenderer, addMapsDependency } = require('../plugins/with-android-maps-legacy-renderer');

const mainApplication = `class MainApplication : Application(), ReactApplication {
  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
`;
const buildGradle = `android {
}

dependencies {
    implementation("com.facebook.react:react-android")
}
`;

describe('Android maps renderer plugin', () => {
  it('requests the legacy renderer before React Native creates any map', () => {
    const contents = addLegacyRenderer(mainApplication);
    const renderer = contents.indexOf('MapsInitializer.Renderer.LEGACY');
    expect(renderer).toBeGreaterThan(contents.indexOf('super.onCreate()'));
    expect(renderer).toBeLessThan(contents.indexOf('loadReactNative(this)'));
    expect(addLegacyRenderer(contents)).toBe(contents);
  });

  it('gives the app module the maps SDK only once', () => {
    const contents = addMapsDependency(buildGradle);
    expect(contents.match(/play-services-maps/g)).toHaveLength(1);
    expect(addMapsDependency(contents)).toBe(contents);
  });

  it('fails the prebuild when the generated anchors change', () => {
    expect(() => addLegacyRenderer('class MainApplication {}')).toThrow('MainApplication.onCreate changed');
    expect(() => addMapsDependency('android {}')).toThrow('app/build.gradle changed');
  });
});
