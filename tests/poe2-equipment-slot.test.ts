import { describe, expect, it } from 'vitest';
import { resolveEquipmentSlot } from '@/utils/poe2-item-normalizer';

describe('resolveEquipmentSlot (PoE 2 1.0 fallback)', () => {
  it('classifies TrapTool weapons as two_hand_weapon via category or baseType without icon', () => {
    expect(resolveEquipmentSlot({ category: { weapons: ['trap'] } })).toBe('two_hand_weapon');
    expect(resolveEquipmentSlot({ baseType: 'Basket Trap' })).toBe('two_hand_weapon');
  });

  it('classifies Targe shields as offhand via baseType without icon', () => {
    expect(resolveEquipmentSlot({ baseType: 'Hardwood Targe' })).toBe('offhand');
  });
});
