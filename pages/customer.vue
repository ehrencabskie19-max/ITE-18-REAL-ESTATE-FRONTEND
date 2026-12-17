<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRealEstateStore, type Property } from '../stores/realEstate'
import { apiErrorMessage, useKayaHomesApi, type AuthenticatedUserResponse, type BackendInquiry, type BackendViewing } from '../utils/kayaHomesApi'
import {
  compareViewingSchedule,
  normalizeViewingStatus,
  todayManilaDate,
  viewingBadgeTone,
  viewingStatusLabel
} from '../utils/viewingStatus'
import { calculateMonthlyMortgage, resolveListingFinancing } from '../utils/mortgage'

useHead({ title: 'Customer home | KayaHomes' })
definePageMeta({ middleware: 'auth', requiredRole: 'CONSUMER' })

const store = useRealEstateStore()
const api = useKayaHomesApi()
const liveStatus = ref('')
const myInquiries = ref<BackendInquiry[]>([])
const myViewings = ref<BackendViewing[]>([])
const rescheduleForms = reactive<Record<number, { date: string; time: string; note: string }>>({})
const rescheduleBusy = reactive<Record<number, boolean>>({})
const rescheduleErrors = reactive<Record<number, string>>({})
const viewingSuccessMessage = ref('')
const activityLoading = ref(true)
const savedProperties = computed(() => store.properties.filter(property => store.isFavorite(property.id)))
const searchQuery = ref('')
const propertyTypeFilter = ref('all')
const listingTypeFilter = ref('all')
const finance = ref({
  grossMonthlyIncome: 100000,
  coBorrowerIncome: 0,
  existingMonthlyDebts: 0,
  downPayment: 500000,
  annualInterestRate: 7,
  loanTermYears: 20,
  paymentRatio: 35
})
const accountFullName = ref('')
const accountEmail = ref('')
const accountPhone = ref('')
const profilePhone = ref('')
const profileBusy = ref(false)
const profileError = ref('')
const profileSuccess = ref('')
const selectedProperty = ref<Property | null>(null)
const appointmentForm = reactive({
  preferred_date: '',
  preferred_time: '',
  phone: '',
  note: ''
})
const appointmentBusy = ref(false)
const appointmentError = ref('')
const appointmentSuccess = ref('')
const minAppointmentDate = todayManilaDate()
function compareBackendViewing(a: BackendViewing, b: BackendViewing) {
  return compareViewingSchedule(
    { id: a.id, status: normalizeViewingStatus(a.status), scheduled_at: a.scheduledAt },
    { id: b.id, status: normalizeViewingStatus(b.status), scheduled_at: b.scheduledAt }
  )
}

const activeCustomerViewings = computed(() => myViewings.value
  .filter(viewing => !isClosedViewing(viewing))
  .slice()
  .sort(compareBackendViewing))
const closedCustomerViewings = computed(() => myViewings.value
  .filter(isClosedViewing)
  .slice()
  .sort(compareBackendViewing))
const closedViewingsHeading = computed(() => {
  const hasCancelled = closedCustomerViewings.value.some(viewing => normalizeViewingStatus(viewing.status) === 'cancelled')
  const hasDeclined = closedCustomerViewings.value.some(viewing => normalizeViewingStatus(viewing.status) === 'declined')
  if (hasCancelled && hasDeclined) return 'Cancelled & declined'
  if (hasDeclined) return 'Declined'
  return 'Cancelled'
})
const affordability = computed(() => {
  const nonNegative = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0
  const income = nonNegative(finance.value.grossMonthlyIncome) + nonNegative(finance.value.coBorrowerIncome)
  const debts = nonNegative(finance.value.existingMonthlyDebts)
  const paymentRatio = Math.min(100, nonNegative(finance.value.paymentRatio))
  const maximumMonthlyPayment = Math.max(0, income * paymentRatio / 100 - debts)
  const annualInterestRate = Math.min(30, nonNegative(finance.value.annualInterestRate))
  const loanTermYears = Math.min(40, Math.max(1, nonNegative(finance.value.loanTermYears) || 20))
  const months = loanTermYears * 12
  const monthlyRate = annualInterestRate / 100 / 12
  const loanAmount = monthlyRate
    ? maximumMonthlyPayment * (1 - Math.pow(1 + monthlyRate, -months)) / monthlyRate
    : maximumMonthlyPayment * months
  const downPayment = nonNegative(finance.value.downPayment)
  return {
    maximumMonthlyPayment,
    loanAmount,
    affordablePropertyPrice: loanAmount + downPayment
  }
})
const selectedPropertyPayment = computed(() => {
  const property = selectedProperty.value
  if (!property || property.listing_type !== 'sale') return null

  const financing = resolveListingFinancing(property)
  return calculateMonthlyMortgage(
    property.price,
    financing.downPayment,
    financing.annualInterestRate,
    financing.loanTermYears
  )
})
const affordableSaleListings = computed(() => store.availableProperties
  .filter(property => property.listing_type === 'sale' && property.price <= affordability.value.affordablePropertyPrice)
  .sort((a, b) => a.price - b.price))
const browsableProperties = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return store.availableProperties.filter(property => {
    const matchesSearch = !query || [
      property.title,
      property.description,
      property.address_line,
      property.property_type
    ].join(' ').toLowerCase().includes(query)
    const matchesPropertyType = propertyTypeFilter.value === 'all' || property.property_type === propertyTypeFilter.value
    const matchesListingType = listingTypeFilter.value === 'all' || property.listing_type === listingTypeFilter.value
    return matchesSearch && matchesPropertyType && matchesListingType
  })
})

function propertyImage(property: Property) {
  return store.propertyImages
    .filter(image => image.property_id === property.id)
    .sort((a, b) => a.display_order - b.display_order)[0]?.image_url || ''
}

function formatPrice(price: number) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(price)
}

function openPropertyDetails(property: Property) {
  selectedProperty.value = property
  appointmentForm.preferred_date = ''
  appointmentForm.preferred_time = ''
  appointmentForm.phone = accountPhone.value
  appointmentForm.note = ''
  appointmentError.value = ''
  appointmentSuccess.value = ''
}

function userFromResponse(response: AuthenticatedUserResponse) {
  return 'user' in response ? response.user : response
}

async function saveProfilePhone() {
  profileError.value = ''
  profileSuccess.value = ''
  const phone = profilePhone.value.trim()
  if (!/^[0-9+\-()\s]{7,20}$/.test(phone)) {
    profileError.value = 'Enter a valid phone number (7–20 characters).'
    return
  }

  profileBusy.value = true
  try {
    await api.updateMe({ phone })
    accountPhone.value = phone
    profilePhone.value = phone
    appointmentForm.phone = phone
    profileSuccess.value = 'Phone number saved to your account.'
  } catch (error) {
    profileError.value = apiErrorMessage(error)
  } finally {
    profileBusy.value = false
  }
}

async function toggleBackendFavorite(propertyId: number) {
  try {
    if (store.isFavorite(propertyId)) await api.removeFavorite(propertyId)
    else await api.addFavorite(propertyId)
    store.toggleFavorite(propertyId)
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

function logout() {
  api.logout()
  store.favorites = []
  store.onlyFavorites = false
  return navigateTo('/')
}

function buildManilaScheduledAt(preferredDate: string, preferredTime: string) {
  if (!preferredDate || !preferredTime) {
    return { error: 'Choose a preferred viewing date and time.', scheduledAt: '' }
  }
  if (preferredDate < minAppointmentDate) {
    return { error: 'Choose a viewing date that is today or later.', scheduledAt: '' }
  }
  const timeParts = preferredTime.split(':')
  const normalizedTime = timeParts.length >= 2
    ? `${timeParts[0]?.padStart(2, '0')}:${timeParts[1]?.padStart(2, '0')}:00`
    : '09:00:00'
  const scheduledDate = new Date(`${preferredDate}T${normalizedTime}+08:00`)
  if (Number.isNaN(scheduledDate.getTime())) {
    return { error: 'Choose a valid viewing date and time.', scheduledAt: '' }
  }
  return { error: '', scheduledAt: scheduledDate.toISOString() }
}

async function refreshMyViewings() {
  const response = await api.getMineViewings({ page: 1, limit: 100 })
  myViewings.value = Array.isArray(response?.data) ? response.data : []
}

function ensureRescheduleForm(viewingId: number) {
  if (!rescheduleForms[viewingId]) {
    rescheduleForms[viewingId] = { date: '', time: '', note: '' }
  }
  return rescheduleForms[viewingId]
}

async function submitRescheduleViewing(viewing: BackendViewing) {
  const form = ensureRescheduleForm(viewing.id)
  delete rescheduleErrors[viewing.id]
  viewingSuccessMessage.value = ''

  const { error, scheduledAt } = buildManilaScheduledAt(form.date, form.time)
  if (error) {
    rescheduleErrors[viewing.id] = error
    return
  }

  rescheduleBusy[viewing.id] = true
  try {
    await api.rescheduleViewing(viewing.id, scheduledAt, form.note.trim())
    delete rescheduleForms[viewing.id]
    viewingSuccessMessage.value = 'Your new viewing date and time were submitted and the request is now Pending.'
    await refreshMyViewings()
  } catch (err) {
    rescheduleErrors[viewing.id] = `Could not reschedule the viewing: ${apiErrorMessage(err)}`
    await refreshMyViewings().catch(() => {})
  } finally {
    rescheduleBusy[viewing.id] = false
  }
}

async function submitViewingRequest() {
  appointmentError.value = ''
  appointmentSuccess.value = ''
  if (!selectedProperty.value) return

  const phone = appointmentForm.phone.trim()
  if (!/^[0-9+\-()\s]{7,20}$/.test(phone)) {
    appointmentError.value = 'Enter a valid contact phone number (7–20 characters) before booking a viewing.'
    return
  }
  const { error: dateError, scheduledAt } = buildManilaScheduledAt(
    appointmentForm.preferred_date,
    appointmentForm.preferred_time
  )
  if (dateError) {
    appointmentError.value = dateError
    return
  }

  appointmentBusy.value = true
  try {
    if (phone !== accountPhone.value) {
      await api.updateMe({ phone })
      accountPhone.value = phone
      profilePhone.value = phone
    }
    await api.bookViewing(selectedProperty.value.id, scheduledAt, appointmentForm.note.trim())
    appointmentSuccess.value = 'Your viewing request has been sent to the agent.'
    try {
      await refreshMyViewings()
    } catch (error) {
      liveStatus.value = `Your viewing was sent, but the list could not refresh: ${apiErrorMessage(error)}`
    }
  } catch (error) {
    appointmentError.value = apiErrorMessage(error)
  } finally {
    appointmentBusy.value = false
  }
}

onMounted(async () => {
  const [userResult, propertiesResult, favoritesResult, inquiriesResult, viewingsResult] = await Promise.allSettled([
    api.getCurrentUser(),
    store.loadPublicData(),
    store.loadFavorites(),
    api.getMineInquiries({ page: 1, limit: 100 }),
    api.getMineViewings({ page: 1, limit: 100 })
  ])
  const errors: string[] = []
  if (userResult.status === 'fulfilled') {
    const user = userFromResponse(userResult.value)
    accountFullName.value = user.fullName
    accountEmail.value = user.email
    accountPhone.value = user.phone || ''
    profilePhone.value = accountPhone.value
  } else {
    errors.push(`Your account details could not be loaded: ${apiErrorMessage(userResult.reason)}`)
  }
  if (propertiesResult.status === 'rejected') errors.push(apiErrorMessage(propertiesResult.reason))
  if (favoritesResult.status === 'rejected') errors.push(`Saved properties could not be loaded: ${apiErrorMessage(favoritesResult.reason)}`)
  if (inquiriesResult.status === 'fulfilled') myInquiries.value = Array.isArray(inquiriesResult.value?.data) ? inquiriesResult.value.data : []
  else errors.push(`Your inquiries could not be loaded: ${apiErrorMessage(inquiriesResult.reason)}`)
  if (viewingsResult.status === 'fulfilled') myViewings.value = Array.isArray(viewingsResult.value?.data) ? viewingsResult.value.data : []
  else errors.push(`Your viewing requests could not be loaded: ${apiErrorMessage(viewingsResult.reason)}`)
  activityLoading.value = false
  liveStatus.value = errors.join(' ')
})

function formatDateTime(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })
}

function formatStatus(status?: string | null) {
  return (status || '').toLowerCase().replace(/_/g, ' ')
}

function isRescheduleRequested(viewing: BackendViewing) {
  return normalizeViewingStatus(viewing.status) === 'reschedule_requested'
}

function isClosedViewing(viewing: BackendViewing) {
  const normalized = normalizeViewingStatus(viewing.status)
  return normalized === 'cancelled' || normalized === 'declined'
}

function closedViewingReasonText(viewing: BackendViewing) {
  const isDeclined = normalizeViewingStatus(viewing.status) === 'declined'
  if (viewing.cancellationReason) {
    return isDeclined
      ? `Decline reason: ${viewing.cancellationReason}`
      : `Cancellation reason: ${viewing.cancellationReason}`
  }
  return isDeclined ? 'This viewing was declined.' : 'This viewing was cancelled.'
}

function activityLocation(property?: { id?: number; addressLine?: string | null; barangay?: { name?: string | null } | null } | null) {
  if (property?.addressLine?.trim()) return property.addressLine
  if (property?.barangay?.name?.trim()) return property.barangay.name
  const matched = property?.id ? store.properties.find(item => item.id === property.id) : undefined
  return matched?.address_line || 'Location unavailable'
}
</script>

<template>
  <div class="customer-page">
    <header class="customer-header">
      <NuxtLink class="brand" to="/" aria-label="KayaHomes marketplace">
        <span class="brand-mark">KH</span>
        <span>KayaHomes<small>CUSTOMER HOME</small></span>
      </NuxtLink>
      <nav>
        <NuxtLink to="/">Marketplace</NuxtLink>
        <a href="#listings">Browse homes</a>
        <button class="logout-link" type="button" @click="logout">Log out</button>
      </nav>
    </header>
    <p v-if="liveStatus" class="viewing-request-message error page-error" role="alert">{{ liveStatus }}</p>

    <main class="customer-main">
      <section class="welcome">
        <span class="eyebrow">CUSTOMER ACCOUNT</span>
        <h1>Welcome to your <em>KayaHomes.</em></h1>
        <p>Pick up your property search, revisit saved homes, or explore available listings.</p>
        <div class="welcome-actions">
          <a class="primary-link" href="#listings">Browse available homes ↓</a>
          <NuxtLink class="agent-application-link" to="/portal">Interested in becoming an agent? Apply here ↗</NuxtLink>
        </div>
        <small class="agent-application-note">This starts a separate professional account application; it does not change your customer account.</small>
      </section>

      <section class="customer-panel contact-panel">
        <div class="section-heading">
          <div><span class="eyebrow">CONTACT DETAILS</span><h2>Your account phone</h2></div>
          <span class="count">{{ accountPhone ? 'Ready for viewings' : 'Phone required to book viewings' }}</span>
        </div>
        <p class="finance-intro">Agents need a phone number to coordinate property viewings{{ accountFullName ? ` with ${accountFullName}` : '' }}.</p>
        <form class="contact-phone-form" @submit.prevent="saveProfilePhone">
          <label>
            <span>Contact phone number</span>
            <input v-model.trim="profilePhone" type="tel" required autocomplete="tel" placeholder="09XX XXX XXXX">
          </label>
          <button type="submit" :disabled="profileBusy">{{ profileBusy ? 'Saving…' : 'Save phone' }}</button>
        </form>
        <p v-if="profileError" class="viewing-request-message error" role="alert">{{ profileError }}</p>
        <p v-if="profileSuccess" class="viewing-request-message success" role="status">{{ profileSuccess }}</p>
      </section>

      <section id="financing" class="customer-panel finance-section">
        <div class="section-heading">
          <div><span class="eyebrow">PLAN WITH YOUR INCOME</span><h2>Explore what may fit.</h2></div>
        </div>
        <p class="finance-intro">Estimate an affordable home price and monthly payment using income, debts, down payment, and loan assumptions. These estimates are for planning only, not loan approval or financial advice.</p>
        <div class="finance-tool">
          <div class="finance-inputs">
            <label>Gross monthly income <small>PHP</small><input v-model.number="finance.grossMonthlyIncome" type="number" min="0" step="1000"></label>
            <label>Co-borrower income <small>PHP</small><input v-model.number="finance.coBorrowerIncome" type="number" min="0" step="1000"></label>
            <label>Existing monthly debts <small>PHP</small><input v-model.number="finance.existingMonthlyDebts" type="number" min="0" step="1000"></label>
            <label>Down payment <small>PHP</small><input v-model.number="finance.downPayment" type="number" min="0" step="10000"></label>
            <label>Annual interest rate <small>%</small><input v-model.number="finance.annualInterestRate" type="number" min="0" max="30" step="0.1"></label>
            <label>Loan term <small>years</small><input v-model.number="finance.loanTermYears" type="number" min="1" max="40" step="1"></label>
            <label class="payment-ratio">Payment ratio <small>Percent of monthly income</small><input v-model.number="finance.paymentRatio" type="number" min="0" max="100" step="1"></label>
          </div>
          <div class="finance-result">
            <span>Estimated maximum monthly payment</span>
            <strong>{{ formatPrice(affordability.maximumMonthlyPayment) }}</strong>
            <dl>
              <div><dt>Estimated loan amount</dt><dd>{{ formatPrice(affordability.loanAmount) }}</dd></div>
              <div><dt>Affordable property price</dt><dd>{{ formatPrice(affordability.affordablePropertyPrice) }}</dd></div>
            </dl>
            <small>Estimated payment uses your payment ratio less existing monthly debts.</small>
          </div>
        </div>
        <div class="affordable-listings">
          <div class="affordable-heading">
            <strong>Available sale listings within this estimate</strong>
            <span>{{ affordableSaleListings.length }} matches</span>
          </div>
          <article v-for="property in affordableSaleListings" :key="property.id" class="affordable-listing">
            <img v-if="propertyImage(property)" :src="propertyImage(property)" :alt="property.title">
            <div class="affordable-listing-info">
              <strong>{{ property.title }}</strong>
              <small>{{ property.address_line }} · {{ formatPrice(property.price) }}</small>
            </div>
            <button type="button" @click="openPropertyDetails(property)">Details</button>
          </article>
          <p v-if="!affordableSaleListings.length" class="empty-state">No available sale listings fall within this estimate. Adjust your assumptions or browse all listings below.</p>
        </div>
      </section>

      <section class="customer-panel">
        <div class="section-heading">
          <div><span class="eyebrow">YOUR SHORTLIST</span><h2>Saved properties</h2></div>
          <span class="count">{{ savedProperties.length }} saved</span>
        </div>
        <p v-if="!savedProperties.length" class="empty-state">
          You have no saved properties yet. Browse the marketplace and tap the heart on a listing to save it.
        </p>
        <div v-else class="property-grid">
          <article v-for="property in savedProperties" :key="property.id" class="property-card">
            <img v-if="propertyImage(property)" :src="propertyImage(property)" :alt="property.title">
            <div class="property-info">
              <span class="eyebrow">{{ property.listing_type === 'sale' ? 'FOR SALE' : 'FOR RENT' }}</span>
              <h3>{{ property.title }}</h3>
              <p>{{ property.address_line }}</p>
              <div class="property-actions">
                <strong>{{ formatPrice(property.price) }}</strong>
                <button type="button" @click="toggleBackendFavorite(property.id)">Remove saved</button>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="customer-panel">
        <div class="section-heading">
          <div><span class="eyebrow">YOUR ACTIVITY</span><h2>My inquiries</h2></div>
          <span class="count">{{ myInquiries.length }} total</span>
        </div>
        <p v-if="activityLoading" class="empty-state">Loading your inquiries…</p>
        <p v-else-if="!myInquiries.length" class="empty-state">You haven’t sent any property inquiries yet.</p>
        <article v-for="inquiry in myInquiries" :key="inquiry.id" class="customer-activity-card">
          <div class="customer-activity-heading">
            <strong>{{ inquiry.property?.title || 'Property listing' }}</strong>
            <span class="activity-status">{{ formatStatus(inquiry.inquiryStatus) }}</span>
          </div>
          <small>{{ activityLocation(inquiry.property) }} · {{ formatDateTime(inquiry.createdAt) }}</small>
          <p>{{ inquiry.message }}</p>
        </article>
      </section>

      <section class="customer-panel">
        <div class="section-heading">
          <div><span class="eyebrow">YOUR SCHEDULE</span><h2>My viewings</h2></div>
          <span class="count">{{ myViewings.length }} total</span>
        </div>
        <p v-if="viewingSuccessMessage" class="viewing-request-message success" role="status">{{ viewingSuccessMessage }}</p>
        <p v-if="activityLoading" class="empty-state">Loading your viewing requests…</p>
        <p v-else-if="!myViewings.length" class="empty-state">You haven’t requested a viewing yet.</p>
        <template v-else>
          <article v-for="viewing in activeCustomerViewings" :key="viewing.id" class="customer-activity-card">
            <div class="customer-activity-heading">
              <strong>{{ viewing.property?.title || 'Property listing' }}</strong>
              <span class="activity-status viewing-status" :class="`tone-${viewingBadgeTone(viewing.status)}`">{{ viewingStatusLabel(viewing.status) }}</span>
            </div>
            <small>{{ activityLocation(viewing.property) }} · {{ formatDateTime(viewing.scheduledAt) }}</small>
            <p v-if="viewing.consumerNote">{{ viewing.consumerNote }}</p>
            <p v-if="isRescheduleRequested(viewing) && !viewing.cancellationReason" class="activity-note">The agent requested a new viewing date. Choose a new date and time below to resend your request.</p>
            <p v-if="viewing.cancellationReason" class="activity-note">Update: {{ viewing.cancellationReason }}</p>
            <form v-if="isRescheduleRequested(viewing)" class="reschedule-form" @submit.prevent="submitRescheduleViewing(viewing)">
              <div class="viewing-request-time">
                <label>New preferred date
                  <input v-model="ensureRescheduleForm(viewing.id).date" type="date" :min="minAppointmentDate" required>
                </label>
                <label>New preferred time
                  <input v-model="ensureRescheduleForm(viewing.id).time" type="time" required>
                </label>
              </div>
              <label>Note for the agent (optional)
                <input v-model.trim="ensureRescheduleForm(viewing.id).note" type="text" maxlength="500" placeholder="Optional message">
              </label>
              <p v-if="rescheduleErrors[viewing.id]" class="viewing-request-message error" role="alert">{{ rescheduleErrors[viewing.id] }}</p>
              <button type="submit" class="viewing-submit" :disabled="rescheduleBusy[viewing.id]">
                {{ rescheduleBusy[viewing.id] ? 'Rescheduling…' : 'Submit new date & time' }}
              </button>
            </form>
          </article>

          <div v-if="closedCustomerViewings.length" class="cancelled-viewings-group">
            <h3 class="cancelled-heading">{{ closedViewingsHeading }}</h3>
            <article v-for="viewing in closedCustomerViewings" :key="viewing.id" class="customer-activity-card cancelled-card">
              <div class="customer-activity-heading">
                <strong>{{ viewing.property?.title || 'Property listing' }}</strong>
                <span class="activity-status viewing-status" :class="`tone-${viewingBadgeTone(viewing.status)}`">{{ viewingStatusLabel(viewing.status) }}</span>
              </div>
              <small>{{ activityLocation(viewing.property) }} · {{ formatDateTime(viewing.scheduledAt) }}</small>
              <p v-if="viewing.consumerNote">{{ viewing.consumerNote }}</p>
              <p class="activity-note">{{ closedViewingReasonText(viewing) }}</p>
            </article>
          </div>
        </template>
      </section>

      <section id="listings" class="customer-panel">
        <div class="section-heading">
          <div><span class="eyebrow">FIND YOUR NEXT HOME</span><h2>Browse available listings</h2></div>
          <span class="count">{{ browsableProperties.length }} of {{ store.availableProperties.length }} homes</span>
        </div>
        <div class="browse-filters">
          <label>
            <span>Search listings</span>
            <input v-model="searchQuery" type="search" placeholder="Search by name or location">
          </label>
          <label>
            <span>Property type</span>
            <select v-model="propertyTypeFilter">
              <option value="all">All property types</option>
              <option value="house">House</option>
              <option value="condo">Condominium</option>
              <option value="apartment">Apartment</option>
              <option value="lot">Lot / Land</option>
            </select>
          </label>
          <label>
            <span>Listing type</span>
            <select v-model="listingTypeFilter">
              <option value="all">For sale or rent</option>
              <option value="sale">For sale</option>
              <option value="rent">For rent</option>
            </select>
          </label>
        </div>
        <div v-if="browsableProperties.length" class="browse-grid">
          <article v-for="property in browsableProperties" :id="`customer-listing-${property.id}`" :key="property.id" class="browse-card">
            <div class="browse-image">
              <img v-if="propertyImage(property)" :src="propertyImage(property)" :alt="property.title">
              <span class="listing-badge">{{ property.listing_type === 'sale' ? 'FOR SALE' : 'FOR RENT' }}</span>
              <button
                class="favorite-button"
                :class="{ active: store.isFavorite(property.id) }"
                type="button"
                :aria-label="store.isFavorite(property.id) ? `Remove ${property.title} from saved homes` : `Save ${property.title}`"
                :aria-pressed="store.isFavorite(property.id)"
                @click="toggleBackendFavorite(property.id)"
              >{{ store.isFavorite(property.id) ? '♥' : '♡' }}</button>
            </div>
            <div class="browse-info">
              <strong class="browse-price">{{ formatPrice(property.price) }}<small v-if="property.listing_type === 'rent'"> / month</small></strong>
              <h3>{{ property.title }}</h3>
              <p class="browse-location">{{ property.address_line }}</p>
              <p class="browse-description">{{ property.description }}</p>
              <div class="browse-meta">
                <span v-if="property.bedrooms">{{ property.bedrooms }} beds</span>
                <span v-if="property.bathrooms">{{ property.bathrooms }} baths</span>
                <span>{{ property.floor_area || property.lot_area }} m²</span>
                <span>{{ property.property_type }}</span>
              </div>
              <button class="browse-link" type="button" @click="openPropertyDetails(property)">Details & payment estimate ↗</button>
            </div>
          </article>
        </div>
        <p v-else class="empty-state">
          No listings match those filters. Try another search or choose a different property type.
        </p>
      </section>
    </main>

    <div v-if="selectedProperty" class="customer-modal-backdrop" @click.self="selectedProperty = null">
      <section class="customer-property-modal" role="dialog" aria-modal="true" aria-labelledby="customer-property-title">
        <button class="customer-modal-close" type="button" aria-label="Close property details" @click="selectedProperty = null">×</button>
        <img v-if="propertyImage(selectedProperty)" class="customer-modal-image" :src="propertyImage(selectedProperty)" :alt="selectedProperty.title">
        <div class="customer-modal-content">
          <span class="eyebrow">{{ selectedProperty.listing_type === 'sale' ? 'FOR SALE' : 'FOR RENT' }} · {{ selectedProperty.property_type }}</span>
          <h2 id="customer-property-title">{{ selectedProperty.title }}</h2>
          <p class="browse-location">{{ selectedProperty.address_line }}</p>
          <p class="customer-modal-description">{{ selectedProperty.description }}</p>
          <div class="customer-modal-price">
            <span>Asking price</span>
            <strong>{{ formatPrice(selectedProperty.price) }}<small v-if="selectedProperty.listing_type === 'rent'"> / month</small></strong>
          </div>
          <template v-if="selectedProperty.listing_type === 'sale' && selectedPropertyPayment">
            <div class="customer-payment-estimate">
              <span>Estimated monthly mortgage payment</span>
              <strong>{{ formatPrice(selectedPropertyPayment.monthlyPayment) }}<small> / month</small></strong>
              <dl>
                <div><dt>Estimated loan amount</dt><dd>{{ formatPrice(selectedPropertyPayment.loanAmount) }}</dd></div>
                <div><dt>Your maximum estimated payment</dt><dd>{{ formatPrice(affordability.maximumMonthlyPayment) }}</dd></div>
                <div><dt>Assumptions</dt><dd>{{ formatPrice(selectedPropertyPayment.downPayment) }} down · {{ selectedPropertyPayment.annualInterestRate }}% · {{ selectedPropertyPayment.loanTermYears }} years</dd></div>
              </dl>
            </div>
            <small class="customer-modal-note">
              Illustrative principal-and-interest estimate only. Actual loan terms, taxes, insurance, and fees may differ.
            </small>
          </template>
          <form class="viewing-request-form" @submit.prevent="submitViewingRequest">
            <h3>Request a viewing</h3>
            <p>Your request will use the contact details on your KayaHomes account.</p>
            <label>Contact phone number
              <input v-model.trim="appointmentForm.phone" required type="tel" autocomplete="tel" placeholder="09XX XXX XXXX">
            </label>
            <div class="viewing-request-time">
              <label>Preferred date<input v-model="appointmentForm.preferred_date" required type="date" :min="minAppointmentDate"></label>
              <label>Preferred time<input v-model="appointmentForm.preferred_time" required type="time"></label>
            </div>
            <label>Note for the agent<textarea v-model="appointmentForm.note" rows="2" maxlength="500" placeholder="Optional"></textarea></label>
            <p v-if="appointmentError" class="viewing-request-message error" role="alert">{{ appointmentError }}</p>
            <p v-if="appointmentSuccess" class="viewing-request-message success" role="status">{{ appointmentSuccess }}</p>
            <button type="submit" class="viewing-submit" :disabled="appointmentBusy">{{ appointmentBusy ? 'Sending…' : 'Request appointment' }}</button>
          </form>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.customer-page{min-height:100vh;background:#f7f6f1;color:var(--ink);font-family:var(--font-simple)}
.customer-header{position:sticky;top:0;z-index:20;min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 6%;border-bottom:1px solid var(--line);background:#fff}
.brand{display:flex;align-items:center;gap:11px;color:var(--ink);font-size:15px;font-weight:700}.brand small{display:block;margin-top:3px;color:var(--muted);font-size:10px;font-weight:500;letter-spacing:2px}.brand-mark{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--green);color:var(--green)}
.customer-header nav{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}.customer-header nav a,.customer-header nav button{padding:10px 12px;border-radius:4px;color:var(--green);font-size:14px;font-weight:700}.customer-header nav a:hover,.customer-header nav a:focus-visible,.customer-header nav button:hover,.customer-header nav button:focus-visible{background:#edf2ed;outline-color:var(--green)}.customer-header nav button{cursor:pointer}
.customer-header nav .logout-link{border:1px solid var(--line);background:#fff}
.customer-main{width:min(980px,90%);margin:0 auto;padding:44px 0 64px}
.welcome{margin-bottom:26px;padding:30px;background:#edf2ed;border:1px solid #d5dfd6}.eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}.welcome h1{margin:8px 0;font-size:clamp(30px,5vw,42px)}.welcome h1 em{color:var(--green);font-weight:500}.welcome p{max-width:560px;color:#4e5752;font-size:12px;line-height:1.7}.primary-link{display:inline-block;margin-top:8px;padding:11px 14px;background:var(--green);color:#fff;font-size:10px;font-weight:700}
.welcome-actions{display:flex;align-items:center;flex-wrap:wrap;gap:14px}.agent-application-link{display:inline-block;margin-top:8px;color:var(--green);font-size:10px;font-weight:700;text-decoration:underline;text-underline-offset:3px}.agent-application-note{display:block;margin-top:9px;color:var(--muted);font-size:9px;line-height:1.5}
.customer-panel{margin-bottom:18px;padding:22px;border:1px solid var(--line);background:#fff}.section-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.section-heading h2{margin:5px 0 0;font-size:18px}.count{color:var(--muted);font-size:10px}.empty-state{margin:0;color:var(--muted);font-size:11px;line-height:1.6}
.contact-phone-form{display:flex;flex-wrap:wrap;align-items:end;gap:10px}.contact-phone-form label{display:grid;flex:1;min-width:220px;gap:6px;color:var(--ink);font-size:10px;font-weight:700}.contact-phone-form input{width:100%;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:11px}.contact-phone-form button{border:0;padding:11px 16px;background:var(--green);color:#fff;font-size:10px;font-weight:700;cursor:pointer}.contact-phone-form button:disabled{opacity:.6;cursor:wait}.contact-panel .viewing-request-message{margin:10px 0 0;font-size:10px}
.customer-activity-card{padding:13px 0;border-top:1px solid var(--line)}.customer-activity-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px}.customer-activity-heading strong{font-size:12px}.customer-activity-card>small{display:block;margin-top:5px;color:var(--muted);font-size:10px}.customer-activity-card p{margin:9px 0 0;color:#4e5752;font-size:11px;line-height:1.5}.customer-activity-card .activity-note{color:#8a6223}.reschedule-form{display:grid;gap:10px;margin-top:12px;padding:12px;border:1px solid var(--line);background:#fbfbf8}.reschedule-form label{display:grid;gap:5px;color:var(--ink);font-size:10px;font-weight:700}.reschedule-form input{width:100%;min-width:0;min-height:42px;padding:9px 10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:12px}.reschedule-form .viewing-submit{justify-self:start;min-height:42px;padding:10px 14px}.cancelled-viewings-group{margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}.cancelled-heading{margin:0 0 8px;color:var(--muted);font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase}.cancelled-card{opacity:.9}.activity-status{padding:5px 9px;border:1px solid transparent;border-radius:999px;background:#f4f1e9;color:#6d5b37;font-size:10px;font-weight:700;line-height:1.2;text-transform:capitalize;white-space:nowrap}.activity-status.viewing-status{text-transform:none}.activity-status.tone-yellow{background:#fef7dc;border-color:#ebd38a;color:#8a6500}.activity-status.tone-orange{background:#fff1e2;border-color:#f2c38f;color:#b45309}.activity-status.tone-green{background:#eaf6ed;border-color:#b7dfc1;color:#1f6b34}.activity-status.tone-gray{background:#eff1f0;border-color:#d7dbd8;color:#565e59}.page-error{width:min(980px,90%);margin:18px auto 0;border:1px solid #e7b9b9;font-size:11px}
.property-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.property-card{overflow:hidden;border:1px solid var(--line)}.property-card>img{display:block;width:100%;height:160px;object-fit:cover}.property-info{padding:14px}.property-info h3{margin:7px 0;font-size:14px}.property-info p{color:var(--muted);font-size:10px}.property-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}.property-actions strong{font-size:11px}.property-actions button{border:1px solid var(--line);background:#fff;padding:7px 9px;color:var(--green);font-size:9px}
.finance-intro{max-width:680px;margin:-5px 0 18px;color:#59635c;font-size:11px;line-height:1.6}.finance-tool{display:grid;grid-template-columns:1.4fr 1fr;border:1px solid var(--line)}.finance-inputs{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:18px}.finance-inputs label{display:grid;gap:6px;color:var(--ink);font-size:10px;font-weight:700}.finance-inputs label small{color:var(--muted);font-size:9px;font-weight:400}.finance-inputs input{width:100%;min-width:0;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:11px}.payment-ratio{grid-column:1/-1}.finance-result{display:flex;flex-direction:column;justify-content:center;padding:20px;background:var(--green);color:#fff}.finance-result>span{color:#d7e2d8;font-size:10px}.finance-result>strong{margin:8px 0 16px;font-size:25px}.finance-result dl{margin:0}.finance-result dl div{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-top:1px solid #ffffff35;font-size:9px}.finance-result dt{color:#d7e2d8}.finance-result dd{margin:0;font-weight:700;text-align:right}.finance-result>small{margin-top:14px;color:#d7e2d8;font-size:9px;line-height:1.5}.affordable-listings{margin-top:20px}.affordable-heading{display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:11px}.affordable-heading span{color:var(--muted);font-size:9px}.affordable-listing{display:flex;align-items:center;gap:10px;padding:9px;border:1px solid var(--line);margin-top:7px}.affordable-listing img{width:58px;height:52px;object-fit:cover}.affordable-listing-info{display:grid;flex:1;gap:4px;min-width:0}.affordable-listing-info strong{font-size:10px}.affordable-listing-info small{color:var(--muted);font-size:9px}.affordable-listing>button{padding:8px 10px;border:1px solid var(--line);background:#fff;color:var(--green);font-size:9px;font-weight:700}
.browse-filters{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:10px;margin-bottom:16px}.browse-filters label{display:grid;gap:6px;color:var(--muted);font-size:9px;font-weight:700}.browse-filters input,.browse-filters select{width:100%;min-width:0;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:10px}.browse-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.browse-card{overflow:hidden;border:1px solid var(--line)}.browse-image{position:relative;height:180px;background:#edf2ed}.browse-image img{display:block;width:100%;height:100%;object-fit:cover}.listing-badge{position:absolute;top:11px;left:11px;padding:7px 9px;background:#fff;color:var(--green);font-size:8px;font-weight:700;letter-spacing:1px}.favorite-button{position:absolute;top:10px;right:10px;display:grid;place-items:center;width:34px;height:34px;border:0;border-radius:50%;background:#fff;color:var(--green);font-size:19px}.favorite-button.active{color:#b94d4d}.browse-info{padding:14px}.browse-price{color:var(--green);font-size:14px}.browse-price small{font-size:9px;font-weight:400}.browse-info h3{margin:8px 0 4px;font-size:13px}.browse-location{margin:0;color:var(--muted);font-size:10px}.browse-description{min-height:45px;margin:10px 0;color:#59635c;font-size:10px;line-height:1.5}.browse-meta{display:flex;flex-wrap:wrap;gap:8px;padding:10px 0;border-top:1px solid var(--line);color:var(--muted);font-size:9px;text-transform:capitalize}.browse-link{display:inline-block;margin-top:8px;padding:0;border:0;background:transparent;color:var(--green);font-size:9px;font-weight:700}
.customer-modal-backdrop{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:20px;background:#111a17b8;overflow:auto}.customer-property-modal{position:relative;display:grid;grid-template-columns:1fr 1fr;width:min(760px,100%);max-height:92vh;overflow:auto;background:#fff}.customer-modal-close{position:absolute;top:12px;right:12px;z-index:1;width:36px;height:36px;border:0;border-radius:50%;background:#fff;color:var(--ink);font-size:23px}.customer-modal-image{width:100%;height:100%;min-height:450px;object-fit:cover}.customer-modal-content{padding:30px}.customer-modal-content h2{margin:8px 0;font-size:23px}.customer-modal-description{color:#59635c;font-size:11px;line-height:1.6}.customer-modal-price{display:grid;gap:6px;padding:14px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:10px}.customer-modal-price span{color:var(--muted)}.customer-modal-price strong{color:var(--green);font-size:18px}.customer-modal-price small,.customer-payment-estimate small{font-size:9px;font-weight:400}.customer-payment-estimate{margin-top:16px;padding:15px;background:var(--green);color:#fff}.customer-payment-estimate>span{display:block;color:#d7e2d8;font-size:10px}.customer-payment-estimate>strong{display:block;margin:7px 0 12px;font-size:23px}.customer-payment-estimate dl{margin:0}.customer-payment-estimate dl div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid #ffffff35;font-size:9px}.customer-payment-estimate dt{color:#d7e2d8}.customer-payment-estimate dd{margin:0;text-align:right;font-weight:700}.customer-modal-note{display:block;margin-top:12px;color:var(--muted);font-size:9px;line-height:1.5}
.viewing-request-form{display:grid;gap:9px;margin-top:18px;padding-top:16px;border-top:1px solid var(--line)}.viewing-request-form h3{margin:0;font-size:14px}.viewing-request-form>p{margin:0;color:var(--muted);font-size:10px}.viewing-request-form label{display:grid;gap:5px;color:var(--ink);font-size:9px;font-weight:700}.viewing-request-form input,.viewing-request-form textarea{width:100%;min-width:0;padding:9px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:10px}.viewing-request-form textarea{resize:vertical}.viewing-request-time{display:grid;grid-template-columns:1fr 1fr;gap:8px}.viewing-submit{border:0;padding:11px;background:var(--green);color:#fff;font-size:10px;font-weight:700;cursor:pointer}.viewing-submit:disabled{opacity:.6;cursor:wait}.viewing-request-message{padding:9px}.viewing-request-message.error{background:#fff0f0;color:#a72b2b}.viewing-request-message.success{background:#edf8ef;color:#246c36}
@media(max-width:760px){.finance-tool{grid-template-columns:1fr}}
@media(max-width:640px){.customer-header{min-height:0;padding:12px 5%;align-items:flex-start;flex-direction:column;gap:10px}.customer-header nav{width:100%;justify-content:flex-start;gap:4px}.customer-header nav a,.customer-header nav button{min-height:40px;padding:9px 10px;font-size:13px}.customer-main{width:92%;padding:24px 0 44px}.welcome,.customer-panel{padding:16px}.section-heading{flex-wrap:wrap;gap:6px 12px}.contact-phone-form button{width:100%;min-height:44px;font-size:13px}.contact-phone-form input{min-height:44px;font-size:14px}.viewing-request-time{grid-template-columns:1fr}.reschedule-form input,.viewing-request-form input,.viewing-request-form textarea{min-height:44px;font-size:14px}.reschedule-form .viewing-submit,.viewing-submit{width:100%;min-height:44px;font-size:13px}.property-grid,.browse-grid{grid-template-columns:1fr}.browse-filters{grid-template-columns:1fr}.browse-description{min-height:0}.finance-inputs{padding:14px;gap:10px}.affordable-listing{align-items:flex-start;flex-wrap:wrap}.affordable-listing-info{flex-basis:calc(100% - 70px)}.affordable-listing>button{margin-left:68px}.customer-property-modal{display:block}.customer-modal-image{display:block;height:220px;min-height:0}.customer-modal-content{padding:20px}.customer-modal-backdrop{padding:10px}}
</style>
