// The 测试 page: every test module in one place, kept apart from the training side.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import Tests from '../tests/index';

const mockRouter = { push: jest.fn() };

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  Link: ({ children }: { children: unknown }) => children,
}));

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<Tests />);
  });
  return r;
}

it('lists every test module with the body-test log, and no training module', async () => {
  const r = await render();
  const shown = (name: string) => r.root.findAll((n) => n.props.accessibilityLabel === name).length > 0;
  for (const name of ['跳跃测试', '速度训练', 'VBT 训练', '恢复', '体测数据记录']) expect(shown(name)).toBe(true);
  // 灵活度 and 体能耐力 add little to the jump itself: they sit at the bottom, under 辅助.
  expect(texts(r.root)).toContain('辅助');
  expect(shown('灵活度')).toBe(true);
  expect(shown('体能耐力')).toBe(true);
  // The training side stays out of this page.
  expect(shown('动作负荷')).toBe(false);
  // Body-test curves are read in the history tab, not from a page of their own.
  expect(texts(r.root)).toContain('1RM · 测力台 · Keiser，按天手录；曲线在「历史」里');
  expect(shown('体测指标曲线')).toBe(false);
  await act(async () => r.unmount());
});
