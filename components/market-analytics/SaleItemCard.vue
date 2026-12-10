<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/utils/i18n';
import type { SaleRecord } from '@/utils/market-analytics/sale-record';
import type { SaleTextLocalizer } from '@/utils/market-analytics/sale-text-localizer';
import { buildSaleItemView, type SaleItemRarity } from './sale-item-view';

/**
 * 官方出售紀錄樣式的物品卡：稀有度色的置中標題、細分隔線、屬性與各類詞綴依官方配色。
 * 這頁拿不到官方市集 CSS，所以用擴充自己的稀有度與詞綴色票重現。
 */
const props = defineProps<{ record: SaleRecord; localizer: SaleTextLocalizer }>();

const view = computed(() => buildSaleItemView(props.record.item, props.localizer));

const RARITY_COLOR: Readonly<Record<SaleItemRarity, string>> = {
  normal: 'var(--foreground)',
  magic: 'var(--pxd-rarity-magic)',
  rare: 'var(--pxd-rarity-rare)',
  unique: 'var(--pxd-rarity-unique)',
  gem: 'var(--pxd-rarity-gem)',
  currency: 'var(--pxd-rarity-currency)',
};
const MOD_COLOR: Readonly<Record<string, string>> = {
  implicit: 'var(--pxd-stat-implicit)',
  enchant: 'var(--pxd-stat-enchant)',
  rune: 'var(--pxd-stat-rune)',
  scourge: 'var(--pxd-stat-scourge)',
  fractured: 'var(--pxd-stat-fractured)',
  crafted: 'var(--pxd-stat-crafted)',
  desecrated: 'var(--pxd-stat-desecrated)',
  crucible: 'var(--pxd-stat-crucible)',
  veiled: 'var(--pxd-stat-veiled)',
  sanctum: 'var(--pxd-stat-sanctum)',
};
const accent = computed(() => RARITY_COLOR[view.value.rarity]);
const modColor = (category: string) => MOD_COLOR[category] ?? 'var(--pxd-rarity-magic)';
const sections = computed(() => {
  const list: Array<'properties' | 'level' | 'mods'> = [];
  if (view.value.properties.length > 0) list.push('properties');
  if (view.value.itemLevel !== undefined) list.push('level');
  if (view.value.mods.length > 0 || view.value.corrupted) list.push('mods');
  return list;
});
</script>

<template>
  <div
    data-ma-item-card
    class="w-[360px] max-w-full border bg-[oklch(0.13_0.005_60)] text-center text-[length:var(--pxd-font-secondary)] leading-snug text-muted-foreground"
    :style="{ borderColor: `color-mix(in oklch, ${accent} 45%, transparent)` }"
  >
    <header
      class="flex flex-col items-center gap-[var(--pxd-space-xs)] border-b px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)]"
      :style="{
        color: accent,
        borderColor: `color-mix(in oklch, ${accent} 35%, transparent)`,
        background: `color-mix(in oklch, ${accent} 10%, transparent)`,
      }"
    >
      <img
        v-if="view.icon"
        :src="view.icon"
        alt=""
        class="max-h-[96px] max-w-[96px] object-contain"
        referrerpolicy="no-referrer"
        draggable="false"
      />
      <span v-if="view.name" class="text-[length:var(--pxd-font-body)] font-medium">{{
        view.name
      }}</span>
      <span class="text-[length:var(--pxd-font-body)] font-medium">{{ view.typeLine }}</span>
    </header>
    <template v-for="(section, index) in sections" :key="section">
      <div
        v-if="index > 0"
        class="mx-auto h-px w-4/5"
        :style="{ background: `color-mix(in oklch, ${accent} 30%, transparent)` }"
      />
      <div class="px-[var(--pxd-space-lg)] py-[var(--pxd-space-sm)]">
        <template v-if="section === 'properties'">
          <div v-for="(property, row) in view.properties" :key="row">
            <span>{{ property.label }}</span
            ><template v-if="property.values.length > 0"
              >:
              <span
                v-for="(value, column) in property.values"
                :key="column"
                :class="value.augmented ? 'text-[var(--pxd-rarity-magic)]' : 'text-foreground'"
                >{{ column > 0 ? ', ' : '' }}{{ value.text }}</span
              ></template
            >
          </div>
        </template>
        <div v-else-if="section === 'level'">
          {{ t('marketAnalytics.item.itemLevel', { level: view.itemLevel ?? 0 }) }}
        </div>
        <template v-else>
          <div
            v-for="group in view.mods"
            :key="group.category"
            :data-ma-mod-category="group.category"
            class="py-[2px]"
            :style="{ color: modColor(group.category) }"
          >
            <div v-for="(line, row) in group.lines" :key="row">{{ line }}</div>
          </div>
          <div v-if="view.corrupted" class="pt-[var(--pxd-space-xs)] text-[var(--pxd-corrupted)]">
            {{ t('marketAnalytics.item.corrupted') }}
          </div>
        </template>
      </div>
    </template>
  </div>
</template>
