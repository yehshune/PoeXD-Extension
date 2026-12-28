<script setup lang="ts">
/** 設定目錄下方的頁尾：改版資訊、問題回報與支持開發。都是外部連結，外觀比設定分類輕 */
import { computed } from 'vue';
import { ExternalLink, Heart, MessageCircle, Newspaper } from '@lucide/vue';
import BrandIcon from '@/components/ui/BrandIcon.vue';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { t } from '@/utils/i18n';
import {
  DISCORD_INVITE_URL,
  ISSUES_PAGE_URL,
  RELEASES_PAGE_URL,
  SUPPORT_PAGE_URL,
} from '@/utils/support-links';
import { normalizeSettingsQuery, useSettingsSection } from './settings-search';

const { browsing } = defineProps<{
  /** 正在看目錄；搜尋時改由是否符合決定顯示 */
  browsing: boolean;
}>();

const appVersion = (() => {
  try {
    return `v${chrome.runtime.getManifest().version}`;
  } catch {
    // 擴充更新後，舊分頁的 runtime 已失效
    return '';
  }
})();

const { visible, query } = useSettingsSection(() => [
  t('tools.about.title'),
  t('tools.about.keywords'),
  t('tools.releases.title'),
  t('tools.community.title'),
  t('tools.support.title'),
  appVersion,
]);
const shown = computed(() =>
  normalizeSettingsQuery(query.value) === '' ? browsing : visible.value,
);

const communityLinks = [
  ...(DISCORD_INVITE_URL
    ? [{ id: 'discord', icon: 'discord', label: 'Discord', href: DISCORD_INVITE_URL } as const]
    : []),
  { id: 'github-issues', icon: 'github', label: 'GitHub', href: ISSUES_PAGE_URL } as const,
];

const ROW_CLASS =
  'flex min-h-[var(--control-height-default,32px)] min-w-0 flex-wrap items-center gap-x-[var(--pxd-space-lg)] gap-y-[var(--pxd-space-xs)] rounded-sm px-[var(--pxd-space-lg)] text-[length:var(--pxd-font-secondary)] text-muted-foreground';
const LINK_ROW_CLASS = `${ROW_CLASS} no-underline transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring`;
const ICON_CLASS = 'size-[var(--control-icon-lg,18px)] shrink-0';
</script>

<template>
  <section
    v-show="shown"
    data-settings-about
    :aria-label="t('tools.about.title')"
    class="flex flex-col gap-[2px]"
  >
    <a
      :href="RELEASES_PAGE_URL"
      data-releases-link="github-releases"
      target="_blank"
      rel="noopener noreferrer"
      :class="LINK_ROW_CLASS"
    >
      <Newspaper :class="ICON_CLASS" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ t('tools.releases.title') }}</span>
      <span class="text-[length:var(--pxd-font-caption)] tabular-nums">{{ appVersion }}</span>
      <ExternalLink class="size-[var(--control-icon-sm,14px)] shrink-0" aria-hidden="true" />
    </a>

    <div data-community-section :class="ROW_CLASS">
      <MessageCircle :class="ICON_CLASS" aria-hidden="true" />
      <span class="min-w-max flex-1">{{ t('tools.community.title') }}</span>
      <span class="ml-auto flex flex-wrap justify-end gap-[var(--pxd-space-xs)]">
        <a
          v-for="link in communityLinks"
          :key="link.id"
          :href="link.href"
          :data-community-link="link.id"
          target="_blank"
          rel="noopener noreferrer"
          :class="
            cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'px-[var(--pxd-space-sm)]')
          "
        >
          <BrandIcon :name="link.icon" />
          {{ link.label }}
        </a>
      </span>
    </div>

    <a
      :href="SUPPORT_PAGE_URL"
      data-support-link="support-page"
      target="_blank"
      rel="noopener noreferrer"
      :class="LINK_ROW_CLASS"
    >
      <Heart :class="[ICON_CLASS, 'text-primary']" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ t('tools.support.title') }}</span>
      <ExternalLink class="size-[var(--control-icon-sm,14px)] shrink-0" aria-hidden="true" />
    </a>
  </section>
</template>
