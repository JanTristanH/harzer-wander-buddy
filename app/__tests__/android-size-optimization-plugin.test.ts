import { applySizeOptimizationProperties } from '../plugins/with-android-size-optimization';

describe('with-android-size-optimization plugin', () => {
  it('sets size-focused Gradle properties and merges packaging excludes idempotently', () => {
    const props = [
      { type: 'property', key: 'android.enablePngCrunchInReleaseBuilds', value: 'true' },
      { type: 'property', key: 'expo.gif.enabled', value: 'true' },
      { type: 'property', key: 'android.packagingOptions.excludes', value: 'META-INF/LICENSE' },
    ];

    applySizeOptimizationProperties(props);
    applySizeOptimizationProperties(props);

    expect(props).toEqual([
      { type: 'property', key: 'android.enablePngCrunchInReleaseBuilds', value: 'false' },
      { type: 'property', key: 'expo.gif.enabled', value: 'false' },
      {
        type: 'property',
        key: 'android.packagingOptions.excludes',
        value: 'META-INF/LICENSE,org/bouncycastle/pqc/**',
      },
    ]);
  });

  it('adds missing properties when gradle.properties starts empty', () => {
    const props: { type: string; key: string; value: string }[] = [];
    applySizeOptimizationProperties(props);

    expect(props).toEqual([
      { type: 'property', key: 'android.enablePngCrunchInReleaseBuilds', value: 'false' },
      { type: 'property', key: 'expo.gif.enabled', value: 'false' },
      { type: 'property', key: 'android.packagingOptions.excludes', value: 'org/bouncycastle/pqc/**' },
    ]);
  });
});
