<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { t } from '@/utils/i18n';
import type { PriceWatchTarget } from '@/utils/market-analytics/price-watch';
import type { PriceWatchBookmark } from '../price-watch-workspace/host';
import { sourceLabel } from '../format';

/**
 * 挑一個已存書籤或貼上官方市集搜尋網址建立追蹤；網址即時解析，看得到要凍結的是哪個伺服器與聯盟。
 * 挑書籤只是幫忙填網址與名稱，建立時一樣凍結當下的網址。
 */
const { parseUrl, bookmarks } = defineProps<{
  parseUrl: (url: string) => PriceWatchTarget | undefined;
  bookmarks: readonly PriceWatchBookmark[];
}>();
const emit = defineEmits<{
  submit: [target: PriceWatchTarget, label: string];
  cancel: [];
}>();

const url = shallowRef('');
const label = shallowRef('');
const target = computed(() => (url.value.trim() ? parseUrl(url.value) : undefined));
const invalid = computed(() => url.value.trim() !== '' && !target.value);

const bookmarkKey = (bookmark: PriceWatchBookmark) => `${bookmark.gameVersion}:${bookmark.id}`;
const versionLabel = (bookmark: PriceWatchBookmark) =>
  t(
    bookmark.gameVersion === 'poe2'
      ? 'marketAnalytics.version.poe2'
      : 'marketAnalytics.version.poe1',
  );
const onBookmark = (key: unknown) => {
  const bookmark = bookmarks.find((entry) => bookmarkKey(entry) === key);
  if (!bookmark) return;
  url.value = bookmark.url;
  label.value = bookmark.name;
};

const onSubmit = () => {
  if (target.value) emit('submit', target.value, label.value);
};
</script>

<template>
  <form
    class="flex flex-col gap-[var(--pxd-space-sm)] border-b border-border bg-muted/30 px-[var(--pxd-space-xl)] py-[var(--pxd-space-md)]"
    data-ma-pw-add-form
    @submit.prevent="onSubmit"
  >
    <div v-if="bookmarks.length > 0" class="flex flex-col gap-[var(--pxd-space-xs)]">
      <span class="font-medium">{{ t('marketAnalytics.priceWatch.add.bookmark') }}</span>
      <Select @update:model-value="onBookmark">
        <SelectTrigger
          size="sm"
          class="w-full max-w-[480px]"
          data-ma-pw-add-bookmark
          :aria-label="t('marketAnalytics.priceWatch.add.bookmark')"
        >
          <SelectValue :placeholder="t('marketAnalytics.priceWatch.add.bookmarkPlaceholder')" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="bookmark in bookmarks"
            :key="bookmarkKey(bookmark)"
            :value="bookmarkKey(bookmark)"
          >
            {{ bookmark.name }}
            <span class="text-muted-foreground">· {{ versionLabel(bookmark) }}</span>
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
    <label class="flex flex-col gap-[var(--pxd-space-xs)]">
      <span class="font-medium">{{ t('marketAnalytics.priceWatch.add.url') }}</span>
      <Input
        v-model="url"
        size="sm"
        placeholder="https://www.pathofexile.com/trade/search/…"
        data-ma-pw-add-url
      />
    </label>
    <p
      v-if="invalid"
      class="m-0 text-[length:var(--pxd-font-caption)] text-destructive"
      data-ma-pw-add-invalid
    >
      {{ t('marketAnalytics.priceWatch.invalidUrl') }}
    </p>
    <p
      v-else-if="target"
      class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground"
      data-ma-pw-add-target
    >
      {{
        t('marketAnalytics.priceWatch.meta', { source: sourceLabel(target), league: target.league })
      }}
    </p>
    <label class="flex flex-col gap-[var(--pxd-space-xs)]">
      <span class="font-medium">{{ t('marketAnalytics.priceWatch.add.label') }}</span>
      <Input
        v-model="label"
        size="sm"
        maxlength="120"
        :placeholder="t('marketAnalytics.priceWatch.add.labelPlaceholder')"
        data-ma-pw-add-label
      />
    </label>
    <p class="m-0 text-[length:var(--pxd-font-caption)] text-muted-foreground">
      {{ t('marketAnalytics.priceWatch.add.hint') }}
    </p>
    <div class="flex gap-[var(--pxd-space-sm)]">
      <Button type="submit" size="sm" :disabled="!target" data-ma-pw-add-submit>
        {{ t('marketAnalytics.priceWatch.add.submit') }}
      </Button>
      <Button type="button" variant="outline" size="sm" @click="emit('cancel')">
        {{ t('marketAnalytics.priceWatch.add.cancel') }}
      </Button>
    </div>
  </form>
</template>
