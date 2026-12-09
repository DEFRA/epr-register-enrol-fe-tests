// RA-812: org 50050 ("Withdrawn Sites Exports Ltd", Plastic exporter), which
// exists only for ra-812-decided-ors-withdrawals.e2e.js, read-only. The
// backend's dev seed gives its accreditation two decided ORS withdrawals
// (DevChangeRequestSeedService): ORS 002's refused, which leaves it approved,
// and ORS 001's granted, valid to 30 September, which took it off the
// accreditation and, since RA-667, left its interim site alone
// (DevExporterAccreditationSeedService seeds it as that grant leaves it). The backend (DevSeed/DevExporterOrg.cs) and the
// frontend (src/server/common/constants/test-orgs.js) define the same org:
// keep all three in step.

import { dayOf, seededIds } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

export const ORGANISATION_ID = '50050'
export const ORGANISATION_NAME = 'Withdrawn Sites Exports Ltd'
export const MATERIAL = 'Plastic'

const registrationNumber = (year) => `R${yearSuffix(year)}EX0500500001PL`

// RA-739: by registration number.
export const MANAGE_PATH = `/manage/${ORGANISATION_ID}/${registrationNumber(seededRegistrationYear())}/${MATERIAL}`

// Site ids of the seeded ORSs and of ORS 001's interim site.
export const ORS = {
  cork: 905001,
  bilbao: 905002
}
export const INTERIM = {
  dublin: 905003
}

const item = (request, fields) => ({
  ...fields,
  ...seededIds(ORGANISATION_ID, 'a', request, 1)
})

// Oldest first, as the seed numbers them. `sent` is the submitted date;
// `validTo` is set only on the granted withdrawal, which has no valid from
// date.
export const CHANGE_ITEMS = {
  bilbaoWithdrawalRefused: item(1, {
    orsId: '002',
    type: 'Withdraw approved ORS',
    status: 'Refused',
    sent: dayOf(4, 20)
  }),
  corkWithdrawalGranted: item(2, {
    orsId: '001',
    type: 'Withdraw approved ORS',
    status: 'Granted',
    sent: dayOf(9, 1),
    validTo: dayOf(9, 30)
  })
}
