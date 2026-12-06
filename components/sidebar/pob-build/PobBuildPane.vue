<template>
  <SidebarPane data-pane="pob-build" class="pob-build-pane">
    <template #fixed>
      <div
        class="flex items-center gap-[var(--pxd-space-sm)] pb-[var(--pxd-space-md)] w-full max-w-full min-w-0"
      >
        <Button
          variant="default"
          size="sm"
          class="min-w-0 flex-1 font-bold"
          data-pob-build-add
          :title="t('pobBuild.addBuildBtn')"
          @click="openImportDialog"
        >
          <Plus />
          <span class="pxd-toolbar-btn-text truncate">{{ t('pobBuild.addBuildBtn') }}</span>
        </Button>

        <Button
          variant="outline"
          size="sm"
          class="font-bold shrink-0"
          data-pob-build-collapse-all
          :disabled="!hasExpandedBuild || isFiltering"
          :title="t('common.collapseAll')"
          @click="collapseAll"
        >
          <ChevronsDownUp />
          <span class="pxd-toolbar-btn-text truncate">
            {{ t('common.collapseAll') }}
          </span>
        </Button>

        <Button
          :variant="isSearchVisible ? 'default' : 'outline'"
          size="icon-sm"
          class="shrink-0"
          data-pob-build-search-toggle
          :disabled="builds.length === 0 && !isSearchVisible"
          :title="isSearchVisible ? t('bookmark.search.closeTooltip') : t('pobBuild.searchTooltip')"
          @click="toggleSearch"
        >
          <Search />
        </Button>
      </div>

      <Separator class="mb-[var(--pxd-space-md)]" />

      <div v-if="isSearchVisible" class="relative mb-[var(--pxd-space-md)] flex items-center">
        <Search
          class="pointer-events-none absolute left-[var(--input-padding-x-sm)] size-[var(--control-icon-sm,14px)] text-muted-foreground"
        />
        <Input
          ref="searchInputRef"
          v-model="searchQuery"
          size="sm"
          :placeholder="t('pobBuild.searchPlaceholder')"
          class="w-full pl-[calc(var(--input-padding-x-sm)+var(--control-icon-sm,14px)+var(--pxd-space-sm))] pr-[calc(var(--control-height-sm)+var(--pxd-space-xs))]"
          data-pob-build-filter
          @keydown.esc="runIfNotComposing($event, closeSearch, { stop: true, prevent: true })"
        />
        <Button
          v-if="searchQuery"
          variant="ghost"
          size="icon-sm"
          class="absolute right-[var(--pxd-space-xs)]"
          :title="t('common.clearSearch')"
          @click="searchQuery = ''"
        >
          <X />
        </Button>
      </div>

      <div
        v-if="errorKey && !isImportOpen"
        role="alert"
        data-pob-build-error
        class="mb-[var(--pxd-space-md)] rounded-md border border-destructive/40 bg-destructive/10 px-[var(--pxd-space-md)] py-[var(--pxd-space-xs)] text-[length:var(--pxd-font-secondary)] text-destructive"
      >
        {{ t(errorKey) }}
      </div>
    </template>

    <template #scroll>
      <div
        v-if="isLoading && builds.length === 0"
        data-pob-build-loading
        role="status"
        class="flex flex-col items-center justify-center gap-[var(--pxd-space-sm)] px-[var(--pxd-space-md)] py-[var(--pxd-space-2xl)] text-center text-[length:var(--pxd-font-secondary)] text-muted-foreground"
      >
        <Loader2 class="size-5 animate-spin opacity-60" aria-hidden="true" />
        <p class="m-0 leading-relaxed">{{ t('pobBuild.loading') }}</p>
      </div>

      <SidebarEmptyState
        v-else-if="builds.length === 0"
        :message="t('pobBuild.description')"
        data-pob-build-empty-state
      >
        <template #icon><ShoppingCart /></template>
        <template #actions>
          <Button
            variant="default"
            size="sm"
            class="font-bold"
            data-pob-build-empty-import
            @click="openImportDialog"
          >
            <Plus />
            <span class="ml-1.5">{{ t('pobBuild.addBuildBtn') }}</span>
          </Button>
        </template>
      </SidebarEmptyState>

      <SidebarFilterEmptyState
        v-else-if="visibleBuilds.length === 0"
        data-pob-build-no-match
        mode="search"
        :message="t('pobBuild.noMatch', { query: searchQuery.trim() })"
        @reset="searchQuery = ''"
      />

      <div v-else class="flex flex-col gap-[var(--pxd-bookmark-tree-gap)]">
        <section
          v-for="build in visibleBuilds"
          :key="build.id"
          class="rounded-md border border-border bg-card overflow-hidden"
          data-pob-build
        >
          <header
            class="group relative flex items-center justify-between gap-[var(--pxd-space-sm)] cursor-pointer select-none border-0 border-solid border-l-2 border-l-primary bg-card hover:bg-muted/50 has-[[data-state=open]]:bg-muted/50 py-[var(--pxd-bookmark-folder-header-padding-y)] px-[var(--pxd-space-lg)]"
            :class="{ 'border-b border-border': !build.collapsed || isFiltering }"
            @click="toggleCollapsed(build.id)"
          >
            <div class="flex min-w-0 flex-1 items-center gap-[var(--pxd-space-sm)]">
              <button
                type="button"
                data-pob-build-toggle
                class="inline-flex shrink-0 items-center justify-center border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground cursor-pointer"
                :aria-expanded="!build.collapsed || isFiltering"
                :aria-label="t('pobBuild.toggleGroupAria', { name: build.name })"
                @click.stop="toggleCollapsed(build.id)"
              >
                <ChevronDown
                  class="size-[var(--control-icon-sm,14px)] transition-transform duration-200"
                  :class="{ '-rotate-90': build.collapsed && !isFiltering }"
                />
              </button>

              <FolderIcon v-if="build.icon" :icon="build.icon" data-pob-build-icon />

              <Input
                v-if="renamingId === build.id"
                :ref="focusRenameInput"
                v-model="renameInput"
                data-pob-build-rename-input
                size="sm"
                :maxlength="NAME_MAX_LENGTH"
                class="w-full min-w-0"
                @keydown.enter="
                  runIfNotComposing($event, () => commitRename(build.id), { prevent: true })
                "
                @keydown.esc="runIfNotComposing($event, cancelRename, { prevent: true })"
                @blur="commitRename(build.id)"
                @click.stop
              />
              <template v-else>
                <span
                  class="min-w-0 flex-1 truncate text-[length:var(--pxd-font-section-title)] font-bold text-foreground"
                  data-pob-build-name
                  :title="build.name"
                >
                  {{ build.name }}
                </span>

                <EyeOff
                  v-if="build.hideDone"
                  data-pob-build-hide-done-indicator
                  class="size-[var(--control-icon-sm,14px)] shrink-0 text-primary group-hover:hidden"
                  :class="{ hidden: isHeaderActive(build.id) }"
                  :aria-label="t('pobBuild.hideDoneOn')"
                />
                <span
                  class="shrink-0 text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums group-hover:hidden"
                  :class="{ hidden: isHeaderActive(build.id) }"
                  data-pob-build-progress
                  :title="
                    t('pobBuild.progress', {
                      done: build.progress.done,
                      total: build.progress.total,
                    })
                  "
                >
                  {{ build.progress.done }}/{{ build.progress.total }}
                </span>
              </template>
            </div>

            <div
              v-if="renamingId !== build.id"
              :class="isHeaderActive(build.id) ? 'flex' : 'hidden group-hover:flex'"
              class="-my-[var(--pxd-bookmark-folder-header-padding-y)] shrink-0 items-center"
              @click.stop
            >
              <Button
                :variant="build.hideDone ? 'secondary' : 'ghost'"
                size="icon-sm"
                data-pob-build-hide-done
                :aria-pressed="build.hideDone"
                :title="t(build.hideDone ? 'pobBuild.showDone' : 'pobBuild.hideDone')"
                :aria-label="t(build.hideDone ? 'pobBuild.showDone' : 'pobBuild.hideDone')"
                @click.stop="setHideDone(build.id, !build.hideDone)"
              >
                <EyeOff v-if="build.hideDone" />
                <Eye v-else />
              </Button>
              <PobBuildSearchSettings
                :open="isSettingsOpen(build.id)"
                :build-name="build.name"
                :defaults="build.searchDefaults"
                @update:open="(open) => setSettingsOpen(build.id, open)"
                @change="(defaults) => setSearchDefaults(build.id, defaults)"
              />
              <DropdownMenu
                :open="isBuildMenuOpen(build.id)"
                @update:open="(open) => setBuildMenuOpen(build.id, open)"
              >
                <DropdownMenuTrigger as-child>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    data-pob-build-menu
                    :title="t('common.moreActions')"
                    :aria-label="t('common.moreActions')"
                    @click.stop
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  v-if="isBuildMenuOpen(build.id)"
                  align="end"
                  @close-auto-focus="
                    (e) => {
                      if (renamingId) e.preventDefault();
                    }
                  "
                >
                  <DropdownMenuItem data-pob-build-update-code @click="openUpdateDialog(build)">
                    <RefreshCw class="text-muted-foreground" />
                    {{ t('pobBuild.updateCodeTitle') }}
                  </DropdownMenuItem>
                  <DropdownMenuItem data-pob-build-rename @click="startRename(build)">
                    <Pencil class="text-muted-foreground" />
                    {{ t('common.rename') }}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    data-pob-build-delete
                    @click="confirmDeleteBuild(build)"
                  >
                    <Trash2 class="text-destructive" />
                    {{ t('pobBuild.deleteBuildTitle') }}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <template v-if="!build.collapsed || isFiltering">
            <div
              v-if="
                !isFiltering &&
                (build.itemSetOptions.length > 1 ||
                  showSkillSets(build) ||
                  build.removedCount > 0 ||
                  buildCategories(build).length > 1 ||
                  hasEquipment(build))
              "
              class="flex flex-col gap-[var(--pxd-space-sm)] border-b border-border bg-muted/20 px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)]"
            >
              <div
                v-if="hasEquipment(build)"
                class="flex items-center justify-between gap-[var(--pxd-space-md)]"
              >
                <span
                  class="shrink-0 text-[length:var(--pxd-font-secondary)] text-muted-foreground"
                >
                  {{ t('pobBuild.view.label') }}
                </span>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  class="w-[62%]"
                  data-pob-build-view
                  :model-value="viewMode(build)"
                  @update:model-value="(value) => setViewMode(build.id, value)"
                >
                  <ToggleGroupItem
                    v-for="mode in VIEW_MODES"
                    :key="mode"
                    :value="mode"
                    class="flex-1"
                    :data-pob-build-view-option="mode"
                  >
                    {{ t(mode === 'gear' ? 'pobBuild.view.gear' : 'pobBuild.view.list') }}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              <div
                v-if="build.itemSetOptions.length > 1"
                class="flex items-center justify-between gap-[var(--pxd-space-md)]"
              >
                <span
                  class="shrink-0 text-[length:var(--pxd-font-secondary)] text-muted-foreground"
                >
                  {{ t('pobBuild.itemSetLabel') }}
                </span>
                <Select
                  :model-value="build.itemSetId"
                  @update:model-value="(value) => selectItemSet(build.id, String(value))"
                >
                  <SelectTrigger size="sm" class="w-[62%] min-w-0" data-pob-build-item-set>
                    <SelectValue>{{
                      activeSetLabel(build.itemSetOptions, build.itemSetId)
                    }}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem
                      v-for="option in build.itemSetOptions"
                      :key="option.id"
                      :value="option.id"
                    >
                      {{ setLabel(option) }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div
                v-if="showSkillSets(build)"
                class="flex items-center justify-between gap-[var(--pxd-space-md)]"
              >
                <span
                  class="shrink-0 text-[length:var(--pxd-font-secondary)] text-muted-foreground"
                >
                  {{ t('pobBuild.skillSetLabel') }}
                </span>
                <Select
                  :model-value="build.skillSetId"
                  @update:model-value="(value) => selectSkillSet(build.id, String(value))"
                >
                  <SelectTrigger size="sm" class="w-[62%] min-w-0" data-pob-build-skill-set>
                    <SelectValue>{{
                      activeSetLabel(build.skillSetOptions, build.skillSetId)
                    }}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem
                      v-for="option in build.skillSetOptions"
                      :key="option.id"
                      :value="option.id"
                    >
                      {{ setLabel(option) }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div v-if="build.removedCount > 0" class="flex items-center">
                <Button
                  variant="link"
                  size="sm"
                  data-pob-build-restore-removed
                  class="ml-auto h-auto p-0 text-[length:var(--pxd-font-secondary)]"
                  @click="restoreRemoved(build.id)"
                >
                  {{ t('pobBuild.restoreRemoved', { count: build.removedCount }) }}
                </Button>
              </div>

              <div
                v-if="buildCategories(build).length > 1 && !isGearView(build)"
                data-pob-build-category-filter
                class="flex flex-wrap items-center gap-[var(--pxd-space-xs)]"
              >
                <button
                  v-for="cat in ['all', ...buildCategories(build)] as const"
                  :key="cat"
                  type="button"
                  :data-pob-build-category="cat"
                  :aria-pressed="activeCategory(build) === cat"
                  class="inline-flex cursor-pointer items-center rounded-sm border px-[var(--pxd-space-sm)] py-[1px] text-[length:var(--pxd-font-caption)] font-medium transition-colors"
                  :class="
                    activeCategory(build) === cat
                      ? 'border-primary/50 bg-primary/15 text-primary'
                      : 'border-border bg-background/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  "
                  @click="setActiveCategory(build.id, cat)"
                >
                  {{ categoryLabel(cat) }}
                </button>
              </div>
            </div>

            <PobGearView
              v-if="isGearView(build)"
              :rows="equipmentRows(build)"
              :active-key="pinnedPreviewKey(build.id)"
              :reveal-sockets="isAltHeld"
              @select="(row, event) => handleGearSelect(build.id, row, event)"
              @hover="(row, event) => hoverPreview(build.id, row, event)"
              @leave="leavePreviewTrigger"
              @toggle-done="(key) => toggleDone(build.id, key)"
              @select-content="(content, event) => selectSocketContent(build, content, event)"
              @weapon-set-change="closePreview"
            />

            <p
              v-if="listGroups(build).length === 0 && !isGearView(build)"
              class="m-0 bg-card px-[var(--pxd-space-md)] py-[var(--pxd-space-lg)] text-center text-[length:var(--pxd-font-secondary)] text-muted-foreground"
              data-pob-build-empty
            >
              {{
                build.hideDone && build.progress.done > 0
                  ? t('pobBuild.allDoneHidden', { count: build.progress.done })
                  : t('pobBuild.empty')
              }}
            </p>

            <section
              v-for="group in listGroups(build)"
              :key="group.id"
              class="flex flex-col bg-card border-b border-border last:border-b-0"
              :data-pob-build-group="group.kind"
              :data-pob-build-group-id="group.id"
            >
              <h4
                role="button"
                tabindex="0"
                data-pob-build-group-toggle
                :aria-expanded="!isGroupCollapsed(build, group.id)"
                :aria-label="t('pobBuild.toggleGroupAria', { name: groupTitle(group) })"
                :class="{ 'border-b border-border': !isGroupCollapsed(build, group.id) }"
                class="m-0 flex cursor-pointer items-center justify-between gap-[var(--pxd-space-sm)] bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] hover:bg-[color-mix(in_srgb,var(--muted)_55%,var(--card))] px-[var(--pxd-space-md)] py-[var(--pxd-space-sm)] text-[length:var(--pxd-font-body)] font-bold text-foreground select-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                @click="toggleGroupCollapsed(build.id, group.id)"
                @keydown.enter.prevent="toggleGroupCollapsed(build.id, group.id)"
                @keydown.space.prevent="toggleGroupCollapsed(build.id, group.id)"
              >
                <span class="min-w-0 truncate">{{ groupTitle(group) }}</span>
                <span
                  class="inline-flex shrink-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] font-semibold tabular-nums"
                  :class="isGroupAllDone(group) ? 'text-primary' : 'text-muted-foreground'"
                  data-pob-build-group-count
                >
                  <span>{{ groupCountLabel(group) }}</span>
                  <ChevronDown
                    class="size-[var(--control-icon-sm,14px)] transition-transform duration-150"
                    :class="{ '-rotate-90': isGroupCollapsed(build, group.id) }"
                    aria-hidden="true"
                  />
                </span>
              </h4>

              <template v-if="!isGroupCollapsed(build, group.id)">
                <template v-for="row in group.rows" :key="row.key">
                  <div
                    data-pob-build-row
                    :data-done="row.done ? 'true' : 'false'"
                    :data-preview="isPreviewPinned(build.id, row.key) ? 'true' : undefined"
                    :class="[
                      isPreviewPinned(build.id, row.key) ? SELECTED_ROW_CLASS : IDLE_ROW_CLASS,
                    ]"
                    class="group/row relative flex items-center gap-[var(--pxd-space-sm)] border-0 border-b border-border px-[var(--pxd-space-md)] py-[var(--pxd-bookmark-row-padding-y)] last:border-b-0 transition-colors"
                  >
                    <Checkbox
                      :model-value="row.done"
                      :aria-label="t('pobBuild.doneAria', { name: row.label })"
                      data-pob-build-done
                      @update:model-value="toggleDone(build.id, row.key)"
                    />

                    <span
                      :aria-hidden="row.icon ? undefined : 'true'"
                      :data-pob-build-icon-hover="row.icon ? '' : undefined"
                      :data-pob-build-icon-placeholder="row.icon ? undefined : ''"
                      class="flex size-[var(--control-height-sm)] shrink-0 items-center justify-center"
                      :class="{
                        'opacity-50': row.done,
                        'cursor-pointer': canPreview(row),
                        'rounded-sm border border-border bg-muted text-[length:var(--pxd-font-micro)] font-bold text-muted-foreground':
                          !row.icon,
                      }"
                      @click.stop="canPreview(row) && togglePreview(build.id, row.key, $event)"
                      @mouseenter="hoverPreview(build.id, row, $event)"
                      @mouseleave="leavePreviewTrigger"
                    >
                      <PobItemImage
                        v-if="row.icon"
                        data-pob-build-icon
                        class="max-h-full max-w-full object-contain"
                        :src="row.icon"
                        :layers="row.iconLayers"
                        :width="row.iconSize?.width"
                        :height="row.iconSize?.height"
                        :foulborn="row.foulborn && !row.iconFoulborn"
                      />
                      <template v-else>?</template>
                    </span>

                    <component
                      :is="canSearch(row) ? 'a' : 'button'"
                      :type="canSearch(row) ? undefined : 'button'"
                      :disabled="canSearch(row) ? undefined : true"
                      :href="canSearch(row) ? resolveSearchUrl(build.id, row) : undefined"
                      :tabindex="canSearch(row) ? 0 : undefined"
                      :draggable="canSearch(row) ? 'false' : undefined"
                      data-pob-build-search
                      class="flex min-h-[var(--control-height-sm)] min-w-0 flex-1 items-center justify-between gap-[var(--pxd-space-sm)] rounded-sm border-0 bg-transparent p-0 text-left text-[length:var(--pxd-font-body)] text-foreground no-underline cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      :class="{
                        'line-through opacity-50': row.done,
                        'opacity-60': !canSearch(row),
                      }"
                      :title="rowTooltip(row)"
                      @click.prevent="handleEntryPrimaryClick(build.id, row, $event)"
                      @auxclick="handleEntryAuxClick(build.id, row, $event)"
                      @keydown.enter.prevent="handleEntryPrimaryClick(build.id, row, $event)"
                      @keydown.space.prevent="toggleDone(build.id, row.key)"
                    >
                      <span class="flex min-w-0 items-baseline gap-[var(--pxd-space-xs)]">
                        <span class="min-w-0 truncate font-medium" :class="nameClass(row)">{{
                          row.label
                        }}</span>
                        <span
                          v-if="row.suffix"
                          data-pob-build-suffix
                          class="shrink-0 text-[length:var(--pxd-font-caption)] text-muted-foreground tabular-nums"
                          >{{ row.suffix }}</span
                        >
                        <span
                          v-if="row.foulborn"
                          data-pob-build-foulborn
                          class="shrink-0 text-[length:var(--pxd-font-caption)] font-semibold text-[var(--pxd-foulborn)]"
                          >{{ t('pobBuild.foulborn') }}</span
                        >
                        <span
                          v-if="row.corrupted"
                          data-pob-build-corrupted
                          class="shrink-0 text-[length:var(--pxd-font-caption)] font-semibold text-[var(--pxd-corrupted)]"
                          >{{ t('pobBuild.corrupted') }}</span
                        >
                        <span
                          v-if="row.searchCustomized"
                          data-pob-build-customized
                          role="img"
                          class="size-[6px] shrink-0 self-center rounded-full bg-primary"
                          :title="t('pobBuild.customizedTitle')"
                          :aria-label="t('pobBuild.customizedTitle')"
                        />
                      </span>
                      <span
                        class="flex shrink-0 items-center gap-[var(--pxd-space-xs)] text-[length:var(--pxd-font-caption)] text-muted-foreground group-hover/row:hidden"
                        :class="{ hidden: isMenuOpen(build.id, row.key) }"
                      >
                        <span>{{ rowDetail(row) }}</span>
                      </span>
                    </component>

                    <div
                      :class="
                        isMenuOpen(build.id, row.key) ? 'flex' : 'hidden group-hover/row:flex'
                      "
                      class="shrink-0 items-center gap-[var(--pxd-space-xs)]"
                    >
                      <Button
                        v-if="canSearch(row)"
                        variant="ghost"
                        size="icon-sm"
                        data-pob-build-open
                        :title="t('pobBuild.searchCurrentBtn')"
                        :aria-label="t('pobBuild.searchCurrentBtn')"
                        @click.stop="openSearch(build.id, row, 'current')"
                      >
                        <ArrowRight />
                      </Button>
                      <Button
                        v-if="canSearch(row)"
                        variant="ghost"
                        size="icon-sm"
                        data-pob-build-open-new-tab
                        :title="t('pobBuild.openNewTabTitle')"
                        :aria-label="t('pobBuild.openNewTabTitle')"
                        @click.stop="openSearch(build.id, row, 'new-tab')"
                      >
                        <ExternalLink />
                      </Button>
                      <DropdownMenu
                        :open="isMenuOpen(build.id, row.key)"
                        @update:open="(open) => setMenuOpen(build.id, row.key, open)"
                      >
                        <DropdownMenuTrigger as-child>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            data-pob-build-more
                            :title="t('common.moreActions')"
                            :aria-label="t('common.moreActions')"
                            @click.stop
                          >
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          v-if="isMenuOpen(build.id, row.key)"
                          align="end"
                          class="max-h-[min(calc(var(--pxd-menu-max-height,240px)_*_1.5),var(--reka-dropdown-menu-content-available-height,calc(100vh-32px)))]"
                        >
                          <DropdownMenuItem
                            v-if="liveSearchEnabled"
                            :disabled="!canSearch(row)"
                            data-pob-build-send-console
                            @click="sendToLiveSearch(build.id, row)"
                          >
                            <Send class="text-muted-foreground" />
                            {{ t('common.sendToConsole') }}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            :disabled="!canSearch(row)"
                            data-pob-build-open-live
                            @click="openLiveSearch(build.id, row)"
                          >
                            <Radio class="text-muted-foreground" />
                            {{ t('common.openLiveSearch') }}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            data-pob-build-save-current
                            @click="saveCurrentSearch(build.id, row)"
                          >
                            <Save class="text-muted-foreground" />
                            {{ t('pobBuild.saveCurrentSearch') }}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            v-if="row.searchCustomized"
                            data-pob-build-menu-reset
                            @click="resetSearch(build.id, row.key)"
                          >
                            <RotateCcw class="text-muted-foreground" />
                            {{ t('pobBuild.mods.reset') }}
                          </DropdownMenuItem>
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger
                              :disabled="!canSearch(row)"
                              data-pob-build-add-bookmark
                            >
                              <BookmarkPlus class="text-muted-foreground" />
                              {{ t('common.addToBookmarks') }}
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent
                              class="w-[var(--pxd-menu-sub-width,192px)] max-h-[min(var(--pxd-menu-sub-max-height,180px),var(--reka-dropdown-menu-content-available-height,calc(100vh-32px)))] overflow-y-auto pxd-scrollbar"
                            >
                              <DropdownMenuItem
                                data-pob-build-create-bookmark-folder
                                @click="addToNewBuildFolder(build.id, row)"
                              >
                                <FolderPlus class="shrink-0 text-muted-foreground" />
                                <span class="min-w-0 flex-1 truncate">{{
                                  t('pobBuild.createBuildFolder')
                                }}</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                v-if="bookmarkFolders === null"
                                disabled
                                class="text-muted-foreground"
                              >
                                {{ t('common.loading') }}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                v-else-if="bookmarkFolders.length === 0"
                                disabled
                                class="text-muted-foreground"
                              >
                                {{ t('pobBuild.noFolders') }}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                v-for="folder in bookmarkFolders ?? []"
                                :key="folder.id"
                                data-pob-build-bookmark-folder
                                @click="addToBookmarks(build.id, row, folder.id)"
                              >
                                <span
                                  v-if="getFolderItemIndentLevel(folder.depth) > 0"
                                  class="flex shrink-0 items-center -mr-[var(--control-gap-sm)]"
                                  aria-hidden="true"
                                >
                                  <span
                                    v-for="step in getFolderItemIndentLevel(folder.depth)"
                                    :key="step"
                                    class="w-[var(--pxd-space-md)] shrink-0"
                                  />
                                </span>
                                <FolderIcon :icon="folder.icon" :color="folder.color" />
                                <span class="min-w-0 flex-1 truncate">{{ folder.name }}</span>
                              </DropdownMenuItem>
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            data-pob-build-remove
                            @click="removeEntry(build.id, row.key)"
                          >
                            <Trash2 class="text-destructive" />
                            {{ t('pobBuild.removeTitle') }}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </template>
              </template>
            </section>
          </template>
        </section>
      </div>

      <p
        v-if="builds.length > 0"
        class="m-0 pt-[var(--pxd-space-md)] text-[length:var(--pxd-font-caption)] leading-relaxed text-muted-foreground"
      >
        {{ t('pobBuild.listHint') }}
      </p>

      <PobEntryPreviewPopover
        :open="isPreviewOpen"
        :pinned="previewPinned"
        :side="sidebarPosition === 'left' ? 'right' : 'left'"
        :reference="previewAnchor"
        :build-id="activePreview?.buildId ?? ''"
        :effective-row="activeEffectiveRow"
        :is-draft-modified="isActiveDraftModified"
        :row-detail-text="activePreview ? rowDetail(activePreview.row) : ''"
        :name-class="activePreview ? nameClass(activePreview.row) : ''"
        :search-defaults="activePreviewDefaults"
        @pointerdown="pinPreview"
        @focusin="pinPreview"
        @update:open="(open) => !open && closePreview()"
        @update-draft="updateActiveDraft"
        @save-draft="saveActiveDraft"
        @discard-draft="discardActiveDraft"
        @reset-search="
          () => activePreview && resetSearch(activePreview.buildId, activePreview.row.key)
        "
        @open-search="(mode, row) => activePreview && openSearch(activePreview.buildId, row, mode)"
      />

      <PobBuildImportDialog
        v-model:open="isImportOpen"
        :is-busy="isBusy"
        :error-key="errorKey"
        :mode="updateTarget ? 'update' : 'import'"
        :build-name="updateTarget?.name ?? ''"
        :preview-name="previewDefaultName"
        @submit="handleImport"
        @clear-error="clearError()"
        @open-permission="openSharePermissionPage"
      />
    </template>
  </SidebarPane>
</template>

<script lang="ts">
import { IDLE_ROW_CLASS, SELECTED_ROW_CLASS } from '../row-state-classes';
import {
  computed,
  defineComponent,
  nextTick,
  onMounted,
  onUnmounted,
  useTemplateRef,
  type PropType,
} from 'vue';
import { useModifierKeyHeld } from '../composables/useModifierKeyHeld';
import {
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  ChevronsDownUp,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  X,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import SidebarPane from '../layout/SidebarPane.vue';
import SidebarEmptyState from '../layout/SidebarEmptyState.vue';
import SidebarFilterEmptyState from '../layout/SidebarFilterEmptyState.vue';
import { rowAnchorFromEvent } from '../composables/useTradeSearchPreview';
import type { PreviewAnchor } from '../item-preview/preview-classes';
import { t, type I18nKey } from '@/utils/i18n';
import { runIfNotComposing } from '@/utils/ime';
import { POB_BUILD_NAME_MAX_LENGTH } from '@/utils/pob-build-store';
import type { ShoppingEntry } from '@/utils/pob-shopping-list';
import { getPreferences } from '@/utils/preferences';
import { getPoeVersion } from '@/utils/trade-context';
import FolderIcon from '../FolderIcon.vue';
import { getFolderItemIndentLevel } from '../bookmark-tree';
import PobBuildImportDialog from './PobBuildImportDialog.vue';
import PobBuildSearchSettings from './PobBuildSearchSettings.vue';
import PobEntryPreviewPopover from './PobEntryPreviewPopover.vue';
import PobGearView from './PobGearView.vue';
import PobItemImage from './PobItemImage.vue';
import { formatPobSlot } from './pob-slot-label';
import type {
  BuildView,
  SetOption,
  ShoppingGroup,
  ShoppingRow,
  SocketContent,
} from './pob-build-view';
import {
  formatPobRowDetail,
  usePobWorkspace,
  VIEW_MODES,
  type ShoppingCategory,
} from '../pob-workspace';

// 稀有度與技能寶石顏色統一引用 CSS 語意變數，自動隨明暗配色切換高對比色票
const RARITY_CLASSES: Readonly<Record<string, string>> = {
  UNIQUE: 'text-[var(--pxd-rarity-unique)]',
  RELIC: 'text-[var(--pxd-rarity-unique)]',
  RARE: 'text-[var(--pxd-rarity-rare)]',
  MAGIC: 'text-[var(--pxd-rarity-magic)]',
  NORMAL: 'text-foreground',
};
const GEM_CLASS = 'text-[var(--pxd-rarity-gem)]';
/** 預覽 Popover 的定位元素：清單的列或裝備欄的格子 */
const PREVIEW_ANCHOR = '[data-pob-build-row], [data-pob-build-gear-tile]';

export default defineComponent({
  name: 'PobBuildPane',
  props: {
    sidebarPosition: {
      type: String as PropType<'left' | 'right'>,
      default: 'left',
    },
    /** 此分頁是否正處於可見狀態（v-show 隱藏或側欄收合時為 false，停用全域 Alt 監聽） */
    active: {
      type: Boolean,
      default: true,
    },
  },
  components: {
    ArrowRight,
    BookmarkPlus,
    Button,
    Checkbox,
    ChevronDown,
    ChevronsDownUp,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
    Ellipsis,
    ExternalLink,
    Eye,
    EyeOff,
    FolderIcon,
    FolderPlus,
    Input,
    Loader2,
    Pencil,
    Plus,
    PobBuildImportDialog,
    PobBuildSearchSettings,
    PobEntryPreviewPopover,
    PobGearView,
    PobItemImage,
    ToggleGroup,
    ToggleGroupItem,
    Radio,
    RefreshCw,
    RotateCcw,
    Save,
    Search,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Send,
    Separator,
    ShoppingCart,
    SidebarEmptyState,
    SidebarFilterEmptyState,
    SidebarPane,
    Trash2,
    X,
  },
  setup(props) {
    const version = getPoeVersion();
    const workspace = usePobWorkspace<PreviewAnchor>({ version });
    const { builds, list, preview, editing, menus, actions } = workspace;
    const searchInputRef = useTemplateRef<InstanceType<typeof Input>>('searchInputRef');

    // 對話框與輸入框以 v-model 綁定，寫入一律經過 Workspace
    const searchQuery = computed({
      get: () => builds.search.query.value,
      set: (value: string) => builds.search.setQuery(value),
    });
    const renameInput = computed({
      get: () => editing.renameInput.value,
      set: (value: string) => editing.setRenameInput(value),
    });
    const isImportOpen = computed({
      get: () => editing.importDialog.isOpen.value,
      set: (open: boolean) => editing.importDialog.setOpen(open),
    });

    const showSkillSets = (build: BuildView) => build.skillSetOptions.length > 1;

    const setLabel = (option: SetOption): string =>
      option.title || t('pobBuild.unnamedSet', { n: option.position });

    const activeSetLabel = (options: readonly SetOption[], activeId: string): string => {
      const found = options.find((option) => option.id === activeId);
      return found ? setLabel(found) : '';
    };

    const categoryLabel = (category: ShoppingCategory): string => {
      const keys: Record<ShoppingCategory, I18nKey> = {
        all: 'pobBuild.category.all',
        gear: 'pobBuild.category.gear',
        flask: 'pobBuild.category.flask',
        jewel: 'pobBuild.category.jewel',
        gem: 'pobBuild.category.gem',
      };
      return t(keys[category]);
    };

    const groupDoneCount = (group: ShoppingGroup): number =>
      group.rows.filter((row) => row.done).length;

    const groupCountLabel = (group: ShoppingGroup): string => {
      const done = groupDoneCount(group);
      return done > 0 ? `${done}/${group.rows.length}` : String(group.rows.length);
    };

    const isGroupAllDone = (group: ShoppingGroup): boolean =>
      group.rows.length > 0 && groupDoneCount(group) === group.rows.length;

    const groupTitle = (group: ShoppingGroup): string => {
      if (group.kind === 'equipment') return t('pobBuild.group.equipment');
      return group.slot
        ? t('pobBuild.group.gemSlot', { slot: formatPobSlot(group.slot) })
        : t('pobBuild.group.gemLink', { skill: group.skill ?? '' });
    };

    const nameClass = (entry: ShoppingEntry): string =>
      entry.kind === 'gem' ? GEM_CLASS : (RARITY_CLASSES[entry.rarity ?? 'NORMAL'] ?? '');

    const setViewMode = (buildId: string, value: unknown) => {
      // ToggleGroup 再點一次已選的項目會送出空值，維持原選擇
      if (value !== 'list' && value !== 'gear') return;
      list.setViewMode(buildId, value);
    };

    /** 預覽的錨點：清單為該列、裝備欄為該物品格，讓詞綴調整框直接出現在物品旁邊 */
    const previewAnchorFromEvent = (event: Event): PreviewAnchor | null =>
      rowAnchorFromEvent(event, PREVIEW_ANCHOR);

    const hoverPreview = (buildId: string, row: ShoppingRow, event: Event) => {
      preview.hover(buildId, row, previewAnchorFromEvent(event));
    };

    const togglePreview = (buildId: string, key: string, event: Event) => {
      preview.toggle(buildId, key, previewAnchorFromEvent(event));
    };

    /**
     * 裝備欄的格子：滑鼠移入稍停就開預覽，點擊則開關預覽（固定開著）；Ctrl／⌘ 點擊開新分頁搜尋。
     * 沒有可調的條件時點擊直接搜尋
     */
    const handleGearSelect = (buildId: string, row: ShoppingRow, event: Event) => {
      if (list.canSearch(row) && event instanceof MouseEvent && (event.ctrlKey || event.metaKey)) {
        actions.openSearch(buildId, row, 'new-tab');
        return;
      }
      if (list.canPreview(row)) togglePreview(buildId, row.key, event);
      else if (list.canSearch(row)) actions.openSearch(buildId, row, 'current');
    };

    /** 點裝備插槽裡的寶石或深淵珠寶：開關它的設定框，位置對齊所在的裝備格 */
    const selectSocketContent = (build: BuildView, content: SocketContent, event: Event) => {
      preview.selectSocket(build, content, previewAnchorFromEvent(event));
    };

    const rowTooltip = (row: ShoppingRow) => {
      if (!list.canSearch(row)) return t('pobBuild.noSearchTitle');
      if (list.canPreview(row)) return t('pobBuild.toggleModsTitle');
      return t('pobBuild.searchTitle');
    };

    /** 左鍵／Enter 點擊項目：與裝備欄一致，有詞綴可調時開關預覽，否則直接前往搜尋 */
    const handleEntryPrimaryClick = (buildId: string, row: ShoppingRow, event: Event) => {
      if (!list.canSearch(row)) return;
      if (event instanceof MouseEvent && (event.ctrlKey || event.metaKey)) {
        return actions.openSearch(buildId, row, 'new-tab');
      }
      if (list.canPreview(row)) return togglePreview(buildId, row.key, event);
      actions.openSearch(buildId, row, 'current');
    };

    /** 中鍵點擊 `<a href>`：有有效網址時由瀏覽器原生開新分頁；無聯盟時改走 openSearch 提示錯誤 */
    const handleEntryAuxClick = (buildId: string, row: ShoppingRow, event: MouseEvent) => {
      if (event.button !== 1 || !list.canSearch(row) || actions.resolveSearchUrl(buildId, row)) {
        return;
      }
      actions.openSearch(buildId, row, 'new-tab');
    };

    const toggleSearch = async () => {
      if (builds.search.isVisible.value) return builds.search.close();
      builds.search.open();
      await nextTick();
      searchInputRef.value?.focus();
    };

    let focusedRenameTarget: InstanceType<typeof Input> | null = null;
    const focusRenameInput = (el: unknown) => {
      const target = el as InstanceType<typeof Input> | null;
      if (target === focusedRenameTarget) return;
      focusedRenameTarget = target;
      if (target) void nextTick(() => target.focus?.());
    };

    /** 按住 Alt／AltGraph 鍵時，裝備欄同步顯示所有裝備的插槽技能與鑲嵌物（僅在分頁可見時啟用） */
    const isAltHeld = useModifierKeyHeld(() => props.active);

    let stopPreferences: (() => void) | undefined;
    let disposed = false;
    onMounted(() => {
      void getPreferences(version).then((outcome) => {
        if (disposed || !outcome.ok) return;
        stopPreferences = outcome.value.subscribe((snapshot) => workspace.setPreferences(snapshot));
      });
    });
    onUnmounted(() => {
      disposed = true;
      stopPreferences?.();
      stopPreferences = undefined;
    });

    return {
      SELECTED_ROW_CLASS,
      IDLE_ROW_CLASS,
      t,
      NAME_MAX_LENGTH: POB_BUILD_NAME_MAX_LENGTH,
      isLoading: builds.isLoading,
      isImportOpen,
      updateTarget: editing.importDialog.target,
      isSearchVisible: builds.search.isVisible,
      searchQuery,
      searchInputRef,
      renamingId: editing.renamingId,
      renameInput,
      isFiltering: builds.isFiltering,
      visibleBuilds: builds.visible,
      hasExpandedBuild: builds.hasExpanded,
      activePreview: preview.active,
      activeEffectiveRow: preview.effectiveRow,
      isActiveDraftModified: preview.isDraftModified,
      previewAnchor: preview.anchor,
      isPreviewOpen: preview.isOpen,
      previewPinned: preview.pinned,
      isPreviewPinned: preview.isPinned,
      pinnedPreviewKey: preview.pinnedKey,
      isPreviewActive: preview.isActive,
      togglePreview,
      closePreview: preview.close,
      hoverPreview,
      leavePreviewTrigger: preview.leave,
      pinPreview: preview.pin,
      updateActiveDraft: preview.updateDraft,
      saveActiveDraft: preview.saveDraft,
      discardActiveDraft: preview.discardDraft,
      liveSearchEnabled: builds.liveSearchEnabled,
      canSearch: list.canSearch,
      canPreview: list.canPreview,
      rowTooltip,
      handleEntryPrimaryClick,
      handleEntryAuxClick,
      isBuildMenuOpen: menus.isBuildMenuOpen,
      setBuildMenuOpen: menus.setBuildMenuOpen,
      isSettingsOpen: menus.isSettingsOpen,
      setSettingsOpen: menus.setSettingsOpen,
      isHeaderActive: menus.isHeaderActive,
      activePreviewDefaults: preview.defaults,
      setSearchDefaults: actions.setSearchDefaults,
      isMenuOpen: menus.isRowMenuOpen,
      setMenuOpen: menus.setRowMenuOpen,
      bookmarkFolders: menus.bookmarkFolders,
      getFolderItemIndentLevel,
      showSkillSets,
      setLabel,
      activeSetLabel,
      buildCategories: list.categories,
      activeCategory: list.activeCategory,
      setActiveCategory: list.setActiveCategory,
      categoryLabel,
      listGroups: list.listGroups,
      VIEW_MODES,
      viewMode: list.viewMode,
      setViewMode,
      isGearView: list.isGearView,
      isAltHeld,
      hasEquipment: list.hasEquipment,
      equipmentRows: list.equipmentRows,
      handleGearSelect,
      selectSocketContent,
      isGroupCollapsed: list.isGroupCollapsed,
      toggleGroupCollapsed: list.toggleGroupCollapsed,
      groupCountLabel,
      isGroupAllDone,
      groupTitle,
      rowDetail: formatPobRowDetail,
      nameClass,
      openImportDialog: editing.importDialog.openImport,
      openUpdateDialog: editing.importDialog.openUpdate,
      handleImport: editing.importDialog.submit,
      previewDefaultName: editing.importDialog.previewDefaultName,
      collapseAll: actions.collapseAll,
      toggleSearch,
      closeSearch: builds.search.close,
      runIfNotComposing,
      startRename: editing.startRename,
      focusRenameInput,
      commitRename: editing.commitRename,
      cancelRename: editing.cancelRename,
      confirmDeleteBuild: actions.deleteBuild,
      builds: builds.all,
      errorKey: builds.errorKey,
      clearError: builds.clearError,
      isBusy: builds.isBusy,
      toggleCollapsed: actions.toggleCollapsed,
      selectItemSet: actions.selectItemSet,
      selectSkillSet: actions.selectSkillSet,
      toggleDone: actions.toggleDone,
      removeEntry: actions.removeEntry,
      restoreRemoved: actions.restoreRemoved,
      openSearch: actions.openSearch,
      resolveSearchUrl: actions.resolveSearchUrl,
      resetSearch: actions.resetSearch,
      setHideDone: actions.setHideDone,
      openSharePermissionPage: actions.openSharePermissionPage,
      sendToLiveSearch: actions.sendToLiveSearch,
      openLiveSearch: actions.openLiveSearch,
      saveCurrentSearch: actions.saveCurrentSearch,
      addToBookmarks: actions.addToBookmarks,
      addToNewBuildFolder: actions.addToNewBuildFolder,
    };
  },
});
</script>
