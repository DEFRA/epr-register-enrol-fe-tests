// RA-497: the orgs ra-497-tonnage-band-upgrade.e2e.js asks for a tonnage band
// upgrade on. Both are Approved current-year Plastic exporters from the
// backend's dev seed (DevExporterOrg.PaymentScenarios, "nothing raised, to
// explore"), which no other spec drives; the frontend's stub
// (src/server/common/constants/test-orgs.js) gives the stub operator both.
// No dev seed gives an accreditation a tonnage band, so the spec sets one in
// MongoDB before and takes it away after (helpers/sandbox-mongo.js). Not org
// 50020: mgmt-tests' tonnage spec sets that one's band.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

const MATERIAL = 'Plastic'

function tonnageOrg(organisationId, name) {
  const year = seededRegistrationYear()
  const registrationNumber = `R${yearSuffix(year)}EX0${organisationId}0001PL`
  const managePath = `/manage/${organisationId}/${registrationNumber}/${MATERIAL}`
  return {
    organisationId,
    name,
    material: MATERIAL,
    managePath,
    upgradeTonnagePath: `${managePath}/upgrade-tonnage`,
    applicationId: exporterApplicationId(organisationId, year)
  }
}

// Asks for an upgrade from the lowest band: submits it, so it owns the org's
// tonnage band upgrade requests.
export const UPGRADE_ORG = tonnageOrg('50045', 'Explore Test M England Ltd')

// On the highest band: only reads the top band page.
export const TOP_BAND_ORG = tonnageOrg('50046', 'Explore Test N England Ltd')
