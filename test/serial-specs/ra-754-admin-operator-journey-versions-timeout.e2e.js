import { expect } from '@wdio/globals'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import {
  expectProblem,
  getOperatorJourneyRecord,
  getOperatorJourneyVersions,
  OPERATOR_JOURNEY_RECORD_TYPES,
  unknownObjectId,
  VERSIONED_RECORD_TYPES
} from '../helpers/admin-api.js'
import {
  clearFindTimeout,
  failNextFindWithTimeout
} from '../helpers/sandbox-mongo.js'

/**
 * RA-754: View versions of Remodelled Operator journey information (epic
 * RA-639).
 *
 * GET /admin/operator-journey/{type}/{entityId}/versions and
 * GET /admin/operator-journey/{type}/{id} answer 503 query_timeout, with
 * Retry-After, when MongoDB stops their query for running past the backend's
 * limit (ServiceClients QueryTimeoutSeconds), rather than a bare 500, so the
 * Admin UI can tell its user to try again. What this proves end to end that the
 * backend's unit tests do not: that the timeout MongoDB itself reports
 * (MaxTimeMSExpired) reaches the admin client as that 503, for each record
 * type's own collection.
 *
 * MongoDB cannot be made slow for one query, so the sandbox's failCommand fail
 * point answers the backend's next find on the collection with
 * MaxTimeMSExpired, as ra-751-admin-query-timeout.e2e.js does for the Legacy
 * applications. The id asked for need not exist: the find is made, and times
 * out, before the record is looked for. Every spec reads these collections, so
 * this spec is in test/serial-specs: wdio.github.serial.conf.js runs it on its
 * own, after the parallel run, so no other spec's find can take the failure or
 * be failed by it. The fail point is cleared in `after`, which runs even when
 * a test fails.
 */
describe('RA-754: Operator journey versions when the database times out @docker-only', () => {
  // Set before the fail point is, so `after` clears it even when setting it
  // failed part way.
  let armed = false

  // Each type's collection, which the list and the read-by-id of a version
  // find in; an organisation has the read-by-id alone.
  const COLLECTIONS = {
    accreditations: 'accreditationVersions',
    'accreditation-applications': 'applicationVersions',
    registrations: 'registrationVersions',
    'overseas-sites': 'overseasSiteVersions',
    organisations: 'organisations'
  }

  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  after(async () => {
    if (armed) {
      await clearFindTimeout()
    }
  })

  async function expectTimeout(collection, read) {
    armed = true
    const firedBefore = await failNextFindWithTimeout(collection)

    const response = await read(unknownObjectId())

    // The backend's find, and only it, took the failure.
    expect((await clearFindTimeout()) - firedBefore).toBe(1)
    armed = false
    expectProblem(response, 503, 'query_timeout')
    expect(response.retryAfter).toBe('5')
  }

  for (const type of OPERATOR_JOURNEY_RECORD_TYPES) {
    it(`answers 503 query_timeout with Retry-After when reading a ${type} record times out`, async () => {
      await expectTimeout(COLLECTIONS[type], (id) =>
        getOperatorJourneyRecord(type, id)
      )
    })
  }

  for (const type of VERSIONED_RECORD_TYPES) {
    it(`answers 503 query_timeout with Retry-After when listing a ${type} record's versions times out`, async () => {
      await expectTimeout(COLLECTIONS[type], (id) =>
        getOperatorJourneyVersions(type, id)
      )
    })
  }
})
