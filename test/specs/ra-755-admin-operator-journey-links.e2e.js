import { randomUUID } from 'node:crypto'

import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import {
  approveApplication,
  waitForWorkItemId
} from '../helpers/case-management.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import { submitExporterApplicationForYear } from '../helpers/accreditation-journey.js'
import {
  expectProblem,
  getOperatorJourneyRecord,
  getOperatorJourneyVersions,
  searchOperatorJourney,
  unknownObjectId
} from '../helpers/admin-api.js'

/**
 * RA-755: Link to related records by Entity IDs (epic RA-639).
 *
 * The Admin UI's Linked records panel lists the records one hop away from the
 * record on the page, forward and back. The links back (an accreditation's
 * registration listing it, an organisation listing its registrations, and so
 * on) come from exact-match id filters on the RA-753 search,
 * GET /admin/operator-journey/{type}:
 *
 * - accreditations: registrationId, applicationId, overseasSiteId
 * - accreditation-applications: registrationId, reExOrganisationId,
 *   caseManagementWorkItemId
 * - registrations: organisationId
 * - overseas-sites: registrationId, proposedByApplicationId,
 *   interimSiteProposedByApplicationId
 * - organisations: reExOrganisationId
 *
 * Each is repeatable (its values ORed) and ANDed with q and the other
 * filters. An id filter takes exactly 24 hex characters in either case and
 * no padding, else 400 invalid_<name>; caseManagementWorkItemId takes a GUID
 * in 8-4-4-4-12 form, else 400 invalid_case_management_work_item_id;
 * reExOrganisationId takes 1 to 100 characters with no control characters,
 * matched exactly and case-sensitively, else 400
 * invalid_re_ex_organisation_id. No match is a 200 empty page. The Admin UI
 * page itself has no e2e suite; its own tests cover the panel, so this spec
 * covers the HTTP contract.
 *
 * What this proves end to end that the backend's unit tests do not: that the
 * ids an operator's real journey writes through the frontend (an exporter
 * application with the overseas reprocessing sites ReEx seeds and one new
 * one it proposes with an interim site, submitted and then approved by case management's status
 * push, all dual-written:
 * docker/config/operator-be.env) are the ones each filter finds, so that
 * every link in the chain organisation, registration, application,
 * accreditation and overseas site can be followed back from the other end;
 * and that the ReEx organisation id of the Legacy application is the
 * organisation's reExOrganisationId.
 *
 * The application and the accreditation its approval creates are this
 * spec's own, in a run-unique disposableYear(). Organisation 50006 (Glass
 * exporter), its registration and the registration's overseas sites are
 * shared with other specs, so a filter on them is also narrowed to that year
 * where its type has one, and otherwise asserts only what holds whatever
 * else those specs write: every row is linked, and this spec's records are
 * among them.
 */
describe('RA-755: Operator journey links on the admin API @docker-only', () => {
  const OBJECT_ID = /^[0-9a-f]{24}$/
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  const EMPTY_PAGE = { pageNumber: 1, limit: 50, totalItems: 0, items: [] }

  const year = disposableYear()
  // The ReEx organisation id the Legacy application holds as organisationId.
  let reExOrganisationId
  // The case management work item its submission created.
  let workItemId
  // This spec's records, as the RA-753 search lists them.
  let application
  let accreditation
  // The overseas reprocessing sites the accreditation holds.
  let overseasSiteIds
  // The new overseas site the application proposed, by its run-unique name,
  // and the interim site it proposed for it.
  const proposedSiteName = `RA-755 ORS ${randomUUID()}`
  const proposedInterimSiteName = `RA-755 interim ${randomUUID()}`

  const ids = (response) => response.body.items.map((item) => item.id)
  // Every row of one type, by a filter on a record other specs share, read
  // a page of the largest size at a time to the total. Other specs write to
  // those records in parallel, and a write between two pages can add a row or
  // move one across them (the search lists the most recently changed first),
  // so a read whose pages disagree with each other's total, or whose distinct
  // rows do not add up to it, is read again.
  const PAGE_SIZE = 100
  async function searchAll(type, params) {
    const reads = []
    for (let attempt = 1; attempt <= 3; attempt++) {
      const rows = new Map()
      const totals = new Set()
      for (let pageNumber = 1; ; pageNumber++) {
        const response = await searchOperatorJourney(type, {
          ...params,
          pageNumber,
          limit: PAGE_SIZE
        })
        expect(response.status).toBe(200)
        totals.add(response.body.totalItems)
        for (const row of response.body.items) {
          rows.set(row.id, row)
        }
        if (pageNumber * PAGE_SIZE >= response.body.totalItems) {
          break
        }
      }
      if (totals.size === 1 && totals.has(rows.size)) {
        return [...rows.values()]
      }
      reads.push({ totals: [...totals], rows: rows.size })
    }
    throw new Error(
      `${type} ${JSON.stringify(params)}: no consistent read in 3 attempts: ${JSON.stringify(reads)}`
    )
  }

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)

    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()

    // Glass exporter (organisation 50006): the application keeps the overseas
    // sites ReEx seeds its registration with and proposes one new one, with
    // an interim site, and
    // the approval copies the selected ones into the accreditation it
    // creates.
    await OperatorPage.open()
    await OperatorPage.navigateToExporterAccreditationGlass()
    const { organisationId, applicationId } =
      await submitExporterApplicationForYear(year, 'Glass', {
        proposedSite: {
          siteName: proposedSiteName,
          addressLine1: 'Verknuepfungsweg 7',
          townOrCity: 'Munich',
          country: 'Germany',
          coordinates: '48.1351, 11.5820',
          contactName: 'Test Contact',
          contactEmail: 'test@ra755.example.com',
          contactPhone: '+49 89 7654321',
          // Glass's recycling operation.
          operationCode: 'R5',
          repatriatedLoadsDescription:
            'Rejected loads are returned within 30 days at our expense.'
        },
        proposedInterimSite: { siteName: proposedInterimSiteName }
      })
    reExOrganisationId = organisationId
    workItemId = await waitForWorkItemId(
      organisationId,
      applicationId,
      'search by'
    )
    expect(workItemId).toMatch(GUID)
    await approveApplication(organisationId, applicationId)

    const applications = await searchOperatorJourney(
      'accreditation-applications',
      { year }
    )
    expect(applications.status).toBe(200)
    expect(applications.body.totalItems).toBe(1)
    application = applications.body.items[0]
    // The Operator journey application has the Legacy application's id.
    expect(application.id).toBe(applicationId)

    const accreditations = await searchOperatorJourney('accreditations', {
      year
    })
    expect(accreditations.status).toBe(200)
    expect(accreditations.body.totalItems).toBe(1)
    accreditation = accreditations.body.items[0]

    // The search rows do not show an accreditation's application or sites:
    // they are read from its current version, as stored.
    const versions = await getOperatorJourneyVersions(
      'accreditations',
      accreditation.id
    )
    expect(versions.status).toBe(200)
    const stored = await getOperatorJourneyRecord(
      'accreditations',
      versions.body.items[0].id
    )
    expect(stored.status).toBe(200)
    expect(stored.body.applicationId).toEqual({ $oid: application.id })
    expect(stored.body.registrationId).toEqual({
      $oid: application.registrationId
    })
    overseasSiteIds = stored.body.accreditationOverseasSites.map(
      (site) => site.overseasSiteId.$oid
    )
    expect(overseasSiteIds.length).toBeGreaterThan(0)
    for (const id of overseasSiteIds) {
      expect(id).toMatch(OBJECT_ID)
    }
  })

  after(async () => {
    await LoginPage.signOut()
  })

  describe('accreditations', () => {
    it('finds the accreditation by its application’s id, and only it (AC01)', async () => {
      const response = await searchOperatorJourney('accreditations', {
        applicationId: application.id
      })

      expect(response.status).toBe(200)
      expect(response.body).toEqual({
        pageNumber: 1,
        limit: 50,
        totalItems: 1,
        items: [accreditation]
      })
      // Parsed as an id, so the case of its hex makes no difference.
      expect(
        ids(
          await searchOperatorJourney('accreditations', {
            applicationId: application.id.toUpperCase()
          })
        )
      ).toEqual([accreditation.id])
    })

    it('finds it by the id of each overseas site it holds (AC01)', async () => {
      for (const overseasSiteId of overseasSiteIds) {
        // Another year's accreditation of this registration may hold the
        // same site, so the year narrows it to this spec's.
        expect(
          ids(
            await searchOperatorJourney('accreditations', {
              overseasSiteId,
              year
            })
          )
        ).toEqual([accreditation.id])
        expect(
          (await searchAll('accreditations', { overseasSiteId })).map(
            (row) => row.id
          )
        ).toContain(accreditation.id)
      }
    })

    it('finds its registration’s accreditations by the registration id, each of that registration (AC01)', async () => {
      expect(
        ids(
          await searchOperatorJourney('accreditations', {
            registrationId: application.registrationId,
            year
          })
        )
      ).toEqual([accreditation.id])

      const rows = await searchAll('accreditations', {
        registrationId: application.registrationId
      })
      expect(rows.map((row) => row.id)).toContain(accreditation.id)
      for (const row of rows) {
        expect(row.registrationId).toBe(application.registrationId)
      }
    })

    it('ORs the values of one filter and ANDs it with q', async () => {
      expect(
        ids(
          await searchOperatorJourney('accreditations', {
            applicationId: [unknownObjectId(), application.id]
          })
        )
      ).toEqual([accreditation.id])
      expect(
        ids(
          await searchOperatorJourney('accreditations', {
            applicationId: application.id,
            q: accreditation.id,
            searchFields: 'id'
          })
        )
      ).toEqual([accreditation.id])
      expect(
        (
          await searchOperatorJourney('accreditations', {
            applicationId: application.id,
            q: `ra-755-no-such-record-${randomUUID()}`
          })
        ).body
      ).toEqual(EMPTY_PAGE)
    })
  })

  describe('accreditation applications', () => {
    it('finds the application by its registration id, each row of that registration (AC01)', async () => {
      expect(
        ids(
          await searchOperatorJourney('accreditation-applications', {
            registrationId: application.registrationId,
            year
          })
        )
      ).toEqual([application.id])

      const rows = await searchAll('accreditation-applications', {
        registrationId: application.registrationId
      })
      expect(rows.map((row) => row.id)).toContain(application.id)
      for (const row of rows) {
        expect(row.registrationId).toBe(application.registrationId)
      }
    })

    it('finds the application by the ReEx organisation id it was made under, each row of that organisation (AC01)', async () => {
      expect(
        ids(
          await searchOperatorJourney('accreditation-applications', {
            reExOrganisationId,
            year
          })
        )
      ).toEqual([application.id])

      const rows = await searchAll('accreditation-applications', {
        reExOrganisationId
      })
      expect(rows.map((row) => row.id)).toContain(application.id)
      for (const row of rows) {
        expect(row.organisation).toEqual(application.organisation)
      }
    })
  })

  describe('accreditation applications, by work item', () => {
    it('finds the application by its case management work item id, and only it (AC02)', async () => {
      const response = await searchOperatorJourney(
        'accreditation-applications',
        { caseManagementWorkItemId: workItemId }
      )

      expect(response.status).toBe(200)
      expect(ids(response)).toEqual([application.id])
      expect(
        ids(
          await searchOperatorJourney('accreditation-applications', {
            caseManagementWorkItemId: [randomUUID(), workItemId]
          })
        )
      ).toEqual([application.id])
      // Parsed as a GUID, so its case makes no difference.
      expect(
        ids(
          await searchOperatorJourney('accreditation-applications', {
            caseManagementWorkItemId: workItemId.toUpperCase()
          })
        )
      ).toEqual([application.id])
    })
  })

  describe('registrations', () => {
    it('finds the application’s registration by its organisation’s id, each row of that organisation (AC01)', async () => {
      const rows = await searchAll('registrations', {
        organisationId: application.organisation.id
      })

      expect(rows.map((row) => row.id)).toContain(application.registrationId)
      for (const row of rows) {
        expect(row.organisation).toEqual(application.organisation)
      }
    })
  })

  describe('overseas reprocessing sites', () => {
    it('finds every site the accreditation holds by its registration id, each row of that registration (AC01)', async () => {
      const rows = await searchAll('overseas-sites', {
        registrationId: application.registrationId
      })

      expect(rows.map((row) => row.id)).toEqual(
        expect.arrayContaining(overseasSiteIds)
      )
      for (const row of rows) {
        expect(row.registrationId).toBe(application.registrationId)
      }
    })

    it('finds the one site the application proposed by the application’s id, and no seeded site (AC01)', async () => {
      const response = await searchOperatorJourney('overseas-sites', {
        proposedByApplicationId: application.id
      })

      expect(response.status).toBe(200)
      expect(response.body.totalItems).toBe(1)
      const [proposed] = response.body.items
      expect(proposed.siteName).toBe(proposedSiteName)
      expect(proposed.registrationId).toBe(application.registrationId)

      // Repeated values are ORed, and the case of the hex makes no difference.
      expect(
        ids(
          await searchOperatorJourney('overseas-sites', {
            proposedByApplicationId: [
              unknownObjectId(),
              application.id.toUpperCase()
            ]
          })
        )
      ).toEqual([proposed.id])
      // ANDed with the registration filter, and with q.
      expect(
        ids(
          await searchOperatorJourney('overseas-sites', {
            proposedByApplicationId: application.id,
            registrationId: application.registrationId
          })
        )
      ).toEqual([proposed.id])
      expect(
        (
          await searchOperatorJourney('overseas-sites', {
            proposedByApplicationId: application.id,
            q: `ra-755-no-such-record-${randomUUID()}`
          })
        ).body
      ).toEqual(EMPTY_PAGE)
    })

    it('finds the site the application proposed an interim site for by the application’s id, and no other (AC01)', async () => {
      const response = await searchOperatorJourney('overseas-sites', {
        interimSiteProposedByApplicationId: application.id
      })

      expect(response.status).toBe(200)
      expect(response.body.totalItems).toBe(1)
      const [site] = response.body.items
      expect(site.siteName).toBe(proposedSiteName)
      // The interim site is held on its overseas site, not listed as one.
      const stored = await getOperatorJourneyRecord(
        'overseas-sites',
        (await getOperatorJourneyVersions('overseas-sites', site.id)).body
          .items[0].id
      )
      expect(stored.status).toBe(200)
      expect(
        stored.body.interimSites.filter(
          (interim) => interim.proposedByApplicationId?.$oid === application.id
        )
      ).toEqual([
        expect.objectContaining({ siteName: proposedInterimSiteName })
      ])

      // Repeated values are ORed, the case of the hex makes no difference,
      // and it is ANDed with the other filters and q.
      expect(
        ids(
          await searchOperatorJourney('overseas-sites', {
            interimSiteProposedByApplicationId: [
              unknownObjectId(),
              application.id.toUpperCase()
            ],
            proposedByApplicationId: application.id
          })
        )
      ).toEqual([site.id])
      expect(
        (
          await searchOperatorJourney('overseas-sites', {
            interimSiteProposedByApplicationId: application.id,
            q: `ra-755-no-such-record-${randomUUID()}`
          })
        ).body
      ).toEqual(EMPTY_PAGE)
    })
  })

  describe('organisations', () => {
    it('stores the Legacy application’s organisation id as the organisation’s reExOrganisationId', async () => {
      const organisation = await getOperatorJourneyRecord(
        'organisations',
        application.organisation.id
      )

      expect(organisation.status).toBe(200)
      expect(organisation.body.reExOrganisationId).toBe(reExOrganisationId)
    })

    it('finds the organisation by its exact ReEx organisation id, and only it (AC01)', async () => {
      const response = await searchOperatorJourney('organisations', {
        reExOrganisationId
      })

      expect(response.status).toBe(200)
      expect(ids(response)).toEqual([application.organisation.id])
    })

    it('matches the ReEx organisation id exactly, never in part or in another case', async () => {
      const others = [reExOrganisationId.slice(1), `${reExOrganisationId}0`]
      if (reExOrganisationId.toUpperCase() !== reExOrganisationId) {
        others.push(reExOrganisationId.toUpperCase())
      }
      for (const other of others) {
        for (const type of ['organisations', 'accreditation-applications']) {
          const response = await searchOperatorJourney(type, {
            reExOrganisationId: other
          })
          expect(response.status).toBe(200)
          expect(response.body).toEqual(EMPTY_PAGE)
        }
      }
    })
  })

  // Each filter, on the type that takes it.
  const ID_FILTERS = [
    ['accreditations', 'registrationId', 'invalid_registration_id'],
    ['accreditations', 'applicationId', 'invalid_application_id'],
    ['accreditations', 'overseasSiteId', 'invalid_overseas_site_id'],
    ['accreditation-applications', 'registrationId', 'invalid_registration_id'],
    ['registrations', 'organisationId', 'invalid_organisation_id'],
    ['overseas-sites', 'registrationId', 'invalid_registration_id'],
    [
      'overseas-sites',
      'proposedByApplicationId',
      'invalid_proposed_by_application_id'
    ],
    [
      'overseas-sites',
      'interimSiteProposedByApplicationId',
      'invalid_interim_site_proposed_by_application_id'
    ]
  ]
  const RE_EX_ORGANISATION_FILTERS = [
    'accreditation-applications',
    'organisations'
  ]

  describe('an id with no matching record', () => {
    it('answers an empty first page for every filter (AC05)', async () => {
      for (const [type, filter] of ID_FILTERS) {
        const response = await searchOperatorJourney(type, {
          [filter]: unknownObjectId()
        })
        expect(response.status).toBe(200)
        expect(response.body).toEqual(EMPTY_PAGE)
      }
      for (const type of RE_EX_ORGANISATION_FILTERS) {
        const response = await searchOperatorJourney(type, {
          reExOrganisationId: `ra-755-no-such-organisation-${randomUUID()}`
        })
        expect(response.status).toBe(200)
        expect(response.body).toEqual(EMPTY_PAGE)
      }
      const noWorkItem = await searchOperatorJourney(
        'accreditation-applications',
        { caseManagementWorkItemId: randomUUID() }
      )
      expect(noWorkItem.status).toBe(200)
      expect(noWorkItem.body).toEqual(EMPTY_PAGE)
    })

    it('does not match an id of another collection', async () => {
      // An application id is not a registration's.
      expect(
        (
          await searchOperatorJourney('overseas-sites', {
            registrationId: application.id
          })
        ).body
      ).toEqual(EMPTY_PAGE)
      // Nor is an accreditation's id its application's.
      expect(
        (
          await searchOperatorJourney('accreditations', {
            applicationId: accreditation.id
          })
        ).body
      ).toEqual(EMPTY_PAGE)
    })
  })

  describe('an id the search cannot take', () => {
    it('answers 400 with the filter’s own code for an id that is not 24 hex characters', async () => {
      for (const [type, filter, code] of ID_FILTERS) {
        for (const id of [
          'not-an-id',
          unknownObjectId().slice(1),
          ` ${unknownObjectId()}`,
          `${unknownObjectId()} `,
          `${unknownObjectId()}0`,
          'g'.repeat(24)
        ]) {
          expectProblem(
            await searchOperatorJourney(type, { [filter]: id }),
            400,
            code
          )
        }
      }
    })

    it('answers 400 invalid_re_ex_organisation_id for an empty, over-long or control-character ReEx organisation id', async () => {
      for (const type of RE_EX_ORGANISATION_FILTERS) {
        for (const id of ['', 'x'.repeat(101), 'org\u0001id']) {
          expectProblem(
            await searchOperatorJourney(type, { reExOrganisationId: id }),
            400,
            'invalid_re_ex_organisation_id'
          )
        }
      }
    })

    it('answers 400 invalid_case_management_work_item_id for a work item id that is not a GUID', async () => {
      for (const id of [
        'not-a-guid',
        randomUUID().replaceAll('-', ''),
        randomUUID().slice(1),
        `{${randomUUID()}}`,
        ` ${randomUUID()}`,
        `${randomUUID()} `,
        unknownObjectId()
      ]) {
        expectProblem(
          await searchOperatorJourney('accreditation-applications', {
            caseManagementWorkItemId: id
          }),
          400,
          'invalid_case_management_work_item_id'
        )
      }
    })

    it('answers 400 unknown_parameter for a filter of another record type', async () => {
      expectProblem(
        await searchOperatorJourney('organisations', {
          registrationId: application.registrationId
        }),
        400,
        'unknown_parameter'
      )
      expectProblem(
        await searchOperatorJourney('registrations', {
          applicationId: application.id
        }),
        400,
        'unknown_parameter'
      )
      expectProblem(
        await searchOperatorJourney('accreditations', {
          caseManagementWorkItemId: workItemId
        }),
        400,
        'unknown_parameter'
      )
      expectProblem(
        await searchOperatorJourney('accreditation-applications', {
          proposedByApplicationId: application.id
        }),
        400,
        'unknown_parameter'
      )
      expectProblem(
        await searchOperatorJourney('accreditations', {
          interimSiteProposedByApplicationId: application.id
        }),
        400,
        'unknown_parameter'
      )
    })
  })
})
