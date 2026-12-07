import { expect } from '@wdio/globals'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import {
  expectProblem,
  getMigrationConflict,
  searchMigrationConflicts,
  unknownObjectId
} from '../helpers/admin-api.js'
import {
  clearFindTimeout,
  failNextFindWithTimeout
} from '../helpers/sandbox-mongo.js'

/**
 * RA-823: View migration conflicts (epic RA-639).
 *
 * GET /admin/operator-journey/migration-conflicts and
 * GET /admin/operator-journey/migration-conflicts/{id} answer 503
 * query_timeout, with Retry-After, when MongoDB stops their query for running
 * past the backend's limit (ServiceClients QueryTimeoutSeconds), rather than a
 * bare 500, so the Admin UI can tell its user to try again. What this proves
 * end to end that the backend's unit tests do not: that the timeout MongoDB
 * itself reports (MaxTimeMSExpired) on `migrationConflicts` reaches the admin
 * client as that 503.
 *
 * As ra-754-admin-operator-journey-versions-timeout.e2e.js does, the sandbox's
 * failCommand fail point answers the backend's next find on the collection
 * with MaxTimeMSExpired: the search's find of its page (after its count), and
 * the read's find of the conflict, whose id need not exist. It is in
 * test/serial-specs, run on its own after the parallel run, so no other
 * spec's find can take the failure. The fail point is cleared in `after`,
 * which runs even when a test fails.
 */
describe('RA-823: migration conflicts when the database times out @docker-only', () => {
  // Set before the fail point is, so `after` clears it even when setting it
  // failed part way.
  let armed = false

  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  after(async () => {
    if (armed) {
      await clearFindTimeout()
    }
  })

  async function expectTimeout(read) {
    armed = true
    const firedBefore = await failNextFindWithTimeout('migrationConflicts')

    const response = await read()

    // The backend's find, and only it, took the failure.
    expect((await clearFindTimeout()) - firedBefore).toBe(1)
    armed = false
    expectProblem(response, 503, 'query_timeout')
    expect(response.retryAfter).toBe('5')
  }

  it('answers 503 query_timeout with Retry-After when a search times out', async () => {
    await expectTimeout(() =>
      searchMigrationConflicts({ q: unknownObjectId() })
    )
  })

  it('answers 503 query_timeout with Retry-After when reading a conflict times out', async () => {
    await expectTimeout(() => getMigrationConflict(unknownObjectId()))
  })
})
