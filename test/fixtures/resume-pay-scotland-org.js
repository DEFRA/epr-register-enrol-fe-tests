// Org 50051 ("Resume Pay Scotland Ltd", Plastic exporter, Scotland: SEPA),
// which exists only for ra-932-resume-pay-no-card.e2e.js: it submits in-year
// change requests against it, which is one-way, so no other spec may share
// it. SEPA takes no card payments. The backend (DevExporterOrg.ResumePayScotland)
// and the frontend's stub (RESUME_PAY_SCOTLAND_ORG) define the same org: keep
// all three in step.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50051'
export const ORGANISATION_NAME = 'Resume Pay Scotland Ltd'
export const MATERIAL = 'Plastic'

// SX: a Scotland exporter's registration number.
export const registrationNumber = (year) => `R${yearSuffix(year)}SX0500510001PL`

export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`

// Site 905101 (ORS 001) is accredited, so it can be updated for free; 905102
// to 905104 (ORS 002 to 004) are registered only, complete, EU and OECD, so
// each can be added for a charge with nothing to answer and no BES evidence.
export const ACCREDITED_SITE_ID = 905101
export const registeredSiteIds = (first, count) =>
  Array.from({ length: count }, (_, i) => 905100 + first + i)

export const accreditationApplicationId = (year) =>
  exporterApplicationId(ORGANISATION_ID, year)
