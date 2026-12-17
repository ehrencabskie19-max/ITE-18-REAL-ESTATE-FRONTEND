<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRealEstateStore, type Property, type ViewingAppointment } from '../stores/realEstate'
import {
  DEFAULT_ANNUAL_INTEREST_RATE,
  DEFAULT_LOAN_TERM_YEARS,
  calculateMonthlyMortgage,
  defaultDownPaymentForPrice,
  resolveListingFinancing
} from '../utils/mortgage'
import {
  allowedViewingTransitions,
  compareViewingSchedule,
  hasViewingTimePassedManila,
  isViewingTerminalStatus,
  normalizeBackendViewingStatus,
  normalizeViewingStatus,
  viewingBadgeTone,
  viewingStatusLabel,
  type ViewingAppointmentStatus
} from '../utils/viewingStatus'
import {
  apiErrorMessage,
  useKayaHomesApi,
  type AuthenticatedUserResponse,
  type BackendInquiry,
  type BackendListingType,
  type BackendProperty,
  type BackendPropertyType,
  type BackendViewing,
  type CreatePropertyInput
} from '../utils/kayaHomesApi'

useHead({ title: 'Agent workspace | KayaHomes' })
definePageMeta({ middleware: 'auth', requiredRole: 'PROFESSIONAL' })

const store = useRealEstateStore()
const api = useKayaHomesApi()
const liveStatus = ref('')
const viewingError = ref('')
const viewingActionBusy = reactive<Record<number, boolean>>({})
const nowMs = ref(Date.now())
let nowTimer: ReturnType<typeof setInterval> | null = null
const cancellationAppointment = ref<ViewingAppointment | null>(null)
const reasonDialogAction = ref<'cancel' | 'decline'>('cancel')
const cancellationReason = ref('')
const cancellationError = ref('')
const agentName = ref('Agent')
const assignedProperties = computed(() => store.properties)
const assignedInquiries = computed(() => store.inquiries
  .map(inquiry => ({
    ...inquiry,
    property: store.properties.find(property => property.id === inquiry.property_id),
    customer: store.users.find(user => user.id === inquiry.user_id)
  })))
const assignedAppointments = computed(() => store.viewingAppointments
  .filter((appointment) => {
    const normalized = normalizeViewingStatus(appointment.status)
    const backend = normalizeBackendViewingStatus(appointment.backend_status)
    return normalized !== 'cancelled'
      && normalized !== 'declined'
      && backend !== 'CANCELLED'
      && backend !== 'DECLINED'
  })
  .map(appointment => ({
    appointment,
    property: store.properties.find(property => property.id === appointment.property_id)
  }))
  .sort((a, b) => compareViewingSchedule(a.appointment, b.appointment)))

const propertyTypes = ref<BackendPropertyType[]>([])
const listingTypes = ref<BackendListingType[]>([])
const provinces = ref<Array<{ id: number; name: string }>>([])
const cities = ref<Array<{ id: number; provinceId: number; name: string }>>([])
const barangays = ref<Array<{ id: number; cityMunicipalityId: number; name: string }>>([])
const selectedPropertyType = computed(() => propertyTypes.value.find(type => type.id === Number(listingForm.propertyTypeId)))
const selectedListingType = computed(() => listingTypes.value.find(type => type.id === Number(listingForm.listingTypeId)))
const isRentalListing = computed(() => selectedListingType.value?.code.trim().toUpperCase() === 'RENT')
const photos = ref<File[]>([])
const photoPreviews = ref<Array<{ name: string; url: string }>>([])
const photoError = ref('')
const listingMessage = ref('')
const listingError = ref('')
const listingBusy = ref(false)
const draftPropertyId = ref<number | null>(null)
const editingPropertyId = ref<number | null>(null)
const downPaymentTouched = ref(false)
const uploadedPhotoCount = ref(0)
const backendPropertiesById = reactive<Record<number, BackendProperty>>({})
const draftActionBusy = reactive<Record<number, boolean>>({})
const draftActionErrors = reactive<Record<number, string>>({})
const draftActionMessages = reactive<Record<number, string>>({})
const listingForm = reactive({
  title: '',
  description: '',
  price: '',
  downPayment: '',
  annualInterestRate: String(DEFAULT_ANNUAL_INTEREST_RATE),
  loanTermYears: String(DEFAULT_LOAN_TERM_YEARS),
  propertyTypeId: '',
  listingTypeId: '',
  provinceId: '',
  cityId: '',
  barangayId: '',
  floorArea: '',
  lotArea: '',
  bedrooms: '',
  bathrooms: '',
  addressLine: ''
})

const listingMortgagePreview = computed(() => {
  if (isRentalListing.value) return null
  const price = Number(listingForm.price)
  if (!Number.isFinite(price) || price <= 0) return null
  const down = listingForm.downPayment === ''
    ? defaultDownPaymentForPrice(price)
    : Number(listingForm.downPayment)
  const rate = listingForm.annualInterestRate === ''
    ? DEFAULT_ANNUAL_INTEREST_RATE
    : Number(listingForm.annualInterestRate)
  const years = listingForm.loanTermYears === ''
    ? DEFAULT_LOAN_TERM_YEARS
    : Number(listingForm.loanTermYears)
  if (!Number.isFinite(down) || !Number.isFinite(rate) || !Number.isFinite(years)) return null
  return calculateMonthlyMortgage(price, down, rate, years)
})

function listingImage(propertyId: number) {
  return store.propertyImages
    .filter(image => image.property_id === propertyId)
    .sort((a, b) => a.display_order - b.display_order)[0]?.image_url || ''
}

function listingImageCount(propertyId: number) {
  return store.propertyImages.filter(image => image.property_id === propertyId).length
}

function canSubmitDraft(status: Property['listing_status']) {
  return status === 'draft' || status === 'rejected'
}

function formatPrice(price: number) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(price)
}

function userFromResponse(response: AuthenticatedUserResponse) {
  return 'user' in response ? response.user : response
}

function mapPropertyStatus(code: string): Property['listing_status'] {
  const status = code.toLowerCase()
  if (status === 'active' || status === 'available') return 'available'
  if (status === 'sold' || status === 'rented' || status === 'draft'
    || status === 'pending_review' || status === 'rejected' || status === 'inactive') return status
  return 'inactive'
}

function mapBackendProperty(item: BackendProperty): Property {
  const location = item.barangay
  const address = [
    item.addressLine,
    location.name,
    location.cityMunicipality.name,
    location.cityMunicipality.province.name
  ].filter((part): part is string => Boolean(part?.trim()))

  return {
    id: item.id,
    professional_id: item.professional.id,
    tenant_id: null,
    barangay_id: location.id,
    title: item.title,
    description: item.description,
    listing_type: item.typeAndStatus.listingType.code.toLowerCase() as Property['listing_type'],
    property_type: item.propertyType.code.toLowerCase() as Property['property_type'],
    price: Number(item.price),
    down_payment: item.downPayment != null ? Number(item.downPayment) : null,
    annual_interest_rate: item.annualInterestRate != null ? Number(item.annualInterestRate) : null,
    loan_term_years: item.loanTermYears != null ? Number(item.loanTermYears) : null,
    floor_area: Number(item.floorArea || 0),
    lot_area: Number(item.lotArea || 0),
    bedrooms: item.bedrooms || 0,
    bathrooms: item.bathrooms || 0,
    address_line: address.join(', '),
    latitude: item.latitude === null ? null : Number(item.latitude),
    longitude: item.longitude === null ? null : Number(item.longitude),
    listing_status: mapPropertyStatus(item.typeAndStatus.listingStatus.code),
    created_at: item.createdAt,
    updated_at: item.updatedAt
  }
}

function applyProperties(items: BackendProperty[]) {
  Object.keys(backendPropertiesById).forEach(key => delete backendPropertiesById[Number(key)])
  items.forEach((item) => {
    backendPropertiesById[item.id] = item
  })
  store.properties = items.map(mapBackendProperty)
  store.propertyImages = items.flatMap(item => item.images.map(image => ({
    id: image.id,
    property_id: item.id,
    image_url: image.imageUrl,
    display_order: image.displayOrder,
    created_at: item.createdAt
  })))
}

async function refreshMyProperties() {
  const response = await api.getMineProperties({ limit: 100 })
  applyProperties(response.data)
}

function mapInquiryStatus(status: string): 'new' | 'contacted' | 'closed' {
  const normalized = status.toLowerCase()
  if (normalized === 'new') return 'new'
  if (normalized === 'responded' || normalized === 'contacted') return 'contacted'
  return 'closed'
}

function mapViewing(viewing: BackendViewing): ViewingAppointment {
  const backendStatus = normalizeBackendViewingStatus(viewing.status)
  const scheduledAt = new Date(viewing.scheduledAt)
  const validDate = !Number.isNaN(scheduledAt.getTime())
  const date = validDate
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(scheduledAt)
    : viewing.scheduledAt || ''
  const time = validDate
    ? new Intl.DateTimeFormat('en-PH', {
        timeZone: 'Asia/Manila',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }).format(scheduledAt)
    : ''

  return {
    id: viewing.id,
    property_id: viewing.property?.id ?? 0,
    name: viewing.consumer?.fullName || 'Customer',
    email: viewing.consumer?.email || '',
    phone: viewing.consumer?.phone || '',
    scheduled_at: viewing.scheduledAt || '',
    preferred_date: date,
    preferred_time: time,
    note: viewing.consumerNote || '',
    cancellation_reason: viewing.cancellationReason || '',
    status: normalizeViewingStatus(backendStatus),
    backend_status: backendStatus,
    created_at: viewing.createdAt,
    updated_at: viewing.updatedAt || viewing.cancelledAt || viewing.confirmedAt || viewing.createdAt
  }
}

async function refreshReceivedViewings() {
  const viewings = await api.getReceivedViewings({ page: 1, limit: 100 })
  store.viewingAppointments = viewings.data.map(mapViewing)
}

function mapInquiries(inquiries: BackendInquiry[]) {
  const uniqueUsers = new Map(
    inquiries
      .filter(inquiry => inquiry.user)
      .map(inquiry => [inquiry.user.id, inquiry.user])
  )
  store.users = [
    ...store.users.filter(user => user.role !== 'user'),
    ...[...uniqueUsers.values()].map(user => ({
      id: user.id,
      name: user.fullName,
      email: user.email,
      phone_number: user.phone || '',
      role: 'user' as const,
      account_status: 'active' as const,
      created_at: '',
      updated_at: ''
    }))
  ]
  store.inquiries = inquiries.map(inquiry => ({
    id: inquiry.id,
    property_id: inquiry.property?.id ?? 0,
    user_id: inquiry.user?.id ?? 0,
    professional_id: inquiry.property?.professional?.id ?? 0,
    message: inquiry.message,
    inquiry_status: mapInquiryStatus(inquiry.inquiryStatus || 'NEW'),
    created_at: inquiry.createdAt,
    updated_at: inquiry.updatedAt
  }))
}

async function loadCities() {
  cities.value = []
  barangays.value = []
  listingForm.cityId = ''
  listingForm.barangayId = ''
  if (!listingForm.provinceId) return
  try {
    cities.value = await api.getCities(Number(listingForm.provinceId))
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

async function loadBarangays() {
  barangays.value = []
  listingForm.barangayId = ''
  if (!listingForm.cityId) return
  try {
    barangays.value = await api.getBarangays(Number(listingForm.cityId))
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

function clearPhotoPreviews() {
  photoPreviews.value.forEach(photo => URL.revokeObjectURL(photo.url))
  photoPreviews.value = []
}

function validatePhotoFiles(files: File[]) {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
  const invalidFile = files.find(file => !allowedTypes.has(file.type) || file.size > 5 * 1024 * 1024)
  if (!invalidFile) return ''
  return invalidFile.size > 5 * 1024 * 1024
    ? `${invalidFile.name} exceeds the 5 MB limit.`
    : `${invalidFile.name} is not a JPEG, PNG, or WebP image.`
}

function selectPhotos(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  if (!files.length) return

  const validationError = validatePhotoFiles(files)
  if (validationError) {
    if (draftPropertyId.value === null) {
      clearPhotoPreviews()
      photos.value = []
    }
    photoError.value = validationError
    input.value = ''
    return
  }

  if (draftPropertyId.value === null) {
    clearPhotoPreviews()
    photos.value = files
    photoPreviews.value = files.map(file => ({
      name: file.name,
      url: URL.createObjectURL(file)
    }))
  } else {
    photos.value = [...photos.value, ...files]
    photoPreviews.value = [
      ...photoPreviews.value,
      ...files.map(file => ({
        name: file.name,
        url: URL.createObjectURL(file)
      }))
    ]
  }

  photoError.value = ''
  listingMessage.value = ''
  listingError.value = ''
  input.value = ''
}

function handleListingPriceInput() {
  if (downPaymentTouched.value) return
  const price = Number(listingForm.price)
  listingForm.downPayment = Number.isFinite(price) && price > 0
    ? String(defaultDownPaymentForPrice(price))
    : ''
}

function handleDownPaymentInput() {
  downPaymentTouched.value = true
}

function applyDefaultDownPayment() {
  const price = Number(listingForm.price)
  downPaymentTouched.value = false
  listingForm.downPayment = Number.isFinite(price) && price > 0
    ? String(defaultDownPaymentForPrice(price))
    : ''
}

function resetListingForm() {
  Object.assign(listingForm, {
    title: '',
    description: '',
    price: '',
    downPayment: '',
    annualInterestRate: String(DEFAULT_ANNUAL_INTEREST_RATE),
    loanTermYears: String(DEFAULT_LOAN_TERM_YEARS),
    propertyTypeId: '',
    listingTypeId: '',
    provinceId: '',
    cityId: '',
    barangayId: '',
    floorArea: '',
    lotArea: '',
    bedrooms: '',
    bathrooms: '',
    addressLine: ''
  })
  cities.value = []
  barangays.value = []
  photos.value = []
  clearPhotoPreviews()
  photoError.value = ''
  listingError.value = ''
  draftPropertyId.value = null
  editingPropertyId.value = null
  downPaymentTouched.value = false
  uploadedPhotoCount.value = 0
}

async function startEditingListing(propertyId: number) {
  const backend = backendPropertiesById[propertyId]
  const local = store.properties.find(item => item.id === propertyId)
  if (!backend && !local) return

  listingMessage.value = ''
  listingError.value = ''
  photoError.value = ''
  photos.value = []
  clearPhotoPreviews()
  uploadedPhotoCount.value = 0
  draftPropertyId.value = null
  editingPropertyId.value = propertyId

  const price = backend ? Number(backend.price) : (local?.price || 0)
  const resolved = resolveListingFinancing({
    price,
    down_payment: backend?.downPayment != null ? Number(backend.downPayment) : local?.down_payment ?? null,
    annual_interest_rate: backend?.annualInterestRate != null ? Number(backend.annualInterestRate) : local?.annual_interest_rate ?? null,
    loan_term_years: backend?.loanTermYears != null ? Number(backend.loanTermYears) : local?.loan_term_years ?? null
  })
  downPaymentTouched.value = backend?.downPayment != null || local?.down_payment != null

  const provinceId = backend?.barangay?.cityMunicipality?.province?.id
  const cityId = backend?.barangay?.cityMunicipality?.id
  const barangayId = backend?.barangay?.id

  Object.assign(listingForm, {
    title: backend?.title ?? local?.title ?? '',
    description: backend?.description ?? local?.description ?? '',
    price: price ? String(price) : '',
    downPayment: price ? String(resolved.downPayment) : '',
    annualInterestRate: String(resolved.annualInterestRate),
    loanTermYears: String(resolved.loanTermYears),
    propertyTypeId: backend?.propertyType?.id ? String(backend.propertyType.id) : '',
    listingTypeId: backend?.typeAndStatus?.listingType?.id ? String(backend.typeAndStatus.listingType.id) : '',
    provinceId: provinceId ? String(provinceId) : '',
    cityId: cityId ? String(cityId) : '',
    barangayId: barangayId ? String(barangayId) : '',
    floorArea: backend?.floorArea != null ? String(backend.floorArea) : (local?.floor_area ? String(local.floor_area) : ''),
    lotArea: backend?.lotArea != null ? String(backend.lotArea) : (local?.lot_area ? String(local.lot_area) : ''),
    bedrooms: backend?.bedrooms != null ? String(backend.bedrooms) : (local?.bedrooms ? String(local.bedrooms) : ''),
    bathrooms: backend?.bathrooms != null ? String(backend.bathrooms) : (local?.bathrooms ? String(local.bathrooms) : ''),
    addressLine: backend?.addressLine ?? ''
  })

  if (provinceId) {
    try {
      cities.value = await api.getCities(provinceId)
      if (cityId) {
        barangays.value = await api.getBarangays(cityId)
      } else {
        barangays.value = []
      }
    } catch (error) {
      liveStatus.value = apiErrorMessage(error)
    }
  } else {
    cities.value = []
    barangays.value = []
  }

  if (import.meta.client) {
    document.getElementById('new-listing')?.scrollIntoView({ behavior: 'smooth' })
  }
}

function cancelEditingListing() {
  listingMessage.value = ''
  resetListingForm()
}

function buildPropertyInput(): { error: string; input: CreatePropertyInput | null } {
  const price = Number(listingForm.price)
  if (!Number.isFinite(price) || price <= 0) {
    return { error: 'Enter a valid asking price greater than 0.', input: null }
  }

  let downPaymentValue: string | undefined
  let rateValue: string | undefined
  let termValue: number | undefined

  if (!isRentalListing.value) {
    const downPayment = listingForm.downPayment.trim() === ''
      ? defaultDownPaymentForPrice(price)
      : Number(listingForm.downPayment)
    if (!Number.isFinite(downPayment) || downPayment < 0) {
      return { error: 'Enter a valid down payment of 0 or greater.', input: null }
    }
    if (downPayment >= price) {
      return { error: 'Down payment must be less than the asking price.', input: null }
    }

    const annualInterestRate = listingForm.annualInterestRate.trim() === ''
      ? DEFAULT_ANNUAL_INTEREST_RATE
      : Number(listingForm.annualInterestRate)
    if (!Number.isFinite(annualInterestRate) || annualInterestRate < 0 || annualInterestRate > 30) {
      return { error: 'Enter an annual interest rate between 0% and 30%.', input: null }
    }

    const loanTermYears = listingForm.loanTermYears.trim() === ''
      ? DEFAULT_LOAN_TERM_YEARS
      : Number(listingForm.loanTermYears)
    if (!Number.isInteger(loanTermYears) || loanTermYears < 1 || loanTermYears > 40) {
      return { error: 'Enter a whole number of loan term years between 1 and 40.', input: null }
    }

    downPaymentValue = String(downPayment)
    rateValue = String(annualInterestRate)
    termValue = loanTermYears
  }

  const propertyType = selectedPropertyType.value
  return {
    error: '',
    input: {
      title: listingForm.title.trim(),
      description: listingForm.description.trim(),
      price: listingForm.price,
      ...(downPaymentValue !== undefined ? { downPayment: downPaymentValue } : {}),
      ...(rateValue !== undefined ? { annualInterestRate: rateValue } : {}),
      ...(termValue !== undefined ? { loanTermYears: termValue } : {}),
      propertyTypeId: Number(listingForm.propertyTypeId),
      listingTypeId: Number(listingForm.listingTypeId),
      barangayId: Number(listingForm.barangayId),
      ...(listingForm.floorArea ? { floorArea: listingForm.floorArea } : {}),
      ...(listingForm.lotArea ? { lotArea: listingForm.lotArea } : {}),
      ...(propertyType?.requiresRooms ? {
        bedrooms: Number(listingForm.bedrooms),
        bathrooms: Number(listingForm.bathrooms)
      } : {}),
      ...(listingForm.addressLine.trim() ? { addressLine: listingForm.addressLine.trim() } : {})
    }
  }
}

async function createAndSubmitListing() {
  listingMessage.value = ''
  listingError.value = ''
  photoError.value = ''
  const isEditing = editingPropertyId.value !== null
  const existingPhotos = isEditing && editingPropertyId.value !== null ? listingImageCount(editingPropertyId.value) : 0
  if (!isEditing && photos.value.length < 3) {
    photoError.value = 'Add at least 3 photos before submitting this listing.'
    return
  }
  if (isEditing && existingPhotos + photos.value.length < 3) {
    photoError.value = 'A listing must have at least 3 photos.'
    return
  }
  if (!listingForm.barangayId) {
    listingError.value = 'Select a province, city/municipality, and barangay.'
    return
  }

  const { error: validationError, input } = buildPropertyInput()
  if (validationError || !input) {
    listingError.value = validationError
    return
  }

  listingBusy.value = true
  liveStatus.value = ''
  try {
    if (isEditing && editingPropertyId.value !== null) {
      const targetId = editingPropertyId.value
      await api.updateProperty(targetId, input)
      while (uploadedPhotoCount.value < photos.value.length) {
        const file = photos.value[uploadedPhotoCount.value]
        if (!file) break
        await api.uploadPropertyImage(targetId, file)
        uploadedPhotoCount.value += 1
      }
      listingMessage.value = 'Listing changes saved.'
      resetListingForm()
      await refreshMyProperties().catch((error) => {
        liveStatus.value = `Listing updated, but your portfolio could not refresh: ${apiErrorMessage(error)}`
      })
      return
    }

    if (draftPropertyId.value === null) {
      const created = await api.createProperty(input)
      draftPropertyId.value = created.id
    }

    while (uploadedPhotoCount.value < photos.value.length) {
      const file = photos.value[uploadedPhotoCount.value]
      if (!file) break
      await api.uploadPropertyImage(draftPropertyId.value, file)
      uploadedPhotoCount.value += 1
    }

    await api.submitProperty(draftPropertyId.value)
    listingMessage.value = 'Listing submitted for admin review.'
    resetListingForm()
    try {
      await refreshMyProperties()
    } catch (error) {
      liveStatus.value = `Listing submitted, but your portfolio could not refresh: ${apiErrorMessage(error)}`
    }
  } catch (error) {
    const message = apiErrorMessage(error)
    listingError.value = draftPropertyId.value !== null
      ? `Draft #${draftPropertyId.value} was saved, but submission could not complete: ${message}`
      : message
    if (draftPropertyId.value !== null) {
      await refreshMyProperties().catch(() => {})
    }
  } finally {
    listingBusy.value = false
  }
}

async function uploadDraftPhotos(propertyId: number, event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return

  delete draftActionErrors[propertyId]
  delete draftActionMessages[propertyId]
  const validationError = validatePhotoFiles(files)
  if (validationError) {
    draftActionErrors[propertyId] = validationError
    return
  }

  draftActionBusy[propertyId] = true
  try {
    for (const file of files) {
      await api.uploadPropertyImage(propertyId, file)
    }
    await refreshMyProperties()
    draftActionMessages[propertyId] = `${files.length} photo${files.length === 1 ? '' : 's'} uploaded.`
  } catch (error) {
    draftActionErrors[propertyId] = apiErrorMessage(error)
  } finally {
    draftActionBusy[propertyId] = false
  }
}

async function submitExistingListing(propertyId: number) {
  delete draftActionErrors[propertyId]
  delete draftActionMessages[propertyId]
  draftActionBusy[propertyId] = true
  try {
    await api.submitProperty(propertyId)
    await refreshMyProperties()
    draftActionMessages[propertyId] = 'Submitted for admin review.'
  } catch (error) {
    draftActionErrors[propertyId] = apiErrorMessage(error)
  } finally {
    draftActionBusy[propertyId] = false
  }
}

function canCompleteViewing(appointment: ViewingAppointment) {
  return appointment.status === 'confirmed'
    && hasViewingTimePassedManila(appointment.scheduled_at, nowMs.value)
}

const ACTION_OPTION_LABELS: Partial<Record<ViewingAppointmentStatus, string>> = {
  confirmed: 'Confirm',
  reschedule_requested: 'Reschedule requested',
  declined: 'Decline',
  cancelled: 'Cancel',
  completed: 'Completed',
  no_show: 'No show'
}

function statusOptionsFor(appointment: ViewingAppointment) {
  const current = appointment.status
  const allowed = allowedViewingTransitions(current)
  return [
    { value: current, label: viewingStatusLabel(current), disabled: true },
    ...allowed.map((status) => {
      if (status === 'completed' && !canCompleteViewing(appointment)) {
        return {
          value: status,
          label: 'Completed — Available after the viewing',
          disabled: true
        }
      }
      return {
        value: status,
        label: ACTION_OPTION_LABELS[status] || viewingStatusLabel(status),
        disabled: false
      }
    })
  ]
}

async function setAppointmentStatus(appointment: ViewingAppointment, event: Event) {
  const select = event.target as HTMLSelectElement
  const status = select.value as ViewingAppointmentStatus

  if (viewingActionBusy[appointment.id] || isViewingTerminal(appointment)) {
    select.value = appointment.status
    if (isViewingTerminal(appointment)) {
      viewingError.value = `This viewing is ${viewingStatusLabel(appointment.status).toLowerCase()} and can no longer be changed.`
      await refreshReceivedViewings().catch(() => {})
    }
    return
  }

  if (!allowedViewingTransitions(appointment.status).includes(status)) {
    select.value = appointment.status
    viewingError.value = `Cannot change viewing from ${viewingStatusLabel(appointment.status)} to ${viewingStatusLabel(status)}.`
    await refreshReceivedViewings().catch(() => {})
    return
  }

  if (status === 'completed' && !canCompleteViewing(appointment)) {
    select.value = appointment.status
    viewingError.value = 'Completed is only available after the viewing time has passed (Asia/Manila).'
    await refreshReceivedViewings().catch(() => {})
    return
  }

  if (status === 'cancelled' || status === 'declined') {
    select.value = appointment.status
    reasonDialogAction.value = status === 'declined' ? 'decline' : 'cancel'
    cancellationAppointment.value = appointment
    cancellationReason.value = ''
    cancellationError.value = ''
    viewingError.value = ''
    return
  }

  const actionByStatus: Record<
    Exclude<ViewingAppointmentStatus, 'pending' | 'cancelled' | 'declined'>,
    'confirm' | 'request-reschedule' | 'complete' | 'no-show'
  > = {
    confirmed: 'confirm',
    reschedule_requested: 'request-reschedule',
    completed: 'complete',
    no_show: 'no-show'
  }
  const action = actionByStatus[status as keyof typeof actionByStatus]
  if (!action) {
    select.value = appointment.status
    return
  }

  viewingActionBusy[appointment.id] = true
  viewingError.value = ''
  try {
    const reason = action === 'request-reschedule'
      ? 'The agent requested a new viewing date. Please choose a new date and time.'
      : ''
    await api.updateViewing(appointment.id, action, reason)
    await refreshReceivedViewings()
  } catch (error) {
    viewingError.value = `Could not update the viewing status: ${apiErrorMessage(error)}`
    await refreshReceivedViewings().catch(() => {})
    const refreshed = store.viewingAppointments.find(item => item.id === appointment.id)
    select.value = refreshed?.status || appointment.status
  } finally {
    viewingActionBusy[appointment.id] = false
  }
}

async function confirmAppointmentReasonAction() {
  const appointment = cancellationAppointment.value
  const action = reasonDialogAction.value
  const reason = cancellationReason.value.trim()
  if (!appointment) return
  if (!reason) {
    cancellationError.value = action === 'decline'
      ? 'Enter a reason so the customer knows why the appointment was declined.'
      : 'Enter a reason so the customer knows why the appointment was cancelled.'
    return
  }
  if (reason.length > 500) {
    cancellationError.value = action === 'decline'
      ? 'Keep the decline reason under 500 characters.'
      : 'Keep the cancellation reason under 500 characters.'
    return
  }

  viewingActionBusy[appointment.id] = true
  cancellationError.value = ''
  viewingError.value = ''
  try {
    await api.updateViewing(appointment.id, action, reason)
    cancellationAppointment.value = null
    cancellationReason.value = ''
    cancellationError.value = ''
    await refreshReceivedViewings()
  } catch (error) {
    const message = action === 'decline'
      ? `Could not decline the viewing: ${apiErrorMessage(error)}`
      : `Could not cancel the viewing: ${apiErrorMessage(error)}`
    cancellationError.value = message
    viewingError.value = message
    await refreshReceivedViewings().catch(() => {})
  } finally {
    viewingActionBusy[appointment.id] = false
  }
}

function closeCancellationDialog() {
  if (cancellationAppointment.value && viewingActionBusy[cancellationAppointment.value.id]) return
  cancellationAppointment.value = null
  cancellationReason.value = ''
  cancellationError.value = ''
}

function isViewingActionLocked(appointment: ViewingAppointment) {
  return Boolean(viewingActionBusy[appointment.id]) || isViewingTerminal(appointment)
}

function isViewingTerminal(appointment: ViewingAppointment) {
  return isViewingTerminalStatus(appointment.status)
}

function emailHref(email: string) {
  return email ? `mailto:${email}` : undefined
}

function logout() {
  api.logout()
  return navigateTo('/')
}

onMounted(async () => {
  nowTimer = setInterval(() => {
    nowMs.value = Date.now()
  }, 30000)
  try {
    const [userResponse, properties, inquiries, viewings, types, listingTypeOptions, provinceOptions] = await Promise.all([
      api.getCurrentUser(),
      api.getMineProperties({ page: 1, limit: 100 }),
      api.getReceivedInquiries({ page: 1, limit: 100 }),
      api.getReceivedViewings({ page: 1, limit: 100 }),
      api.getPropertyTypes(),
      api.getListingTypes(),
      api.getProvinces()
    ])
    agentName.value = userFromResponse(userResponse).fullName
    propertyTypes.value = types.filter(type => type)
    listingTypes.value = listingTypeOptions
    provinces.value = provinceOptions
    applyProperties(properties.data)
    mapInquiries(inquiries.data)
    store.viewingAppointments = viewings.data.map(mapViewing)
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
})

onUnmounted(() => {
  clearPhotoPreviews()
  if (nowTimer) {
    clearInterval(nowTimer)
    nowTimer = null
  }
})
</script>

<template>
  <div class="agent-page">
    <header class="agent-header">
      <NuxtLink class="brand" to="/" aria-label="KayaHomes home">
        <span class="brand-mark">KH</span>
        <span>KayaHomes<small>AGENT WORKSPACE</small></span>
      </NuxtLink>
      <nav><NuxtLink to="/">Marketplace</NuxtLink><NuxtLink to="/portal">Submit ID documents</NuxtLink><a href="#appointments">Viewing appointments</a><button class="logout-link" type="button" @click="logout">Log out</button></nav>
    </header>
    <p v-if="liveStatus" class="viewing-error page-error" role="alert">{{ liveStatus }}</p>

    <main class="agent-main">
      <section class="welcome">
        <div>
          <span class="eyebrow">AGENT PORTAL</span>
          <h1>Welcome, {{ agentName }}.</h1>
          <p>Manage your listings and follow up on customer activity.</p>
        </div>
      </section>

      <section class="summary-grid" aria-label="Agent activity summary">
        <article><span>My listings</span><strong>{{ assignedProperties.length }}</strong></article>
        <article><span>Customer inquiries</span><strong>{{ assignedInquiries.length }}</strong></article>
        <article><span>Viewing requests</span><strong>{{ assignedAppointments.length }}</strong></article>
      </section>

      <section class="agent-panel">
        <div class="panel-heading"><div><span class="eyebrow">PROPERTY PORTFOLIO</span><h2>My listings</h2></div></div>
        <p v-if="!assignedProperties.length" class="empty-state">No listings are assigned to this agent.</p>
        <article v-for="property in assignedProperties" :key="property.id" class="listing-row">
          <img v-if="listingImage(property.id)" class="listing-image" :src="listingImage(property.id)" :alt="property.title">
          <div class="listing-details">
            <div class="listing-title-line">
              <strong>{{ property.title }}</strong>
              <span class="listing-status" :class="`status-${property.listing_status}`">{{ property.listing_status.replace('_', ' ') }}</span>
            </div>
            <small>{{ property.listing_type === 'sale' ? 'For sale' : 'For rent' }} · {{ property.property_type }} · {{ property.address_line }}</small>
            <span class="listing-features">
              <span v-if="property.bedrooms">{{ property.bedrooms }} beds</span>
              <span v-if="property.bathrooms">{{ property.bathrooms }} baths</span>
              <span>{{ property.floor_area || property.lot_area }} m²</span>
              <span>{{ listingImageCount(property.id) }} {{ listingImageCount(property.id) === 1 ? 'photo' : 'photos' }}</span>
            </span>
            <div class="draft-actions">
              <button class="draft-edit-btn" type="button" :disabled="draftActionBusy[property.id] || listingBusy" @click="startEditingListing(property.id)">
                Edit
              </button>
              <template v-if="canSubmitDraft(property.listing_status)">
                <label class="draft-upload-label" :class="{ disabled: draftActionBusy[property.id] }">
                  <span>Add photos</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple :disabled="draftActionBusy[property.id]" @change="uploadDraftPhotos(property.id, $event)">
                </label>
                <button class="draft-submit-btn" type="button" :disabled="draftActionBusy[property.id]" @click="submitExistingListing(property.id)">
                  {{ draftActionBusy[property.id] ? 'Working…' : 'Submit for review' }}
                </button>
              </template>
            </div>
            <p v-if="draftActionErrors[property.id]" class="form-error" role="alert">{{ draftActionErrors[property.id] }}</p>
            <p v-if="draftActionMessages[property.id]" class="form-success" role="status">{{ draftActionMessages[property.id] }}</p>
          </div>
          <span class="listing-price">{{ formatPrice(property.price) }}<small v-if="property.listing_type === 'rent'"> / month</small></span>
        </article>
      </section>

      <section id="new-listing" class="agent-panel">
        <div class="panel-heading">
          <div>
            <span class="eyebrow">{{ editingPropertyId !== null ? 'EDIT LISTING' : 'NEW LISTING' }}</span>
            <h2>{{ editingPropertyId !== null ? 'Edit property listing' : 'Create a property listing' }}</h2>
          </div>
          <button v-if="editingPropertyId !== null" class="draft-edit-btn" type="button" :disabled="listingBusy" @click="cancelEditingListing">Cancel edit</button>
        </div>
        <form class="listing-form" @submit.prevent="createAndSubmitListing">
          <label>Title
            <input v-model.trim="listingForm.title" required minlength="5" maxlength="100" placeholder="5–100 characters">
          </label>
          <label>Description
            <textarea v-model.trim="listingForm.description" required minlength="20" maxlength="5000" rows="4" placeholder="At least 20 characters"></textarea>
          </label>
          <div class="form-grid">
            <label>Asking price (PHP)
              <input v-model="listingForm.price" type="number" min="0.01" step="0.01" required @input="handleListingPriceInput">
            </label>
            <label>Listing type
              <select v-model="listingForm.listingTypeId" required>
                <option value="" disabled>Select sale or rent</option>
                <option v-for="type in listingTypes" :key="type.id" :value="String(type.id)">{{ type.name }}</option>
              </select>
            </label>
            <template v-if="!isRentalListing">
              <label>
                <span class="field-label-row">
                  <span>Down payment (PHP)</span>
                  <button v-if="downPaymentTouched && Number(listingForm.price) > 0" type="button" class="inline-reset-btn" @click="applyDefaultDownPayment">Use 20%</button>
                </span>
                <input v-model="listingForm.downPayment" type="number" min="0" step="0.01" placeholder="Defaults to 20% of asking price" @input="handleDownPaymentInput">
              </label>
              <label>Annual interest rate (%)
                <input v-model="listingForm.annualInterestRate" type="number" min="0" max="30" step="0.01" placeholder="7">
              </label>
              <label>Loan term (years)
                <input v-model="listingForm.loanTermYears" type="number" min="1" max="40" step="1" placeholder="20">
              </label>
            </template>
            <label>Property type
              <select v-model="listingForm.propertyTypeId" required>
                <option value="" disabled>Select property type</option>
                <option v-for="type in propertyTypes" :key="type.id" :value="String(type.id)">{{ type.name }}</option>
              </select>
            </label>
            <label v-if="selectedPropertyType?.requiresFloorArea">Floor area (m²)
              <input v-model="listingForm.floorArea" type="number" min="0.01" step="0.01" required>
            </label>
            <label v-if="selectedPropertyType?.requiresLotArea">Lot area (m²)
              <input v-model="listingForm.lotArea" type="number" min="0.01" step="0.01" required>
            </label>
            <label v-if="selectedPropertyType?.requiresRooms">Bedrooms
              <input v-model="listingForm.bedrooms" type="number" min="0" step="1" required>
            </label>
            <label v-if="selectedPropertyType?.requiresRooms">Bathrooms
              <input v-model="listingForm.bathrooms" type="number" min="0" step="1" required>
            </label>
            <label>Province
              <select v-model="listingForm.provinceId" required @change="loadCities">
                <option value="" disabled>Select province</option>
                <option v-for="province in provinces" :key="province.id" :value="String(province.id)">{{ province.name }}</option>
              </select>
            </label>
            <label>City / municipality
              <select v-model="listingForm.cityId" required :disabled="!cities.length" @change="loadBarangays">
                <option value="" disabled>Select city / municipality</option>
                <option v-for="city in cities" :key="city.id" :value="String(city.id)">{{ city.name }}</option>
              </select>
            </label>
            <label>Barangay
              <select v-model="listingForm.barangayId" required :disabled="!barangays.length">
                <option value="" disabled>Select barangay</option>
                <option v-for="barangay in barangays" :key="barangay.id" :value="String(barangay.id)">{{ barangay.name }}</option>
              </select>
            </label>
            <label>Address (optional)
              <input v-model.trim="listingForm.addressLine" maxlength="150">
            </label>
          </div>
          <p v-if="listingMortgagePreview" class="form-help">
            Mortgage estimate: {{ formatPrice(listingMortgagePreview.monthlyPayment) }} / month · Loan amount {{ formatPrice(listingMortgagePreview.loanAmount) }} ({{ formatPrice(listingMortgagePreview.downPayment) }} down · {{ listingMortgagePreview.annualInterestRate }}% · {{ listingMortgagePreview.loanTermYears }} years)
          </p>
          <label>Property photos (JPEG, PNG or WebP; up to 5 MB each)
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple :disabled="listingBusy" @change="selectPhotos">
          </label>
          <p class="form-help">
            <template v-if="editingPropertyId !== null">
              {{ listingImageCount(editingPropertyId) }} existing {{ listingImageCount(editingPropertyId) === 1 ? 'photo' : 'photos' }} · {{ photos.length }} new selected ({{ uploadedPhotoCount }} uploaded).
            </template>
            <template v-else>
              At least 3 photos are required before submitting for review. {{ photos.length }} selected; {{ uploadedPhotoCount }} uploaded.
            </template>
          </p>
          <div v-if="photoPreviews.length" class="photo-preview-grid" aria-label="Selected property photo previews">
            <figure v-for="(photo, index) in photoPreviews" :key="photo.url" class="photo-preview">
              <img :src="photo.url" :alt="`Selected photo ${index + 1}: ${photo.name}`">
              <figcaption>
                <span>{{ photo.name }}</span>
                <small v-if="index < uploadedPhotoCount">Uploaded</small>
              </figcaption>
            </figure>
          </div>
          <p v-if="photoError" class="form-error" role="alert">{{ photoError }}</p>
          <p v-if="listingError" class="form-error" role="alert">{{ listingError }}</p>
          <p v-if="listingMessage" class="form-success" role="status">{{ listingMessage }}</p>
          <p v-if="draftPropertyId !== null" class="form-help">Draft #{{ draftPropertyId }} is saved. You can add more photos if needed and retry submission.</p>
          <button class="submit-listing" type="submit" :disabled="listingBusy">
            {{ listingBusy
              ? (editingPropertyId !== null ? 'Saving changes…' : 'Uploading and submitting…')
              : editingPropertyId !== null
                ? 'Save listing changes'
                : draftPropertyId !== null ? 'Retry and submit listing' : 'Create draft and submit for review' }}
          </button>
        </form>
      </section>

      <section class="agent-panel">
        <div class="panel-heading"><div><span class="eyebrow">CUSTOMER ACTIVITY</span><h2>Inquiries</h2></div></div>
        <p v-if="!assignedInquiries.length" class="empty-state">No customer inquiries for this agent yet.</p>
        <article v-for="inquiry in assignedInquiries" :key="inquiry.id" class="activity-card">
          <div class="activity-heading">
            <div><strong>{{ inquiry.customer?.name || 'Customer' }}</strong><small>{{ inquiry.property?.title || 'Property listing' }} · {{ inquiry.created_at.slice(0, 10) }}</small></div>
            <span class="status">{{ inquiry.inquiry_status }}</span>
          </div>
          <p>{{ inquiry.message }}</p>
          <a v-if="inquiry.customer?.email" :href="`mailto:${inquiry.customer.email}`">Reply to {{ inquiry.customer.email }} ↗</a>
        </article>
      </section>

      <section id="appointments" class="agent-panel">
        <div class="panel-heading"><div><span class="eyebrow">SCHEDULE</span><h2>Viewing requests</h2><p class="appointments-intro">Pending requests appear first, followed by reschedule requests and confirmed viewings. Cancelled and declined viewings are hidden here.</p></div><span class="appointments-count">{{ assignedAppointments.length }} total</span></div>
        <p v-if="viewingError" class="viewing-error" role="alert">{{ viewingError }}</p>
        <p v-if="!assignedAppointments.length" class="empty-state">No viewing requests for this agent’s listings yet.</p>
        <div v-else class="appointments-grid">
        <article v-for="{ appointment, property } in assignedAppointments" :key="appointment.id" class="appointment-card">
          <div class="activity-heading">
            <div><strong>{{ appointment.name }}</strong><small>{{ property?.title || 'Property listing' }} · {{ appointment.preferred_date }} at {{ appointment.preferred_time }}</small></div>
            <span class="viewing-badge" :class="`tone-${viewingBadgeTone(appointment.status)}`">{{ viewingStatusLabel(appointment.status) }}</span>
          </div>
          <a v-if="appointment.email" class="appointment-email" :href="emailHref(appointment.email)">{{ appointment.email }}</a>
          <p v-if="appointment.note">{{ appointment.note }}</p>
          <div class="appointment-controls">
            <label>Status
              <select :value="appointment.status" :disabled="isViewingActionLocked(appointment)" @change="setAppointmentStatus(appointment, $event)">
                <option v-for="option in statusOptionsFor(appointment)" :key="option.value" :value="option.value" :disabled="option.disabled">{{ option.label }}</option>
              </select>
            </label>
            <small v-if="appointment.status === 'confirmed' && !canCompleteViewing(appointment)" class="completion-hint">Completed: Available after the viewing</small>
          </div>
        </article>
        </div>
      </section>
    </main>
    <div v-if="cancellationAppointment" class="cancel-dialog-backdrop" @click.self="closeCancellationDialog" @keydown.esc="closeCancellationDialog">
      <section class="cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-dialog-title">
        <span class="eyebrow">{{ reasonDialogAction === 'decline' ? 'DECLINE VIEWING' : 'CANCEL VIEWING' }}</span>
        <h2 id="cancel-dialog-title">{{ reasonDialogAction === 'decline' ? 'Decline viewing' : 'Tell the customer why' }}</h2>
        <p>{{ reasonDialogAction === 'decline'
          ? 'The customer will see this reason with their viewing request. Declining cannot be undone.'
          : 'The customer will see this reason with their viewing request. Cancelling cannot be undone.' }}</p>
        <label for="cancellation-reason">{{ reasonDialogAction === 'decline' ? 'Decline reason' : 'Cancellation reason' }}</label>
        <textarea id="cancellation-reason" v-model="cancellationReason" rows="4" maxlength="500" required placeholder="For example: The property is unavailable at the requested time." @input="cancellationError = ''"></textarea>
        <p v-if="cancellationError" class="cancel-dialog-error" role="alert">{{ cancellationError }}</p>
        <small>{{ cancellationReason.trim().length }}/500 characters</small>
        <div class="cancel-dialog-actions">
          <button type="button" class="cancel-dialog-back" :disabled="viewingActionBusy[cancellationAppointment.id]" @click="closeCancellationDialog">Keep appointment</button>
          <button type="button" class="cancel-dialog-confirm" :disabled="viewingActionBusy[cancellationAppointment.id] || !cancellationReason.trim()" @click="confirmAppointmentReasonAction">
            {{ viewingActionBusy[cancellationAppointment.id]
              ? (reasonDialogAction === 'decline' ? 'Declining…' : 'Cancelling…')
              : (reasonDialogAction === 'decline' ? 'Confirm decline' : 'Confirm cancellation') }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.agent-page{min-height:100vh;background:#f7f6f1;color:var(--ink);font-family:var(--font-simple)}
.agent-header{min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 6%;border-bottom:1px solid var(--line);background:#fff}
.brand{display:flex;align-items:center;gap:11px;color:var(--ink);font-size:15px;font-weight:700}.brand small{display:block;margin-top:3px;color:var(--muted);font-size:10px;font-weight:500;letter-spacing:2px}.brand-mark{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--green);color:var(--green)}
.agent-header nav{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}.agent-header nav a,.agent-header nav button{padding:10px 12px;border-radius:4px;color:var(--green);font-size:14px;font-weight:700}.agent-header nav a:hover,.agent-header nav a:focus-visible,.agent-header nav button:hover,.agent-header nav button:focus-visible{background:#edf2ed;outline-color:var(--green)}.agent-header nav button{cursor:pointer}.agent-header nav .logout-link{border:1px solid var(--line);background:#fff}.activity-card>a,.activity-heading>a{color:var(--green);font-size:10px;font-weight:700}
.agent-main{width:min(980px,90%);margin:0 auto;padding:42px 0 64px}
.welcome{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:22px}.eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}.welcome h1{margin:6px 0;font-size:36px}.welcome p{margin:0;color:#59635c;font-size:12px}.appointment-controls select,.appointment-controls input{min-width:190px;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:11px}
.summary-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:22px}.summary-grid article{display:grid;gap:8px;padding:16px;border:1px solid var(--line);background:#fff}.summary-grid span{color:var(--muted);font-size:10px}.summary-grid strong{font-size:22px}
.agent-panel{margin-bottom:18px;padding:22px;border:1px solid var(--line);background:#fff}.panel-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:14px}.panel-heading h2{margin:5px 0 0;font-size:18px}.appointments-intro{max-width:620px;margin:7px 0 0;color:var(--muted);font-size:11px;line-height:1.5}.appointments-count{flex:none;padding:7px 10px;border:1px solid var(--line);background:#f8f8f4;color:var(--muted);font-size:10px}.empty-state{margin:0;color:var(--muted);font-size:11px}.listing-row{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:13px 0;border-top:1px solid var(--line)}.listing-row>div,.activity-heading>div{display:grid;gap:5px}.listing-row strong,.activity-heading strong{font-size:12px}.listing-row small,.activity-heading small{color:var(--muted);font-size:10px}.listing-image{width:78px;height:68px;flex:none;object-fit:cover}.listing-details{flex:1;min-width:0}.listing-title-line{display:flex;align-items:center;gap:9px}.listing-status{padding:4px 7px;background:#edf5ef;color:#246c36;font-size:8px;font-weight:700;text-transform:capitalize}.listing-status.status-sold,.listing-status.status-rented,.listing-status.status-pending_review{background:#f4f1e9;color:#6d5b37}.listing-status.status-draft{background:#eef2f6;color:#334e68}.listing-status.status-rejected{background:#fff0f0;color:#a72b2b}.listing-features{display:flex;flex-wrap:wrap;gap:9px;color:var(--muted);font-size:9px}.draft-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px}.draft-upload-label{position:relative;display:inline-flex;align-items:center;padding:6px 10px;border:1px solid var(--line);background:#fff;color:var(--green);font-size:10px;font-weight:700;cursor:pointer}.draft-upload-label.disabled{opacity:.6;cursor:wait}.draft-upload-label input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.draft-submit-btn{border:0;padding:7px 11px;background:var(--green);color:#fff;font-size:10px;font-weight:700;cursor:pointer}.draft-submit-btn:disabled{opacity:.6;cursor:wait}.draft-edit-btn{border:1px solid var(--line);padding:6px 10px;background:#fff;color:var(--ink);font-size:10px;font-weight:700;cursor:pointer}.draft-edit-btn:disabled{opacity:.6;cursor:not-allowed}.field-label-row{display:flex;align-items:center;justify-content:space-between;gap:8px}.inline-reset-btn{padding:0;border:0;background:transparent;color:var(--green);font-size:10px;font-weight:700;cursor:pointer;text-decoration:underline}.listing-price{font-size:11px;font-weight:700;white-space:nowrap}.listing-price small{font-size:9px;font-weight:400}
.activity-card{padding:14px 0;border-top:1px solid var(--line)}.activity-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.activity-card p{color:#4e5752;font-size:11px;line-height:1.6}.appointments-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.appointment-card{display:flex;flex-direction:column;gap:8px;min-width:0;padding:16px;border:1px solid var(--line);background:linear-gradient(145deg,#fff 0%,#fbfbf8 100%);box-shadow:0 2px 8px #1a332408}.appointment-card .activity-heading{align-items:flex-start}.appointment-card .activity-heading>div{min-width:0}.appointment-card .activity-heading small{line-height:1.5}.appointment-email{color:var(--green);font-size:11px;font-weight:700;overflow-wrap:anywhere}.viewing-badge{display:inline-flex;align-items:center;flex:none;padding:5px 9px;border:1px solid transparent;border-radius:999px;font-size:10px;font-weight:700;line-height:1.2;white-space:nowrap}.viewing-badge.tone-yellow{background:#fef7dc;border-color:#ebd38a;color:#8a6500}.viewing-badge.tone-orange{background:#fff1e2;border-color:#f2c38f;color:#b45309}.viewing-badge.tone-green{background:#eaf6ed;border-color:#b7dfc1;color:#1f6b34}.viewing-badge.tone-gray{background:#eff1f0;border-color:#d7dbd8;color:#565e59}.appointment-card p{margin:2px 0;color:#4e5752;font-size:11px;line-height:1.55;overflow-wrap:anywhere}.appointment-card .appointment-controls{margin-top:auto;padding-top:7px;border-top:1px solid #e8e7e0}.appointment-controls{display:flex;flex-wrap:wrap;align-items:end;gap:8px}.appointment-controls label{display:grid;width:100%;gap:6px;color:var(--muted);font-size:10px;font-weight:700}.appointment-controls select,.appointment-controls input{width:100%;min-width:0;min-height:42px;padding:10px 12px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:12px}.appointment-controls select:disabled{background:#f4f3ef;color:var(--muted);cursor:not-allowed}.completion-hint{display:block;color:var(--muted);font-size:10px;line-height:1.4}.appointment-controls button{border:0;padding:10px 12px;background:var(--green);color:#fff;font-size:10px;font-weight:700}
.listing-form{display:grid;gap:12px}.listing-form>label,.listing-form .form-grid>label{display:grid;gap:6px;color:var(--muted);font-size:10px;font-weight:700}.listing-form input,.listing-form textarea,.listing-form select{width:100%;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:12px}.listing-form input[type=file]{padding:8px}.photo-preview-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px}.photo-preview{min-width:0;margin:0;border:1px solid var(--line);background:#fff}.photo-preview img{display:block;width:100%;height:90px;object-fit:cover}.photo-preview figcaption{display:grid;gap:4px;padding:7px;color:var(--muted);font-size:9px}.photo-preview figcaption>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.photo-preview figcaption small{color:#246c36}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.form-help{margin:0;color:var(--muted);font-size:10px;line-height:1.5}.form-error{margin:0;color:#9a342d;font-size:11px}.form-success{margin:0;color:#246c36;font-size:11px}.viewing-error{margin:0 0 12px;padding:10px 12px;border:1px solid #e7b9b9;background:#fff0f0;color:#9a342d;font-size:11px;line-height:1.5}.page-error{width:min(980px,90%);margin:18px auto 0}.submit-listing{justify-self:start;border:0;padding:11px 15px;background:var(--green);color:#fff;font-size:11px;font-weight:700;cursor:pointer}.submit-listing:disabled{opacity:.6;cursor:wait}
.cancel-dialog-backdrop{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:18px;background:#101a16b8}.cancel-dialog{width:min(480px,100%);padding:26px;background:#fff;box-shadow:0 18px 60px #10201835}.cancel-dialog h2{margin:8px 0;font-size:24px}.cancel-dialog>p{margin:0 0 18px;color:#59635c;font-size:12px;line-height:1.6}.cancel-dialog label{display:block;margin-bottom:6px;font-size:11px;font-weight:700}.cancel-dialog textarea{display:block;width:100%;resize:vertical;padding:11px;border:1px solid var(--line);font:inherit;font-size:12px}.cancel-dialog>small{display:block;margin-top:5px;color:var(--muted);font-size:10px;text-align:right}.cancel-dialog-error{margin:8px 0 0;color:#9a342d;font-size:11px;line-height:1.5}.cancel-dialog-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:9px;margin-top:20px}.cancel-dialog-actions button{padding:10px 13px;font:inherit;font-size:11px;font-weight:700;cursor:pointer}.cancel-dialog-actions button:disabled{opacity:.55;cursor:not-allowed}.cancel-dialog-back{border:1px solid var(--line);background:#fff;color:var(--ink)}.cancel-dialog-confirm{border:0;background:#9c3832;color:#fff}
@media(max-width:760px){.appointments-grid{grid-template-columns:1fr}}
@media(max-width:640px){.agent-header{min-height:0;padding:12px 5%;align-items:flex-start;flex-direction:column;gap:10px}.agent-header nav{width:100%;justify-content:flex-start;gap:4px}.agent-header nav a,.agent-header nav button{min-height:40px;padding:9px 10px;font-size:13px}.agent-main{width:92%;padding:24px 0 44px}.welcome{align-items:stretch;flex-direction:column}.welcome h1{font-size:28px}.summary-grid{grid-template-columns:1fr}.agent-panel{padding:16px}.panel-heading{flex-direction:column;align-items:flex-start;gap:8px}.appointments-count{margin-top:0}.activity-heading,.listing-row{align-items:flex-start;flex-direction:column}.appointment-card{padding:14px}.appointment-controls select{min-height:44px;font-size:14px}.cancel-dialog{padding:20px}.cancel-dialog-actions{flex-direction:column-reverse}.cancel-dialog-actions button{width:100%;min-height:44px;font-size:13px}.listing-row{gap:9px}.listing-image{width:100%;height:160px}.listing-price{padding-top:2px}.form-grid{grid-template-columns:1fr}}
</style>
