type ApiRequestOptions = {
  method: 'POST'
  body: Record<string, string> | FormData
  authenticated?: boolean
}

const accessTokenKey = 'kayahomes_access_token'

export function useKayaHomesApi() {
  const { public: { apiBase } } = useRuntimeConfig()

  function url(path: string) {
    if (!apiBase) {
      throw new Error('API base URL is missing. Set NUXT_PUBLIC_API_BASE in your .env file.')
    }

    return `${apiBase.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  }

  async function request<T>(path: string, options: ApiRequestOptions): Promise<T> {
    const headers: Record<string, string> = {}
    if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json'

    if (options.authenticated) {
      const token = import.meta.client ? sessionStorage.getItem(accessTokenKey) : null
      if (!token) throw new Error('Please log in before uploading professional documents.')
      headers.Authorization = `Bearer ${token}`
    }

    return await $fetch<T>(url(path), {
      method: options.method,
      body: options.body,
      headers
    })
  }

  return {
    registerProfessional(input: {
      fullName: string
      email: string
      password: string
      phone: string
      licenseNumber: string
      agencyName: string
    }) {
      return request<unknown>('/auth/register', {
        method: 'POST',
        body: { role: 'PROFESSIONAL', ...input }
      })
    },
    verifyEmail(email: string, code: string) {
      return request<unknown>('/auth/verify-email', {
        method: 'POST',
        body: { email, code }
      })
    },
    resendVerificationCode(email: string) {
      return request<unknown>('/auth/resend-otp', {
        method: 'POST',
        body: { email }
      })
    },
    async login(email: string, password: string) {
      const response = await request<{ accessToken?: unknown }>('/auth/login', {
        method: 'POST',
        body: { email, password }
      })

      if (typeof response.accessToken !== 'string' || !response.accessToken) {
        throw new Error('The API login response did not include an access token.')
      }

      if (import.meta.client) sessionStorage.setItem(accessTokenKey, response.accessToken)
    },
    uploadProfessionalDocument(documentType: 'PRC_ID' | 'GOVERNMENT_ID', file: File) {
      const body = new FormData()
      body.append('documentType', documentType)
      body.append('file', file)

      return request<unknown>('/professionals/me/documents', {
        method: 'POST',
        body,
        authenticated: true
      })
    }
  }
}

export function apiErrorMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'data' in error) {
    const data = (error as { data?: { message?: unknown } }).data
    if (typeof data?.message === 'string') return data.message
    if (Array.isArray(data?.message) && data.message.every(item => typeof item === 'string')) {
      return data.message.join(' ')
    }
  }

  return error instanceof Error ? error.message : 'The API request failed.'
}
