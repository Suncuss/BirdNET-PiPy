<template>
  <div class="relative">
    <div class="relative">
      <SearchIcon class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
      <input
        ref="input"
        v-model="query"
        type="search"
        role="combobox"
        :aria-expanded="dropdownOpen && results.length > 0"
        :aria-controls="listId"
        aria-autocomplete="list"
        :aria-activedescendant="activeEntry ? `${listId}-${activeEntry.id}` : undefined"
        placeholder="Search settings"
        aria-label="Search settings"
        autocomplete="off"
        enterkeyhint="search"
        class="block w-full h-9 pl-9 pr-9 py-0 text-sm rounded-lg border border-gray-200 bg-white focus:outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-400 [&::-webkit-search-cancel-button]:hidden"
        data-testid="settings-search"
        @focus="focused = true"
        @blur="onBlur"
        @keydown="onKeydown"
      >
      <button
        v-if="query"
        type="button"
        class="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
        aria-label="Clear search"
        @mousedown.prevent
        @click="query = ''"
      >
        <CloseIcon class="w-4 h-4" />
      </button>
    </div>

    <!-- mousedown.prevent keeps focus in the field while picking (or
         scrolling) so a blur never closes the list mid-click. -->
    <ul
      v-if="dropdownOpen && results.length"
      :id="listId"
      role="listbox"
      aria-label="Matching settings"
      class="absolute z-30 left-0 right-0 mt-1 max-h-[60vh] overflow-y-auto bg-white rounded-lg shadow-lg border border-gray-100 py-1"
      @mousedown.prevent
    >
      <li
        v-for="(entry, i) in results"
        :id="`${listId}-${entry.id}`"
        :key="entry.id"
        ref="optionEls"
        role="option"
        :aria-selected="i === activeIndex"
        class="px-3 py-2 cursor-pointer"
        :class="i === activeIndex ? 'bg-blue-50' : 'hover:bg-gray-50'"
        @click="$emit('select', entry)"
        @mousemove="activeIndex = i"
      >
        <div class="flex items-baseline justify-between gap-3">
          <span class="text-sm text-gray-800">{{ entry.label }}</span>
          <span class="shrink-0 text-xs text-gray-400">{{ SETTINGS_SECTIONS[entry.section] }}</span>
        </div>
        <p class="text-xs text-gray-500 truncate">
          {{ entry.description }}
        </p>
        <p
          v-if="entry.requires"
          class="text-xs text-amber-600"
        >
          {{ entry.requires }}
        </p>
      </li>
    </ul>
    <div
      v-else-if="dropdownOpen"
      class="absolute z-30 left-0 right-0 mt-1 bg-white rounded-lg shadow-lg border border-gray-100 px-3 py-3"
      role="status"
      data-testid="settings-search-empty"
      @mousedown.prevent
    >
      <p class="text-sm text-gray-600">
        No settings match “{{ query.trim() }}”.
      </p>
      <p class="text-xs text-gray-400 mt-1">
        Try
        <template
          v-for="(word, i) in suggestions"
          :key="word"
        >
          <button
            type="button"
            class="text-blue-600 hover:underline"
            @click="query = word"
          >
            {{ word }}
          </button><template v-if="i < suggestions.length - 1">
            ·
          </template>
        </template>
      </p>
    </div>
  </div>
</template>

<script>
import { ref, computed, watch, nextTick, onMounted, useId } from 'vue'
import { SETTINGS_SECTIONS, searchSettings } from '@/utils/settingsSearchIndex'
import CloseIcon from '@/components/icons/CloseIcon.vue'
import SearchIcon from '@/components/icons/SearchIcon.vue'

// Search field with a results list. Emits `select` with the picked index
// entry, and `dismiss` when it is empty and loses focus (so a host that
// opened it on demand can fold it away). Focuses itself when mounted.
export default {
  name: 'SettingsSearchBar',
  components: { CloseIcon, SearchIcon },
  emits: ['select', 'dismiss'],
  setup (_props, { emit }) {
    const input = ref(null)
    const optionEls = ref([])
    const query = ref('')
    const focused = ref(false)
    const activeIndex = ref(0)
    const listId = useId()
    const suggestions = ['password', 'microphone', 'telegram', 'units', 'quiet hours']

    const results = computed(() => searchSettings(query.value))
    const dropdownOpen = computed(() => focused.value && query.value.trim() !== '')
    const activeEntry = computed(() => (dropdownOpen.value ? results.value[activeIndex.value] : undefined))

    watch(query, () => { activeIndex.value = 0 })
    // Keep the highlighted option visible while arrowing through a long list.
    watch(activeIndex, (i) => {
      nextTick(() => optionEls.value[i]?.scrollIntoView?.({ block: 'nearest' }))
    })

    const onBlur = () => {
      focused.value = false
      if (!query.value.trim()) emit('dismiss')
    }

    const onKeydown = (e) => {
      const n = results.value.length
      if (e.key === 'Escape') {
        if (query.value) query.value = ''
        else input.value?.blur()
        return
      }
      if (!dropdownOpen.value || !n) {
        if (e.key === 'Enter') input.value?.blur()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        activeIndex.value = (activeIndex.value + 1) % n
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        activeIndex.value = (activeIndex.value - 1 + n) % n
      } else if (e.key === 'Enter') {
        e.preventDefault()
        emit('select', results.value[activeIndex.value])
      }
    }

    onMounted(() => input.value?.focus())

    return { SETTINGS_SECTIONS, input, optionEls, query, focused, activeIndex, listId, suggestions, results, dropdownOpen, activeEntry, onBlur, onKeydown }
  }
}
</script>
