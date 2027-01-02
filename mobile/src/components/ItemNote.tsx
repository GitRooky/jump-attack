import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { tr } from '@/i18n';
import { colors } from '@/theme';

/**
 * 笔记: what the athlete writes to remember about one exercise — a cue, a niggle, a setup. The line reads 笔记 and the
 * note beside it, or asks for one; a tap opens the box, and the 保存 next to the box writes it. An empty note clears
 * it, so the line asks again. The note is kept per exercise (db/notes.ts), not per day.
 */
export function ItemNote({
  name,
  note,
  onSave,
}: {
  name: string;
  /** The saved note, '' when there is none. */
  note: string;
  /** Writes the note; '' clears it. A throw keeps the box open with what was typed (the caller says what went wrong). */
  onSave: (note: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  const [busy, setBusy] = useState(false);

  function open() {
    setDraft(note);
    setEditing(true);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      await onSave(draft.trim());
      setEditing(false);
    } catch {
      // The caller has already said what went wrong; the box stays open with the text still in it.
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <PressScale scale={0.98} accessibilityLabel={tr('{name} 的笔记', { name })} onPress={open} style={styles.line}>
        <View style={[styles.tag, note !== '' && styles.tagOn]}>
          <Text style={[styles.tagText, note !== '' && styles.tagTextOn]}>{tr('笔记')}</Text>
        </View>
        <Text style={note !== '' ? styles.note : styles.placeholder} numberOfLines={4}>
          {note !== '' ? note : tr('点这里写注意事项')}
        </Text>
      </PressScale>
    );
  }

  return (
    <View style={styles.editing}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        placeholder={tr('注意事项，比如「起跳时手臂摆到最高」')}
        placeholderTextColor={colors.textFaint}
        accessibilityLabel={tr('{name} 的笔记内容', { name })}
        multiline
        autoFocus
        style={styles.input}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('保存 {name} 的笔记', { name })}
        onPress={() => void save()}
        hitSlop={8}
        style={styles.save}
      >
        <Text style={styles.saveText}>{busy ? tr('保存中') : tr('保存')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, minHeight: 28, paddingVertical: 2 },
  tag: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.textMuted, borderRadius: 4, paddingHorizontal: 4, marginTop: 1 },
  tagOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tagText: { color: colors.textMuted, fontSize: 11 },
  tagTextOn: { color: colors.onAccent },
  note: { flex: 1, color: colors.textSoft, fontSize: 13, lineHeight: 18 },
  placeholder: { flex: 1, color: colors.textFaint, fontSize: 12, lineHeight: 18 },
  editing: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: 12,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    fontSize: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  save: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: colors.accent },
  saveText: { color: colors.onAccent, fontSize: 13, fontWeight: '700' },
});
