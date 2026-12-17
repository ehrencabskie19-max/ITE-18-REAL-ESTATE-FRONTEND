export const DEFAULT_DOWN_PAYMENT_RATIO = 0.2
export const DEFAULT_ANNUAL_INTEREST_RATE = 7
export const DEFAULT_LOAN_TERM_YEARS = 20

export type ListingFinancingSource = {
  price: number
  down_payment?: number | null
  annual_interest_rate?: number | null
  loan_term_years?: number | null
}

export type ResolvedListingFinancing = {
  downPayment: number
  annualInterestRate: number
  loanTermYears: number
}

export type MonthlyMortgageResult = {
  loanAmount: number
  monthlyPayment: number
  totalInterest: number
  downPayment: number
  annualInterestRate: number
  loanTermYears: number
}

export function defaultDownPaymentForPrice(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0
  return Math.round(price * DEFAULT_DOWN_PAYMENT_RATIO * 100) / 100
}

export function resolveListingFinancing(listing: ListingFinancingSource): ResolvedListingFinancing {
  const price = Number.isFinite(listing.price) && listing.price > 0 ? listing.price : 0
  const hasValidDownPayment = listing.down_payment != null
    && Number.isFinite(listing.down_payment)
    && listing.down_payment >= 0
    && (price === 0 || listing.down_payment < price)

  const downPayment = hasValidDownPayment
    ? Number(listing.down_payment)
    : defaultDownPaymentForPrice(price)

  const annualInterestRate = listing.annual_interest_rate != null
    && Number.isFinite(listing.annual_interest_rate)
    && listing.annual_interest_rate >= 0
    ? Number(listing.annual_interest_rate)
    : DEFAULT_ANNUAL_INTEREST_RATE

  const loanTermYears = listing.loan_term_years != null
    && Number.isFinite(listing.loan_term_years)
    && listing.loan_term_years >= 1
    ? Math.round(Number(listing.loan_term_years))
    : DEFAULT_LOAN_TERM_YEARS

  return { downPayment, annualInterestRate, loanTermYears }
}

export function calculateMonthlyMortgage(
  price: number,
  downPayment: number,
  annualInterestRate: number,
  loanTermYears: number
): MonthlyMortgageResult {
  const safePrice = Number.isFinite(price) && price > 0 ? price : 0
  const safeDown = Number.isFinite(downPayment) && downPayment >= 0 ? downPayment : 0
  const safeRate = Number.isFinite(annualInterestRate) && annualInterestRate >= 0 ? annualInterestRate : 0
  const safeYears = Number.isFinite(loanTermYears) && loanTermYears >= 1 ? Math.round(loanTermYears) : DEFAULT_LOAN_TERM_YEARS

  const loanAmount = Math.max(0, safePrice - safeDown)
  const months = safeYears * 12
  const monthlyRate = safeRate / 100 / 12

  let monthlyPayment = 0
  if (loanAmount > 0 && months > 0) {
    monthlyPayment = monthlyRate === 0
      ? loanAmount / months
      : (loanAmount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months))
  }

  const totalInterest = Math.max(0, monthlyPayment * months - loanAmount)

  return {
    loanAmount,
    monthlyPayment,
    totalInterest,
    downPayment: safeDown,
    annualInterestRate: safeRate,
    loanTermYears: safeYears
  }
}
