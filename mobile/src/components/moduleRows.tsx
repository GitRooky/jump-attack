import { Link, type Href } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { PressScale } from '@/components/motion';
import type { CategoryDef } from '@/domain/metrics';
import { tr } from '@/i18n';
import { colors, radius } from '@/theme';

/**
 * The module rows the home screen and the tests page share: a metric category (jump, speed, VBT, recovery, the two
 * 辅助 ones) and the modules that are not categories (体测数据记录, 体测指标曲线, 动作负荷). Same tile, title, one line
 * of what the module does, and a chevron; the home screen and 测试 list them in different groups.
 */
export function ExtraRow({
  href,
  title,
  subtitle,
  icon,
  color,
  tile,
}: {
  href: Href;
  title: string;
  subtitle: string;
  icon: IconName;
  color: string;
  tile: string;
}) {
  return (
    <Link href={href} asChild>
      <PressScale accessibilityLabel={title}>
        <View style={styles.module}>
          <View style={[styles.tile, { backgroundColor: tile }]}>
            <Icon name={icon} size={22} color={color} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.moduleTitle}>{title}</Text>
            <Text style={styles.moduleSub} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
          <Icon name="chevronRight" size={18} color={colors.textMuted} />
        </View>
      </PressScale>
    </Link>
  );
}

export function CategoryRow({ category: c }: { category: CategoryDef }) {
  const href = c.href as Href | null;
  const row = (
    <View style={[styles.module, !href && styles.moduleDisabled]}>
      <View style={[styles.tile, { backgroundColor: c.tile }]}>
        <Icon name={c.icon} size={22} color={c.color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.moduleTitle}>{c.name}</Text>
        <Text style={styles.moduleSub} numberOfLines={1}>
          {c.subtitle}
        </Text>
      </View>
      {href ? <Icon name="chevronRight" size={18} color={colors.textMuted} /> : <Text style={styles.moduleSub}>{tr('即将上线')}</Text>}
    </View>
  );
  return href ? (
    <Link href={href} asChild>
      <PressScale accessibilityLabel={c.name}>{row}</PressScale>
    </Link>
  ) : (
    <View accessibilityState={{ disabled: true }}>{row}</View>
  );
}

const styles = StyleSheet.create({
  module: { backgroundColor: colors.surface, borderRadius: radius.row, minHeight: 68, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  moduleDisabled: { opacity: 0.5 },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  moduleTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  moduleSub: { color: colors.textMuted, fontSize: 12 },
});
