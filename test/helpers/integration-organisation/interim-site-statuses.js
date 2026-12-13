// The interim sites the accreditation API tests look for on the exporter
// accreditation the integration workflow grants (RA-781). Shared so the two
// agree on the names: the API tests run in a process of their own, after the
// frontend run.
//
// All three are on the new overseas site's interim sites, numbered from 1 as
// addNewSiteWithInterimSites names them. The workflow's Test 2 no longer
// withdraws or restores any (that is interim-site-withdrawal.integration.js,
// on an application of its own), so on its accreditation only the first two
// exist, both never withdrawn: the API tests for the restored, withdrawn and
// replacement ones fail until the workflow gives them those histories again.

export const SUBMISSION_INTERIM_SITE_NAME = 'Penang Interim Storage Yard'

export const INTERIM_SITE_STATUSES = {
  // Withdrawn, then restored: one interim site, approved, withdrawn, approved.
  restored: `${SUBMISSION_INTERIM_SITE_NAME} 1`,
  // Withdrawn and left so.
  withdrawn: `${SUBMISSION_INTERIM_SITE_NAME} 2`,
  // Added on the withdrawn one's overseas site after it was withdrawn: a
  // separate interim site.
  replacement: `${SUBMISSION_INTERIM_SITE_NAME} 3`
}
