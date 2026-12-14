import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import qrcode from 'qrcode-generator';

interface Props {
  value: string;
  /** Šířka i výška včetně bílého okraje, v dp. */
  size: number;
}

/**
 * QR kód vykreslený z obyčejných View.
 *
 * Bez nativní knihovny a bez SVG: matice má u našeho krátkého textu 25×25
 * modulů a každý řádek se skládá z několika souvislých úseků, takže jde
 * o pár desítek prvků. Vždy černá na bílé bez ohledu na motiv aplikace,
 * protože tmavý QR na tmavém pozadí čtečky nepřečtou.
 */
export function QrCode({ value, size }: Props) {
  const rows = useMemo(() => buildRuns(value), [value]);
  const moduleCount = rows.length;
  // Čtyři moduly tichého okraje z každé strany, jak žádá norma.
  const cell = Math.max(1, Math.floor(size / (moduleCount + 8)));
  const inner = cell * moduleCount;

  return (
    <View
      style={[styles.frame, { width: size, height: size }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR kód pro přidání mezi přátele"
    >
      <View style={{ width: inner, height: inner }}>
        {rows.map((runs, rowIndex) => (
          <View key={rowIndex} style={[styles.row, { height: cell }]}>
            {runs.map((run, runIndex) => (
              <View
                key={runIndex}
                style={{ width: run.length * cell, height: cell, backgroundColor: run.dark ? '#000000' : '#FFFFFF' }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

interface Run {
  dark: boolean;
  length: number;
}

/** Matice QR kódu po řádcích, sousední stejné moduly sloučené do úseků. */
function buildRuns(value: string): Run[][] {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();

  const count = qr.getModuleCount();
  const rows: Run[][] = [];
  for (let row = 0; row < count; row += 1) {
    const runs: Run[] = [];
    for (let col = 0; col < count; col += 1) {
      const dark = qr.isDark(row, col);
      const last = runs[runs.length - 1];
      if (last && last.dark === dark) {
        last.length += 1;
      } else {
        runs.push({ dark, length: 1 });
      }
    }
    rows.push(runs);
  }
  return rows;
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  row: {
    flexDirection: 'row',
  },
});
