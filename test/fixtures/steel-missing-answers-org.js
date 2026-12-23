// Org 50052 ("Steel Missing Answers Exports Ltd", Steel exporter), which
// exists only for ra-935-update-ors-missing-answers.e2e.js: its approved ORSs
// lack answers an update must add, as a Re/Ex import leaves them. The spec
// starts updates against it, so no other spec may share it. The backend
// (DevExporterOrg.SteelMissingAnswers, DevExporterAccreditationSeedService)
// and the frontend's stub operator orgs define the same org: keep all three
// in step.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50052'
export const ORGANISATION_NAME = 'Steel Missing Answers Exports Ltd'
export const MATERIAL = 'Steel'

export const registrationNumber = (year) => `R${yearSuffix(year)}EX0500520001ST`

export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`
export const OVERSEAS_SITES_PATH = `${MANAGE_PATH}/overseas-sites`

// Both accredited, EU and OECD (so no BES evidence is needed). ORS 001 holds
// its recycling operations (R4), Basel code (B3011) and rejected loads
// arrangements, but no conditions of export; ORS 002 holds only its rejected
// loads arrangements, so lacks all three answers.
export const ORS = {
  duisburg: {
    siteId: 905201,
    orsId: '001',
    siteName: 'Duisburg Stahl GmbH',
    operationCodes: 'R4',
    baselCodes: 'B3011'
  },
  bilbao: { siteId: 905202, orsId: '002', siteName: 'Bilbao Acero SA' }
}

export const REJECTED_LOADS = 'Rejected loads are returned to the UK exporter.'

export const accreditationApplicationId = (year) =>
  exporterApplicationId(ORGANISATION_ID, year)

// The change request pages for an accredited site: its details page
// (/update/{siteId}) and the steps behind its Change links.
export const updatePath = (applicationId, siteId) =>
  `/accreditation/manage-overseas-sites/${applicationId}/update/${siteId}`
