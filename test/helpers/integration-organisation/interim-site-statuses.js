// The interim sites the integration workflow gives each status history to,
// and the accreditation API tests look for once it has granted them (RA-781).
// Shared so the two agree on the names: the API tests run in a process of
// their own, after the frontend run.
//
// All three are on the exporter application's new overseas site, numbered
// from 1 as addNewSiteWithInterimSites names them. Test 2 submits the first
// two; once Test 4 has granted them, Test 5's "Update approved ORS" request
// (RA-682), approved in case management, withdraws the second and adds the
// third. RA-667: an interim site removed before approval is deleted, not
// withdrawn, so neither history can be given in the application itself.

export const SUBMISSION_INTERIM_SITE_NAME = 'Penang Interim Storage Yard'

export const INTERIM_SITE_STATUSES = {
  // Withdrawn, then restored: one interim site, approved, withdrawn, approved.
  // Nothing gives it that history (see the API test, which is todo), so it is
  // left as granted: approved.
  restored: `${SUBMISSION_INTERIM_SITE_NAME} 1`,
  // Withdrawn and left so.
  withdrawn: `${SUBMISSION_INTERIM_SITE_NAME} 2`,
  // Added on the withdrawn one's overseas site, by the request that withdrew
  // it: a separate interim site.
  replacement: `${SUBMISSION_INTERIM_SITE_NAME} 3`
}
