// The day of a record (components/DayField.tsx): a day at a time with 前一天 / 后一天, or typed in as 年 月 日 when the
// day is further back than a few taps — and a day that doesn't exist, or sits in the future, is refused out loud.
import { useState } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

import { DayField } from '@/components/DayField';
import type { ISODate } from '@/domain/dates';

jest.useFakeTimers({
  now: new Date(2026, 10, 8, 10), // 2026-11-08
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
});

function Harness({ start, max, onDate }: { start: ISODate; max?: ISODate | null; onDate: (d: ISODate) => void }) {
  const [date, setDate] = useState<ISODate>(start);
  return (
    <DayField
      date={date}
      max={max ?? null}
      onChange={(d) => {
        onDate(d);
        setDate(d);
      }}
    />
  );
}

const texts = (root: ReactTestInstance) =>
  root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');

const box = (root: ReactTestInstance, label: string) => root.findAll((n) => n.type === TextInput && n.props.accessibilityLabel === label)[0];

async function type(root: ReactTestInstance, label: string, value: string) {
  const b = box(root, label);
  await act(async () => b.props.onChangeText(value));
  await act(async () => box(root, label).props.onBlur());
}

it('takes a day typed in as 年 月 日, so a record from weeks back is one entry and not twenty taps', async () => {
  const dates: ISODate[] = [];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Harness start="2026-11-08" max="2026-11-08" onDate={(d) => dates.push(d)} />);
  });
  expect(box(r.root, '年').props.value).toBe('2026');
  expect(box(r.root, '月').props.value).toBe('11');
  expect(box(r.root, '日').props.value).toBe('08');

  await type(r.root, '月', '8');
  await type(r.root, '日', '8');
  expect(dates).toEqual(['2026-08-08']);
  // The heading reads the day it moved to, and the boxes show what was typed.
  expect(texts(r.root)).toContain('2026-08-08');
  // The boxes are tidied up to the day they moved to.
  expect(box(r.root, '月').props.value).toBe('08');

  // The arrows still work.
  const step = (label: string) => r.root.find((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
  await act(async () => step('前一天').props.onPress());
  expect(dates).toEqual(['2026-08-08', '2026-08-07']);
  await act(async () => r.unmount());
});

it('refuses a day that is not one — 31 November, 30 February — and says what to fill in', async () => {
  const dates: ISODate[] = [];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Harness start="2026-11-08" max="2026-11-08" onDate={(d) => dates.push(d)} />);
  });
  await type(r.root, '日', '31'); // 31 November
  expect(dates).toEqual([]);
  expect(texts(r.root)).toContain('年、月、日填全，像 2026 年 11 月 8 日这样');
  await type(r.root, '月', '02'); // 31 February: still no day
  expect(dates).toEqual([]);
  // 28 February exists, so the day goes through and the complaint is gone.
  await type(r.root, '日', '28');
  expect(dates).toEqual(['2026-02-28']);
  expect(texts(r.root)).not.toContain('年、月、日填全');
  await act(async () => r.unmount());
});

it('refuses a day after today, and takes one a month back', async () => {
  const dates: ISODate[] = [];
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Harness start="2026-11-08" max="2026-11-08" onDate={(d) => dates.push(d)} />);
  });
  // Tomorrow is not a day a measurement was taken on.
  await type(r.root, '日', '09');
  expect(dates).toEqual([]);
  expect(texts(r.root)).toContain('最早只能填到今天');
  // The 7th is behind today: taken, and the complaint goes away.
  await type(r.root, '日', '07');
  expect(dates).toEqual(['2026-11-07']);
  expect(texts(r.root)).not.toContain('最早只能填到今天');
  await act(async () => r.unmount());
});

