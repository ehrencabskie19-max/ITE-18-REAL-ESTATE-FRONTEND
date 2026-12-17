import { defineStore } from 'pinia'
import { useKayaHomesApi, type BackendProperty } from '../utils/kayaHomesApi'
import type { ViewingAppointmentStatus } from '../utils/viewingStatus'

export type Property = {
  id: number
  professional_id: number
  tenant_id: number | null
  barangay_id: number
  title: string
  description: string
  listing_type: 'sale' | 'rent'
  property_type: 'house' | 'condo' | 'apartment' | 'lot'
  price: number
  down_payment: number | null
  annual_interest_rate: number | null
  loan_term_years: number | null
  floor_area: number
  lot_area: number
  bedrooms: number
  bathrooms: number
  address_line: string
  latitude: number | null
  longitude: number | null
  listing_status: 'available' | 'sold' | 'rented' | 'draft' | 'pending_review' | 'rejected' | 'inactive'
  created_at: string
  updated_at: string
}

type Province = { id: number; name: string }
type CityMunicipality = { id: number; province_id: number; name: string }
type Barangay = { id: number; city_municipality_id: number; name: string }
type User = { id: number; name: string; email: string; phone_number: string; role: 'user' | 'professional' | 'admin'; account_status: 'active' | 'inactive' | 'suspended'; created_at: string; updated_at: string }
type ProfessionalProfile = { id: number; user_id: number; license_number: string; agency_name: string; phone: string; verification_status: 'pending' | 'verified' | 'rejected'; created_at: string; updated_at: string }
type PropertyImage = { id: number; property_id: number; image_url: string; display_order: number; created_at: string }
type Inquiry = { id: number; property_id: number; user_id: number; professional_id: number; message: string; inquiry_status: 'new' | 'contacted' | 'closed'; created_at: string; updated_at: string }
export type ViewingAppointment = {
  id: number
  property_id: number
  name: string
  email: string
  phone: string
  scheduled_at: string
  preferred_date: string
  preferred_time: string
  note: string
  cancellation_reason: string
  status: ViewingAppointmentStatus
  backend_status?: string
  created_at: string
  updated_at: string
}
export type PropertySize = 'all' | 'small' | 'medium' | 'large'

export type AgentApplicationDocument = {
  name: string
  type: string
  size: number
}

export type AgentApplication = {
  id: number
  applicant_type: 'broker' | 'salesperson'
  full_name: string
  email: string
  phone: string
  agency_name: string
  prc_license_number: string
  prc_id_expiry: string
  accreditation_number: string
  supervising_broker_name: string
  government_id: AgentApplicationDocument | null
  prc_id: AgentApplicationDocument | null
  license_certificate: AgentApplicationDocument | null
  accreditation_certificate: AgentApplicationDocument | null
  seminar_certificate: AgentApplicationDocument | null
  status: 'pending' | 'approved' | 'rejected'
  reason: string
  created_at: string
  updated_at: string
}

function mapPropertyStatus(code: string): Property['listing_status'] {
  const status = code.toLowerCase()
  if (status === 'active' || status === 'available') return 'available'
  if (status === 'sold' || status === 'rented' || status === 'draft'
    || status === 'pending_review' || status === 'rejected' || status === 'inactive') return status
  return 'inactive'
}

function mapProfessionalStatus(code: string): ProfessionalProfile['verification_status'] {
  const status = code.toLowerCase()
  return status === 'verified' || status === 'rejected' ? status : 'pending'
}

export const useRealEstateStore = defineStore('realEstate', {
  state: () => ({
    provinces: [] as Province[],
    citiesMunicipalities: [] as CityMunicipality[],
    barangays: [] as Barangay[],
    users: [] as User[],
    professionalProfiles: [] as ProfessionalProfile[],
    properties: [] as Property[],
    propertyImages: [] as PropertyImage[],
    favorites: [] as number[],
    onlyFavorites: false,
    inquiries: [] as Inquiry[],
    viewingAppointments: [] as ViewingAppointment[],
    search: '',
    typeFilter: 'all',
    listingFilter: 'all',
    sizeFilter: 'all' as PropertySize,
    cityFilter: 'all',
    agencyFilter: 'all',
    agentApplications: [] as AgentApplication[]
  }),
  getters: {
    availableProperties: (state) => state.properties.filter(property => property.listing_status === 'available'),
    filteredProperties(state) {
      return state.properties.filter(property => {
        const query = state.search.toLowerCase().trim()
        const barangay = state.barangays.find(item => item.id === property.barangay_id)
        const city = state.citiesMunicipalities.find(item => item.id === barangay?.city_municipality_id)
        const province = state.provinces.find(item => item.id === city?.province_id)
        const location = [property.address_line, barangay?.name, city?.name, province?.name].join(' ').toLowerCase()
        const matchesText = !query || `${property.title} ${location} ${property.property_type}`.toLowerCase().includes(query)
        const matchesType = state.typeFilter === 'all' || property.property_type === state.typeFilter
        const matchesListing = state.listingFilter === 'all' || property.listing_type === state.listingFilter
        const area = property.floor_area || property.lot_area
        const matchesSize = state.sizeFilter === 'all'
          || (state.sizeFilter === 'small' && area < 80)
          || (state.sizeFilter === 'medium' && area >= 80 && area <= 150)
          || (state.sizeFilter === 'large' && area > 150)
        const matchesCity = state.cityFilter === 'all' || String(city?.id) === state.cityFilter
        const profile = state.professionalProfiles.find(item => item.id === property.professional_id)
        const matchesAgency = state.agencyFilter === 'all' || profile?.agency_name === state.agencyFilter
        const matchesFavorites = !state.onlyFavorites || state.favorites.includes(property.id)
        return property.listing_status === 'available' && matchesText && matchesType && matchesListing && matchesSize && matchesCity && matchesAgency && matchesFavorites
      })
    },
    professionalDirectory: (state) => state.professionalProfiles.map(profile => ({
      ...profile,
      user: state.users.find(user => user.id === profile.user_id)
    })),
    agentCount: (state) => state.professionalProfiles.length,
    isFavorite: (state) => (propertyId: number) => state.favorites.includes(propertyId)
  },
  actions: {
    async loadPublicData() {
      const api = useKayaHomesApi()
      const result = await api.getProperties({ limit: 100 })
      const professionalIds = new Map<number, number>()
      const users: User[] = []
      const profiles: ProfessionalProfile[] = []
      const provinces = new Map<number, Province>()
      const cities = new Map<number, CityMunicipality>()
      const barangays = new Map<number, Barangay>()

      result.data.forEach((item: BackendProperty) => {
        const province = item.barangay.cityMunicipality.province
        const city = item.barangay.cityMunicipality
        provinces.set(province.id, { id: province.id, name: province.name })
        cities.set(city.id, { id: city.id, province_id: province.id, name: city.name })
        barangays.set(item.barangay.id, {
          id: item.barangay.id,
          city_municipality_id: city.id,
          name: item.barangay.name
        })

        if (!professionalIds.has(item.professional.id)) {
          const professionalId = item.professional.id
          const userId = professionalId + 1000
          professionalIds.set(professionalId, professionalId)
          users.push({
            id: userId,
            name: item.professional.user.fullName,
            email: '',
            phone_number: '',
            role: 'professional',
            account_status: 'active',
            created_at: item.createdAt,
            updated_at: item.updatedAt
          })
          profiles.push({
            id: professionalId,
            user_id: userId,
            license_number: '',
            agency_name: item.professional.agencyName || 'Independent Professional',
            phone: '',
            verification_status: mapProfessionalStatus(item.professional.verificationStatus),
            created_at: item.createdAt,
            updated_at: item.updatedAt
          })
        }
      })

      this.provinces = [...provinces.values()].sort((a, b) => a.name.localeCompare(b.name))
      this.citiesMunicipalities = [...cities.values()].sort((a, b) => a.name.localeCompare(b.name))
      this.barangays = [...barangays.values()].sort((a, b) => a.name.localeCompare(b.name))
      this.properties = result.data.map(item => ({
        id: item.id,
        professional_id: item.professional.id,
        tenant_id: null,
        barangay_id: item.barangay.id,
        title: item.title,
        description: item.description,
        listing_type: item.typeAndStatus.listingType.code.toLowerCase() as 'sale' | 'rent',
        property_type: item.propertyType.code.toLowerCase() as 'house' | 'condo' | 'apartment' | 'lot',
        price: Number(item.price),
        down_payment: item.downPayment != null ? Number(item.downPayment) : null,
        annual_interest_rate: item.annualInterestRate != null ? Number(item.annualInterestRate) : null,
        loan_term_years: item.loanTermYears != null ? Number(item.loanTermYears) : null,
        floor_area: Number(item.floorArea || 0),
        lot_area: Number(item.lotArea || 0),
        bedrooms: item.bedrooms || 0,
        bathrooms: item.bathrooms || 0,
        address_line: item.addressLine || item.barangay.name,
        latitude: item.latitude === null ? null : Number(item.latitude),
        longitude: item.longitude === null ? null : Number(item.longitude),
        listing_status: mapPropertyStatus(item.typeAndStatus.listingStatus.code),
        created_at: item.createdAt,
        updated_at: item.updatedAt
      }))
      this.propertyImages = result.data.flatMap(item =>
        item.images.map(image => ({
          id: image.id,
          property_id: item.id,
          image_url: image.imageUrl,
          display_order: image.displayOrder,
          created_at: item.createdAt
        }))
      )
      this.users = users
      this.professionalProfiles = profiles
    },
    async loadFavorites() {
      const api = useKayaHomesApi()
      this.favorites = []
      const result = await api.getFavorites()
      this.favorites = result.data.map(item => item.property.id)
    },
    toggleFavorite(propertyId: number) {
      this.favorites = this.favorites.includes(propertyId)
        ? this.favorites.filter(id => id !== propertyId)
        : [...this.favorites, propertyId]
    },
    toggleFavoritesOnly() {
      this.onlyFavorites = !this.onlyFavorites
    },
    resetFilters() {
      this.search = ''
      this.typeFilter = 'all'
      this.listingFilter = 'all'
      this.listingFilter = 'all'
      this.sizeFilter = 'all'
      this.cityFilter = 'all'
      this.agencyFilter = 'all'
      this.onlyFavorites = false
    }
  }
})
