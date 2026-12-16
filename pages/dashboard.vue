<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRealEstateStore, type AgentApplication, type ViewingAppointment } from '../stores/realEstate'
import { apiErrorMessage, useKayaHomesApi, type AdminProfessionalDocument } from '../utils/kayaHomesApi'

useHead({ title: 'Admin Dashboard | KayaHomes' })

const store = useRealEstateStore()
const api = useKayaHomesApi()
const liveStatus = ref('')
const pendingProperties = ref<Array<Record<string, any>>>([])
const applicationFilter = ref<'all' | 'pending' | 'approved' | 'rejected' | 'needs_revision'>('all')
const professionalReasons = reactive<Record<number, string>>({})
const propertyReasons = reactive<Record<number, string>>({})
const documentRejectionReasons = reactive<Record<number, string>>({})
const professionalDocuments = reactive<Record<number, AdminProfessionalDocument[]>>({})
const documentFileUrls = reactive<Record<number, string>>({})

const applications = computed(() => {
  const items = [...store.agentApplications]
  return applicationFilter.value === 'all'
    ? items
    : items.filter(application => application.status === applicationFilter.value)
})

async function reviewApplication(application: AgentApplication, status: 'approved' | 'rejected' | 'needs_revision') {
  const reason = professionalReasons[application.id]?.trim() || ''
  if (status !== 'approved' && reason.length < 5) {
    liveStatus.value = 'Enter a rejection or revision reason with at least 5 characters.'
    return
  }
  if (status === 'approved' && !isProfessionalApprovalReady(application.id)) {
    liveStatus.value = 'Approve both the PRC ID and government ID before approving this professional.'
    return
  }

  try {
    await api.reviewAdminProfessional(application.id, status === 'approved' ? 'VERIFIED' : 'REJECTED', reason)
    store.reviewAgentApplication(application.id, status, reason)
    delete professionalReasons[application.id]
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

function isProfessionalApprovalReady(professionalId: number) {
  const documents = professionalDocuments[professionalId] || []
  return ['PRC_ID', 'GOVERNMENT_ID'].every(type =>
    documents.some(document => document.documentType === type && document.status.toUpperCase() === 'VERIFIED')
  )
}

async function openDocumentFile(document: AdminProfessionalDocument) {
  try {
    const file = await api.getAdminDocumentFile(document.id)
    documentFileUrls[document.id] = file.url
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

async function reviewDocument(document: AdminProfessionalDocument, status: 'VERIFIED' | 'REJECTED') {
  const reason = documentRejectionReasons[document.id]?.trim() || ''
  if (status === 'REJECTED' && reason.length < 5) {
    liveStatus.value = 'Enter a document rejection reason with at least 5 characters.'
    return
  }

  try {
    await api.reviewAdminDocument(document.id, status, reason)
    document.status = status
    document.rejectionReason = status === 'REJECTED' ? reason : null
    delete documentRejectionReasons[document.id]
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

function updateAppointment(appointment: ViewingAppointment, status: ViewingAppointment['status']) {
  store.updateViewingAppointment(appointment.id, status, appointment.agent_note)
}

function logout() {
  api.logout()
  return navigateTo('/')
}

async function approveProperty(propertyId: number) {
  try {
    await api.approveAdminProperty(propertyId)
    pendingProperties.value = pendingProperties.value.filter(property => property.id !== propertyId)
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

async function rejectProperty(propertyId: number) {
  const reason = propertyReasons[propertyId]?.trim() || ''
  if (reason.length < 5) {
    liveStatus.value = 'Enter a listing rejection reason with at least 5 characters.'
    return
  }

  try {
    await api.rejectAdminProperty(propertyId, reason)
    pendingProperties.value = pendingProperties.value.filter(property => property.id !== propertyId)
    delete propertyReasons[propertyId]
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
}

onMounted(async () => {
  try {
    const [professionals, properties] = await Promise.all([
      api.getAdminProfessionals(),
      api.getAdminProperties()
    ])

    store.agentApplications = professionals.data.map((profile) => {
      professionalDocuments[profile.id] = profile.documents || []
      return {
        id: profile.id,
        applicant_type: 'broker',
        full_name: profile.user.fullName,
        email: profile.user.email,
        phone: profile.phone || '',
        agency_name: profile.agencyName || '',
        prc_license_number: profile.licenseNumber || '',
        prc_id_expiry: '',
        accreditation_number: '',
        supervising_broker_name: '',
        government_id: null,
        prc_id: null,
        license_certificate: null,
        accreditation_certificate: null,
        seminar_certificate: null,
        status: profile.verificationStatus === 'VERIFIED'
          ? 'approved'
          : profile.verificationStatus === 'REJECTED'
            ? 'rejected'
            : 'pending',
        reason: profile.rejectionReason || '',
        created_at: profile.createdAt,
        updated_at: profile.reviewedAt || profile.createdAt
      }
    })
    pendingProperties.value = properties.data
  } catch (error) {
    liveStatus.value = apiErrorMessage(error)
  }
})
</script>

<template>
  <div class="dashboard-page">
    <header class="dashboard-header">
      <NuxtLink class="brand" to="/" aria-label="KayaHomes home">
        <span class="brand-mark">KH</span>
        <span>KayaHomes<small>ADMIN</small></span>
      </NuxtLink>
      <nav class="dashboard-nav">
        <NuxtLink class="back-link" to="/">Marketplace</NuxtLink>
        <button class="logout-link" type="button" @click="logout">Log out</button>
      </nav>
    </header>
    <p v-if="liveStatus" class="empty-state" role="status">{{ liveStatus }}</p>

    <main class="dashboard-main">
      <div class="dashboard-heading">
        <div>
          <span class="eyebrow">APPLICATION REVIEW</span>
          <h1>Admin dashboard</h1>
        </div>
        <span class="summary">{{ applications.length }} applications</span>
      </div>

      <section class="dashboard-panel">
        <div class="panel-heading">
          <h2>Agent applications</h2>
          <select v-model="applicationFilter" aria-label="Filter applications">
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="needs_revision">Needs revision</option>
          </select>
        </div>

        <p v-if="applications.length === 0" class="empty-state">
          No applications match this filter.
        </p>

        <article v-for="application in applications" :key="application.id" class="application-card">
          <div class="application-card-heading">
            <div>
              <strong>{{ application.full_name }}</strong>
              <small>{{ application.applicant_type === 'broker' ? 'Real Estate Broker' : 'Real Estate Salesperson' }}</small>
            </div>
            <span class="status-badge" :class="`status-${application.status}`">
              {{ application.status.replace('_', ' ') }}
            </span>
          </div>

          <dl class="application-details">
            <div><dt>Email</dt><dd>{{ application.email }}</dd></div>
            <div><dt>Phone</dt><dd>{{ application.phone }}</dd></div>
            <div><dt>Agency</dt><dd>{{ application.agency_name }}</dd></div>
            <div><dt>PRC license</dt><dd>{{ application.prc_license_number }}</dd></div>
          </dl>

          <p v-if="application.reason" class="existing-reason">
            <strong>Previous review note:</strong> {{ application.reason }}
          </p>

          <template v-if="professionalDocuments[application.id]?.length">
            <div class="document-review-list">
              <div v-for="document in professionalDocuments[application.id]" :key="document.id" class="document-review">
                <div class="document-heading">
                  <strong>{{ document.documentType === 'PRC_ID' ? 'PRC ID' : document.documentType === 'GOVERNMENT_ID' ? 'Government ID' : document.documentType }}</strong>
                  <span class="status-badge" :class="{ 'status-approved': document.status.toUpperCase() === 'VERIFIED', 'status-rejected': document.status.toUpperCase() === 'REJECTED' }">{{ document.status }}</span>
                </div>
                <p v-if="document.rejectionReason" class="existing-reason">{{ document.rejectionReason }}</p>
                <button type="button" class="document-link" @click="openDocumentFile(document)">Get or refresh secure document link</button>
                <a v-if="documentFileUrls[document.id]" class="document-link" :href="documentFileUrls[document.id]" target="_blank" rel="noopener noreferrer">Open document</a>
                <div v-if="document.status.toUpperCase() !== 'VERIFIED'" class="document-actions">
                  <label>Rejection reason<input v-model="documentRejectionReasons[document.id]" minlength="5" placeholder="At least 5 characters"></label>
                  <div class="review-actions">
                    <button type="button" class="approve" @click="reviewDocument(document, 'VERIFIED')">Approve document</button>
                    <button type="button" class="reject" @click="reviewDocument(document, 'REJECTED')">Reject document</button>
                  </div>
                </div>
              </div>
            </div>
          </template>
          <p v-else class="existing-reason">No documents have been submitted for review.</p>

          <div v-if="application.status === 'pending' || application.status === 'needs_revision'" class="review-controls">
            <label>
              {{ isProfessionalApprovalReady(application.id) ? 'Review note' : 'Review note (approve required documents first)' }}
              <textarea v-model="professionalReasons[application.id]" rows="2" placeholder="Required for rejection or revision; at least 5 characters"></textarea>
            </label>
            <div class="review-actions">
              <button type="button" class="approve" :disabled="!isProfessionalApprovalReady(application.id)" @click="reviewApplication(application, 'approved')">Approve</button>
              <button type="button" class="revision" @click="reviewApplication(application, 'needs_revision')">Request revision</button>
              <button type="button" class="reject" @click="reviewApplication(application, 'rejected')">Reject</button>
            </div>
          </div>
        </article>
      </section>

      <section class="dashboard-panel">
        <div class="panel-heading">
          <h2>Pending listings</h2>
          <span>{{ pendingProperties.length }} waiting for review</span>
        </div>
        <p v-if="pendingProperties.length === 0" class="empty-state">No listings are waiting for approval.</p>
        <article v-for="property in pendingProperties" :key="property.id" class="application-card">
          <div class="application-card-heading">
            <div>
              <strong>{{ property.title }}</strong>
              <small>{{ property.propertyType?.name }} · {{ property.typeAndStatus?.listingType?.name }}</small>
            </div>
            <span class="status-badge">Pending review</span>
          </div>
          <p>{{ property.description }}</p>
          <div class="review-controls">
            <label>Rejection reason<textarea v-model="propertyReasons[property.id]" minlength="5" rows="2" placeholder="Required when rejecting (at least 5 characters)"></textarea></label>
            <div class="review-actions">
              <button type="button" class="approve" @click="approveProperty(property.id)">Approve</button>
              <button type="button" class="reject" @click="rejectProperty(property.id)">Reject</button>
            </div>
          </div>
        </article>
      </section>

      <section class="dashboard-panel">
        <div class="panel-heading">
          <h2>Viewing appointments</h2>
          <span>{{ store.viewingAppointments.length }} total</span>
        </div>

        <p v-if="store.viewingAppointments.length === 0" class="empty-state">
          No viewing appointments have been submitted.
        </p>

        <article v-for="appointment in store.viewingAppointments" :key="appointment.id" class="appointment-card">
          <div>
            <strong>{{ appointment.name }}</strong>
            <small>{{ appointment.email }} · {{ appointment.phone }}</small>
            <p>{{ appointment.preferred_date }} at {{ appointment.preferred_time }}</p>
          </div>
          <div class="appointment-controls">
            <select
              :value="appointment.status"
              aria-label="Appointment status"
              @change="updateAppointment(appointment, ($event.target as HTMLSelectElement).value as ViewingAppointment['status'])"
            >
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="reschedule_requested">Reschedule requested</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <input v-model="appointment.agent_note" aria-label="Agent note" placeholder="Agent note">
          </div>
        </article>
      </section>
    </main>
  </div>
</template>

<style scoped>
.dashboard-page{min-height:100vh;background:#f7f6f1;color:var(--ink);font-family:var(--font-simple)}
.dashboard-header{min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 6%;border-bottom:1px solid var(--line);background:#fff}
.brand{display:flex;align-items:center;gap:11px;color:var(--ink);font-size:15px;font-weight:700}.brand small{display:block;margin-top:3px;color:var(--muted);font-size:10px;letter-spacing:2px}.brand-mark{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--green);color:var(--green)}
.back-link{color:var(--green);font-size:14px;font-weight:700}
.dashboard-nav{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}.dashboard-nav a,.dashboard-nav button{padding:10px 12px;border-radius:4px}.dashboard-nav a:hover,.dashboard-nav a:focus-visible,.dashboard-nav button:hover,.dashboard-nav button:focus-visible{background:#edf2ed;outline-color:var(--green)}.dashboard-nav .logout-link{border:1px solid var(--line);background:#fff;color:var(--green);font-size:14px;font-weight:700;cursor:pointer}
.dashboard-main{width:min(980px,90%);margin:0 auto;padding:46px 0 70px}
.dashboard-heading{display:flex;justify-content:space-between;align-items:end;margin-bottom:24px}.dashboard-heading h1{margin:6px 0 0;font-size:36px}.eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}.summary{color:var(--muted);font-size:11px}
.dashboard-panel{margin-bottom:24px;padding:25px;border:1px solid var(--line);background:#fff}.panel-heading{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:18px}.panel-heading h2{margin:0;font-size:19px}.panel-heading select{padding:8px;border:1px solid var(--line);background:#fff;color:var(--ink)}
.empty-state{margin:0;color:var(--muted);font-size:12px}
.application-card,.appointment-card{padding:16px;border:1px solid var(--line);margin-top:12px}.application-card-heading{display:flex;justify-content:space-between;align-items:center}.application-card-heading>div{display:grid;gap:5px}.application-card-heading strong{font-size:13px}.application-card-heading small{color:var(--muted);font-size:10px}.status-badge{padding:6px 9px;background:#f4f1e9;color:#6d5b37;font-size:9px;font-weight:700;text-transform:capitalize}.status-badge.status-approved{background:#edf5ef;color:#246c36}.status-badge.status-rejected{background:#fff0f0;color:#a72b2b}.status-badge.status-needs_revision{background:#fff5e3;color:#8a6223}
.application-details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:16px 0}.application-details div{display:grid;gap:4px}.application-details dt{color:var(--muted);font-size:9px}.application-details dd{margin:0;font-size:11px}.existing-reason{padding:10px;background:#faf7ef;color:#4e5752;font-size:10px}.document-review-list{display:grid;gap:10px;margin:16px 0}.document-review{display:grid;gap:9px;padding:12px;border:1px solid var(--line);background:#fafaf8}.document-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:11px}.document-link{width:max-content;padding:0;border:0;background:transparent;color:var(--green);font-size:10px;font-weight:700;text-decoration:underline}.document-actions{display:grid;gap:9px}.document-actions label{display:grid;gap:6px;font-size:10px;font-weight:700}.document-actions input{padding:9px;border:1px solid var(--line);font-size:11px}.review-controls{display:grid;gap:10px}.review-controls label{display:grid;gap:6px;font-size:10px;font-weight:700}.review-controls textarea,.appointment-controls select,.appointment-controls input{padding:9px;border:1px solid var(--line);font-size:11px}.review-actions{display:flex;gap:8px}.review-actions button{border:0;padding:10px 12px;color:#fff;font-size:10px;font-weight:700}.review-actions button:disabled{cursor:not-allowed;opacity:.5}.approve{background:#246c36}.revision{background:#8a6223}.reject{background:#a72b2b}
.appointment-card{display:flex;justify-content:space-between;align-items:center;gap:16px}.appointment-card>div:first-child{display:grid;gap:4px}.appointment-card small,.appointment-card p{color:var(--muted);font-size:10px}.appointment-controls{display:grid;gap:7px;width:min(280px,45%)}
@media(max-width:640px){.dashboard-header{min-height:0;padding:12px 5%;align-items:flex-start;flex-direction:column;gap:10px}.dashboard-nav{width:100%;justify-content:flex-start;gap:4px}.dashboard-nav a{padding:9px 10px}.dashboard-main{width:92%;padding:32px 0 48px}.dashboard-heading h1{font-size:30px}.dashboard-panel{padding:18px}.application-details{grid-template-columns:1fr}.appointment-card{align-items:stretch;flex-direction:column}.appointment-controls{width:100%}.review-actions{flex-wrap:wrap}}
</style>
