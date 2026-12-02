import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { GradeSystem, getGradesForSystem } from '../types';
import { spacing } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { Chip, ChipRow, SegmentedControl } from './Chip';
import { FormField } from './Form';
import { ListGroup, ListRow } from './ListRow';

interface Props {
  system: GradeSystem;
  grade: string;
  onSystemChange: (system: GradeSystem) => void;
  onGradeChange: (grade: string) => void;
}

const SYSTEMS: GradeSystem[] = ['French', 'Česká', 'UIAA', 'V-scale'];
const SYSTEM_OPTIONS = SYSTEMS.map((value) => ({ value, label: value }));

export function GradePicker({ system, grade, onSystemChange, onGradeChange }: Props) {
  const [modalVisible, setModalVisible] = useState(false);
  const grades = getGradesForSystem(system);

  return (
    <View style={styles.container}>
      <FormField
        label="Hodnotící systém"
        hint="Výchozí systém se předvyplní podle typu cesty, ale můžete ho změnit ručně."
      >
        {/* Systém je vždy právě jeden, proto segmenty, ne chipy. */}
        <SegmentedControl
          options={SYSTEM_OPTIONS}
          value={system}
          onChange={(next) => {
            onSystemChange(next);
            onGradeChange('');
          }}
        />
      </FormField>

      <FormField label="Obtížnost">
        <ListGroup>
          <ListRow
            icon="chart"
            title={grade || 'Vyberte obtížnost...'}
            subtitle={`Stupnice ${system}`}
            value={grade ? 'Změnit' : undefined}
            onPress={() => setModalVisible(true)}
          />
        </ListGroup>
      </FormField>

      <BottomSheet
        visible={modalVisible}
        title={`Vyberte obtížnost (${system})`}
        onClose={() => setModalVisible(false)}
      >
        {/* Stupňů je kolem třiceti; v mřížce se vejdou na jednu obrazovku
            a nemusí se rolovat dlouhým seznamem. */}
        <ChipRow>
          {grades.map((g) => (
            <Chip
              key={g}
              label={g}
              active={grade === g}
              onPress={() => {
                onGradeChange(g);
                setModalVisible(false);
              }}
            />
          ))}
        </ChipRow>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.lg },
});
