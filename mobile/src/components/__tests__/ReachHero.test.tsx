import { AccessibilityInfo, Animated, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { diagnose, type DunkInput } from '@/domain/dunk';

import { ReachHero } from '../ReachHero';

const mockOpen = jest.fn();
const mockEdit = jest.fn();
jest.mock('@/components/dunkTests', () => ({ openDunkTest: (k: string) => mockOpen(k) }));

const base: DunkInput = { bodyMassKg: 75, standingReachCm: 240, cmj: [], sj: [], approachTouch: [], squat1rm: [], dropJumps: [], fvPct: [] };

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

async function render(input: DunkInput, targetTouchCm: number | null = null): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(
      <ReachHero
        diagnosis={diagnose(input)}
        standingReach={input.standingReachCm}
        name="Minglu"
        targetTouchCm={targetTouchCm}
        onSwitchAthlete={() => {}}
        onEditLine={mockEdit}
      />,
    );
  });
  return r;
}

it('draws the reach tester around the latest touch and says how far the dunk line is', async () => {
  const r = await render({ ...base, approachTouch: [312, 318] });
  const t = texts(r.root);
  expect(t).toContain('离扣篮线还差');
  expect(t).toContain('2.0');
  expect(t).toContain('扣篮线 320');
  expect(t).toContain('篮筐 305');
  // The tester reads out what it shows for VoiceOver.
  expect(r.root.findByProps({ accessibilityRole: 'image' }).props.accessibilityLabel).toBe('摸高器：助跑摸高 318 cm，扣篮线 320 cm，还差 2.0 cm');
  // 318 cm on the way from the 240 cm standing reach to the 320 cm line.
  expect(r.root.findByProps({ accessibilityRole: 'progressbar' }).props.accessibilityValue).toEqual({ min: 0, max: 100, now: 98 });
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '测助跑摸高' && typeof n.props.onPress === 'function').props.onPress());
  expect(mockOpen).toHaveBeenCalledWith('approach');
  await act(async () => r.unmount());
});

it('says the reach is there once the touch clears the line', async () => {
  const r = await render({ ...base, approachTouch: [323] });
  expect(texts(r.root)).toContain('已过扣篮线');
  expect(texts(r.root)).toContain('+3.0');
  await act(async () => r.unmount());
});

/** The line's label hangs under its dashed line, clear of the vanes the tester draws above it. */
it('writes the dunk line label under the line', async () => {
  const r = await render({ ...base, approachTouch: [312, 318] });
  const lineBox = r.root
    .findAll((n) => StyleSheet.flatten(n.props.style)?.height === 2 && StyleSheet.flatten(n.props.style)?.width === 168)[0];
  const label = r.root.find((n) => n.props.accessibilityLabel === '设目标摸高' && typeof n.props.onPress === 'function');
  expect(StyleSheet.flatten(label.props.style).top).toBeGreaterThan(StyleSheet.flatten(lineBox.props.style).top);
  await act(async () => r.unmount());
});

it('asks for a first touch when there is none', async () => {
  const r = await render(base);
  const t = texts(r.root);
  expect(t).toContain('扣篮线 320 cm');
  expect(t).toContain('还不知道离扣篮多远');
  expect(t).toContain('测一次助跑摸高');
  await act(async () => r.unmount());
});

it('draws the target the athlete set as the line, keeping the dunk line as the smaller mark', async () => {
  const r = await render({ ...base, approachTouch: [312, 318] }, 330);
  const t = texts(r.root);
  expect(t).toContain('离目标还差');
  expect(t).toContain('12.0');
  expect(t).toContain('目标 330');
  expect(t).toContain('扣篮线 320');
  expect(r.root.findByProps({ accessibilityRole: 'image' }).props.accessibilityLabel).toBe('摸高器：助跑摸高 318 cm，目标 330 cm，还差 12.0 cm');
  // Tapping the line opens 我的, where the target is typed.
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '改目标摸高' && typeof n.props.onPress === 'function').props.onPress());
  expect(mockEdit).toHaveBeenCalled();
  await act(async () => r.unmount());
});

it('says the target is reached once the touch clears it', async () => {
  const r = await render({ ...base, approachTouch: [332] }, 330);
  const t = texts(r.root);
  expect(t).toContain('过了目标');
  expect(t).toContain('目标到了：把目标线往上调，或者去试扣。');
  // The dunk line stays on the pole as the smaller mark, since it is below the target.
  expect(t).toContain('扣篮线 320');
  await act(async () => r.unmount());
});

it('opens the target from the dunk line when none is set, and leaves the dunk line alone when it is the same height', async () => {
  const r = await render({ ...base, approachTouch: [318] });
  await act(async () => r.root.find((n) => n.props.accessibilityLabel === '设目标摸高' && typeof n.props.onPress === 'function').props.onPress());
  expect(mockEdit).toHaveBeenCalled();
  await act(async () => r.unmount());
  // A target at the dunk line is one mark, not two.
  const same = await render({ ...base, approachTouch: [318] }, 320);
  const t = texts(same.root);
  expect(t).toContain('目标 320');
  expect(t.match(/扣篮线 320/g) ?? []).toHaveLength(0);
  await act(async () => same.unmount());
});

it('rolls the touch up in steady digit slots, keeping its decimal at whole numbers on the way', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const listeners: ((s: { value: number }) => void)[] = [];
  const RealValue = Animated.Value;
  jest.spyOn(Animated, 'Value').mockImplementation(function (this: unknown, v: number) {
    const real = new RealValue(v);
    real.addListener = (f: (s: { value: number }) => void) => (listeners.push(f), 'id');
    return real;
  } as never);
  jest.spyOn(Animated, 'timing').mockReturnValue({ start: () => {}, stop: () => {} } as never);
  const r = await render({ ...base, approachTouch: [312, 318.5] });
  await act(async () => listeners.forEach((f) => f({ value: 280 })));
  // The number is drawn in fixed-width slots (one Text per character), labelled as a whole for VoiceOver.
  expect(r.root.findAll((n) => n.props.accessibilityLabel === '280.0').length).toBeGreaterThan(0);
  await act(async () => r.unmount());
  jest.restoreAllMocks();
});
