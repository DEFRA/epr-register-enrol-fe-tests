// Org 50019 ("In-Year Change Exports Ltd", Plastic exporter), which exists
// only for ra-492-add-registered-ors-to-accreditation.e2e.js: that spec
// submits in-year change requests against it, which is one-way, so no other
// spec may share it. The backend (DevSeed, alongside RA-425's org 50018) and
// the frontend's stub define the same org: keep all three in step.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50019'
export const ORGANISATION_NAME = 'In-Year Change Exports Ltd'
export const MATERIAL = 'Plastic'

export const registrationNumber = (year) => `R${yearSuffix(year)}EX0500190001PL`

// RA-425's manage registration and accreditation page, and its "Manage
// overseas reprocessing sites" page. RA-739: by registration number.
export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`
export const OVERSEAS_SITES_PATH = `${MANAGE_PATH}/overseas-sites`

// The seeded overseas reprocessing sites (ORSs): the site id the routes and
// backend take, and the ORS id the pages show. Hamburg is accredited;
// Valencia is on the application but was never registered; the rest are
// registered only.
export const ORS = {
  // Germany.
  hamburg: { siteId: 901901, orsId: '001' },
  // France: complete, so nothing to add and no BES evidence.
  lyon: { siteId: 901910, orsId: '005' },
  // Netherlands (RA-739): complete like Lyon, and listed straight after it,
  // with one interim site, so two complete sites can be added together.
  rotterdam: { siteId: 901914, orsId: '009' },
  // India: country only, so coordinates, R code and conditions of export are
  // missing, and BES evidence is required unless it meets the conditions of
  // export.
  delhi: { siteId: 901911, orsId: '006' },
  // Turkey: coordinates only, so R code and conditions of export are
  // missing; Turkey is in the OECD, so no BES evidence.
  izmir: { siteId: 901912, orsId: '007' },
  // Spain: never registered (IsNewSite), so not listed and not addable.
  valencia: { siteId: 901913, orsId: '008' }
}

// The ORSs a grant can accredit (the registered-only ones), with the answers
// each is seeded without, which a grant may have written: what
// `unaccreditOverseasSites` (helpers/monorepo.js) puts back. All together,
// as the domain model's Accreditation holds every grant (bnb.29); mgmt-tests
// grants Rotterdam and Delhi on the same organisation.
export const REGISTERED_ONLY_SITES = [
  { ...ORS.lyon, unanswered: [] },
  { ...ORS.rotterdam, unanswered: [] },
  {
    ...ORS.delhi,
    unanswered: [
      'coordinates',
      'operationCodes',
      'conditionsOfExport',
      'code1',
      'repatriatedLoads',
      'besEvidence'
    ]
  },
  { ...ORS.izmir, unanswered: ['operationCodes', 'conditionsOfExport'] }
]

// The seeded accreditation application's id, which the RA-492 change-request
// routes and backend endpoints take: "a", the year, then the org id padded to
// 19 digits (the backend's DevExporterAccreditationSeedService.ApplicationIdFor).
export const accreditationApplicationId = (year) =>
  exporterApplicationId(ORGANISATION_ID, year)

// RA-698: how the operator answers the regulator's query on Lyon's add-ORS
// item (test/specs/monorepo/add-ors-to-case-management.monorepo.js), and the
// regulator's note.
export const QUERY_RESPONSE = {
  note: 'Please correct the site name and add a contact for the site.',
  siteName: 'Lyon Plastiques Recyclage SA',
  contact: {
    name: 'Camille Laurent',
    email: 'camille.laurent@example.com',
    phone: '+33 4 72 00 00 00'
  }
}
