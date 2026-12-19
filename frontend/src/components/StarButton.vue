<template>
  <button
    v-if="typeof starred === 'boolean'"
    type="button"
    class="inline-flex items-center justify-center transition-colors disabled:opacity-50"
    :class="failed
      ? 'text-red-500 hover:text-red-600'
      : starred
        ? 'text-amber-400 hover:text-amber-500'
        : idleClass"
    :title="title"
    :aria-label="starred ? 'Unstar' : 'Star'"
    :aria-pressed="starred"
    :disabled="saving"
    @click.stop="toggle"
  >
    <font-awesome-icon
      :icon="['fas', 'star']"
      :class="iconClass"
    />
  </button>
</template>

<script setup>
// Owner-only star ("keep this"): a starred detection's recording is kept by
// storage cleanup. The server sends `starred` only in owner payloads (and an
// older backend not at all), so the button renders nothing when the field is
// absent; hosts add only their own extra rules (e.g. the share-link check).
// It never shows a state the server didn't confirm: the star changes on
// success, and a failure turns it red until the next try.
// (No comment above the <button>: a root comment makes the template a
// fragment, and the classes hosts pass would no longer reach the button.)
import { ref, computed } from 'vue'
import { library } from '@fortawesome/fontawesome-svg-core'
import { faStar } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import api from '@/services/api'

library.add(faStar)

const props = defineProps({
  detectionId: {
    type: [Number, String],
    required: true
  },
  // undefined = the payload carries no star (visitor or older backend)
  starred: {
    type: Boolean,
    default: undefined
  },
  iconClass: {
    type: String,
    default: 'h-4 w-4'
  },
  // Unstarred colour: faint in the Table's star column, matched to the
  // neighbouring icon buttons elsewhere.
  idleClass: {
    type: String,
    default: 'text-gray-300 hover:text-amber-400'
  }
})

const emit = defineEmits(['update:starred'])

const saving = ref(false)
const failed = ref(false)

const title = computed(() => {
  if (failed.value) return 'Couldn’t save the star — try again'
  return props.starred
    ? 'Starred: its recording is kept by storage cleanup. Click to unstar'
    : 'Star to keep this recording'
})

const toggle = async () => {
  if (saving.value) return
  const next = !props.starred
  saving.value = true
  failed.value = false
  try {
    await api.put(`/detections/${props.detectionId}/star`, { starred: next })
    emit('update:starred', next)
  } catch {
    failed.value = true
  } finally {
    saving.value = false
  }
}
</script>
