// RA-497: the orgs ra-497-tonnage-band-upgrade.e2e.js asks for a tonnage band
// upgrade on. All are Approved current-year Plastic exporters from the
// backend's dev seed (DevExporterOrg.PaymentScenarios, "nothing raised, to
// explore"), which no other spec drives; the frontend's stub
// (src/server/common/constants/test-orgs.js) gives the stub operator each.
// The seed gives every Approved current-year accreditation a tonnage band
// (DevExporterOrg.TonnageBand), so the spec uses each org's seeded band and
// only changes one to take it away (helpers/sandbox-mongo.js). Not org 50020:
// mgmt-tests' tonnage spec asks for upgrades on that one.

import { exporterApplicationId } from './change-request-seed.js'
import { seededRegistrationYear, yearSuffix } from './year-suffix.js'

const MATERIAL = 'Plastic'

// nation is the registration number's nation letter (E England, W Wales,
// S Scotland), before X for exporter.
function tonnageOrg(organisationId, name, band, nation = 'E') {
  const year = seededRegistrationYear()
  const registrationNumber = `R${yearSuffix(year)}${nation}X0${organisationId}0001PL`
  const managePath = `/manage/${organisationId}/${registrationNumber}/${MATERIAL}`
  return {
    organisationId,
    name,
    band,
    material: MATERIAL,
    managePath,
    upgradeTonnagePath: `${managePath}/upgrade-tonnage`,
    applicationId: exporterApplicationId(organisationId, year)
  }
}

// Seeded on the lowest band (UpTo500). Asks for an upgrade from it and
// submits it, so it owns the org's tonnage band upgrade requests.
export const UPGRADE_ORG = tonnageOrg(
  '50045',
  'Explore Test M England Ltd',
  'UpTo500'
)

// Seeded on the highest band (Over10000), the only seeded accreditation on
// it: only reads the top band page.
export const TOP_BAND_ORG = tonnageOrg(
  '50048',
  'Explore Test P Scotland Ltd',
  'Over10000',
  'S'
)

// Seeded on the lowest band (UpTo500). The spec takes its band away for a
// while, to see the upgrade assume the lowest band, then puts it back.
export const ASSUMED_BAND_ORG = tonnageOrg(
  '50047',
  'Explore Test O Wales Ltd',
  'UpTo500',
  'W'
)
