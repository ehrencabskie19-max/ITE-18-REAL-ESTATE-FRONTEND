<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { apiErrorMessage, useKayaHomesApi } from '../utils/kayaHomesApi'

useHead({ title: 'Become an Agent | KayaHomes' })

type DocumentKey = 'government_id' | 'prc_id'
type OnboardingStage = 'register' | 'verify' | 'documents' | 'complete'

const api = useKayaHomesApi()
const stage = ref<OnboardingStage>('register')
const loggedInProfessional = ref(false)
const professionalUserId = ref<number | null>(null)
const form = reactive({
  full_name: '',
  email: '',
  phone: '',
  agency_name: '',
  prc_license_number: '',
  password: '',
  confirm_password: ''
})
const documentKeys: DocumentKey[] = ['government_id', 'prc_id']
const documents = reactive<Record<DocumentKey, File | null>>({
  government_id: null,
  prc_id: null
})
const previewUrls = reactive<Record<DocumentKey, string>>({
  government_id: '',
  prc_id: ''
})
const fileErrors = reactive<Partial<Record<DocumentKey, string>>>({})
const uploadedDocuments = reactive<Record<DocumentKey, boolean>>({
  government_id: false,
  prc_id: false
})
const verificationCode = ref('')
const emailVerified = ref(false)
const errorMessage = ref('')
const statusMessage = ref('')
const isBusy = ref(false)
const passwordVisible = ref(false)
const confirmPasswordVisible = ref(false)
const maxFileSize = 5 * 1024 * 1024

const emailIsValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
const phoneIsValid = computed(() => /^[0-9+\-()\s]{7,20}$/.test(form.phone.trim()))
const passwordsMatch = computed(() => form.password === form.confirm_password)
const requirements = computed(() => [
  { label: 'Full name, valid email, phone, and agency', complete: Boolean(form.full_name.trim() && emailIsValid.value && phoneIsValid.value && form.agency_name.trim()) },
  { label: 'PRC license number', complete: Boolean(form.prc_license_number.trim()) },
  { label: 'Password with at least 8 characters', complete: form.password.length >= 8 && passwordsMatch.value },
  { label: 'Government ID uploaded', complete: Boolean(documents.government_id) },
  { label: 'PRC ID uploaded', complete: Boolean(documents.prc_id) }
])
const canRegister = computed(() => requirements.value.every(item => item.complete))
const canUploadDocuments = computed(() => documentKeys.every(key => uploadedDocuments[key] || documents[key] !== null)
  && documentKeys.some(key => !uploadedDocuments[key]))

function revokePreview(key: DocumentKey) {
  if (previewUrls[key]) URL.revokeObjectURL(previewUrls[key])
  previewUrls[key] = ''
}

function selectDocument(key: DocumentKey, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  const extension = file.name.split('.').pop()?.toLowerCase() || ''
  const validType = ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
    || (!file.type && ['pdf', 'jpg', 'jpeg', 'png'].includes(extension))
  const storageKey = progressKey(key)
  if (storageKey) sessionStorage.removeItem(storageKey)
  revokePreview(key)
  delete fileErrors[key]
  uploadedDocuments[key] = false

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

  documents[key] = file
  try {
    previewUrls[key] = URL.createObjectURL(file)
  } catch {
    previewUrls[key] = ''
  }
}

function fileLabel(key: DocumentKey) {
  return key === 'government_id' ? 'Government ID' : 'PRC ID'
}

function progressKey(key: DocumentKey) {
  return professionalUserId.value === null ? '' : `kayahomes_professional_upload_${professionalUserId.value}_${key}`
}

function restoreUploadProgress(userId: number) {
  professionalUserId.value = userId
  for (const key of documentKeys) {
    uploadedDocuments[key] = sessionStorage.getItem(progressKey(key)) === 'uploaded'
  }
}

function replaceUploadedDocument(key: DocumentKey) {
  const storageKey = progressKey(key)
  if (storageKey) sessionStorage.removeItem(storageKey)
  uploadedDocuments[key] = false
  documents[key] = null
  revokePreview(key)
  delete fileErrors[key]
}

function formatFileSize(size: number) {
  return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`
}

async function registerProfessional() {
  errorMessage.value = ''
  statusMessage.value = ''
  if (!canRegister.value) {
    errorMessage.value = !passwordsMatch.value ? 'The passwords do not match.' : 'Complete all required fields and upload both documents.'
    return
  }

  isBusy.value = true
  try {
    await api.registerProfessional({
      fullName: form.full_name.trim(),
      email: form.email.trim().toLowerCase(),
      password: form.password,
      phone: form.phone.trim(),
      licenseNumber: form.prc_license_number.trim(),
      agencyName: form.agency_name.trim()
    })
    stage.value = 'verify'
    statusMessage.value = `A 6-digit verification code was sent to ${form.email.trim()}.`
  } catch (error) {
    errorMessage.value = apiErrorMessage(error)
  } finally {
    isBusy.value = false
  }
}

async function verifyEmail() {
  errorMessage.value = ''
  statusMessage.value = ''
  if (!/^\d{6}$/.test(verificationCode.value.trim())) {
    errorMessage.value = 'Enter the 6-digit code from your email.'
    return
  }

  isBusy.value = true
  try {
    const email = form.email.trim().toLowerCase()
    if (!emailVerified.value) {
      await api.verifyEmail(email, verificationCode.value.trim())
      emailVerified.value = true
    }
    await api.login(email, form.password)
    const response = await api.getCurrentUser()
    const user = 'user' in response ? response.user : response
    restoreUploadProgress(user.id)
    stage.value = 'documents'
    statusMessage.value = 'Email verified. You are signed in; upload your two required documents.'
  } catch (error) {
    errorMessage.value = apiErrorMessage(error)
  } finally {
    isBusy.value = false
  }
}

async function resendVerificationCode() {
  errorMessage.value = ''
  statusMessage.value = ''
  isBusy.value = true
  try {
    await api.resendVerificationCode(form.email.trim().toLowerCase())
    statusMessage.value = 'A new verification code has been requested.'
  } catch (error) {
    errorMessage.value = apiErrorMessage(error)
  } finally {
    isBusy.value = false
  }
}

async function uploadDocuments() {
  errorMessage.value = ''
  statusMessage.value = ''
  if (!canUploadDocuments.value) return

  isBusy.value = true
  try {
    for (const key of documentKeys) {
      const file = documents[key]
      if (!file || uploadedDocuments[key]) continue

      try {
        await api.uploadProfessionalDocument(key === 'prc_id' ? 'PRC_ID' : 'GOVERNMENT_ID', file)
        uploadedDocuments[key] = true
        delete fileErrors[key]
        const storageKey = progressKey(key)
        if (storageKey) {
          try {
            sessionStorage.setItem(storageKey, 'uploaded')
          } catch {
            errorMessage.value = 'Your upload succeeded, but this browser could not save its progress for later.'
          }
        }
      } catch (error) {
        fileErrors[key] = apiErrorMessage(error)
      }
    }
  } finally {
    isBusy.value = false
  }

  if (documentKeys.every(key => uploadedDocuments[key])) {
    stage.value = 'complete'
    statusMessage.value = 'Both required documents were uploaded successfully.'
  } else {
    errorMessage.value = 'One or more documents could not be uploaded. You can retry without re-uploading completed documents.'
  }
}

onMounted(async () => {
  if (!api.hasAccessToken()) return
  try {
    const response = await api.getCurrentUser()
    const user = 'user' in response ? response.user : response
    if (user.role === 'PROFESSIONAL') {
      loggedInProfessional.value = true
      restoreUploadProgress(user.id)
      stage.value = 'documents'
      statusMessage.value = documentKeys.every(key => uploadedDocuments[key])
        ? 'Both documents were already submitted from this browser. Replace a file only if you need to upload it again.'
        : 'You are signed in. Continue by selecting any required documents that still need to be uploaded.'
    } else {
      errorMessage.value = 'This account is not a professional account. Use a separate professional account to upload agent documents.'
    }
  } catch (error) {
    errorMessage.value = apiErrorMessage(error)
  }
})

onUnmounted(() => {
  for (const key of documentKeys) revokePreview(key)
})
</script>

<template>
  <div class="application-page">
    <header class="application-header">
      <NuxtLink class="application-brand" to="/" aria-label="KayaHomes home"><span class="brand-mark">KH</span><span>KayaHomes<small>REAL ESTATE</small></span></NuxtLink>
      <nav aria-label="Application navigation"><NuxtLink to="/">Marketplace</NuxtLink><NuxtLink v-if="loggedInProfessional" to="/agent">Agent workspace</NuxtLink></nav>
    </header>

    <main class="application-main">
      <section class="application-intro">
        <div class="eyebrow"><span></span> PROFESSIONAL NETWORK</div>
        <h1>Become a KayaHomes <em>agent.</em></h1>
        <p>This application creates a separate professional account; it does not convert an existing customer account. Verify your email and upload the documents supported by KayaHomes API.</p>
        <div class="demo-disclaimer"><strong>API-supported documents</strong><span>The API accepts a PRC ID and a government ID. Uploads are sent after email verification and login.</span></div>
      </section>

      <section class="application-panel" id="application-form">
        <div class="application-panel-heading">
          <div>
            <span class="portal-eyebrow">PROFESSIONAL SIGNUP</span>
            <h2>{{ stage === 'register' ? 'Professional details' : stage === 'verify' ? 'Verify your email' : stage === 'documents' ? 'Upload your documents' : 'Registration complete' }}</h2>
          </div>
        </div>
        <form v-if="stage === 'register'" class="application-form" novalidate @submit.prevent="registerProfessional">
          <div class="application-fields">
            <label>Full name<input v-model.trim="form.full_name" required autocomplete="name" placeholder="Your legal name"></label>
            <label>Email address<input v-model.trim="form.email" required type="email" autocomplete="email" placeholder="you@example.com"></label>
            <label>Phone<input v-model.trim="form.phone" required type="tel" autocomplete="tel" placeholder="+63 9XX XXX XXXX"></label>
            <label>Agency<input v-model.trim="form.agency_name" required autocomplete="organization" placeholder="Agency or brokerage"></label>
            <label>PRC license number<input v-model.trim="form.prc_license_number" required placeholder="License number"></label>
            <div class="password-field-group">
              <label for="professional-password">Password</label>
              <div class="password-input-wrap">
                <input id="professional-password" v-model="form.password" required :type="passwordVisible ? 'text' : 'password'" minlength="8" autocomplete="new-password">
                <button class="password-toggle" type="button" :aria-label="passwordVisible ? 'Hide password' : 'Show password'" :aria-pressed="passwordVisible" @click="passwordVisible = !passwordVisible">{{ passwordVisible ? 'Hide' : 'Show' }}</button>
              </div>
            </div>
            <div class="password-field-group">
              <label for="professional-confirm-password">Confirm password</label>
              <div class="password-input-wrap">
                <input id="professional-confirm-password" v-model="form.confirm_password" required :type="confirmPasswordVisible ? 'text' : 'password'" minlength="8" autocomplete="new-password">
                <button class="password-toggle" type="button" :aria-label="confirmPasswordVisible ? 'Hide confirm password' : 'Show confirm password'" :aria-pressed="confirmPasswordVisible" @click="confirmPasswordVisible = !confirmPasswordVisible">{{ confirmPasswordVisible ? 'Hide' : 'Show' }}</button>
              </div>
            </div>
          </div>

          <div class="application-fields">
            <label class="wide-field">Government ID<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('government_id', $event)"><span v-if="documents.government_id" class="file-meta">{{ documents.government_id.name }} · {{ formatFileSize(documents.government_id.size) }} <a v-if="previewUrls.government_id" :href="previewUrls.government_id" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.government_id" class="field-error">{{ fileErrors.government_id }}</small></label>
            <label class="wide-field">PRC ID<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required @change="selectDocument('prc_id', $event)"><span v-if="documents.prc_id" class="file-meta">{{ documents.prc_id.name }} · {{ formatFileSize(documents.prc_id.size) }} <a v-if="previewUrls.prc_id" :href="previewUrls.prc_id" target="_blank" rel="noopener">Preview</a></span><small v-if="fileErrors.prc_id" class="field-error">{{ fileErrors.prc_id }}</small></label>
          </div>

          <aside class="requirements-card" aria-live="polite"><div><strong>Signup checklist</strong><span>{{ requirements.filter(item => item.complete).length }} / {{ requirements.length }} complete</span></div><ul><li v-for="item in requirements" :key="item.label" :class="{ complete: item.complete }"><span>{{ item.complete ? '✓' : '○' }}</span>{{ item.label }}</li></ul></aside>
          <p v-if="errorMessage" class="field-error" role="alert">{{ errorMessage }}</p>
          <p v-if="statusMessage" class="submission-feedback" role="status">{{ statusMessage }}</p>
          <button class="application-submit" type="submit" :disabled="isBusy || !canRegister">Create professional account <span>↗</span></button>
          <small v-if="form.confirm_password && !passwordsMatch" class="field-error">Passwords do not match.</small>
          <small class="application-footnote">The API will email a 6-digit verification code. Passwords must be at least 8 characters.</small>
        </form>

        <form v-else-if="stage === 'verify'" class="application-form" novalidate @submit.prevent="verifyEmail">
          <p>A 6-digit code was sent to <strong>{{ form.email }}</strong>. Check your email and enter the code to verify your account.</p>
          <label class="status-lookup">Email verification code<input v-model.trim="verificationCode" required inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="123456"></label>
          <p v-if="errorMessage" class="field-error" role="alert">{{ errorMessage }}</p>
          <p v-if="statusMessage" class="submission-feedback" role="status">{{ statusMessage }}</p>
          <button class="application-submit" type="submit" :disabled="isBusy">Verify email and continue <span>↗</span></button>
          <button class="revision-button" type="button" :disabled="isBusy" @click="resendVerificationCode">Resend code</button>
        </form>

        <form v-else-if="stage === 'documents'" class="application-form" novalidate @submit.prevent="uploadDocuments">
          <p>{{ loggedInProfessional ? 'Resume your document submission by selecting the required files again.' : 'Upload both documents. Files are submitted directly to KayaHomes API as multipart form data.' }}</p>
          <div class="application-fields">
            <label v-for="key in documentKeys" :key="key" class="wide-field">{{ fileLabel(key) }}<input class="file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" :required="!uploadedDocuments[key]" :disabled="uploadedDocuments[key]" @change="selectDocument(key, $event)"><span v-if="documents[key]" class="file-meta">{{ documents[key]?.name }} · {{ formatFileSize(documents[key]?.size || 0) }}<a v-if="previewUrls[key]" :href="previewUrls[key]" target="_blank" rel="noopener">Preview</a></span><small v-if="uploadedDocuments[key]" class="submission-feedback">Uploaded</small><button v-if="uploadedDocuments[key]" class="revision-button" type="button" @click="replaceUploadedDocument(key)">Replace uploaded file</button><small v-if="fileErrors[key]" class="field-error">{{ fileErrors[key] }}</small></label>
          </div>
          <p v-if="errorMessage" class="field-error" role="alert">{{ errorMessage }}</p>
          <p v-if="statusMessage" class="submission-feedback" role="status">{{ statusMessage }}</p>
          <button class="application-submit" type="submit" :disabled="isBusy || !canUploadDocuments">Upload documents <span>↗</span></button>
        </form>

        <div v-else class="application-form">
          <p v-if="errorMessage" class="field-error" role="alert">{{ errorMessage }}</p>
          <p class="submission-feedback" role="status">{{ statusMessage }}</p>
          <NuxtLink class="application-submit" to="/">Return to KayaHomes <span>↗</span></NuxtLink>
        </div>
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
.application-panel{padding:25px;background:#fff;border:1px solid var(--line)}.application-panel-heading{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-bottom:20px}.application-panel-heading h2{margin:6px 0 0;font-size:19px}.application-panel-heading .portal-eyebrow{color:var(--green);font-size:9px;font-weight:700;letter-spacing:1.4px}
.application-form{display:grid;gap:20px}.applicant-type-field{display:flex;flex-wrap:wrap;gap:18px;margin:0;padding:13px;border:1px solid var(--line)}.applicant-type-field legend{padding:0 6px;color:#4e5752;font-size:10px;font-weight:700}.applicant-type-field label{display:flex;align-items:center;gap:7px;color:var(--ink);font-size:11px;font-weight:700}.applicant-type-field input{accent-color:var(--green)}
.application-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.application-fields>label,.status-lookup{display:grid;gap:7px;color:var(--ink);font-size:10px;font-weight:700}.application-fields input:not([type=file]),.status-lookup input{width:100%;min-width:0;padding:11px;border:1px solid var(--line);background:#fff;color:var(--ink);font-size:12px}.application-fields input:focus,.status-lookup input:focus{outline:2px solid #214f4040;border-color:var(--green)}.wide-field{grid-column:1/-1}.application-fields input.file-input{width:100%;padding:10px;border:1px dashed #bfc9bf;background:var(--cream);font-size:11px}.file-meta{display:flex;flex-wrap:wrap;gap:8px;color:#4e5752;font-size:10px;font-weight:500}.file-meta a{color:var(--green);font-weight:700;text-decoration:underline}.field-error{color:#a72b2b;font-size:10px}
.requirements-card{padding:16px;border:1px solid var(--line);background:#fafaf7}.requirements-card>div{display:flex;justify-content:space-between;gap:12px;color:var(--ink);font-size:11px}.requirements-card>div span{color:var(--muted);font-size:10px}.requirements-card ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 18px;margin:14px 0 0;padding:0;list-style:none}.requirements-card li{display:flex;align-items:flex-start;gap:8px;color:#727a73;font-size:10px;line-height:1.5}.requirements-card li>span{flex:none;color:#a47738}.requirements-card li.complete{color:#246c36}.requirements-card li.complete>span{color:#246c36}.application-submit,.revision-button{border:0;background:var(--green);color:#fff;padding:13px 16px;font-size:11px;font-weight:700}.application-submit span{margin-left:10px;color:#d9c08e}.application-submit:disabled{cursor:not-allowed;background:#9ba69f}.application-footnote{color:var(--muted);font-size:10px;line-height:1.6}.submission-feedback{margin:0;padding:10px 12px;background:#edf8ef;color:#246c36;font-size:11px;line-height:1.5}
.status-lookup{max-width:440px;margin-bottom:16px}.application-status-list{display:grid;gap:12px}.application-status-card{padding:16px;border:1px solid var(--line);background:#fff}.status-card-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.status-card-heading>div{display:grid;gap:5px}.status-card-heading strong{font-size:12px}.status-card-heading small{color:var(--muted);font-size:10px}.application-status-badge{padding:6px 9px;background:#f4f1e9;color:#6d5b37;font-size:9px;font-weight:700;text-transform:capitalize}.application-status-badge.status-approved{background:#edf5ef;color:#246c36}.application-status-badge.status-rejected{background:#fff0f0;color:#a72b2b}.application-status-badge.status-needs_revision{background:#fff5e3;color:#8a6223}.review-reason{padding:10px;background:#faf7ef;color:#4e5752;font-size:10px;line-height:1.6}.review-reason strong{color:var(--ink)}.application-documents{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.document-chip{padding:6px 8px;background:var(--cream);color:#4e5752;font-size:9px}.revision-button{margin-top:6px;padding:10px 12px}.no-applications{color:var(--muted);font-size:11px}
@media(max-width:640px){.application-header{height:64px;padding:0 5%}.application-header nav{gap:12px}.application-header nav a{font-size:10px}.application-main{width:92%;padding:32px 0 48px}.application-panel{padding:18px}.application-fields{grid-template-columns:1fr;gap:13px}.wide-field{grid-column:auto}.requirements-card ul{grid-template-columns:1fr}.demo-disclaimer{flex-direction:column;gap:4px}.application-intro h1{font-size:36px}}
</style>

