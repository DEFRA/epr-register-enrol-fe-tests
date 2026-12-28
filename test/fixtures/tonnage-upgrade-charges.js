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
