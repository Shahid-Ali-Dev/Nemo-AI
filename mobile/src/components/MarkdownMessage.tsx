// mobile/src/components/MarkdownMessage.tsx
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, Lightbulb } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { Radius, ThemeColors } from '../theme/tokens';

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'numbered'; index: string; text: string }
  | { type: 'quote'; text: string }
  | { type: 'hr' }
  | { type: 'table'; headers: string[]; rows: string[][] };

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?[\s:\-|]+\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

const AMOUNT_COL_HEADER_RE =
  /(?:\b(?:amount|cost|price|total|balance|cap|limit|spent|remaining|delta|diff|difference|savings|target|budget|income|expense|value|pace)\b|[₹$€£])/i;
const STRICT_NUMERIC_CELL_RE =
  /^[~≈+\-\u2011\u2013\u2212]?\s*[₹$€£]?\s*\d[\d,]*(?:\.\d+)?\s*(?:%|\/[a-zA-Z]+)?$/;
const NUM_WITH_NOTE_RE =
  /^([~≈+\-\u2011\u2013\u2212]?\s*[₹$€£]?\s*\d[\d,]*(?:\.\d+)?\s*(?:%|\/[a-zA-Z]+)?)\s*\(([^()]{1,32})\)$/;
const SHORT_PLACEHOLDER_RE = /^(?:—|–|-|n\/?a|tbd|none|\$?0|₹?0)$/i;

function normalizeNumericSign(val: string): string {
  return val.replace(/[\u2011\u2013\u2212](?=\s*[₹$€£]?\d)/g, '-');
}

function sanitizeTableBlock(headers: string[], rawRows: string[][]): {
  headers: string[];
  rows: string[][];
  notes: string[];
} {
  const colCount = headers.length;
  const normRows = rawRows.map((r) => {
    const copy = r.slice(0, colCount);
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  const numericCols = new Set<number>();
  for (let ci = 1; ci < colCount; ci++) {
    const hdrClean = stripMdForMeasure(headers[ci]);
    if (!AMOUNT_COL_HEADER_RE.test(hdrClean)) continue;
    const hasNumeric = normRows.some((r) => {
      const clean = stripMdForMeasure(r[ci]);
      return STRICT_NUMERIC_CELL_RE.test(clean) || NUM_WITH_NOTE_RE.test(clean);
    });
    if (hasNumeric) numericCols.add(ci);
  }

  if (numericCols.size === 0) {
    return { headers, rows: normRows, notes: [] };
  }

  const keptRows: string[][] = [];
  const notes: string[] = [];

  for (const r of normRows) {
    const row = [...r];
    let dropRow = false;
    for (const ci of Array.from(numericCols).sort((a, b) => a - b)) {
      const rawCell = normalizeNumericSign(row[ci].trim());
      const cleanCell = stripMdForMeasure(rawCell);
      if (!cleanCell || SHORT_PLACEHOLDER_RE.test(cleanCell)) continue;
      if (STRICT_NUMERIC_CELL_RE.test(cleanCell)) {
        row[ci] = rawCell;
        continue;
      }
      const noteMatch = cleanCell.match(NUM_WITH_NOTE_RE);
      if (noteMatch) {
        const numPart = normalizeNumericSign(noteMatch[1].trim());
        const notePart = noteMatch[2].trim();
        row[ci] = numPart;
        if (colCount === 2) {
          if (!row[0].toLowerCase().includes(notePart.toLowerCase())) {
            row[0] = `${row[0].trim()} (${notePart})`;
          }
        } else {
          const label = stripMdForMeasure(row[0]);
          const hdr = stripMdForMeasure(headers[ci]);
          notes.push(`**${label}** (${hdr}): ${notePart}`);
        }
        continue;
      }
      if (cleanCell.length >= 24 || cleanCell.split(/\s+/).length >= 4) {
        const label = stripMdForMeasure(row[0]);
        notes.push(label ? `**${label}:** ${rawCell}` : rawCell);
        dropRow = true;
        break;
      }
    }
    if (!dropRow) keptRows.push(row);
  }

  return { headers, rows: keptRows, notes };
}

function parseMarkdownBlocks(raw: string): Block[] {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim().length > 0) {
        if (!isTableSeparator(lines[i])) {
          rows.push(splitTableRow(lines[i]));
        }
        i++;
      }
      const cleanTable = sanitizeTableBlock(headers, rows);
      if (cleanTable.rows.length > 0) {
        blocks.push({ type: 'table', headers: cleanTable.headers, rows: cleanTable.rows });
      }
      for (const note of cleanTable.notes) {
        blocks.push({ type: 'bullet', text: note });
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Blockquote / callout (skip empty lone ">" lines)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        const cleanedQuote = lines[i].trim().replace(/^>\s?/, '').trim();
        if (cleanedQuote) quoteLines.push(cleanedQuote);
        i++;
      }
      const quoteText = quoteLines.join(' ').trim();
      if (quoteText) {
        blocks.push({ type: 'quote', text: quoteText });
      }
      continue;
    }

    // Bullet item
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({ type: 'bullet', text: bulletMatch[1] });
      i++;
      continue;
    }

    // Numbered list item
    const numMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (numMatch) {
      blocks.push({ type: 'numbered', index: numMatch[1], text: numMatch[2] });
      i++;
      continue;
    }

    // Regular paragraph (group consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith('#') ||
        next.startsWith('>') ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        /^[-*_]{3,}$/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\((?:actual|estimated|calculated)\))/gi;

function renderInline(text: string, baseStyle: any, keyPrefix: string, colors: ThemeColors) {
  const parts = text.split(INLINE_TOKEN_RE).filter(Boolean);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}_${idx}`;
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <Text key={key} style={[baseStyle, styles.bold, { color: colors.heroDark }]}>
          {part.slice(2, -2)}
        </Text>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <Text key={key} style={[baseStyle, styles.italic, { color: colors.textSecondary }]}>
          {part.slice(1, -1)}
        </Text>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <Text key={key} style={[styles.inlineCode, { color: colors.primaryDark, backgroundColor: colors.primarySoft }]}>
          {part.slice(1, -1)}
        </Text>
      );
    }
    if (/^\((actual|estimated|calculated)\)$/i.test(part)) {
      const tag = part.slice(1, -1).toLowerCase();
      const color =
        tag === 'actual'
          ? colors.success
          : tag === 'calculated'
          ? colors.primary
          : colors.warning;
      return (
        <Text key={key} style={[styles.tagInline, { color }]}>
          {part}
        </Text>
      );
    }
    return (
      <Text key={key} style={baseStyle}>
        {part}
      </Text>
    );
  });
}

function isNumericCell(val: string): boolean {
  const cleaned = stripMdForMeasure(val).replace(/[~≈₹$€£,%\s+\-\u2011\u2013\u2212]/g, '');
  return cleaned.length > 0 && /^\d+(\.\d+)?(?:\/[a-zA-Z]+)?$/.test(cleaned);
}

function stripMdForMeasure(val: string): string {
  return (val || '').replace(/(\*\*|__|`|\*)/g, '').trim();
}

function computeTableLayout(headers: string[], rows: string[][]) {
  const colCount = headers.length;
  const colWidths: number[] = [];
  const colAligns: ('left' | 'right')[] = [];

  for (let ci = 0; ci < colCount; ci++) {
    let maxLen = stripMdForMeasure(headers[ci]).length;
    let numericCount = 0;
    let nonEmptyCount = 0;

    for (const row of rows) {
      const raw = row[ci] || '';
      const clean = stripMdForMeasure(raw);
      if (clean) {
        nonEmptyCount++;
        if (isNumericCell(raw)) numericCount++;
      }
      if (clean.length > maxLen) maxLen = clean.length;
    }

    // Clamp fixed widths so columns stay synchronized across header + every body row
    const minW = ci === 0 ? 102 : 76;
    const maxW = ci === 0 ? 176 : 148;
    const estimated = Math.round(maxLen * 7.6 + 18);
    colWidths.push(Math.min(maxW, Math.max(minW, estimated)));

    const isRight = ci > 0 && nonEmptyCount > 0 && numericCount >= Math.ceil(nonEmptyCount / 2);
    colAligns.push(isRight ? 'right' : 'left');
  }

  const gap = 10;
  const padX = 20;
  const totalWidth = colWidths.reduce((s, w) => s + w, 0) + Math.max(colCount - 1, 0) * gap + padX;
  return { colWidths, colAligns, totalWidth };
}

interface Props {
  content: string;
}

export function MarkdownMessage({ content }: Props) {
  const { colors, isDark } = useTheme();
  const blocks = parseMarkdownBlocks(content);
  const bodyStyle = [styles.bodyText, { color: colors.text }];

  return (
    <View style={styles.container}>
      {blocks.map((block, idx) => {
        const key = `b_${idx}`;

        if (block.type === 'hr') {
          return <View key={key} style={[styles.hr, { backgroundColor: colors.border }]} />;
        }

        if (block.type === 'heading') {
          const style =
            block.level <= 2
              ? [styles.h2, { color: colors.heroDark }]
              : [styles.h3, { color: colors.primaryDark }];
          return (
            <Text key={key} style={style}>
              {renderInline(block.text, style, key, colors)}
            </Text>
          );
        }

        if (block.type === 'bullet') {
          return (
            <View key={key} style={styles.listRow}>
              <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
              <Text style={[styles.listText, { color: colors.text }]}>
                {renderInline(block.text, bodyStyle, key, colors)}
              </Text>
            </View>
          );
        }

        if (block.type === 'numbered') {
          return (
            <View key={key} style={styles.listRow}>
              <View style={[styles.numBadge, { backgroundColor: colors.primarySoft }]}>
                <Text style={[styles.numText, { color: colors.primaryDark }]}>{block.index}</Text>
              </View>
              <Text style={[styles.listText, { color: colors.text }]}>
                {renderInline(block.text, bodyStyle, key, colors)}
              </Text>
            </View>
          );
        }

        if (block.type === 'quote') {
          const isWarn = /heads up|warning|alert|over budget|overspend|caution/i.test(block.text);
          const accent = isWarn ? colors.warning : colors.primary;
          const bg = isWarn ? colors.warningSoft : colors.primarySoft;
          return (
            <View key={key} style={[styles.quoteBox, { backgroundColor: bg, borderLeftColor: accent }]}>
              {isWarn ? (
                <AlertTriangle size={14} color={accent} style={{ marginTop: 2 }} />
              ) : (
                <Lightbulb size={14} color={accent} style={{ marginTop: 2 }} />
              )}
              <Text style={[styles.quoteText, { color: colors.heroDark }]}>
                {renderInline(block.text, [styles.quoteText, { color: colors.heroDark }], key, colors)}
              </Text>
            </View>
          );
        }

        if (block.type === 'table') {
          const { colWidths, colAligns, totalWidth } = computeTableLayout(block.headers, block.rows);
          return (
            <ScrollView
              key={key}
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              style={styles.tableScroll}
              contentContainerStyle={styles.tableScrollContent}
            >
              <View style={[styles.table, { borderColor: colors.border, width: totalWidth }]}>
                <View style={[styles.tableHeaderRow, { backgroundColor: isDark ? '#1A2B48' : '#E7F4F3' }]}>
                  {block.headers.map((h, ci) => (
                    <Text
                      key={`${key}_h_${ci}`}
                      numberOfLines={2}
                      style={[
                        styles.tableHeaderCell,
                        {
                          color: isDark ? '#E2E8F0' : colors.heroDark,
                          width: colWidths[ci],
                          textAlign: colAligns[ci],
                          flexShrink: 0,
                          flexGrow: 0,
                        },
                      ]}
                    >
                      {stripMdForMeasure(h)}
                    </Text>
                  ))}
                </View>
                {block.rows.map((row, ri) => (
                  <View
                    key={`${key}_r_${ri}`}
                    style={[
                      styles.tableRow,
                      {
                        backgroundColor: ri % 2 === 1 ? colors.bg : colors.surface,
                        borderTopColor: colors.surfaceMuted,
                      },
                    ]}
                  >
                    {block.headers.map((_, ci) => {
                      const cellVal = row[ci] || '';
                      const numeric = ci > 0 && isNumericCell(cellVal);
                      return (
                        <Text
                          key={`${key}_c_${ri}_${ci}`}
                          style={[
                            styles.tableCell,
                            {
                              color: numeric ? colors.heroDark : colors.text,
                              width: colWidths[ci],
                              textAlign: colAligns[ci],
                              flexShrink: 0,
                              flexGrow: 0,
                            },
                            numeric && styles.tableCellNumeric,
                          ]}
                        >
                          {renderInline(cellVal, [styles.tableCell, { color: numeric ? colors.heroDark : colors.text }], `${key}_${ri}_${ci}`, colors)}
                        </Text>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        }

        return (
          <Text key={key} style={bodyStyle}>
            {renderInline(block.text, bodyStyle, key, colors)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 7, flexGrow: 0, flexShrink: 1 },
  bodyText: { fontSize: 14, lineHeight: 20.5 },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  inlineCode: {
    fontSize: 12.5,
    fontWeight: '700',
    paddingHorizontal: 5,
    borderRadius: 5,
    fontVariant: ['tabular-nums'],
  },
  tagInline: { fontSize: 11.5, fontWeight: '800' },
  h2: { fontSize: 15.5, fontWeight: '800', marginTop: 4 },
  h3: { fontSize: 13.5, fontWeight: '800', marginTop: 3, letterSpacing: 0.2 },
  hr: { height: 1, marginVertical: 4 },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingLeft: 2 },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 7.5,
  },
  numBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1.5,
  },
  numText: { fontSize: 10.5, fontWeight: '800' },
  listText: { flex: 1, fontSize: 14, lineHeight: 20 },
  quoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: Radius.sm,
    borderLeftWidth: 3,
    marginTop: 2,
  },
  quoteText: { flex: 1, fontSize: 12.5, lineHeight: 18.5, fontWeight: '600' },
  tableScroll: { marginVertical: 2, flexGrow: 0, flexShrink: 0 },
  tableScrollContent: { flexGrow: 0, alignItems: 'flex-start' },
  table: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 10,
  },
  tableHeaderCell: {
    color: '#E2E8F0',
    fontSize: 10.5,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 7.5,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  tableCell: { fontSize: 12.5, lineHeight: 17 },
  tableCellNumeric: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
