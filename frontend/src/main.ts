import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import './assets/global.css'
import './assets/theme.css'
import 'highlight.js/styles/github-dark.css'
import './utils/toast'
import i18n from './composables/useI18n'
import { getAuthStatus } from './api/auth'
import { getCachedClientConfig } from './api/config'
import { configure } from "vue-gtag"

// Import page components
import HomePage from './pages/HomePage.vue'
import ChatPage from './pages/ChatPage.vue'
import LoginPage from './pages/LoginPage.vue'
import MainLayout from './pages/MainLayout.vue'
import SharePage from './pages/SharePage.vue'
import ShareLayout from './pages/ShareLayout.vue'
import LandingPage from './pages/LandingPage.vue'
// Lazy-load heavy/secondary pages (Library, Project) so they stay out of the
// initial bundle (same strategy as the reference implementation).
const LibraryPage = () => import('./pages/LibraryPage.vue')
const ProjectPage = () => import('./pages/ProjectPage.vue')
const CommunityPage = () => import('./pages/CommunityPage.vue')

// Create router
export const router = createRouter({
  // Hash history: the WebView is served by the embedded language server
  // (no SPA URL rewrites available), so routes live after '#'.
  history: createWebHashHistory('/'),
  routes: [
    {
      path: '/',
      component: LandingPage
    },
    { 
      path: '/chat', 
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        { 
          path: '', 
          component: HomePage, 
          alias: ['/home'],
          meta: { requiresAuth: true }
        },
        { 
          path: ':sessionId', 
          component: ChatPage,
          meta: { requiresAuth: true }
        }
      ]
    },
    {
      path: '/library',
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          component: LibraryPage,
          meta: { requiresAuth: true }
        }
      ]
    },
    {
      path: '/project/:projectId',
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          component: ProjectPage,
          meta: { requiresAuth: true }
        }
      ]
    },
    {
      path: '/community',
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          component: CommunityPage,
          meta: { requiresAuth: true }
        }
      ]
    },
    {
      path: '/share',
      component: ShareLayout,
      children: [
        {
          path: ':sessionId',
          component: SharePage,
        }
      ]
    },
    { 
      path: '/login', 
      component: LoginPage
    }
  ]
})

// Global route guard
router.beforeEach(async (to, _, next) => {
  const requiresAuth = to.matched.some((record: any) => record.meta?.requiresAuth)
  const clientConfig = await getCachedClientConfig()
  const authProvider = clientConfig?.auth_provider ?? null

  // Real auth check against the language server (cached briefly so this
  // does not fire an RPC on every navigation).
  const authStatus = await getAuthStatus()
  const authenticated = authStatus.authenticated

  if (requiresAuth) {
    if (authProvider === 'none' || authProvider === null) {
      next()
      return
    }

    if (!authenticated) {
      next({
        path: '/login',
        query: { redirect: to.fullPath }
      })
      return
    }
  }

  if (to.path === '/login') {
    if (authProvider === 'none') {
      next('/chat')
      return
    }
    if (authenticated) {
      next('/chat')
      return
    }
  }

  // Landing page: authenticated users go straight to chat, unauthenticated
  // users go straight to the Google sign-in screen (original app behavior:
  // open -> loading -> Google login).
  if (to.path === '/') {
    if (authProvider === 'none' || authenticated) {
      next('/chat')
      return
    }
    if (authProvider === 'google') {
      next('/login')
      return
    }
  }

  next()
})

// Preload client runtime config and initialize Google Analytics.
void getCachedClientConfig().then((config) => {
  if (config?.google_analytics_id) {
    configure({ tagId: config.google_analytics_id })
  }
})

const app = createApp(App)

app.use(router)
app.use(i18n)
// Mount into #root — the Android WebCacheManager bridge watches this exact
// element id before notifying the native splash that the UI has rendered.
app.mount('#root')
