<template>
  <div class="w-full min-h-[100vh] relative bg-[var(--background-gray-main)]">
    <div class="sticky top-0 left-0 w-full z-[10] px-[48px] max-sm:px-[12px] max-sm:bg-[var(--background-gray-login)]">
      <div class="w-full h-[60px] mx-auto flex items-center justify-between text-[var(--text-primary)]">
        <a href="/">
          <div class="flex">
            <DzeckLogoMark :size="30" />
            <DzeckLogoTextIcon />
          </div>
        </a>
        <button
          @click="toggleTheme"
          class="flex items-center gap-2 px-3 h-8 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--fill-tsp-white-main)] transition-colors text-sm"
          :title="theme === 'dark' ? t('Switch to light mode') : t('Switch to dark mode')"
        >
          <Sun v-if="theme === 'dark'" :size="16" />
          <Moon v-else :size="16" />
        </button>
      </div>
    </div>
    <div
      class="relative z-[1] flex flex-col justify-center items-center min-h-[100vh] pt-[20px] pb-[60px] -mt-[60px] max-sm:pt-[80px] max-sm:pb-[80px] max-sm:mt-0 max-sm:min-h-[calc(100vh-60px)] max-sm:justify-start">
      <div class="w-full max-w-[720px] pt-[24px] mb-[40px] max-sm:pt-[0px]">
        <div class="flex flex-col items-center gap-[20px] relative" style="z-index:1">
          <div class="w-[80px] h-[80px] text-[var(--icon-primary)] max-sm:w-[64px] max-sm:h-[64px]">
            <DzeckLogoIcon :size="80" />
          </div>
          <h1 class="text-[20px] font-bold text-center text-[var(--text-primary)] max-sm:text-[18px]">
            {{ t('Login to Dzeck') }}
          </h1>
        </div>
      </div>
      <GoogleLoginForm @success="handleLoginSuccess" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Sun, Moon } from 'lucide-vue-next'
import { useTheme } from '@/composables/useTheme'
import DzeckLogoTextIcon from '@/components/icons/DzeckLogoTextIcon.vue'
import DzeckLogoMark from '@/components/icons/DzeckLogoMark.vue'
import DzeckLogoIcon from '@/components/icons/DzeckLogoIcon.vue'
import GoogleLoginForm from '@/components/login/GoogleLoginForm.vue'
import { useAuth } from '@/api'

const { t } = useI18n()
const { theme, toggleTheme } = useTheme()

const router = useRouter()
const { isAuthenticated } = useAuth()

// Handle successful Google sign-in
const handleLoginSuccess = () => {
    const redirect = router.currentRoute.value.query.redirect as string
    router.push(redirect || '/chat')
}

// Listen for authentication state changes
watch(isAuthenticated, (authenticated) => {
  if (authenticated) {
    handleLoginSuccess()
  }
})

// Check if already logged in when page loads
onMounted(() => {
  if (isAuthenticated.value) {
    router.push('/chat')
  }
})
</script>
