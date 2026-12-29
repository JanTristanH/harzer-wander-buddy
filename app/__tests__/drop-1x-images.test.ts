import drop1xImages from '../scripts/drop-1x-images';

const asset = (scales: number[], fileSystemLocation = '/app/assets') => ({
  fileSystemLocation, scales, files: scales.map((scale) => `pin@${scale}x.png`),
});

it('removes @1x only where a sharper image of the app exists', () => {
  expect(drop1xImages(asset([1, 2, 3]))).toEqual(asset([2, 3]));
  expect(drop1xImages(asset([1]))).toEqual(asset([1]));
  const packaged = asset([1, 2], '/app/node_modules/expo-router/assets');
  expect(drop1xImages(packaged)).toEqual(packaged);
});
