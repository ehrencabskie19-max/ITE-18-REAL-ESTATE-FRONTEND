<script setup lang="ts">
import { nextTick, ref } from 'vue'

type ChatMessage = {
  role: 'bot' | 'user'
  text: string
}

const isOpen = ref(false)
const input = ref('')
const chatList = ref<HTMLElement | null>(null)
const messages = ref<ChatMessage[]>([
  {
    role: 'bot',
    text: 'Hi! I can help you find a property, understand listings, or arrange a viewing.'
  }
])

function answer(question: string) {
  const text = question.toLowerCase()

  if (!text.trim()) {
    return 'Please type a question or choose one of the suggestions.'
  }
  if (text.includes('appointment') || text.includes('viewing') || text.includes('visit')) {
    return 'Open a property listing, select "Schedule viewing", then complete the date and contact fields.'
  }
  if (text.includes('rent') || text.includes('lease')) {
    return 'Use the listing-type filter to select "For rent". You can also combine it with city, size, and property-type filters.'
  }
  if (text.includes('buy') || text.includes('sale') || text.includes('purchase')) {
    return 'Use the "For sale" listing-type filter, then open a listing for price and property details.'
  }
  if (text.includes('mortgage') || text.includes('payment') || text.includes('loan')) {
    return 'Open the mortgage calculator on the homepage. Enter the property price, down payment, interest rate, and loan term.'
  }
  if (text.includes('agent') || text.includes('broker') || text.includes('professional')) {
    return 'Visit the Apply to Join page to submit an agent application. Existing professionals are listed on the homepage.'
  }
  if (text.includes('map') || text.includes('location') || text.includes('barangay')) {
    return 'Switch the listings view to "Map" to see properties by barangay. Map boundaries are illustrative and should be verified.'
  }
  if (text.includes('favorite') || text.includes('saved')) {
    return 'Use the heart button on a listing to save it. Select "Saved" in the listings toolbar to show favorites.'
  }
  if (text.includes('hello') || text.includes('hi') || text.includes('hey')) {
    return 'Hello! How can I help with your real-estate search today?'
  }

  return 'I can help with searching listings, rentals, sales, mortgages, saved properties, maps, appointments, or joining as an agent.'
}

async function sendMessage(message = input.value) {
  const question = message.trim()
  if (!question) return

  messages.value.push({ role: 'user', text: question })
  input.value = ''
  await nextTick()

  messages.value.push({ role: 'bot', text: answer(question) })
  await nextTick()
  chatList.value?.scrollTo({ top: chatList.value.scrollHeight, behavior: 'smooth' })
}
</script>

<template>
  <div class="customer-chatbot" :class="{ open: isOpen }">
    <section v-if="isOpen" class="chat-panel" aria-label="KayaHomes customer assistant">
      <header class="chat-header">
        <div>
          <strong>KayaHomes Assistant</strong>
          <small>Customer support</small>
        </div>
        <button type="button" aria-label="Close chat" @click="isOpen = false">×</button>
      </header>

      <div ref="chatList" class="chat-messages" aria-live="polite">
        <div
          v-for="(message, index) in messages"
          :key="index"
          class="chat-message"
          :class="message.role"
        >
          {{ message.text }}
        </div>
      </div>

      <div class="chat-suggestions">
        <button type="button" @click="sendMessage('How do I book a viewing?')">Book viewing</button>
        <button type="button" @click="sendMessage('Show rental listings')">Rentals</button>
        <button type="button" @click="sendMessage('How does the mortgage calculator work?')">Mortgage</button>
      </div>

      <form class="chat-form" @submit.prevent="sendMessage()">
        <input v-model="input" aria-label="Chat message" placeholder="Ask a question..." autocomplete="off">
        <button type="submit" aria-label="Send message">↗</button>
      </form>
    </section>

    <button
      type="button"
      class="chat-toggle"
      :aria-expanded="isOpen"
      aria-label="Open customer assistant"
      @click="isOpen = !isOpen"
    >
      {{ isOpen ? '×' : 'CHAT' }}
    </button>
  </div>
</template>

<style scoped>
.customer-chatbot{position:fixed;right:24px;bottom:24px;z-index:1000;font-family:var(--font-simple)}
.chat-toggle{width:58px;height:58px;border:0;border-radius:50%;background:var(--green);color:#fff;box-shadow:0 10px 28px rgba(33,79,64,.25);font-size:10px;font-weight:700;letter-spacing:1px}
.chat-panel{position:absolute;right:0;bottom:70px;width:min(340px,calc(100vw - 32px));overflow:hidden;border:1px solid var(--line);border-radius:10px;background:#fff;box-shadow:0 18px 45px rgba(33,79,64,.18)}
.chat-header{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:var(--green);color:#fff}.chat-header div{display:grid;gap:3px}.chat-header strong{font-size:12px}.chat-header small{font-size:9px;opacity:.75}.chat-header button{border:0;background:transparent;color:#fff;font-size:22px;cursor:pointer}
.chat-messages{display:flex;height:260px;flex-direction:column;gap:8px;overflow-y:auto;padding:14px;background:#fafaf7}.chat-message{max-width:82%;padding:9px 11px;border-radius:10px;font-size:11px;line-height:1.5}.chat-message.bot{align-self:flex-start;background:#edf2ed;color:#40534a}.chat-message.user{align-self:flex-end;background:var(--green);color:#fff}
.chat-suggestions{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;border-top:1px solid var(--line)}.chat-suggestions button{border:1px solid #d5dfd6;border-radius:20px;background:#fff;color:var(--green);padding:6px 8px;font-size:9px}
.chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}.chat-form input{min-width:0;flex:1;padding:9px;border:1px solid var(--line);font-size:11px}.chat-form button{width:38px;border:0;background:var(--green);color:#fff}
@media(max-width:640px){.customer-chatbot{right:16px;bottom:16px}.chat-panel{right:0}}
</style>
