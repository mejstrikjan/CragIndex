import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, Modal, ScrollView, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '../hooks/useAndroidKeyboardHeight';
import { Area, Crag, ROUTE_TYPE_OPTIONS, RouteType, Sector } from '../types';
import { getAllAreas, insertArea } from '../database/areaRepository';
import { getCragsByArea, getAllCrags, insertCrag } from '../database/cragRepository';
import { getSectorsByCrag, getSectorsByArea, getAllSectors, insertSector } from '../database/sectorRepository';
import { RouteTypePicker } from './RouteTypePicker';
import { AppColors, useAppTheme, useThemedStyles } from '../theme';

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
  const insets = useSafeAreaInsets();
  const [areas, setAreas] = useState<Area[]>([]);
  const [crags, setCrags] = useState<Crag[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [modalLevel, setModalLevel] = useState<PickerLevel | null>(null);
  const keyboardHeight = useAndroidKeyboardHeight(modalLevel !== null);
  // S otevřenou klávesnicí překrývá navigační lištu, takže její inset už není
  // co odsazovat - jinak by nad klávesnicí zbyla prázdná mezera.
  const modalBottomPadding = keyboardHeight > 0 ? keyboardHeight : Math.max(insets.bottom, 20);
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

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Místo</Text>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.levelButton, selectedArea && styles.levelButtonActive]} onPress={() => openPicker('area')}>
          <Text style={styles.levelLabel}>{routeType === 'indoor' ? 'Hala / oblast' : 'Oblast'}</Text>
          <Text style={[styles.levelValue, !selectedArea && styles.levelPlaceholder]} numberOfLines={1}>
            {selectedArea?.name ?? 'Vybrat...'}
          </Text>
        </TouchableOpacity>
        {selectedArea && (
          <TouchableOpacity style={styles.clearSmall} onPress={() => selectArea(null)}>
            <Text style={styles.clearText}>x</Text>
          </TouchableOpacity>
        )}
      </View>

      {selectedArea && routeType !== 'indoor' && (
        <View style={styles.row}>
          <TouchableOpacity style={[styles.levelButton, selectedCrag && styles.levelButtonActive]} onPress={() => openPicker('crag')}>
            <Text style={styles.levelLabel}>Skála</Text>
            <Text style={[styles.levelValue, !selectedCrag && styles.levelPlaceholder]} numberOfLines={1}>
              {selectedCrag?.name ?? 'Přeskočit / Vybrat...'}
            </Text>
          </TouchableOpacity>
          {selectedCrag && (
            <TouchableOpacity style={styles.clearSmall} onPress={() => selectCrag(null)}>
              <Text style={styles.clearText}>x</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(routeType === 'indoor' ? selectedArea : selectedArea || selectedCrag) && (
        <View style={styles.row}>
          <TouchableOpacity style={[styles.levelButton, selectedSector && styles.levelButtonActive]} onPress={() => openPicker('sector')}>
            <Text style={styles.levelLabel}>Sektor</Text>
            <Text style={[styles.levelValue, !selectedSector && styles.levelPlaceholder]} numberOfLines={1}>
              {selectedSector?.name ?? (routeType === 'indoor' ? 'Vybrat...' : 'Přeskočit / Vybrat...')}
            </Text>
          </TouchableOpacity>
          {selectedSector && (
            <TouchableOpacity style={styles.clearSmall} onPress={() => selectSector(null)}>
              <Text style={styles.clearText}>x</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <Modal visible={modalLevel !== null} transparent animationType="slide" statusBarTranslucent>
        <View style={styles.modalOverlay}>
          {/*
            Panel si odsazuje spodek sám: pod ním je navigační lišta Androidu
            (edge-to-edge) a při psaní klávesnice, která v modálu okno
            nezmenší - viz useAndroidKeyboardHeight.
          */}
          <View style={[styles.modalContent, { paddingBottom: modalBottomPadding }]}>
            <Text style={styles.modalTitle}>{getTitle()}</Text>
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={`${getTitle()} hledat...`}
              placeholderTextColor={colors.textMuted}
            />
            <ScrollView style={styles.itemList} keyboardShouldPersistTaps="handled">
              {filteredItems.map((item) => (
                <TouchableOpacity key={item.id} style={styles.item} onPress={() => handleSelect(item)}>
                  <Text style={styles.itemText}>{item.name}</Text>
                  {getItemMeta(item) ? (
                    <Text style={styles.itemMeta}>
                      {getItemMeta(item)}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              ))}
              {filteredItems.length === 0 && (
                <Text style={styles.emptyText}>
                  {getItems().length === 0 && modalLevel === 'sector' && routeType === 'indoor'
                    ? 'Nejdřív vyberte halu nebo oblast.'
                    : searchQuery.trim()
                      ? 'Nic neodpovídá hledání.'
                      : 'Zatím žádné položky'}
                </Text>
              )}
            </ScrollView>
            {modalLevel === 'area' && (
              <RouteTypePicker value={newAreaType} onChange={setNewAreaType} label="Typ oblasti" />
            )}
            <View style={styles.newRow}>
              <TextInput
                style={styles.newInput}
                value={newName}
                onChangeText={setNewName}
                placeholder={`Nová ${getTitle().toLowerCase()}...`}
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity style={styles.newButton} onPress={createNew}>
                <Text style={styles.newButtonText}>+</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.closeButton} onPress={() => setModalLevel(null)}>
              <Text style={styles.closeButtonText}>Zavřít</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(colors: AppColors) {
  return StyleSheet.create({
  container: { marginBottom: 12 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  levelButton: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    padding: 10, backgroundColor: colors.surface,
  },
  levelButtonActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  levelLabel: { fontSize: 12, color: colors.textMuted, marginRight: 8 },
  levelValue: { fontSize: 14, color: colors.text, flex: 1, textAlign: 'right' },
  levelPlaceholder: { color: colors.textMuted },
  clearSmall: {
    marginLeft: 6, width: 28, height: 28, borderRadius: 14,
    backgroundColor: colors.danger, justifyContent: 'center', alignItems: 'center',
  },
  clearText: { color: colors.textOnDark, fontWeight: '700', fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16,
    padding: 20, maxHeight: '60%',
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12, textAlign: 'center', color: colors.text },
  searchInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    marginBottom: 12,
  },
  itemList: { marginBottom: 12 },
  item: {
    paddingVertical: 12, paddingHorizontal: 16,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  itemText: { fontSize: 16, color: colors.text },
  itemMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  emptyText: { fontSize: 14, color: colors.textMuted, textAlign: 'center', paddingVertical: 20 },
  newRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  newInput: {
    flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    padding: 10, fontSize: 15, backgroundColor: colors.surfaceMuted, color: colors.text,
  },
  newButton: {
    width: 44, height: 44, borderRadius: 8, backgroundColor: colors.primary,
    justifyContent: 'center', alignItems: 'center',
  },
  newButtonText: { color: colors.textOnDark, fontSize: 22, fontWeight: '600' },
  closeButton: {
    paddingVertical: 14, backgroundColor: colors.surfaceMuted,
    borderRadius: 8, alignItems: 'center',
  },
  closeButtonText: { fontSize: 16, fontWeight: '600', color: colors.textMuted },
  });
}

function getItemMeta(item: PickerEntity): string | null {
  if ('type' in item) {
    return ROUTE_TYPE_OPTIONS.find((option) => option.value === item.type)?.label ?? item.type;
  }

  return null;
}
