// RA-497: what the backend charges for a tonnage band upgrade
// (TonnageUpgradeCharges): the difference between the two bands' annual
// accreditation fees (AccreditationChargeCalculator.TonnageFeesPounds) plus
// the admin fee (InYearCharges:TonnageUpgradeAdminFeePence, £100). Keep in
// step with the backend.
const BAND_FEES_POUNDS = {
  UpTo500: 546,
  UpTo5000: 2184,
  UpTo10000: 3276,
  Over10000: 3965
}

const ADMIN_FEE_POUNDS = 100

// The bands by the backend's names, lowest first, with the labels the PRN
// tonnage task and the upgrade pages give them.
export const TONNAGE_BANDS = Object.keys(BAND_FEES_POUNDS)
export const TONNAGE_BAND_LABELS = Object.freeze({
  UpTo500: 'Up to 500 tonnes',
  UpTo5000: 'Up to 5,000 tonnes',
  UpTo10000: 'Up to 10,000 tonnes',
  Over10000: 'More than 10,000 tonnes'
})

const POUNDS = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP'
})

// The tonnage band line alone (the two bands' fee difference), as the pay
// page shows it, e.g. "£1,092.00" from UpTo5000 to UpTo10000.
export const tonnageBandCharge = (from, to) =>
  POUNDS.format(BAND_FEES_POUNDS[to] - BAND_FEES_POUNDS[from])

// The charge for an upgrade from one band to another, as the pages show it,
// e.g. "£1,192.00" from UpTo5000 to UpTo10000.
export const tonnageUpgradeCharge = (from, to) =>
  POUNDS.format(
    BAND_FEES_POUNDS[to] - BAND_FEES_POUNDS[from] + ADMIN_FEE_POUNDS
  )
