import { disableDocumentScanner, removeScannerDownload } from '../plugins/with-android-camera-photos-only';

it('switches off the document scanner once', () => {
  const properties = [{ type: 'property', key: 'expo.camera.document-scanner-enabled', value: 'true' }];
  disableDocumentScanner(properties);
  expect(disableDocumentScanner(properties)).toEqual([{ type: 'property', key: 'expo.camera.document-scanner-enabled', value: 'false' }]);
});

it('removes the scanner download of expo-camera from the merged manifest', () => {
  const application = { $: { 'android:name': '.MainApplication' }, 'meta-data': [{ $: { 'android:name': 'other' } }] };
  const manifest = { manifest: { $: {}, application: [application] } };
  removeScannerDownload(manifest);
  removeScannerDownload(manifest);
  expect(application['meta-data']).toEqual([
    { $: { 'android:name': 'other' } },
    { $: { 'android:name': 'com.google.mlkit.vision.DEPENDENCIES', 'tools:node': 'remove' } },
  ]);
});

it('builds expo-camera from source, otherwise the prebuilt library brings the scanners back', () => {
  expect(require('../package.json').expo.autolinking.android.buildFromSource).toContain('expo-camera');
});
