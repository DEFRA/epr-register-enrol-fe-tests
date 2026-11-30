import { randomBytes } from 'node:crypto'

import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import {
  issueAccreditationNumber,
  pushStatusChanged
} from '../helpers/case-management.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import {
  openApplicationForYear,
  submitApplicationForYear
} from '../helpers/accreditation-journey.js'
import {
  expectProblem,
  getAdminApi,
  getOperatorJourneyRecord,
  getOperatorJourneyVersions,
  searchOperatorJourney,
  VERSIONED_RECORD_TYPES
} from '../helpers/admin-api.js'
import { nonAdminApiClient } from '../config.js'

/**
 * RA-754: View versions of Remodelled Operator journey information (epic
 * RA-639).
 *
 * The Admin UI's record page lists every version of an accreditation,
 * accreditation application, registration or overseas reprocessing site, and
 * shows any one of them, or an organisation, as stored. It does so through
 * GET /admin/operator-journey/{type}/{entityId}/versions and
 * GET /admin/operator-journey/{type}/{id} on the backend, behind the
 * admin-only service client policy. The Admin UI page itself has no e2e
 * suite; its own tests cover it, so this spec covers the HTTP contract.
 *
 * What this proves end to end that the backend's unit tests do not: that the
 * records an operator's real journey writes through the frontend (a year's
 * application opened and saved, submitted, and approved by case management's
 * status push, all dual-written: docker/config/operator-be.env) are listed
 * newest first with exactly one current version, that the ids of the search
 * rows (RA-753) are the ids the versions list takes, that every version the
 * list names can be read back as the stored document, and that a record that
 * is missing, a malformed id and a caller that is not the admin service
 * client each get the answer the contract promises.
 *
 * Each record is one this spec's own run-unique disposableYear()
 * applications wrote, found through the RA-753 search, so records other specs
 * write in parallel cannot change what it reads. Organisation 50003 (Delta
 * Green Ltd, Plastic) and 50006 (Glass exporter) are shared with other
 * specs, as are their registrations, so for those it asserts only what holds
 * whatever else those specs write.
 */
describe('RA-754: Operator journey versions on the admin API @docker-only', () => {
  const OBJECT_ID = /^[0-9a-f]{24}$/
  // The list's dates: text, to the millisecond.
  const ISO_MILLIS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
  // A current version's validTo, as stored.
  const OPEN_ENDED = '9999-12-31T23:59:59.999Z'

  // The record of each versioned type this spec reads, and the organisation.
  let records
  let organisationId
  // An application with several versions: opened, saved, submitted and then
  // approved by case management.
  let application

  // A well-formed id that no record has.
  const unknownId = () => randomBytes(12).toString('hex')
  const idsOf = (response) => response.body.items.map((item) => item.id)

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)

    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()

    // Plastic reprocessor (organisation 50003): submitted, then approved, so
    // the application has the versions each save and the approval wrote and
    // the approval has created an accreditation.
    const approvedYear = disposableYear()
    await OperatorPage.open()
    await OperatorPage.navigateToReaccreditationPlastic()
    const { applicationId, organisationId: ownerId } =
      await submitApplicationForYear(approvedYear)
    await issueAccreditationNumber(ownerId, applicationId)
    await pushStatusChanged(ownerId, applicationId, {
      toStateId: 'approved',
      toStateDisplayName: 'Approved',
      actionId: 'approve',
      actionDisplayName: 'Approve',
      occurredAt: new Date().toISOString()
    })

    const applications = await searchOperatorJourney(
      'accreditation-applications',
      { year: approvedYear }
    )
    expect(applications.status).toBe(200)
    expect(applications.body.totalItems).toBe(1)
    application = applications.body.items[0]
    organisationId = application.organisation.id

    const accreditations = await searchOperatorJourney('accreditations', {
      year: approvedYear
    })
    expect(accreditations.status).toBe(200)
    expect(accreditations.body.totalItems).toBe(1)

    const registrations = await searchOperatorJourney('registrations', {
      q: application.registrationId,
      searchFields: 'id'
    })
    expect(registrations.status).toBe(200)
    expect(registrations.body.totalItems).toBe(1)

    // Glass exporter (organisation 50006): opening a year's application seeds
    // its registration's overseas sites from the ReEx stub.
    const exporterYear = disposableYear()
    await OperatorPage.open()
    await OperatorPage.navigateToExporterAccreditationGlass()
    await openApplicationForYear(exporterYear)
    const exporterApplication = await searchOperatorJourney(
      'accreditation-applications',
      { year: exporterYear }
    )
    expect(exporterApplication.status).toBe(200)
    expect(exporterApplication.body.totalItems).toBe(1)
    const { registrationId, registrationNumber } =
      exporterApplication.body.items[0]
    const sites = await searchOperatorJourney('overseas-sites', {
      q: registrationNumber,
      searchFields: 'registrationNumber',
      limit: 100
    })
    expect(sites.status).toBe(200)
    const site = sites.body.items.find(
      (each) => each.registrationId === registrationId
    )
    expect(site).toBeDefined()

    records = {
      accreditations: accreditations.body.items[0].id,
      'accreditation-applications': application.id,
      registrations: registrations.body.items[0].id,
      'overseas-sites': site.id
    }
  })

  after(async () => {
    await LoginPage.signOut()
  })

  for (const type of VERSIONED_RECORD_TYPES) {
    describe(type, () => {
      let versions

      before(async () => {
        versions = await getOperatorJourneyVersions(type, records[type])
        expect(versions.status).toBe(200)
      })

      it('lists every version, newest first, with exactly one current, and the total (AC07, AC08)', () => {
        expect(versions.contentType).toContain('application/json')
        expect(versions.body.entityId).toBe(records[type])
        expect(versions.body.items.length).toBeGreaterThanOrEqual(1)
        expect(versions.body.totalVersions).toBe(versions.body.items.length)

        for (const item of versions.body.items) {
          expect(item).toEqual({
            id: expect.stringMatching(OBJECT_ID),
            version: expect.any(Number),
            validFrom: expect.stringMatching(ISO_MILLIS),
            validTo: expect.stringMatching(ISO_MILLIS),
            isCurrent: expect.any(Boolean),
            status: expect.any(String),
            lastChange: expect.objectContaining({
              reason: expect.any(String)
            })
          })
          expect(item.status).not.toBe('')
          expect(item.lastChange.reason).not.toBe('')
        }

        const numbers = versions.body.items.map((item) => item.version)
        expect(numbers).toEqual([...numbers].sort((a, b) => b - a))
        expect(new Set(numbers).size).toBe(numbers.length)
        expect(new Set(idsOf(versions)).size).toBe(numbers.length)

        const current = versions.body.items.filter((item) => item.isCurrent)
        expect(current).toHaveLength(1)
        expect(current[0]).toBe(versions.body.items[0])
        expect(current[0].validTo).toBe(OPEN_ENDED)
        for (const earlier of versions.body.items.slice(1)) {
          expect(earlier.validTo).not.toBe(OPEN_ENDED)
        }
      })

      it('reads each version it lists, the current one and every earlier one, as the stored document (AC09)', async () => {
        for (const item of versions.body.items) {
          const document = await getOperatorJourneyRecord(type, item.id)

          expect(document.status).toBe(200)
          expect(document.contentType).toContain('application/json')
          // Relaxed extended JSON, as stored: ids are { $oid }.
          expect(document.body._id).toEqual({ $oid: item.id })
          expect(document.body.entityId).toEqual({ $oid: records[type] })
          expect(document.body.version).toBe(item.version)
          expect(document.body.status).toBe(item.status)
        }
      })

      it('answers 404 record_not_found for a record with no versions, an id of another collection and a version id (AC04)', async () => {
        expectProblem(
          await getOperatorJourneyVersions(type, unknownId()),
          404,
          'record_not_found'
        )
        const [otherType] = VERSIONED_RECORD_TYPES.filter(
          (each) => each !== type
        )
        expectProblem(
          await getOperatorJourneyVersions(type, records[otherType]),
          404,
          'record_not_found'
        )
      })

      it('answers 404 record_not_found reading an unknown id, and an id of another collection (AC04)', async () => {
        expectProblem(
          await getOperatorJourneyRecord(type, unknownId()),
          404,
          'record_not_found'
        )
        // Another type's version is not found here, never returned as this
        // type's document.
        const otherType = VERSIONED_RECORD_TYPES.find((each) => each !== type)
        const other = await getOperatorJourneyVersions(
          otherType,
          records[otherType]
        )
        expectProblem(
          await getOperatorJourneyRecord(type, other.body.items[0].id),
          404,
          'record_not_found'
        )
      })

      it('answers 400 invalid_id for an id that is not 24 hex characters, listing or reading (AC04)', async () => {
        for (const id of [
          'not-an-id',
          unknownId().slice(1),
          `${unknownId()}0`,
          'g'.repeat(24)
        ]) {
          expectProblem(
            await getOperatorJourneyVersions(type, id),
            400,
            'invalid_id'
          )
          expectProblem(
            await getOperatorJourneyRecord(type, id),
            400,
            'invalid_id'
          )
        }
      })

      it('answers 400 unknown_parameter for any query parameter, listing or reading', async () => {
        expectProblem(
          await getAdminApi(
            `/admin/operator-journey/${type}/${records[type]}/versions?limit=1`
          ),
          400,
          'unknown_parameter'
        )
        expectProblem(
          await getAdminApi(
            `/admin/operator-journey/${type}/${versions.body.items[0].id}?q=x`
          ),
          400,
          'unknown_parameter'
        )
      })

      it('refuses a caller that is not the admin service client: 401 unsigned, 403 another known client', async () => {
        const id = versions.body.items[0].id
        for (const [response, status, code] of [
          [
            await getOperatorJourneyVersions(type, records[type], {
              client: null
            }),
            401,
            'missing_header'
          ],
          [
            await getOperatorJourneyVersions(type, records[type], {
              client: nonAdminApiClient()
            }),
            403,
            'forbidden'
          ],
          [
            await getOperatorJourneyRecord(type, id, { client: null }),
            401,
            'missing_header'
          ],
          [
            await getOperatorJourneyRecord(type, id, {
              client: nonAdminApiClient()
            }),
            403,
            'forbidden'
          ]
        ]) {
          expectProblem(response, status, code)
        }
      })

      it('answers 405 to a method other than GET', async () => {
        const response = await getAdminApi(
          `/admin/operator-journey/${type}/${records[type]}/versions`,
          { method: 'POST' }
        )
        expectProblem(response, 405, 'method_not_allowed')
      })
    })
  }

  describe('an application that has been saved, submitted and approved', () => {
    it('has one version for the draft and each change since, and its earlier versions differ from the current one (AC07, AC09)', async () => {
      const versions = await getOperatorJourneyVersions(
        'accreditation-applications',
        application.id
      )
      expect(versions.body.totalVersions).toBeGreaterThanOrEqual(2)

      const [current, ...earlier] = versions.body.items
      for (const item of earlier) {
        expect(item.isCurrent).toBe(false)
        expect(item.version).toBeLessThan(current.version)
        expect(item.validFrom <= current.validFrom).toBe(true)
      }

      const read = await Promise.all(
        [current, earlier.at(-1)].map((item) =>
          getOperatorJourneyRecord('accreditation-applications', item.id)
        )
      )
      expect(current.status).toBe('Approved')
      expect(earlier.at(-1).status).not.toBe('Approved')
      expect(read[0].body.status).toBe(current.status)
      expect(read[1].body.status).toBe(earlier.at(-1).status)
    })
  })

  describe('organisations', () => {
    it('reads an organisation by its id as the stored document (AC10)', async () => {
      const organisation = await getOperatorJourneyRecord(
        'organisations',
        organisationId
      )

      expect(organisation.status).toBe(200)
      expect(organisation.contentType).toContain('application/json')
      expect(organisation.body._id).toEqual({ $oid: organisationId })
    })

    it('answers 404 record_not_found for an unknown id and 400 invalid_id for a malformed one (AC04)', async () => {
      expectProblem(
        await getOperatorJourneyRecord('organisations', unknownId()),
        404,
        'record_not_found'
      )
      // An id of another collection is not found, never another record.
      expectProblem(
        await getOperatorJourneyRecord('organisations', application.id),
        404,
        'record_not_found'
      )
      expectProblem(
        await getOperatorJourneyRecord('organisations', 'not-an-id'),
        400,
        'invalid_id'
      )
      expectProblem(
        await getAdminApi(
          `/admin/operator-journey/organisations/${organisationId}?q=x`
        ),
        400,
        'unknown_parameter'
      )
    })

    it('has no versions, whichever id is asked for: 404 not_versioned (AC10)', async () => {
      for (const id of [organisationId, unknownId(), application.id]) {
        expectProblem(
          await getOperatorJourneyVersions('organisations', id),
          404,
          'not_versioned'
        )
      }
    })

    it('is refused to a caller that is not the admin service client: 401 unsigned, 403 another known client', async () => {
      for (const get of [
        (options) =>
          getOperatorJourneyRecord('organisations', organisationId, options),
        (options) =>
          getOperatorJourneyVersions('organisations', organisationId, options)
      ]) {
        expectProblem(await get({ client: null }), 401, 'missing_header')
        expectProblem(
          await get({ client: nonAdminApiClient() }),
          403,
          'forbidden'
        )
      }
    })
  })
})
