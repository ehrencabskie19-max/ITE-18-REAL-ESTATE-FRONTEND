<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRealEstateStore, type ViewingAppointment, type ViewingAppointmentStatus } from '../stores/realEstate'
import { apiErrorMessage, useKayaHomesApi } from '../utils/kayaHomesApi'

useHead({ title: 'Agent workspace | KayaHomes' })

const store = useRealEstateStore()
const api = useKayaHomesApi()
const liveStatus = ref('')
const selectedProfileId = ref(1)
const selectedProfile = computed(() => store.professionalProfiles.find(profile => profile.id === selectedProfileId.value))
const assignedProperties = computed(() => store.properties.filter(property => property.professional_id === selectedProfileId.value))
const propertyIds = computed(() => new Set(assignedProperties.value.map(property => property.id)))
const assignedInquiries = computed(() => store.inquiries
  .filter(inquiry => inquiry.professional_id === selectedProfileId.value)
  .map(inquiry => ({
    ...inquiry,
    property: store.properties.find(property => property.id === inquiry.property_id),
    customer: store.users.find(user => user.id === inquiry.user_id)
  })))
const assignedAppointments = computed(() => store.viewingAppointments
  .filter(appointment => propertyIds.value.has(appointment.property_id))
  .map(appointment => ({
    appointment,
    property: store.properties.find(property => property.id === appointment.property_id)
  })))

function listingImage(propertyId: number) {
  return store.propertyImages
    .filter(image => image.property_id === propertyId)
    .sort((a, b) => a.display_order - b.display_order)[0]?.image_url || ''
}

function formatPrice(price: number) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: 0
  }).format(price)
}

async function saveAppointment(appointment: ViewingAppointment) {
  try {
    if (appointment.status === 'confirmed') await api.updateViewing(appointment.id, 'confirm')
    else if (appointment.status === 'cancelled') await api.updateViewing(appointment.id, 'cancel')
    else if (appointment.status === 'reschedule_requested') await api.updateViewing(appointment.id, 'decline')
    else store.updateViewingAppointment(appointment.id, appointment.status, appointment.agent_note)
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

async function setAppointmentStatus(appointment: ViewingAppointment, event: Event) {
  const status = (event.target as HTMLSelectElement).value as ViewingAppointmentStatus
  appointment.status = status
  await saveAppointment(appointment)
}

function logout() {
  api.logout()
  return navigateTo('/')
}

onMounted(async () => {
  try {
    await store.loadPublicData()
    const [properties, inquiries, viewings] = await Promise.all([
      api.getMineProperties({ limit: 100 }),
      api.getReceivedInquiries({ limit: 100 }),
      api.getReceivedViewings({ limit: 100 })
    ])

    const backendProperties = properties.data
    if (backendProperties.length) {
      store.properties = backendProperties.map(item => ({
        id: item.id,
        professional_id: item.professional.id,
        tenant_id: null,
        barangay_id: item.barangay.id,
        title: item.title,
        description: item.description,
        listing_type: item.typeAndStatus.listingType.code.toLowerCase() as 'sale' | 'rent',
        property_type: item.propertyType.code.toLowerCase() as 'house' | 'condo' | 'apartment' | 'lot',
        price: Number(item.price),
        floor_area: Number(item.floorArea || 0),
        lot_area: Number(item.lotArea || 0),
        bedrooms: item.bedrooms || 0,
        bathrooms: item.bathrooms || 0,
        address_line: item.addressLine || item.barangay.name,
        latitude: item.latitude === null ? null : Number(item.latitude),
        longitude: item.longitude === null ? null : Number(item.longitude),
        listing_status: 'available',
        created_at: item.createdAt,
        updated_at: item.updatedAt
      }))
    }

    const inquiryData = (inquiries as { data: Array<Record<string, any>> }).data
    store.inquiries = inquiryData.map(inquiry => ({
      id: inquiry.id,
      property_id: inquiry.property.id,
      user_id: inquiry.user.id,
      professional_id: selectedProfileId.value,
      message: inquiry.message,
      inquiry_status: String(inquiry.inquiryStatus).toLowerCase() === 'new' ? 'new' : String(inquiry.inquiryStatus).toLowerCase() === 'responded' ? 'contacted' : 'closed',
      created_at: inquiry.createdAt,
      updated_at: inquiry.updatedAt
    }))

    const viewingData = (viewings as { data: Array<Record<string, any>> }).data
    store.viewingAppointments = viewingData.map(viewing => {
      const date = new Date(viewing.scheduledAt)
      const statusMap: Record<string, ViewingAppointmentStatus> = {
        REQUESTED: 'pending',
        CONFIRMED: 'confirmed',
        DECLINED: 'reschedule_requested',
        CANCELLED: 'cancelled',
        COMPLETED: 'confirmed',
        NO_SHOW: 'cancelled'
      }
      return {
        id: viewing.id,
        property_id: viewing.property.id,
        name: viewing.consumer.fullName,
        email: '',
        phone: viewing.consumer.phone || '',
        preferred_date: date.toISOString().slice(0, 10),
        preferred_time: date.toISOString().slice(11, 16),
        note: viewing.consumerNote || '',
        status: statusMap[String(viewing.status)] || 'pending',
        agent_note: viewing.cancellationReason || '',
        created_at: viewing.createdAt,
        updated_at: viewing.cancelledAt || viewing.confirmedAt || viewing.createdAt
      }
    })
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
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
      <nav><NuxtLink to="/">Marketplace</NuxtLink><a href="#appointments">Viewing appointments</a><button class="logout-link" type="button" @click="logout">Log out</button></nav>
    </header>
    <p v-if="liveStatus" class="empty-state" role="status">{{ liveStatus }}</p>

    <main class="agent-main">
      <section class="welcome">
        <div>
          <span class="eyebrow">AGENT PORTAL · DEMO</span>
          <h1>Welcome{{ selectedProfile?.user_id ? `, ${store.users.find(user => user.id === selectedProfile.user_id)?.name || 'agent'}` : '' }}.</h1>
          <p>Manage your sample property listings and follow up on customer activity.</p>
        </div>
        <label class="profile-select">
          Demo agent
          <select v-model.number="selectedProfileId">
            <option v-for="profile in store.professionalProfiles" :key="profile.id" :value="profile.id">
              {{ store.users.find(user => user.id === profile.user_id)?.name || profile.agency_name }}
            </option>
          </select>
        </label>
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
              <span class="listing-status" :class="`status-${property.listing_status}`">{{ property.listing_status }}</span>
            </div>
            <small>{{ property.listing_type === 'sale' ? 'For sale' : 'For rent' }} · {{ property.property_type }} · {{ property.address_line }}</small>
            <span class="listing-features">
              <span v-if="property.bedrooms">{{ property.bedrooms }} beds</span>
              <span v-if="property.bathrooms">{{ property.bathrooms }} baths</span>
              <span>{{ property.floor_area || property.lot_area }} m²</span>
            </span>
          </div>
          <span class="listing-price">{{ formatPrice(property.price) }}<small v-if="property.listing_type === 'rent'"> / month</small></span>
        </article>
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
        <div class="panel-heading"><div><span class="eyebrow">SCHEDULE</span><h2>Viewing requests</h2></div></div>
        <p v-if="!assignedAppointments.length" class="empty-state">No viewing requests for this agent’s listings yet.</p>
        <article v-for="{ appointment, property } in assignedAppointments" :key="appointment.id" class="activity-card">
          <div class="activity-heading">
            <div><strong>{{ appointment.name }}</strong><small>{{ property?.title || 'Property listing' }} · {{ appointment.preferred_date }} at {{ appointment.preferred_time }}</small></div>
            <a :href="`mailto:${appointment.email}`">{{ appointment.email }}</a>
          </div>
          <p v-if="appointment.note">{{ appointment.note }}</p>
          <div class="appointment-controls">
            <label>Status
              <select :value="appointment.status" @change="setAppointmentStatus(appointment, $event)">
                <option value="pending">Pending</option>
                <option value="confirmed">Confirmed</option>
                <option value="reschedule_requested">Reschedule requested</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </label>
            <label>Agent note
              <input v-model="appointment.agent_note" placeholder="Add a note for the customer">
            </label>
            <button type="button" @click="saveAppointment(appointment)">Save note</button>
          </div>
        </article>
      </section>
    </main>
  </div>
</template>

<style scoped>
.agent-page{min-height:100vh;background:#f7f6f1;color:var(--ink);font-family:var(--font-simple)}
.agent-header{min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 6%;border-bottom:1px solid var(--line);background:#fff}
.brand{display:flex;align-items:center;gap:11px;color:var(--ink);font-size:15px;font-weight:700}.brand small{display:block;margin-top:3px;color:var(--muted);font-size:10px;font-weight:500;letter-spacing:2px}.brand-mark{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--green);color:var(--green)}
.agent-header nav{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}.agent-header nav a,.agent-header nav button{padding:10px 12px;border-radius:4px;color:var(--green);font-size:14px;font-weight:700}.agent-header nav a:hover,.agent-header nav a:focus-visible,.agent-header nav button:hover,.agent-header nav button:focus-visible{background:#edf2ed;outline-color:var(--green)}.agent-header nav button{cursor:pointer}.agent-header nav .logout-link{border:1px solid var(--line);background:#fff}.activity-card>a,.activity-heading>a{color:var(--green);font-size:10px;font-weight:700}
.agent-main{width:min(980px,90%);margin:0 auto;padding:42px 0 64px}
.welcome{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:22px}.eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}.welcome h1{margin:6px 0;font-size:36px}.welcome p{margin:0;color:#59635c;font-size:12px}.profile-select{display:grid;gap:6px;color:var(--muted);font-size:10px;font-weight:700}.profile-select select,.appointment-controls select,.appointment-controls input{min-width:190px;padding:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:11px}
.summary-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:22px}.summary-grid article{display:grid;gap:8px;padding:16px;border:1px solid var(--line);background:#fff}.summary-grid span{color:var(--muted);font-size:10px}.summary-grid strong{font-size:22px}
.agent-panel{margin-bottom:18px;padding:22px;border:1px solid var(--line);background:#fff}.panel-heading{margin-bottom:14px}.panel-heading h2{margin:5px 0 0;font-size:18px}.empty-state{margin:0;color:var(--muted);font-size:11px}.listing-row{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:13px 0;border-top:1px solid var(--line)}.listing-row>div,.activity-heading>div{display:grid;gap:5px}.listing-row strong,.activity-heading strong{font-size:12px}.listing-row small,.activity-heading small{color:var(--muted);font-size:10px}.listing-image{width:78px;height:68px;flex:none;object-fit:cover}.listing-details{flex:1;min-width:0}.listing-title-line{display:flex;align-items:center;gap:9px}.listing-status{padding:4px 7px;background:#edf5ef;color:#246c36;font-size:8px;font-weight:700;text-transform:capitalize}.listing-status.status-sold,.listing-status.status-rented{background:#f4f1e9;color:#6d5b37}.listing-features{display:flex;gap:9px;color:var(--muted);font-size:9px}.listing-price{font-size:11px;font-weight:700;white-space:nowrap}.listing-price small{font-size:9px;font-weight:400}
.activity-card{padding:14px 0;border-top:1px solid var(--line)}.activity-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.activity-card p{color:#4e5752;font-size:11px;line-height:1.6}.status{padding:6px 8px;background:#f4f1e9;color:#6d5b37;font-size:9px;text-transform:capitalize}.appointment-controls{display:flex;flex-wrap:wrap;align-items:end;gap:8px}.appointment-controls label{display:grid;gap:5px;color:var(--muted);font-size:9px;font-weight:700}.appointment-controls button{border:0;padding:10px 12px;background:var(--green);color:#fff;font-size:10px;font-weight:700}
@media(max-width:640px){.agent-header{min-height:0;padding:12px 5%;align-items:flex-start;flex-direction:column;gap:10px}.agent-header nav{width:100%;justify-content:flex-start;gap:4px}.agent-header nav a{padding:9px 10px;font-size:14px}.agent-main{width:92%;padding:30px 0 48px}.welcome{align-items:stretch;flex-direction:column}.welcome h1{font-size:30px}.summary-grid{grid-template-columns:1fr}.agent-panel{padding:17px}.activity-heading,.listing-row{align-items:flex-start;flex-direction:column}.listing-row{gap:9px}.listing-image{width:100%;height:160px}.listing-price{padding-top:2px}.profile-select select{width:100%}}
</style>
