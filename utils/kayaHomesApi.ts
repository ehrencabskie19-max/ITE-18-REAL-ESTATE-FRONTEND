type ApiRequestOptions = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: Record<string, unknown> | FormData
  authenticated?: boolean
}

export type BackendProperty = {
  id: number
  title: string
  description: string
  price: number | string
  downPayment?: number | string | null
  annualInterestRate?: number | string | null
  loanTermYears?: number | null
  floorArea: number | string | null
  lotArea: number | string | null
  bedrooms: number | null
  bathrooms: number | null
  addressLine: string | null
  latitude: number | string | null
  longitude: number | string | null
  createdAt: string
  updatedAt: string
  propertyType: { id: number; code: string; name: string }
  typeAndStatus: {
    listingType: { id: number; code: string; name: string }
    listingStatus: { code: string; name: string }
  }
  barangay: {
    id: number
    name: string
    cityMunicipality: {
      id: number
      name: string
      province: { id: number; name: string }
    }
  }
  images: Array<{ id: number; imageUrl: string; displayOrder: number }>
  professional: {
    id: number
    agencyName: string | null
    verificationStatus: string
    user: { fullName: string }
  }
}

export type BackendPropertyType = {
  id: number
  code: string
  name: string
  requiresFloorArea: boolean
  requiresLotArea: boolean
  requiresRooms: boolean
}

export type BackendListingType = {
  id: number
  code: string
  name: string
  priceUnit: string
}

export type BackendInquiry = {
  id: number
  message: string
  inquiryStatus: string
  createdAt: string
  updatedAt: string
  property: BackendProperty
  user: { id: number; fullName: string; email: string; phone: string | null }
}

export type BackendViewing = {
  id: number
  scheduledAt: string
  status: string
  consumerNote?: string | null
  cancellationReason?: string | null
  createdAt: string
  updatedAt?: string
  cancelledAt?: string | null
  confirmedAt?: string | null
  property: BackendProperty
  consumer: { id: number; fullName: string; email: string; phone: string | null }
}

export type CreatePropertyInput = {
  title: string
  description: string
  price: string
  downPayment?: string
  annualInterestRate?: string
  loanTermYears?: number
  propertyTypeId: number
  listingTypeId: number
  barangayId: number
  floorArea?: string
  lotArea?: string
  bedrooms?: number
  bathrooms?: number
  addressLine?: string
  latitude?: string
  longitude?: string
}

export type AdminProfessionalDocument = {
  id: number
  documentType: 'PRC_ID' | 'GOVERNMENT_ID' | string
  status: string
  rejectionReason?: string | null
}

export type AdminProfessional = {
  id: number
  user: { fullName: string; email: string }
  phone?: string | null
  agencyName?: string | null
  licenseNumber?: string | null
  verificationStatus: string
  rejectionReason?: string | null
  createdAt: string
  reviewedAt?: string | null
  documents: AdminProfessionalDocument[]
}

export type AuthenticatedUser = {
  id: number
  role: 'CONSUMER' | 'PROFESSIONAL' | 'ADMIN'
  fullName: string
  email: string
  phone: string | null
}

export type AuthenticatedUserResponse = AuthenticatedUser | { user: AuthenticatedUser }

function queryString(query: Record<string, string | number>) {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([key, value]) => params.set(key, String(value)))
  return params.size ? `?${params.toString()}` : ''
}

const accessTokenKey = 'kayahomes_access_token'
let loginRedirectPending = false

function httpStatusCode(error: unknown) {
  if (typeof error !== 'object' || error === null) return null
  if ('status' in error && typeof error.status === 'number') return error.status
  if ('statusCode' in error && typeof error.statusCode === 'number') return error.statusCode
  return null
}

async function redirectToLogin() {
  if (!import.meta.client || loginRedirectPending) return
  loginRedirectPending = true
  await navigateTo({ path: '/', query: { auth: 'expired' } }, { replace: true })
}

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
      if (!token) throw new Error('Please log in to continue.')
      headers.Authorization = `Bearer ${token}`
    }

    try {
      return await $fetch<T>(url(path), {
        method: options.method,
        ...(options.body ? { body: options.body } : {}),
        headers
      })
    } catch (error) {
      if (options.authenticated && httpStatusCode(error) === 401 && import.meta.client) {
        sessionStorage.removeItem(accessTokenKey)
        sessionStorage.removeItem(`${accessTokenKey}_2fa`)
        await redirectToLogin()
      }
      throw error
    }
  }

  return {
    registerConsumer(input: { fullName: string; email: string; password: string; phone?: string }) {
      return request<unknown>('/auth/register', {
        method: 'POST',
        body: { role: 'CONSUMER', ...input }
      })
    },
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
      const response = await request<{
        accessToken?: unknown
        twoFactorToken?: unknown
        requiresTwoFactor?: boolean
        user?: AuthenticatedUser
      }>('/auth/login', {
        method: 'POST',
        body: { email, password }
      })

      if (typeof response.accessToken === 'string' && response.accessToken) {
        if (import.meta.client) sessionStorage.setItem(accessTokenKey, response.accessToken)
      } else if (typeof response.twoFactorToken === 'string' && response.twoFactorToken) {
        if (import.meta.client) sessionStorage.setItem(`${accessTokenKey}_2fa`, response.twoFactorToken)
      } else {
        throw new Error('The API login response did not include an access token.')
      }
      loginRedirectPending = false

      return response
    },
    verifyTwoFactor(code: string, setup = false) {
      const token = import.meta.client ? sessionStorage.getItem(`${accessTokenKey}_2fa`) : null
      if (!token) throw new Error('Your admin login needs to start again.')

      return $fetch<{ accessToken: string; backupCodes?: string[] }>(
        url(setup ? '/auth/2fa/enable' : '/auth/2fa/verify'),
        {
          method: 'POST',
          body: { code },
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        }
      ).then((response) => {
        if (import.meta.client) {
          sessionStorage.setItem(accessTokenKey, response.accessToken)
          sessionStorage.removeItem(`${accessTokenKey}_2fa`)
        }
        loginRedirectPending = false
        return response
      })
    },
    cancelTwoFactorLogin() {
      if (import.meta.client) sessionStorage.removeItem(`${accessTokenKey}_2fa`)
    },
    setupTwoFactor() {
      const token = import.meta.client ? sessionStorage.getItem(`${accessTokenKey}_2fa`) : null
      if (!token) throw new Error('Your admin login needs to start again.')
      return $fetch<unknown>(url('/auth/2fa/setup'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      })
    },
    logout() {
      loginRedirectPending = false
      if (import.meta.client) {
        sessionStorage.removeItem(accessTokenKey)
        sessionStorage.removeItem(`${accessTokenKey}_2fa`)
      }
    },
    hasAccessToken(): boolean {
      if (!import.meta.client) return false
      return Boolean(sessionStorage.getItem(accessTokenKey))
    },
    getCurrentUser() {
      return request<AuthenticatedUserResponse>('/auth/me', {
        method: 'GET',
        authenticated: true
      })
    },
    updateMe(input: { fullName?: string; phone?: string }) {
      return request<unknown>('/users/me', {
        method: 'PATCH',
        body: input,
        authenticated: true
      })
    },
    getProvinces() {
      return request<Array<{ id: number; name: string }>>('/locations/provinces', {
        method: 'GET'
      })
    },
    getCities(provinceId: number) {
      return request<Array<{ id: number; provinceId: number; name: string }>>(`/locations/provinces/${provinceId}/cities`, {
        method: 'GET'
      })
    },
    getBarangays(cityId: number) {
      return request<Array<{ id: number; cityMunicipalityId: number; name: string }>>(`/locations/cities/${cityId}/barangays`, {
        method: 'GET'
      })
    },
    getPropertyTypes() {
      return request<BackendPropertyType[]>('/property-types', { method: 'GET' })
    },
    getListingTypes() {
      return request<BackendListingType[]>('/listing-types', { method: 'GET' })
    },
    getProperties(query: Record<string, string | number> = {}) {
      const params = new URLSearchParams()
      Object.entries(query).forEach(([key, value]) => params.set(key, String(value)))
      const suffix = params.size ? `?${params.toString()}` : ''
      return request<{
        data: BackendProperty[]
        total: number
        page: number
        limit: number
      }>(`/properties${suffix}`, { method: 'GET' })
    },
    getMineProperties(query: Record<string, string | number> = {}) {
      return request<{
        data: BackendProperty[]
        total: number
        page: number
        limit: number
      }>(`/properties/mine${queryString(query)}`, {
        method: 'GET',
        authenticated: true
      })
    },
    createProperty(input: CreatePropertyInput) {
      return request<BackendProperty>('/properties', {
        method: 'POST',
        body: input,
        authenticated: true
      })
    },
    updateProperty(propertyId: number, input: Partial<CreatePropertyInput>) {
      return request<BackendProperty>(`/properties/${propertyId}`, {
        method: 'PATCH',
        body: input,
        authenticated: true
      })
    },
    uploadPropertyImage(propertyId: number, file: File) {
      const body = new FormData()
      body.append('file', file)

      return request<unknown>(`/properties/${propertyId}/images`, {
        method: 'POST',
        body,
        authenticated: true
      })
    },
    submitProperty(propertyId: number) {
      return request<unknown>(`/properties/${propertyId}/submit`, {
        method: 'POST',
        authenticated: true
      })
    },
    addFavorite(propertyId: number) {
      return request<unknown>(`/favorites/${propertyId}`, {
        method: 'POST',
        authenticated: true
      })
    },
    removeFavorite(propertyId: number) {
      return request<unknown>(`/favorites/${propertyId}`, {
        method: 'DELETE',
        authenticated: true
      })
    },
    getFavorites() {
      return request<{ data: Array<{ property: BackendProperty }>; total: number }>(
        '/favorites',
        { method: 'GET', authenticated: true }
      )
    },
    createInquiry(propertyId: number, message: string) {
      return request<unknown>(`/properties/${propertyId}/inquiries`, {
        method: 'POST',
        body: { message },
        authenticated: true
      })
    },
    getMineInquiries(query: Record<string, string | number> = {}) {
      return request<{ data: BackendInquiry[]; total: number }>(`/inquiries/mine${queryString(query)}`, {
        method: 'GET',
        authenticated: true
      })
    },
    getReceivedInquiries(query: Record<string, string | number> = {}) {
      return request<{ data: BackendInquiry[]; total: number }>(`/inquiries/received${queryString(query)}`, {
        method: 'GET',
        authenticated: true
      })
    },
    updateInquiryStatus(inquiryId: number, status: 'READ' | 'RESPONDED' | 'CLOSED') {
      return request<unknown>(`/inquiries/${inquiryId}/status`, {
        method: 'PATCH',
        body: { status },
        authenticated: true
      })
    },
    bookViewing(propertyId: number, scheduledAt: string, note = '') {
      return request<unknown>(`/properties/${propertyId}/viewings`, {
        method: 'POST',
        body: { scheduledAt, ...(note ? { note } : {}) },
        authenticated: true
      })
    },
    getMineViewings(query: Record<string, string | number> = {}) {
      return request<{ data: BackendViewing[]; total: number }>(`/viewings/mine${queryString(query)}`, {
        method: 'GET',
        authenticated: true
      })
    },
    getReceivedViewings(query: Record<string, string | number> = {}) {
      return request<{ data: BackendViewing[]; total: number }>(`/viewings/received${queryString(query)}`, {
        method: 'GET',
        authenticated: true
      })
    },
    updateViewing(viewingId: number, action: 'confirm' | 'request-reschedule' | 'decline' | 'complete' | 'no-show' | 'cancel', reason = '') {
      return request<unknown>(`/viewings/${viewingId}/${action}`, {
        method: 'POST',
        ...(reason ? { body: { reason } } : {}),
        authenticated: true
      })
    },
    rescheduleViewing(viewingId: number, scheduledAt: string, note = '') {
      return request<unknown>(`/viewings/${viewingId}/reschedule`, {
        method: 'POST',
        body: { scheduledAt, ...(note ? { note } : {}) },
        authenticated: true
      })
    },
    getAdminProfessionals(status?: 'PENDING' | 'VERIFIED' | 'REJECTED') {
      const query = status ? `?status=${status}` : ''
      return request<{ data: AdminProfessional[]; total: number }>(`/admin/professionals${query}`, {
        method: 'GET',
        authenticated: true
      })
    },
    getAdminDocumentFile(documentId: number) {
      return request<{ url: string; expiresAt: string }>(`/admin/documents/${documentId}/file`, {
        method: 'GET',
        authenticated: true
      })
    },
    reviewAdminDocument(documentId: number, status: 'VERIFIED' | 'REJECTED', rejectionReason = '') {
      return request<unknown>(`/admin/documents/${documentId}`, {
        method: 'PATCH',
        body: { status, ...(status === 'REJECTED' ? { rejectionReason } : {}) },
        authenticated: true
      })
    },
    reviewAdminProfessional(professionalId: number, status: 'VERIFIED' | 'REJECTED', rejectionReason = '') {
      return request<unknown>(`/admin/professionals/${professionalId}/verification`, {
        method: 'PATCH',
        body: { status, ...(status === 'REJECTED' ? { rejectionReason } : {}) },
        authenticated: true
      })
    },
    getAdminProperties(status = 'PENDING_REVIEW') {
      return request<{ data: BackendProperty[]; total: number }>(`/admin/properties${queryString({ page: 1, limit: 100, status })}`, {
        method: 'GET',
        authenticated: true
      })
    },
    approveAdminProperty(propertyId: number) {
      return request<unknown>(`/admin/properties/${propertyId}/approve`, {
        method: 'POST',
        authenticated: true
      })
    },
    rejectAdminProperty(propertyId: number, reason: string) {
      return request<unknown>(`/admin/properties/${propertyId}/reject`, {
        method: 'POST',
        body: { reason },
        authenticated: true
      })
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
    const data = (error as { data?: { message?: unknown; problems?: unknown } }).data
    const messages: string[] = []
    if (typeof data?.message === 'string') messages.push(data.message)
    if (Array.isArray(data?.message)) {
      messages.push(...data.message.filter((item): item is string => typeof item === 'string'))
    }
    if (Array.isArray(data?.problems)) {
      for (const problem of data.problems) {
        if (typeof problem === 'string') messages.push(problem)
        else if (typeof problem === 'object' && problem !== null && 'message' in problem
          && typeof problem.message === 'string') messages.push(problem.message)
      }
    }
    if (messages.length) return [...new Set(messages)].join(' ')
  }

  return error instanceof Error ? error.message : 'The API request failed.'
}