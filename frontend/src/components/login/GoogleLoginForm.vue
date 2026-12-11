<template>
  <div class="w-full max-w-[384px] py-[24px] pt-0 px-[12px] relative" style="z-index:1">
    <div class="flex flex-col justify-center gap-[20px] text-[var(--text-primary)] max-sm:gap-[12px]">
      <div class="flex flex-col items-stretch gap-[12px]">
        <!-- Google sign-in button -->
        <button type="button" @click="handleLogin"
          class="inline-flex items-center justify-center whitespace-nowrap font-medium transition-colors h-[40px] px-[16px] rounded-[10px] gap-[10px] text-sm w-full"
          :class="isLoading
            ? 'bg-[#898988] dark:bg-[#939393] text-[var(--text-onblack)] opacity-50 cursor-not-allowed'
            : 'bg-[var(--Button-primary-black)] text-[var(--text-onblack)] hover:opacity-90 active:opacity-80'">
          <LoaderCircle v-if="isLoading" :size="16" class="animate-spin" />
          <svg v-else width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
            <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
            <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.34A8.99 8.99 0 0 0 9 18z" />
            <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.94H.96a8.99 8.99 0 0 0 0 8.12l3.01-2.34z" />
            <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.42 0 9 0A8.99 8.99 0 0 0 .96 4.94l3.01 2.34C4.68 5.16 6.66 3.58 9 3.58z" />
          </svg>
          <span>{{ isLoading ? t('Opening Google sign-in...') : t('Continue with Google') }}</span>
        </button>

        <!-- Status line -->
        <div v-if="statusMessage" class="text-[13px] leading-[18px] text-center text-[var(--text-tertiary)]">
          {{ statusMessage }}
        </div>

        <!-- Error + retry -->
        <div v-if="errorMessage"
          class="text-[13px] leading-[18px] text-center text-[var(--function-error)] overflow-hidden transition-all duration-300 ease-out">
          {{ errorMessage }}
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { LoaderCircle } from 'lucide-vue-next'
import { useAuth } from '../../composables/useAuth'

const emits = defineEmits<{ (e: 'success'): void }>()
const { t } = useI18n()
const { loginWithGoogle, isAuthenticated } = useAuth()

const isLoading = ref(false)
const statusMessage = ref('')
const errorMessage = ref('')
let autoTimer: ReturnType<typeof setTimeout> | null = null
let successWatchStop: (() => void) | null = null

const handleLogin = async () => {
  if (isLoading.value) return
  isLoading.value = true
  errorMessage.value = ''
  statusMessage.value = t('The Google sign-in page will open automatically. Complete the sign-in, then return to Dzeck.')
  try {
    await loginWithGoogle()
    if (isAuthenticated.value) {
      emits('success')
    }
  } catch {
    errorMessage.value = t('Sign-in was not completed. Tap the button above to try again.')
    statusMessage.value = ''
  } finally {
    isLoading.value = false
  }
}

// Original app behavior: opening the APK goes straight into the Google login
// flow — trigger it automatically shortly after the screen appears.
onMounted(() => {
  autoTimer = setTimeout(() => { handleLogin() }, 1200)
})

onBeforeUnmount(() => {
  if (autoTimer) clearTimeout(autoTimer)
  if (successWatchStop) successWatchStop()
})
</script>
