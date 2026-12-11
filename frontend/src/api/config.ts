// Client runtime configuration — static for the Antigravity WebView build.
// auth_provider 'google' routes unauthenticated users to the Google sign-in
// screen (real auth lives in the language server + native Custom Tab flow).

export interface ClientConfigResponse {
  auth_provider: string
  show_github_button: boolean
  github_repository_url: string
  claw_enabled: boolean
  google_analytics_id: string | null
}

let clientConfigCache: ClientConfigResponse | null = null
let isClientConfigLoaded = false

export async function getClientConfig(): Promise<ClientConfigResponse> {
  return {
    auth_provider: 'google',
    show_github_button: false,
    github_repository_url: '',
    claw_enabled: false,
    google_analytics_id: null,
  }
}

export async function getCachedClientConfig(): Promise<ClientConfigResponse | null> {
  if (isClientConfigLoaded) {
    return clientConfigCache
  }
  clientConfigCache = await getClientConfig()
  isClientConfigLoaded = true
  return clientConfigCache
}

export async function getCachedAuthProvider(): Promise<string | null> {
  const clientConfig = await getCachedClientConfig()
  return clientConfig?.auth_provider || null
}
