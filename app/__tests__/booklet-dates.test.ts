import { fieldDates, readTextLines, type TextLine } from '@/lib/booklet-dates';
import { defaultCorners } from '@/lib/booklet-scan';

const mockRecognize = jest.fn();
let mockModule: unknown;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockModule }));

const now = new Date(2027, 0, 2);
const line = (text: string, x: number, y: number, width = 0.2): TextLine => ({ text, x, y, width, height: 0.02 });
const read = (...lines: TextLine[]) => fieldDates(lines, defaultCorners(0, 1), now)
  .flatMap((date, i) => date ? [`${i}: ${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`] : []);

test('gives a date in the gap below a stamp to the field above it', () => {
  expect(read(line('13.6.21', 0.05, 0.22), line('9. 10.21', 0.4, 0.26), line('26.06.2021', 0.7, 0.98))).toEqual(['0: 13.6.2021', '1: 9.10.2021', '11: 26.6.2021']);
});

test('reads a date beside the printed number of its field', () => {
  expect(read(line('Stempel 168 20.9. 2020', 0.68, 0.81, 0.3))).toEqual(['11: 20.9.2020']);
});

test('splits dates of neighbouring fields read as one line', () => {
  expect(read(line('13.6.21        14.6.21', 0.05, 0.25, 0.55))).toEqual(['0: 13.6.2021', '1: 14.6.2021']);
});

test('leaves out incomplete, impossible and future dates and fields with two dates', () => {
  expect(read(line('13.6.', 0.05, 0.25), line('31.2.21', 0.4, 0.25), line('13.17.2020', 0.7, 0.25),
    line('3.1.27', 0.05, 0.5), line('1.5.05', 0.4, 0.5), line('1.5.21', 0.7, 0.45), line('2.5.21', 0.7, 0.5))).toEqual([]);
});

test('reads nothing without the native module or when it fails', async () => {
  mockModule = null;
  await expect(readTextLines('photo', 0)).resolves.toEqual([]);
  mockModule = { recognize: mockRecognize.mockRejectedValue(new Error()) };
  await expect(readTextLines('photo', 1)).resolves.toEqual([]);
  expect(mockRecognize).toHaveBeenCalledWith('photo', 1);
});
