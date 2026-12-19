<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-100">
    <button
      class="w-full p-5 flex items-center justify-between text-left hover:bg-gray-50 transition-colors rounded-lg"
      :aria-expanded="open"
      @click="$emit('update:open', !open)"
    >
      <div>
        <h2 class="text-base font-medium text-gray-800">
          {{ title }}
        </h2>
        <p class="text-xs text-gray-400 mt-0.5">
          {{ subtitle }}
        </p>
      </div>
      <ChevronIcon
        direction="down"
        class="w-5 h-5 text-gray-400 transition-transform duration-200"
        :class="{ 'rotate-180': open }"
      />
    </button>

    <div
      v-show="open"
      :class="bodyClass"
    >
      <slot />
    </div>
  </div>
</template>

<script>
import ChevronIcon from '@/components/icons/ChevronIcon.vue'

export default {
  name: 'CollapsibleSection',
  components: { ChevronIcon },
  props: {
    title: {
      type: String,
      required: true
    },
    subtitle: {
      type: String,
      required: true
    },
    bodyClass: {
      type: String,
      default: 'border-t border-gray-100 p-5'
    },
    // v-model:open, so the page can open a section (e.g. Settings search)
    open: {
      type: Boolean,
      default: false
    }
  },
  emits: ['update:open']
}
</script>
