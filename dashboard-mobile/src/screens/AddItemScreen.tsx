import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Image,
  FlatList,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { Package, ImagePlus, Trash2, Check, Search, Plus, X, Calendar } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { api } from '../services/api';
import { Theme } from '../constants/Theme';
import { ScreenHeader } from '../components/ui';
import { useBrand } from '../context/BrandContext';

interface Item {
  id: number;
  name: string;
  category: string;
  subCategory: string | null;
  barcode: string | null;
  sku: string | null;
  price: number;
  costPrice: number | null;
  quantity: number;
  unit: string | null;
  reorderThreshold: number | null;
  imageUrl: string | null;
  branchId: number | null;
}

type SelectOption = { value: string; label: string };

const FINANCIAL_TYPE_OPTIONS: SelectOption[] = [
  { value: 'Revenue', label: 'Revenue' },
  { value: 'Expense', label: 'Expense' },
  { value: 'Neutral', label: 'Neutral' },
];

// Event type implied by the chosen financial type when scheduling an activity.
// Stored server-side as a real event type (expense is kept as an adjustment).
const EVENT_TYPE_BY_FINANCIAL: Record<string, string> = {
  Revenue: 'sale',
  Expense: 'adjustment',
  Neutral: 'receiving',
};

// YYYY-MM-DD <-> Date without timezone shifting (the picker works in local
// time, while toISOString would round-trip to UTC and shift the day).
function parseDateString(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// YYYY-MM-DD of "right now" — the cutoff between recording an item and
// scheduling a future activity.
function todayString(): string {
  return toDateString(new Date());
}

function SelectRow({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  hint?: string;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((option) => {
          const isSelected = option.value === value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[styles.chip, isSelected && styles.chipActive]}
              onPress={() => onChange(option.value)}
              activeOpacity={0.7}
            >
              <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export default function AddItemScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktopOrTablet = windowWidth >= 768;
  const existingItem = (route.params as { item?: Item })?.item;

  const [loading, setLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [name, setName] = useState(existingItem?.name || '');
  const [subCategory, setSubCategory] = useState(existingItem?.subCategory || '');
  const [barcode, setBarcode] = useState(existingItem?.barcode || '');
  const [sku, setSku] = useState(existingItem?.sku || '');
  const [price, setPrice] = useState(existingItem?.price?.toString() || '');
  const [costPrice, setCostPrice] = useState(existingItem?.costPrice?.toString() || '');
  const [quantity, setQuantity] = useState(existingItem?.quantity?.toString() || '0');
  const [unit, setUnit] = useState(existingItem?.unit || 'pairs');
  const [reorderThreshold, setReorderThreshold] = useState(existingItem?.reorderThreshold?.toString() || '');
  const [imageUrl, setImageUrl] = useState<string | null>(existingItem?.imageUrl || null);

  // Date for the entry. Defaults to today; a FUTURE date turns this screen
  // into a scheduling form (activity with expense/revenue/neutral) instead of
  // an inventory item form — the two share the same screen.
  const [eventDate, setEventDate] = useState(todayString());
  const [showDatePicker, setShowDatePicker] = useState(false);
  // Only used while scheduling (future date): Revenue / Expense / Neutral
  const [financialType, setFinancialType] = useState('Revenue');

  // Dynamic categories loaded from the catalog, so newly created categories appear too
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');

  const isEditing = !!existingItem;
  // Future date -> scheduling activity (description/amount/financial type only)
  const isScheduled = !isEditing && eventDate > todayString();
  const isEvent = isScheduled;

  const fetchCategories = useCallback(async () => {
    try {
      // Persisted catalog is the source of truth; items' subCategory is only a fallback
      const result = await api.get<{ success: boolean; categories: { name: string }[] }>('/api/categories');
      const cats: string[] = result.success
        ? result.categories.map((c) => c.name)
        : [];

      if (cats.length === 0) {
        const fallback = await api.get<{ success: boolean; items: Item[] }>('/api/items');
        if (fallback.success) {
          cats.push(
            ...Array.from(
              new Set(
                fallback.items
                  .map((item) => item.subCategory || null)
                  .filter((c): c is string => Boolean(c && c.trim()))
              )
            )
          );
        }
      }

      // The item being edited is always selectable even if unseen in the list
      if (existingItem?.subCategory && !cats.includes(existingItem.subCategory)) {
        cats.push(existingItem.subCategory);
      }
      setCategoryOptions(cats);
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  }, [existingItem?.subCategory]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // Reload category options when returning to this screen so a just-created
  // category from the Items context is still available
  useFocusEffect(
    useCallback(() => {
      fetchCategories();
    }, [fetchCategories])
  );

  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);

  const pickImage = async (mode: 'gallery' | 'camera') => {
    if (imageLoading) return;

    // Permission request
    const isCamera = mode === 'camera';
    const permissionFn = isCamera
      ? ImagePicker.requestCameraPermissionsAsync
      : ImagePicker.requestMediaLibraryPermissionsAsync;
    const permission = await permissionFn();
    if (!permission.granted) {
      Alert.alert(
        'Permission required',
        isCamera
          ? 'Please allow camera access to take a product photo.'
          : 'Please allow photo library access to select a product image.'
      );
      return;
    }

    try {
      setImageLoading(true);
      const options = {
        mediaTypes: ['images'] as ImagePicker.MediaType[],
        allowsEditing: true,
        aspect: [4, 3] as [number, number],
        quality: 0.8,
      };
      const result = isCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      if (result.canceled || result.assets.length === 0) return;

      // Compress & downscale to keep the base64 payload small (stays under ~200KB)
      const asset = result.assets[0];
      const manipulated = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: 1024 } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );

      if (manipulated.base64) {
        setImageUrl(`data:image/jpeg;base64,${manipulated.base64}`);
      } else {
        Alert.alert('Error', 'Failed to process the selected image');
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to pick image');
    } finally {
      setImageLoading(false);
    }
  };

  const handleImagePress = () => {
    Alert.alert('Product Image', imageUrl ? 'Replace or remove the product image' : 'Add a product image', [
      { text: 'Choose from Gallery', onPress: () => pickImage('gallery') },
      { text: 'Take Photo', onPress: () => pickImage('camera') },
      ...(imageUrl ? [{ text: 'Remove Image', style: 'destructive' as const, onPress: () => setImageUrl(null) }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  const handleAddNewCategory = async (value?: string) => {
    const name = (value ?? categorySearch).trim();
    if (!name) {
      Alert.alert('Error', 'Enter a category name');
      return;
    }

    // Persist the category in the DB immediately so it's available for future items,
    // even if this item is never saved (POST is idempotent for existing names)
    setLoading(true);
    try {
      const result = await api.post<{ success: boolean; category?: { name: string } }>('/api/categories', { name });
      if (!result.success) throw new Error('Failed to save category');
    } catch (error) {
      console.error('Error saving category:', error);
      Alert.alert('Error', 'Failed to save the new category');
      setLoading(false);
      return;
    }
    setLoading(false);

    setSubCategory(name);
    setCategoryOptions((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setCategorySearch('');
    setCategoryDropdownOpen(false);
  };

  const handleSave = async () => {
    const isScheduling = !isEditing && eventDate > todayString();

    if (!name.trim()) {
      Alert.alert('Error', isScheduling ? 'Description is required' : 'Product name is required');
      return;
    }
    if (!price || Number(price) <= 0) {
      Alert.alert('Error', isScheduling ? 'Valid amount is required' : 'Valid price is required');
      return;
    }
    if (!isScheduling && !subCategory) {
      Alert.alert('Error', 'Please select a category');
      return;
    }

    setLoading(true);
    try {
      if (isScheduling) {
        // A future date schedules an activity (sale/receiving/expense/adjustment)
        // instead of creating a stock row. The event type is derived from the
        // chosen financial type; expense is stored as an adjustment + Expense.
        const storedEventType =
          financialType === 'Expense' ? 'adjustment' : EVENT_TYPE_BY_FINANCIAL[financialType] ?? 'receiving';
        await api.post('/api/events', {
          eventType: storedEventType,
          financialType,
          description: name.trim(),
          amount: Number(price),
          date: eventDate,
        });
        Alert.alert('Scheduled', `Activity scheduled for ${eventDate}.`);
        navigation.goBack();
        return;
      }

      const payload = {
        ...(isEditing ? { id: existingItem.id } : {}),
        name: name.trim(),
        category: 'physical-product',
        subCategory,
        barcode: barcode.trim() || undefined,
        sku: sku.trim() || undefined,
        price: Number(price),
        costPrice: costPrice ? Number(costPrice) : undefined,
        quantity: Number(quantity),
        unit: unit || undefined,
        reorderThreshold: reorderThreshold !== '' ? Number(reorderThreshold) : undefined,
        // Explicit null lets the API clear the stored image when removed while editing
        imageUrl: imageUrl ?? (isEditing ? null : undefined),
      };

      if (isEditing) {
        await api.put('/api/items', payload);
        Alert.alert('Success', 'Item updated successfully');
      } else {
        await api.post('/api/items', payload);
        Alert.alert('Success', 'Item created successfully');
      }
      navigation.goBack();
    } catch (error) {
      console.error('Error saving item:', error);
      Alert.alert('Error', 'Failed to save item');
    } finally {
      setLoading(false);
    }
  };

  const selectCategory = (cat: string) => {
    setSubCategory(cat);
    setCategorySearch('');
    setCategoryDropdownOpen(false);
  };

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categoryOptions;
    return categoryOptions.filter((c) => c.toLowerCase().includes(q));
  }, [categoryOptions, categorySearch]);

  // The search box doubles as the new-category input: when what's typed doesn't
  // exactly match an existing option, offer creating it (no modal needed)
  const canCreateNewCategory = useMemo(() => {
    const q = categorySearch.trim();
    if (!q) return false;
    return !categoryOptions.some((c) => c.toLowerCase() === q.toLowerCase());
  }, [categoryOptions, categorySearch]);

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={isEditing ? 'Edit Item' : isScheduled ? 'Schedule Activity' : 'Add Item'}
        back={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={[styles.content, styles.formShell, { width: isDesktopOrTablet ? '70%' : '100%' }]}>
        {!isEditing ? (
          <View style={styles.field}>
            <Text style={styles.label}>Date *</Text>
            <TouchableOpacity
              style={styles.datePickerButton}
              onPress={() => setShowDatePicker(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.datePickerValue}>{eventDate}</Text>
              <Calendar size={18} color={Theme.primary} />
            </TouchableOpacity>
            {showDatePicker && (
              <View style={styles.datePickerWrap}>
                <DateTimePicker
                  value={parseDateString(eventDate)}
                  mode="date"
                  presentation="dialog"
                  onValueChange={(_event, selected) => {
                    if (selected) setEventDate(toDateString(selected));
                    if (Platform.OS === 'android') setShowDatePicker(false);
                  }}
                  onDismiss={() => setShowDatePicker(false)}
                />
                {Platform.OS === 'ios' && (
                  <TouchableOpacity style={styles.datePickerDone} onPress={() => setShowDatePicker(false)}>
                    <Text style={styles.datePickerDoneText}>Done</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
            <Text style={styles.hint}>
              {isScheduled ? `Future date: this entry will be scheduled for ${eventDate}.` : 'Today or a past date adds an inventory item.'}
            </Text>
          </View>
        ) : null}

        {/* Product Image Picker (inventory only) */}
        {!isEvent && (
        <View style={styles.field}>
          <Text style={styles.label}>Product Image</Text>
          <TouchableOpacity style={styles.imagePickerBox} onPress={handleImagePress} activeOpacity={0.7}>
            {imageLoading ? (
              <ActivityIndicator size="large" color={Theme.primary} />
            ) : imageUrl ? (
              <Image source={{ uri: imageUrl }} style={styles.imagePreview} resizeMode="cover" />
            ) : (
              <View style={styles.imagePickerEmpty}>
                <ImagePlus size={30} color={Theme.gray400} />
                <Text style={styles.imagePickerHint}>Tap to add photo</Text>
              </View>
            )}
          </TouchableOpacity>
          <Text style={styles.hint}>Gallery or camera · compressed automatically</Text>
        </View>
        )}

        {/* Product Name / Description */}
        <View style={styles.field}>
          <Text style={styles.label}>{isEvent ? 'Description *' : 'Product Name *'}</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder={isEvent ? 'e.g. Walk-in sale, stock purchase, rent...' : 'e.g. Classic Oxford Brogue'}
            placeholderTextColor={Theme.gray400}
          />
        </View>

        {/* Category — inline searchable dropdown (same pattern as the
            Performance screen's Assign Activity input, no modal) */}
        {!isEvent && (
        <View style={styles.field}>
          <Text style={styles.label}>Category *</Text>
          <TouchableOpacity
            style={styles.dropdownTrigger}
            onPress={() => setCategoryDropdownOpen((v) => !v)}
            activeOpacity={0.7}
          >
            <Search size={16} color={Theme.mutedForeground} />
            <Text
              style={[
                styles.dropdownTriggerText,
                subCategory && styles.dropdownTriggerSelected,
              ]}
              numberOfLines={1}
            >
              {subCategory || 'Search categories or type to add one...'}
            </Text>
            {subCategory ? (
              <TouchableOpacity
                onPress={() => setSubCategory('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={16} color={Theme.mutedForeground} />
              </TouchableOpacity>
            ) : null}
          </TouchableOpacity>

          {categoryDropdownOpen ? (
            <View style={styles.dropdownPanel}>
              <TextInput
                style={styles.searchInput}
                value={categorySearch}
                onChangeText={setCategorySearch}
                placeholder="Type to filter..."
                placeholderTextColor={Theme.mutedForeground}
                autoFocus
              />
              <FlatList
                data={filteredCategories}
                keyExtractor={(item) => item}
                style={{ maxHeight: 180 }}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={styles.emptyOptions}>No matching categories</Text>
                }
                renderItem={({ item: cat }) => {
                  const isSelected = subCategory === cat;
                  return (
                    <TouchableOpacity
                      style={[styles.optionRow, isSelected && styles.optionRowActive]}
                      onPress={() => selectCategory(cat)}
                    >
                      <Text
                        style={[
                          styles.optionLabel,
                          isSelected && styles.optionLabelSelected,
                        ]}
                      >
                        {cat}
                      </Text>
                      {isSelected ? <Check size={16} color={Theme.primary} /> : null}
                    </TouchableOpacity>
                  );
                }}
              />
              {canCreateNewCategory ? (
                <TouchableOpacity
                  style={styles.createCategoryRow}
                  onPress={() => handleAddNewCategory()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={Theme.primary} />
                  ) : (
                    <Plus size={14} color={Theme.primary} />
                  )}
                  <Text style={styles.createCategoryText}>
                    Create "{categorySearch.trim()}" as new category
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          <Text style={styles.hint}>
            Search and pick a category, or type a new name to create one
          </Text>
        </View>
        )}

        {/* Scheduling fields appear only after choosing a future date. */}
        {isEvent && (
          <>
            <SelectRow
              label="Financial Type *"
              value={financialType}
              options={FINANCIAL_TYPE_OPTIONS}
              onChange={setFinancialType}
              hint="Drives the Revenue / Expense / Neutral totals on the dashboard"
            />
          </>
        )}

        {/* Barcode (inventory only) */}
        {!isEvent && (
        <View style={styles.field}>
          <Text style={styles.label}>Barcode</Text>
          <TextInput
            style={styles.input}
            value={barcode}
            onChangeText={setBarcode}
            placeholder="e.g. SKU-001"
            placeholderTextColor={Theme.gray400}
            autoCapitalize="characters"
          />
        </View>
        )}

        {/* SKU (inventory only) */}
        {!isEvent && (
        <View style={styles.field}>
          <Text style={styles.label}>SKU</Text>
          <TextInput
            style={styles.input}
            value={sku}
            onChangeText={setSku}
            placeholder="Internal code"
            placeholderTextColor={Theme.gray400}
          />
        </View>
        )}

        {/* Price Row */}
        <View style={styles.row}>
          <View style={[styles.field, isEvent ? { flex: 1 } : { flex: 1, marginRight: 8 }]}>
            <Text style={styles.label}>{isEvent ? 'Amount (MWK) *' : 'Selling Price (MWK) *'}</Text>
            <TextInput
              style={styles.input}
              value={price}
              onChangeText={setPrice}
              placeholder="0"
              placeholderTextColor={Theme.gray400}
              keyboardType="numeric"
            />
          </View>
          {!isEvent && (
          <View style={[styles.field, { flex: 1, marginLeft: 8 }]}>
            <Text style={styles.label}>Cost Price (MWK)</Text>
            <TextInput
              style={styles.input}
              value={costPrice}
              onChangeText={setCostPrice}
              placeholder="0"
              placeholderTextColor={Theme.gray400}
              keyboardType="numeric"
            />
          </View>
          )}
        </View>

        {/* Stock Row (inventory only) */}
        {!isEvent && (
        <View style={styles.row}>
          <View style={[styles.field, { flex: 1, marginRight: 8 }]}>
            <Text style={styles.label}>Quantity</Text>
            <TextInput
              style={styles.input}
              value={quantity}
              onChangeText={setQuantity}
              placeholder="0"
              placeholderTextColor={Theme.gray400}
              keyboardType="numeric"
            />
          </View>
          <View style={[styles.field, { flex: 1, marginLeft: 8 }]}>
            <Text style={styles.label}>Unit</Text>
            <TextInput
              style={styles.input}
              value={unit}
              onChangeText={setUnit}
              placeholder="pairs"
              placeholderTextColor={Theme.gray400}
            />
          </View>
        </View>
        )}

        {/* Reorder Threshold (inventory only) */}
        {!isEvent && (
        <View style={styles.field}>
          <Text style={styles.label}>Low Stock Alert Threshold</Text>
          <TextInput
            style={styles.input}
            value={reorderThreshold}
            onChangeText={setReorderThreshold}
            placeholder="e.g. 10"
            placeholderTextColor={Theme.gray400}
            keyboardType="numeric"
          />
          <Text style={styles.hint}>Get notified when stock falls below this level</Text>
        </View>
        )}

        {/* Save Button */}
        <TouchableOpacity
          style={[styles.saveButtonFull, loading && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Package size={20} color="#fff" />
              <Text style={styles.saveButtonText}>
                {isEditing ? 'Update Item' : isScheduled ? 'Schedule Activity' : 'Add Item'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const makeStyles = () => StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.background },
  content: { padding: 16, paddingBottom: 40 },
  formShell: { alignSelf: 'center' },
  field: { marginBottom: 20 },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Theme.gray700,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: Theme.muted,
    color: Theme.foreground,
    fontSize: 15,
  },
  datePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: Theme.muted,
  },
  datePickerValue: {
    fontSize: 15,
    color: Theme.foreground,
  },
  datePickerWrap: {
    marginTop: 8,
  },
  datePickerDone: {
    alignSelf: 'flex-end',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  datePickerDoneText: {
    fontSize: 14,
    fontWeight: '600',
    color: Theme.primary,
  },
  hint: {
    fontSize: 12,
    color: Theme.gray500,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: Theme.radius,
    borderWidth: 1,
    borderColor: Theme.border,
    backgroundColor: Theme.muted,
  },
  chipActive: {
    backgroundColor: Theme.primaryLight,
    borderColor: Theme.primary,
  },
  chipText: {
    fontSize: 14,
    color: Theme.mutedForeground,
    fontWeight: '500',
  },
  chipTextActive: {
    color: Theme.primary,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
  },
  imagePickerBox: {
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    backgroundColor: Theme.muted,
    height: 180,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  imagePreview: { width: '100%', height: '100%' },
  imagePickerEmpty: { justifyContent: 'center', alignItems: 'center', gap: 8 },
  imagePickerHint: { fontSize: 13, color: Theme.gray500 },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    backgroundColor: Theme.muted,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  dropdownTriggerText: { flex: 1, fontSize: 15, color: Theme.mutedForeground },
  dropdownTriggerSelected: { color: Theme.foreground, fontWeight: '600' },
  dropdownPanel: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: Theme.radius,
    backgroundColor: Theme.background,
    overflow: 'hidden',
  },
  searchInput: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Theme.foreground,
    borderBottomWidth: 1,
    borderBottomColor: Theme.border,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Theme.border,
  },
  optionRowActive: { backgroundColor: Theme.primaryLight },
  optionLabel: { fontSize: 14, color: Theme.foreground, fontWeight: '500' },
  optionLabelSelected: { color: Theme.primary, fontWeight: '600' },
  emptyOptions: { padding: 14, fontSize: 13, color: Theme.mutedForeground, textAlign: 'center' },
  createCategoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: Theme.muted,
  },
  createCategoryText: { color: Theme.primary, fontWeight: '600', fontSize: 14 },
  saveButtonFull: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.primary,
    paddingVertical: 16,
    borderRadius: Theme.radius,
    gap: 8,
    marginTop: 8,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});
