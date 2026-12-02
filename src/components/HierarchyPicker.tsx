import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Area, Crag, ROUTE_TYPE_OPTIONS, RouteType, Sector } from '../types';
import { getAllAreas, insertArea } from '../database/areaRepository';
import { getCragsByArea, getAllCrags, insertCrag } from '../database/cragRepository';
import { getSectorsByCrag, getSectorsByArea, getAllSectors, insertSector } from '../database/sectorRepository';
import { RouteTypePicker } from './RouteTypePicker';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';
import { hitSlop, radius, spacing, typography } from '../theme/tokens';
import { BottomSheet } from './BottomSheet';
import { FormField, TextField } from './Form';
import { Icon, IconName } from './Icon';
import { ListGroup, ListRow } from './ListRow';

interface Props {
  areaId: string | null;
  cragId: string | null;
  sectorId: string | null;
  routeType?: RouteType;
  onChange: (areaId: string | null, cragId: string | null, sectorId: string | null) => void;
}

type PickerLevel = 'area' | 'crag' | 'sector';
type PickerEntity = Area | Crag | Sector;

export function HierarchyPicker({ areaId, cragId, sectorId, routeType = 'sport', onChange }: Props) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const [areas, setAreas] = useState<Area[]>([]);
  const [crags, setCrags] = useState<Crag[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [modalLevel, setModalLevel] = useState<PickerLevel | null>(null);
  const [newName, setNewName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [newAreaType, setNewAreaType] = useState<Area['type']>('sport');

  const [selectedArea, setSelectedArea] = useState<Area | null>(null);
  const [selectedCrag, setSelectedCrag] = useState<Crag | null>(null);
  const [selectedSector, setSelectedSector] = useState<Sector | null>(null);

  useEffect(() => { loadAreas(); }, []);

  useEffect(() => {
    if (areaId) {
      getAllAreas().then((a) => setSelectedArea(a.find((x) => x.id === areaId) ?? null));
      getCragsByArea(areaId).then(setCrags);
    }
  }, [areaId]);

  useEffect(() => {
    if (cragId) {
      getAllCrags().then((c) => setSelectedCrag(c.find((x) => x.id === cragId) ?? null));
      getSectorsByCrag(cragId).then(setSectors);
    } else if (areaId) {
      getSectorsByArea(areaId).then(setSectors);
      setSelectedCrag(null);
    } else {
      setCrags([]);
      setSectors([]);
      setSelectedCrag(null);
    }
  }, [cragId, areaId]);

  useEffect(() => {
    if (sectorId) {
      getAllSectors().then((s) => setSelectedSector(s.find((x) => x.id === sectorId) ?? null));
    } else {
      setSelectedSector(null);
    }
  }, [sectorId]);

  const loadAreas = async () => {
    const a = await getAllAreas();
    setAreas(a);
  };

  const openPicker = async (level: PickerLevel) => {
    setNewName('');
    setSearchQuery('');
    setNewAreaType('sport');
    if (level === 'area') {
      await loadAreas();
    } else if (level === 'crag') {
      const c = areaId ? await getCragsByArea(areaId) : await getAllCrags();
      setCrags(c);
    } else {
      const s =
        routeType === 'indoor'
          ? areaId
            ? await getSectorsByArea(areaId)
            : []
          : cragId
            ? await getSectorsByCrag(cragId)
            : areaId
              ? await getSectorsByArea(areaId)
              : await getAllSectors();
      setSectors(s);
    }
    setModalLevel(level);
  };

  const selectArea = (area: Area | null) => {
    setSelectedArea(area);
    setSelectedCrag(null);
    setSelectedSector(null);
    onChange(area?.id ?? null, null, null);
    setModalLevel(null);
  };

  const selectCrag = (crag: Crag | null) => {
    setSelectedCrag(crag);
    setSelectedSector(null);
    onChange(areaId, crag?.id ?? null, null);
    setModalLevel(null);
  };

  const selectSector = (sector: Sector | null) => {
    setSelectedSector(sector);
    onChange(areaId, cragId, sector?.id ?? null);
    setModalLevel(null);
  };

  const createNew = async () => {
    if (!newName.trim()) return;
    try {
      if (modalLevel === 'area') {
        const id = await insertArea({ name: newName.trim(), type: newAreaType });
        const area: Area = {
          id,
          name: newName.trim(),
          type: newAreaType,
          favorite: false,
          preview_uri: null,
          latitude: null,
          longitude: null,
          created_at: '',
          updated_at: '',
          synced: false,
        };
        selectArea(area);
      } else if (modalLevel === 'crag') {
        const id = await insertCrag({ name: newName.trim(), area_id: areaId });
        const crag: Crag = { id, name: newName.trim(), area_id: areaId, latitude: null, longitude: null, created_at: '', updated_at: '', synced: false };
        selectCrag(crag);
      } else if (modalLevel === 'sector') {
        const nextCragId = routeType === 'indoor' ? null : cragId;
        const nextAreaId = nextCragId ? null : areaId;
        const id = await insertSector({ name: newName.trim(), crag_id: nextCragId, area_id: nextAreaId });
        const sector: Sector = { id, name: newName.trim(), crag_id: nextCragId, area_id: nextAreaId, latitude: null, longitude: null, created_at: '', updated_at: '', synced: false };
        selectSector(sector);
      }
    } catch (e) {
      Alert.alert('Chyba', `Nepodařilo se vytvořit: ${e}`);
    }
  };

  const getItems = (): PickerEntity[] => {
    if (modalLevel === 'area') return areas;
    if (modalLevel === 'crag') return crags;
    return sectors;
  };

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLocaleLowerCase('cs-CZ');
    if (!needle) {
      return getItems();
    }

    return getItems().filter((item) => item.name.toLocaleLowerCase('cs-CZ').includes(needle));
  }, [areas, crags, sectors, modalLevel, searchQuery]);

  const getTitle = (): string => {
    if (modalLevel === 'area') return 'Oblast';
    if (modalLevel === 'crag') return 'Skála';
    return 'Sektor';
  };

  const handleSelect = (item: PickerEntity) => {
    if (modalLevel === 'area') selectArea(item as Area);
    else if (modalLevel === 'crag') selectCrag(item as Crag);
    else selectSector(item as Sector);
  };

  const sectorPlaceholder = routeType === 'indoor' ? 'Vybrat...' : 'Přeskočit / Vybrat...';

  return (
    <FormField label="Místo">
      <ListGroup>
        <LevelRow
          icon={routeType === 'indoor' ? 'building' : 'map'}
          label={routeType === 'indoor' ? 'Hala / oblast' : 'Oblast'}
          value={selectedArea?.name ?? null}
          placeholder="Vybrat..."
          onPress={() => openPicker('area')}
          onClear={() => selectArea(null)}
        />
        {selectedArea && routeType !== 'indoor' ? (
          <LevelRow
            icon="routes"
            label="Skála"
            value={selectedCrag?.name ?? null}
            placeholder="Přeskočit / Vybrat..."
            onPress={() => openPicker('crag')}
            onClear={() => selectCrag(null)}
          />
        ) : null}
        {(routeType === 'indoor' ? selectedArea : selectedArea || selectedCrag) ? (
          <LevelRow
            icon="pin"
            label="Sektor"
            value={selectedSector?.name ?? null}
            placeholder={sectorPlaceholder}
            onPress={() => openPicker('sector')}
            onClear={() => selectSector(null)}
          />
        ) : null}
      </ListGroup>

      {/* Odsazení spodku od navigační lišty a klávesnice řeší BottomSheet. */}
      <BottomSheet
        visible={modalLevel !== null}
        title={getTitle()}
        onClose={() => setModalLevel(null)}
        footer={
          // Založení nové položky zůstává pod seznamem vidět, i když se roluje.
          <View style={styles.footer}>
            {modalLevel === 'area' && (
              <RouteTypePicker value={newAreaType} onChange={setNewAreaType} label="Typ oblasti" />
            )}
            <View style={styles.newRow}>
              <TextField
                style={styles.newInput}
                value={newName}
                onChangeText={setNewName}
                placeholder={`Nová ${getTitle().toLowerCase()}...`}
              />
              <TouchableOpacity
                style={styles.newButton}
                onPress={createNew}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Přidat: ${getTitle().toLowerCase()}`}
              >
                <Icon name="plus" size={20} color={colors.textOnDark} />
              </TouchableOpacity>
            </View>
          </View>
        }
      >
        <TextField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={`${getTitle()} hledat...`}
        />
        {filteredItems.length > 0 ? (
          <ListGroup>
            {filteredItems.map((item) => (
              <ListRow
                key={item.id}
                title={item.name}
                subtitle={getItemMeta(item) ?? undefined}
                onPress={() => handleSelect(item)}
                hideChevron
              />
            ))}
          </ListGroup>
        ) : (
          <Text style={styles.emptyText}>
            {getItems().length === 0 && modalLevel === 'sector' && routeType === 'indoor'
              ? 'Nejdřív vyberte halu nebo oblast.'
              : searchQuery.trim()
                ? 'Nic neodpovídá hledání.'
                : 'Zatím žádné položky'}
          </Text>
        )}
      </BottomSheet>
    </FormField>
  );
}

interface LevelRowProps {
  icon: IconName;
  label: string;
  value: string | null;
  placeholder: string;
  onPress: () => void;
  onClear: () => void;
}

/**
 * Řádek jedné úrovně místa. Vypadá jako `ListRow`, jen má vpravo místo
 * šipky křížek pro zrušení výběru, když je úroveň vyplněná.
 */
function LevelRow({ icon, label, value, placeholder, onPress, onClear }: LevelRowProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.levelRow}>
      <TouchableOpacity
        style={styles.levelMain}
        onPress={onPress}
        activeOpacity={0.6}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? placeholder}`}
      >
        <View style={styles.iconTile}>
          <Icon name={icon} size={20} color={colors.primary} />
        </View>
        <View style={styles.levelCopy}>
          <Text style={styles.levelLabel}>{label}</Text>
          <Text style={[styles.levelValue, !value && styles.levelPlaceholder]} numberOfLines={1}>
            {value ?? placeholder}
          </Text>
        </View>
        {!value ? <Icon name="chevron" size={16} color={colors.textMuted} /> : null}
      </TouchableOpacity>
      {value ? (
        <TouchableOpacity
          style={styles.clearButton}
          onPress={onClear}
          hitSlop={hitSlop}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={`Zrušit výběr: ${label}`}
        >
          <Icon name="close" size={14} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
    levelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: spacing.lg,
    },
    levelMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingLeft: spacing.lg,
      paddingVertical: spacing.md,
      minHeight: 56,
    },
    iconTile: {
      width: 36,
      height: 36,
      borderRadius: radius.control,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    levelCopy: { flex: 1 },
    levelLabel: { ...typography.caption, color: colors.textMuted },
    levelValue: { ...typography.rowTitle, color: colors.text, marginTop: 2 },
    levelPlaceholder: { color: colors.textMuted, fontWeight: '400' },
    clearButton: {
      width: 28,
      height: 28,
      marginLeft: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyText: {
      ...typography.body,
      color: colors.textMuted,
      textAlign: 'center',
      paddingVertical: spacing.lg,
    },
    footer: { flex: 1, gap: spacing.md },
    newRow: { flexDirection: 'row', gap: spacing.sm },
    newInput: { flex: 1 },
    newButton: {
      width: 48,
      height: 48,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}

function getItemMeta(item: PickerEntity): string | null {
  if ('type' in item) {
    return ROUTE_TYPE_OPTIONS.find((option) => option.value === item.type)?.label ?? item.type;
  }

  return null;
}
