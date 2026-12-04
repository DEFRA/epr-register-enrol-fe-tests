// Org 50018 ("Manage Accreditation Test Ltd", Plastic exporter and, since
// RA-697, Glass reprocessor), which exists only for
// ra-425-view-ors-and-interim-sites.e2e.js and ra-697-in-year-change-requests.e2e.js,
// both read-only. The backend's dev seed also gives both accreditations change
// requests (DevChangeRequestSeedService); the RA-425 spec doesn't assert on them.
// The backend (DevSeed/DevExporterOrg.cs) and the frontend
// (src/server/common/constants/test-orgs.js) define the same org: keep all
// three in step.

import { dayOf, seededIds } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50018'
export const ORGANISATION_NAME = 'Manage Accreditation Test Ltd'
const REGISTRATION_ID = 'aaa000000000000000050018'
export const MATERIAL = 'Plastic'

// The Re/Ex material page the manage pages lead back to. The Re/Ex base URL
// differs by environment, so match on the end of the href.
export const REEX_REGISTRATION_PATH = `/organisations/${ORGANISATION_ID}/registrations/${REGISTRATION_ID}`

// Site ids of the seeded overseas reprocessing sites (ORSs).
export const ORS = {
  rotterdam: 901801,
  bharat: 901805,
  berlin: 901806,
  dragon: 901807
}

// Site ids of the seeded interim sites.
export const INTERIM = {
  calais: 901802,
  antwerpForRotterdam: 901803,
  oldDepot: 901804,
  antwerpForBharat: 901808,
  // On the registered-only Dragon ORS: the page must never show it.
  saigonForDragon: 901809
}

// The seed numbers the registration and accreditation for the year it was
// seeded in, e.g. R26EX0500180001PL for 2026.
export const registrationNumber = (year) => `R${yearSuffix(year)}EX0500180001PL`

// The manage registration and accreditation page, which Re/Ex and the
// operator page link to. RA-739: by registration number.
export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`

export const accreditationNumber = (year) =>
  `A${yearSuffix(year)}EX0500180001PL`

// RA-697: the org's Glass (remelt) reprocessor registration and accreditation.
// RA-739: as Re/Ex links it, with its organisation read model's material.
export const REPROCESSOR_MATERIAL = 'glass_re_melt'
// The manage page's caption names the glass recycling process.
export const REPROCESSOR_CAPTION_MATERIAL = 'Glass - Remelt'

export const reprocessorRegistrationNumber = (year) =>
  `R${yearSuffix(year)}ER0500180002GR`

export const REPROCESSOR_MANAGE_PATH = `/manage/${ORGANISATION_ID}/${reprocessorRegistrationNumber(seededRegistrationYear())}/${REPROCESSOR_MATERIAL}`

export const reprocessorAccreditationNumber = (year) =>
  `A${yearSuffix(year)}ER0500180002GR`

// RA-697: the backend's seeded change request items, with ids and references
// as change-request-seed.js describes.
const item = (side, request, itemNumber, fields) => ({
  ...fields,
  ...seededIds(ORGANISATION_ID, side, request, itemNumber)
})

// The ORS ids the pages show for the ORSs above.
const ORS_IDS = {
  rotterdam: '001',
  bharat: '002',
  berlin: '003',
  dragon: '004'
}

// The Plastic exporter's 16 items over 14 requests: each ORS has at most one
// active item, Dragon's New ORS accreditation is the only draft
// (In progress), and every other request was submitted. RA-697 task 014: the
// registration also has one registration-only ORS update (no accreditation),
// on Dragon, which the accreditation's pages list too. RA-676: and one refused
// ORS withdrawal, on Berlin. RA-812: and one approved ORS withdrawal, on
// Bharat, valid to 30 September and with no valid from date. `sent` is the
// request's submitted date (In progress has none), `validFrom`/`validTo` are
// set only on granted items and Rotterdam's withdrawn update (Dragon's
// withdrawn New ORS accreditation was never granted).
export const CHANGE_ITEMS = {
  rotterdamUpdateGranted: item('a', 1, 1, {
    orsId: ORS_IDS.rotterdam,
    type: 'ORS update',
    status: 'GRANTED',
    sent: dayOf(2, 3),
    validFrom: dayOf(3, 2),
    validTo: dayOf(12, 31)
  }),
  bharatUpdateGranted: item('a', 1, 2, {
    orsId: ORS_IDS.bharat,
    type: 'ORS update',
    status: 'GRANTED',
    sent: dayOf(2, 3),
    validFrom: dayOf(3, 2),
    validTo: dayOf(12, 31)
  }),
  dragonNewRefused: item('a', 2, 1, {
    orsId: ORS_IDS.dragon,
    type: 'Accreditation: new ORS',
    status: 'REFUSED',
    sent: dayOf(2, 20)
  }),
  tonnageGranted: item('a', 3, 1, {
    type: 'Tonnage band upgrade',
    status: 'GRANTED',
    band: 'Up to 5,000 tonnes',
    sent: dayOf(3, 10),
    validFrom: dayOf(4, 1),
    validTo: dayOf(12, 31)
  }),
  dragonNewWithdrawn: item('a', 4, 1, {
    orsId: ORS_IDS.dragon,
    type: 'Accreditation: new ORS',
    status: 'WITHDRAWN',
    sent: dayOf(4, 6),
    validTo: dayOf(6, 15)
  }),
  berlinUpdateRefused: item('a', 5, 1, {
    orsId: ORS_IDS.berlin,
    type: 'ORS update',
    status: 'REFUSED',
    sent: dayOf(5, 12)
  }),
  rotterdamUpdateWithdrawn: item('a', 6, 1, {
    orsId: ORS_IDS.rotterdam,
    type: 'ORS update',
    status: 'WITHDRAWN',
    sent: dayOf(6, 2),
    validFrom: dayOf(6, 22),
    validTo: dayOf(7, 10)
  }),
  tonnageRefused: item('a', 7, 1, {
    type: 'Tonnage band upgrade',
    status: 'REFUSED',
    sent: dayOf(6, 25)
  }),
  rotterdamUpdateQueried: item('a', 8, 1, {
    orsId: ORS_IDS.rotterdam,
    type: 'ORS update',
    status: 'QUERIED',
    sent: dayOf(7, 14)
  }),
  bharatUpdateSubmitted: item('a', 8, 2, {
    orsId: ORS_IDS.bharat,
    type: 'ORS update',
    status: 'SUBMITTED',
    sent: dayOf(7, 14)
  }),
  berlinUpdateUpdated: item('a', 9, 1, {
    orsId: ORS_IDS.berlin,
    type: 'ORS update',
    status: 'UPDATED',
    sent: dayOf(8, 20)
  }),
  tonnageDulyMade: item('a', 10, 1, {
    type: 'Tonnage band upgrade',
    status: 'DULY MADE',
    band: 'Up to 10,000 tonnes',
    sent: dayOf(9, 8)
  }),
  dragonNewInProgress: item('a', 11, 1, {
    orsId: ORS_IDS.dragon,
    type: 'Accreditation: new ORS',
    status: 'IN PROGRESS'
  }),
  // Refused, as Dragon's draft is its one active item.
  dragonUpdateRefusedRegistrationOnly: item('a', 12, 1, {
    orsId: ORS_IDS.dragon,
    type: 'ORS update',
    status: 'REFUSED',
    sent: dayOf(9, 15)
  }),
  // RA-676: refused, so Berlin stays approved. Numbered after the
  // registration-only request, so the ids above don't move.
  berlinWithdrawalRefused: item('a', 13, 1, {
    orsId: ORS_IDS.berlin,
    type: 'Accreditation: ORS withdraw',
    status: 'REFUSED',
    sent: dayOf(4, 20)
  }),
  // RA-812: granted, so Bharat is withdrawn from the accreditation (registered
  // only) from 30 September. Numbered after Berlin's withdrawal.
  bharatWithdrawalGranted: item('a', 14, 1, {
    orsId: ORS_IDS.bharat,
    type: 'Accreditation: ORS withdraw',
    status: 'GRANTED',
    sent: dayOf(9, 1),
    validTo: dayOf(9, 30)
  })
}

// The Glass reprocessor's 3 items: tonnage band upgrades only.
export const REPROCESSOR_CHANGE_ITEMS = {
  tonnageGranted: item('b', 1, 1, {
    type: 'Tonnage band upgrade',
    status: 'GRANTED',
    sent: dayOf(3, 3),
    validFrom: dayOf(4, 1),
    validTo: dayOf(12, 31)
  }),
  tonnageRefused: item('b', 2, 1, {
    type: 'Tonnage band upgrade',
    status: 'REFUSED',
    sent: dayOf(5, 19)
  }),
  tonnageSubmitted: item('b', 3, 1, {
    type: 'Tonnage band upgrade',
    status: 'SUBMITTED',
    band: 'Up to 10,000 tonnes',
    sent: dayOf(8, 4)
  })
}
