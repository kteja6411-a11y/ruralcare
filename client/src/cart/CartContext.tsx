import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { MedicineItem, PrescriptionItemRow } from '../api/client';

export interface CartItem {
  medicineId: string;
  brandName: string;
  saltComposition: string;
  strength: string;
  dosageForm: string;
  priceInr: number;
  requiresPrescription: boolean;
  quantity: number;
}

interface CartState {
  items: CartItem[];
  linkedPrescriptionId: string | null;
}

const STORAGE_KEY = 'ruralcare_cart';

interface CartContextValue {
  items: CartItem[];
  linkedPrescriptionId: string | null;
  itemCount: number;
  estimatedSubtotal: number;
  hasRxItem: boolean;
  addMedicine: (med: MedicineItem) => void;
  loadFromPrescription: (rxId: string, rxItems: PrescriptionItemRow[]) => void;
  updateQuantity: (medicineId: string, quantity: number) => void;
  removeItem: (medicineId: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<CartState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CartState;
        if (Array.isArray(parsed.items)) return parsed;
      }
    } catch {
      // ignore storage parse failure
    }
    return { items: [], linkedPrescriptionId: null };
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const addMedicine = useCallback((med: MedicineItem) => {
    if (med.is_blocked_controlled) return;
    setState((prev) => {
      const existing = prev.items.find((i) => i.medicineId === med.id);
      const nextItems = existing
        ? prev.items.map((i) =>
            i.medicineId === med.id ? { ...i, quantity: Math.min(50, i.quantity + 1) } : i
          )
        : [
            ...prev.items,
            {
              medicineId: med.id,
              brandName: med.brand_name,
              saltComposition: med.salt_composition,
              strength: med.strength,
              dosageForm: med.dosage_form,
              priceInr: Number(med.price_inr),
              requiresPrescription: med.requires_prescription,
              quantity: 1
            }
          ];
      return { ...prev, items: nextItems };
    });
  }, []);

  const loadFromPrescription = useCallback((rxId: string, rxItems: PrescriptionItemRow[]) => {
    const mapped: CartItem[] = rxItems.map((row) => ({
      medicineId: row.medicine_id,
      brandName: row.medicine_name_snapshot,
      saltComposition: row.salt_snapshot,
      strength: row.strength_snapshot,
      dosageForm: row.dosage_form_snapshot,
      priceInr: Number(row.price_inr),
      requiresPrescription: row.requires_prescription,
      quantity: Math.max(1, Math.min(50, row.quantity))
    }));
    setState({ items: mapped, linkedPrescriptionId: rxId });
  }, []);

  const updateQuantity = useCallback((medicineId: string, quantity: number) => {
    if (quantity <= 0) {
      setState((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.medicineId !== medicineId)
      }));
      return;
    }
    setState((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.medicineId === medicineId ? { ...i, quantity: Math.min(50, quantity) } : i
      )
    }));
  }, []);

  const removeItem = useCallback((medicineId: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.medicineId !== medicineId)
    }));
  }, []);

  const clearCart = useCallback(() => {
    setState({ items: [], linkedPrescriptionId: null });
  }, []);

  const itemCount = state.items.reduce((sum, i) => sum + i.quantity, 0);
  const estimatedSubtotal = state.items.reduce((sum, i) => sum + i.priceInr * i.quantity, 0);
  const hasRxItem = state.items.some((i) => i.requiresPrescription);

  return (
    <CartContext.Provider
      value={{
        items: state.items,
        linkedPrescriptionId: state.linkedPrescriptionId,
        itemCount,
        estimatedSubtotal,
        hasRxItem,
        addMedicine,
        loadFromPrescription,
        updateQuantity,
        removeItem,
        clearCart
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
