<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRealEstateStore, type AgentApplication, type AgentApplicationDocument, type AgentApplicationDocumentKey } from '../stores/realEstate'

useHead({ title: 'Become an Agent | KayaHomes' })

const store = useRealEstateStore()
type ApplicantType = 'broker' | 'salesperson'
type ApplicationForm = {
  full_name: string
  email: string
  phone: string
  agency_name: string
  prc_license_number: string
  prc_id_expiry: string
  accreditation_number: string
  supervising_broker_name: string
}

const applicantType = ref<ApplicantType>('broker')
const form = reactive<ApplicationForm>({
  full_name: '', email: '', phone: '', agency_name: '', prc_license_number: '',
  prc_id_expiry: '', accreditation_number: '', supervising_broker_name: ''
})
const documentKeys: AgentApplicationDocumentKey[] = ['government_id', 'prc_id', 'license_certificate', 'accreditation_certificate', 'seminar_certificate']
const documents = reactive<Record<AgentApplicationDocumentKey, AgentApplicationDocument | null>>({
  government_id: null, prc_id: null, license_certificate: null, accreditation_certificate: null, seminar_certificate: null
})
const previewUrls = reactive<Record<AgentApplicationDocumentKey, string>>({
  government_id: '', prc_id: '', license_certificate: '', accreditation_certificate: '', seminar_certificate: ''
})
const fileErrors = reactive<Partial<Record<AgentApplicationDocumentKey, string>>>({})
const applicantEmail = ref('')
const editingApplicationId = ref<number | null>(null)
const submissionMessage = ref('')
const today = ref('')
const maxFileSize = 5 * 1024 * 1024

const applicantApplications = computed(() => store.agentApplications
  .filter(application => application.email.toLowerCase() === applicantEmail.value.trim().toLowerCase())
  .sort((a, b) => b.created_at.localeCompare(a.created_at)))
const expiryIsValid = computed(() => Boolean(form.prc_id_expiry && today.value && form.prc_id_expiry >= today.value))
const emailIsValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
const phoneIsValid = computed(() => /^[0-9+\-()\s]{7,20}$/.test(form.phone.trim()))
const requirements = computed(() => {
  const common = [
    { label: 'Full name, valid email, phone, and agency', complete: Boolean(form.full_name.trim() && emailIsValid.value && phoneIsValid.value && form.agency_name.trim()) },
    { label: 'Government ID uploaded', complete: Boolean(documents.government_id) },
    { label: 'PRC ID expiry date is valid and not expired', complete: expiryIsValid.value },
    { label: 'PRC license number provided', complete: Boolean(form.prc_license_number.trim()) }
  ]
  const roleRequirements = applicantType.value === 'broker'
    ? [
        { label: 'PRC ID uploaded', complete: Boolean(documents.prc_id) },
        { label: 'Broker certificate uploaded', complete: Boolean(documents.license_certificate) }
      ]
    : [
        { label: 'Accreditation number provided', complete: Boolean(form.accreditation_number.trim()) },
        { label: 'Accreditation certificate uploaded', complete: Boolean(documents.accreditation_certificate) },
        { label: 'Seminar certificate uploaded', complete: Boolean(documents.seminar_certificate) },
        { label: "Supervising broker's name provided", complete: Boolean(form.supervising_broker_name.trim()) }
      ]
  return [...common, ...roleRequirements]
})
const canSubmit = computed(() => requirements.value.every(item => item.complete))

function localDateString(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function revokePreview(key: AgentApplicationDocumentKey) {
  if (previewUrls[key]) URL.revokeObjectURL(previewUrls[key])
  previewUrls[key] = ''
}

function selectDocument(key: AgentApplicationDocumentKey, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const validType = ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
    || (!file.type && ['pdf', 'jpg', 'jpeg', 'png'].includes(extension))
  revokePreview(key)
  delete fileErrors[key]
  if (!validType) {
    documents[key] = null
    fileErrors[key] = 'Choose a PDF, JPG, or PNG file.'
    input.value = ''
    return
  }
  if (file.size > maxFileSize) {
    documents[key] = null
    fileErrors[key] = 'The file must be 5 MB or smaller.'
    input.value = ''
    return
  }
  documents[key] = { name: file.name, type: file.type || `.${extension}`, size: file.size }
  try {
    previewUrls[key] = URL.createObjectURL(file)
  } catch {
    previewUrls[key] = ''
  }
}

function fileLabel(key: AgentApplicationDocumentKey) {
  return ({
    government_id: 'Valid government ID',
    prc_id: 'PRC ID',
    license_certificate: 'Broker certificate',
    accreditation_certificate: 'Accreditation certificate',
    seminar_certificate: 'Seminar certificate'
  })[key]
}

function formatFileSize(size: number) {
  return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function resetForm() {
  for (const key of documentKeys) {
    revokePreview(key)
    documents[key] = null
    delete fileErrors[key]
  }
  Object.assign(form, {
    full_name: '', email: '', phone: '', agency_name: '', prc_license_number: '',
    prc_id_expiry: '', accreditation_number: '', supervising_broker_name: ''
  })
  editingApplicationId.value = null
  applicantType.value = 'broker'
}

function applicationPayload() {
  return {
    applicant_type: applicantType.value,
    ...form,
    government_id: documents.government_id,
    prc_id: documents.prc_id,
    license_certificate: documents.license_certificate,
    accreditation_certificate: documents.accreditation_certificate,
    seminar_certificate: documents.seminar_certificate
  }
}

function submitApplication() {
  submissionMessage.value = ''
  if (!canSubmit.value) return
  const email = form.email.trim()
  const payload = applicationPayload()
  if (editingApplicationId.value !== null) {
    const saved = store.resubmitAgentApplication(editingApplicationId.value, payload)
    if (!saved) {
      submissionMessage.value = 'This application is no longer available for revision.'
      return
    }
    submissionMessage.value = 'Your revised application has been resubmitted for review.'
  } else {
    store.submitAgentApplication(payload)
    submissionMessage.value = 'Your application has been saved as pending in this demo.'
  }
  applicantEmail.value = email
  resetForm()
}

function startRevision(application: AgentApplication) {
  resetForm()
  editingApplicationId.value = application.id
  applicantType.value = application.applicant_type
  Object.assign(form, {
    full_name: application.full_name,
    email: application.email,
    phone: application.phone,
    agency_name: application.agency_name,
    prc_license_number: application.prc_license_number,
    prc_id_expiry: application.prc_id_expiry,
    accreditation_number: application.accreditation_number,
    supervising_broker_name: application.supervising_broker_name
  })
  for (const key of documentKeys) documents[key] = application[key]
  submissionMessage.value = ''
  document.getElementById('application-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(() => {
  today.value = localDateString(new Date())
  store.loadPersistedData()
})

onUnmounted(() => {
  for (const key of documentKeys) revokePreview(key)
})
</script>

<template>
  <div class="application-page">
    <header class="application-header">
      <NuxtLink class="application-brand" to="/" aria-label="KayaHomes home"><span class="brand-mark">KH</span><span>KayaHomes<small>REAL ESTATE</small></span></NuxtLink>
      <nav aria-label="Application navigation"><NuxtLink to="/">Marketplace</NuxtLink></nav>
    </header>

    <main class="application-main">
      <section class="application-intro">
        <div class="eyebrow"><span></span> PROFESSIONAL NETWORK</div>
        <h1>Become a KayaHomes <em>agent.</em></h1>
        <p>Submit your professional details and required documents for a demo review. This workflow does not verify PRC records or provide real-world certification.</p>
        <div class="demo-disclaimer"><strong>Demo verification only</strong><span>Uploaded files are checked in your browser. KayaHomes stores only each file's name, type, and size—not its contents.</span></div>
      </section>

      <section class="application-panel" id="application-form">
        <div class="application-panel-heading"><div><span class="portal-eyebrow">CERTIFICATION APPLICATION</span><h2>{{ editingApplicationId ? 'Revise your application' : 'Professional details' }}</h2></div></div>
        <form class="application-form" novalidate @submit.prevent="submitApplication">
          <fieldset class="applicant-type-field"><legend>Professional type</legend><label><input v-model="applicantType" type="radio" value="broker"> Real Estate Broker</label><label><input v-model="applicantType" type="radio" value="salesperson"> Real Estate Salesperson</label></fieldset>

          <div class="application-fields">
            <label>Full name<input v-model.trim="form.full_name" required autocomplete="name" placeholder="Your legal name"></label>
            <label>Email address<input v-model.trim="form.email" required type="email" autocomplete="email" placeholder="you@example.com"></label>
            <label>Phone<input v-model.trim="form.phone" required type="tel" autocomplete="tel" placeholder="+63 9XX XXX XXXX"></label>
            <label>Agency<input v-model.trim="form.agency_name" required autocomplete="organization" placeholder="Agency or brokerage"></label>
            <label>PRC license number<input v-model.trim="form.prc_license_number" required placeholder="License number"></label>
            <label>PRC ID expiry date<input v-model="form.prc_id_expiry" required type="date" :min="today"></label>
            <template v-if="applicantType === 'broker'">
              <label class="wide-field">PRC ID<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('prc_id', $event)"><span v-if="documents.prc_id" class="file-meta">{{ documents.prc_id.name }} · {{ formatFileSize(documents.prc_id.size) }} <a v-if="previewUrls.prc_id" :href="previewUrls.prc_id" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.prc_id" class="field-error">{{ fileErrors.prc_id }}</small></label>
              <label class="wide-field">Broker certificate<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('license_certificate', $event)"><span v-if="documents.license_certificate" class="file-meta">{{ documents.license_certificate.name }} · {{ formatFileSize(documents.license_certificate.size) }} <a v-if="previewUrls.license_certificate" :href="previewUrls.license_certificate" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.license_certificate" class="field-error">{{ fileErrors.license_certificate }}</small></label>
            </template>
            <template v-else>
              <label>Accreditation number<input v-model.trim="form.accreditation_number" required placeholder="Accreditation number"></label>
              <label>Supervising broker's name<input v-model.trim="form.supervising_broker_name" required placeholder="Broker's full name"></label>
              <label class="wide-field">Accreditation certificate<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('accreditation_certificate', $event)"><span v-if="documents.accreditation_certificate" class="file-meta">{{ documents.accreditation_certificate.name }} · {{ formatFileSize(documents.accreditation_certificate.size) }} <a v-if="previewUrls.accreditation_certificate" :href="previewUrls.accreditation_certificate" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.accreditation_certificate" class="field-error">{{ fileErrors.accreditation_certificate }}</small></label>
              <label class="wide-field">Seminar certificate<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('seminar_certificate', $event)"><span v-if="documents.seminar_certificate" class="file-meta">{{ documents.seminar_certificate.name }} · {{ formatFileSize(documents.seminar_certificate.size) }} <a v-if="previewUrls.seminar_certificate" :href="previewUrls.seminar_certificate" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.seminar_certificate" class="field-error">{{ fileErrors.seminar_certificate }}</small></label>
            </template>
            <label class="wide-field">Valid government ID<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('government_id', $event)"><span v-if="documents.government_id" class="file-meta">{{ documents.government_id.name }} · {{ formatFileSize(documents.government_id.size) }} <a v-if="previewUrls.government_id" :href="previewUrls.government_id" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.government_id" class="field-error">{{ fileErrors.government_id }}</small></label>
          </div>

          <aside class="requirements-card" aria-live="polite"><div><strong>Application checklist</strong><span>{{ requirements.filter(item => item.complete).length }} / {{ requirements.length }} complete</span></div><ul><li v-for="item in requirements" :key="item.label" :class="{ complete: item.complete }"><span>{{ item.complete ? '✓' : '○' }}</span>{{ item.label }}</li></ul></aside>
          <p v-if="submissionMessage" class="submission-feedback" role="status">{{ submissionMessage }}</p>
          <button class="application-submit" type="submit" :disabled="!canSubmit">{{ editingApplicationId ? 'Resubmit application' : 'Submit application' }} <span>↗</span></button>
          <small class="application-footnote">This browser-only demo is not an official licensing, identity, or PRC verification service.</small>
        </form>
      </section>

      <section class="application-status-section">
        <div class="application-panel-heading"><div><span class="portal-eyebrow">APPLICANT STATUS</span><h2>Check an application</h2></div></div>
        <label class="status-lookup">Applicant email<input v-model.trim="applicantEmail" type="email" autocomplete="email" placeholder="Use the email from your application"></label>
        <div v-if="applicantEmail && applicantApplications.length" class="application-status-list">
          <article v-for="application in applicantApplications" :key="application.id" class="application-status-card">
            <div class="status-card-heading"><div><strong>{{ application.full_name }}</strong><small>{{ application.applicant_type === 'broker' ? 'Real Estate Broker' : 'Real Estate Salesperson' }} · {{ application.created_at.slice(0, 10) }}</small></div><span class="application-status-badge" :class="`status-${application.status}`">{{ application.status.replace('_', ' ') }}</span></div>
            <p v-if="application.reason" class="review-reason"><strong>Reviewer note:</strong> {{ application.reason }}</p>
            <div class="application-documents"><span v-for="key in documentKeys" :key="key" v-if="application[key]" class="document-chip">{{ fileLabel(key) }}: {{ application[key]?.name }}</span></div>
            <button v-if="application.status === 'needs_revision'" class="revision-button" type="button" @click="startRevision(application)">Revise and resubmit ↗</button>
          </article>
        </div>
        <p v-else-if="applicantEmail" class="no-applications">No applications were found for that email in this browser.</p>
      </section>
    </main>
  </div>
</template>

<style scoped>
.application-page{min-height:100vh;background:#f7f6f1;color:var(--ink);font-family:var(--font-simple)}
.application-header{height:72px;display:flex;align-items:center;justify-content:space-between;padding:0 6%;border-bottom:1px solid var(--line);background:#fff}
.application-brand{display:flex;align-items:center;gap:11px;color:var(--ink);font-size:13px;font-weight:700}.application-brand small{display:block;margin-top:3px;color:var(--muted);font-size:9px;font-weight:500;letter-spacing:2px}.application-brand .brand-mark{display:grid;place-items:center;width:38px;height:38px;border:1px solid var(--green);color:var(--green)}
.application-header nav{display:flex;gap:24px}.application-header nav a,.application-panel-heading>a{color:var(--green);font-size:11px;font-weight:700}
.application-main{width:min(980px,90%);margin:0 auto;padding:46px 0 70px}.application-intro{max-width:760px;margin-bottom:28px}.application-intro .eyebrow{margin-bottom:13px}.application-intro h1{margin:0;font-size:clamp(34px,5vw,48px);line-height:1.13}.application-intro h1 em{color:var(--green);font-weight:500}.application-intro>p{max-width:690px;color:#4e5752;font-size:13px;line-height:1.7}.demo-disclaimer{display:flex;gap:12px;padding:13px 15px;border:1px solid #d5dfd6;background:#edf2ed;color:#40534a;font-size:10px;line-height:1.6}.demo-disclaimer strong{flex:none;color:var(--green)}
.application-panel,.application-status-section{padding:25px;background:#fff;border:1px solid var(--line)}.application-status-section{margin-top:24px}.application-panel-heading{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-bottom:20px}.application-panel-heading h2{margin:6px 0 0;font-size:19px}.application-panel-heading .portal-eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}
.application-form{display:grid;gap:20px}.applicant-type-field{display:flex;flex-wrap:wrap;gap:18px;margin:0;padding:13px;border:1px solid var(--line)}.applicant-type-field legend{padding:0 6px;color:#4e5752;font-size:10px;font-weight:700}.applicant-type-field label{display:flex;align-items:center;gap:7px;color:var(--ink);font-size:11px;font-weight:700}.applicant-type-field input{accent-color:var(--green)}
.application-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.application-fields>label,.status-lookup{display:grid;gap:7px;color:var(--ink);font-size:10px;font-weight:700}.application-fields input:not([type=file]),.status-lookup input{width:100%;min-width:0;padding:11px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:12px}.application-fields input:focus,.status-lookup input:focus{outline:2px solid #214f4040;border-color:var(--green)}.wide-field{grid-column:1/-1}.application-fields input.file-input{width:100%;padding:10px;border:1px dashed #bfc9bf;background:var(--cream);font-size:11px}.file-meta{display:flex;flex-wrap:wrap;gap:8px;color:#4e5752;font-size:10px;font-weight:500}.file-meta a{color:var(--green);font-weight:700;text-decoration:underline}.field-error{color:#a72b2b;font-size:10px}
.requirements-card{padding:16px;border:1px solid var(--line);background:#fafaf7}.requirements-card>div{display:flex;justify-content:space-between;gap:12px;color:var(--ink);font-size:11px}.requirements-card>div span{color:var(--muted);font-size:10px}.requirements-card ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 18px;margin:14px 0 0;padding:0;list-style:none}.requirements-card li{display:flex;align-items:flex-start;gap:8px;color:#727a73;font-size:10px;line-height:1.5}.requirements-card li>span{flex:none;color:#a47738}.requirements-card li.complete{color:#246c36}.requirements-card li.complete>span{color:#246c36}.application-submit,.revision-button{border:0;background:var(--green);color:#fff;padding:13px 16px;font-size:11px;font-weight:700}.application-submit span{margin-left:10px;color:#d9c08e}.application-submit:disabled{cursor:not-allowed;background:#9ba69f}.application-footnote{color:var(--muted);font-size:10px;line-height:1.6}.submission-feedback{margin:0;padding:10px 12px;background:#edf8ef;color:#246c36;font-size:11px;line-height:1.5}
.status-lookup{max-width:440px;margin-bottom:16px}.application-status-list{display:grid;gap:12px}.application-status-card{padding:16px;border:1px solid var(--line);background:#fff}.status-card-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.status-card-heading>div{display:grid;gap:5px}.status-card-heading strong{font-size:12px}.status-card-heading small{color:var(--muted);font-size:10px}.application-status-badge{padding:6px 9px;background:#f4f1e9;color:#6d5b37;font-size:9px;font-weight:700;text-transform:capitalize}.application-status-badge.status-approved{background:#edf5ef;color:#246c36}.application-status-badge.status-rejected{background:#fff0f0;color:#a72b2b}.application-status-badge.status-needs_revision{background:#fff5e3;color:#8a6223}.review-reason{padding:10px;background:#faf7ef;color:#4e5752;font-size:10px;line-height:1.6}.review-reason strong{color:var(--ink)}.application-documents{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.document-chip{padding:6px 8px;background:var(--cream);color:#4e5752;font-size:9px}.revision-button{margin-top:6px;padding:10px 12px}.no-applications{color:var(--muted);font-size:11px}
@media(max-width:640px){.application-header{height:64px;padding:0 5%}.application-header nav{gap:12px}.application-header nav a{font-size:10px}.application-main{width:92%;padding:32px 0 48px}.application-panel,.application-status-section{padding:18px}.application-fields{grid-template-columns:1fr;gap:13px}.wide-field{grid-column:auto}.requirements-card ul{grid-template-columns:1fr}.demo-disclaimer{flex-direction:column;gap:4px}.application-intro h1{font-size:36px}}
</style>

