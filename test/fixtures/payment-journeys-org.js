// Org 50044 ("Payment Journeys Exports Ltd", Plastic exporter), which exists
// only for ra-600-pay-for-in-year-changes.e2e.js and, run serially after it,
// test/serial-specs/ra-875-return-to-pay.e2e.js (ORS 020 and 021): they
// submit in-year change requests against it, which is one-way, so no other
// spec may share it. The backend (DevExporterOrg.PaymentJourneys) and the frontend's stub
// define the same org: keep all three in step.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50044'
export const ORGANISATION_NAME = 'Payment Journeys Exports Ltd'
export const MATERIAL = 'Plastic'

export const registrationNumber = (year) => `R${yearSuffix(year)}EX0500440001PL`

export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`

// Site 904401 (ORS 001) is accredited, so it can be updated for free; 904402
// to 904421 (ORS 002 to 021) are registered only, complete, EU and OECD, so
// each can be added (£328.00) with nothing to answer and no BES evidence.
export const ACCREDITED_SITE_ID = 904401
export const registeredSiteIds = (first, count) =>
  Array.from({ length: count }, (_, i) => 904400 + first + i)

// RA-934: 153 more registered sites like those, 910001 to 910153 (ORS 022 to
// 174), so adding them all (153 x £328.00 = £50,184.00) is over GOV.UK Pay's
// £50,000 card limit. `first` is the ORS number, from 22.
const EXTRA_BLOCK_FIRST_ORS = 22
const EXTRA_BLOCK_FIRST_SITE_ID = 910001
export const extraRegisteredSiteIds = (first, count) =>
  Array.from(
    { length: count },
    (_, i) => EXTRA_BLOCK_FIRST_SITE_ID + first - EXTRA_BLOCK_FIRST_ORS + i
  )

export const accreditationApplicationId = (year) =>
  exporterApplicationId(ORGANISATION_ID, year)
