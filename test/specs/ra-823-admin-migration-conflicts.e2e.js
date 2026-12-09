import { randomUUID } from 'node:crypto'

import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import { openApplicationForYear } from '../helpers/accreditation-journey.js'
import {
  expectProblem,
  getMigrationConflict,
  getOperatorJourneyVersions,
  searchMigrationConflicts,
  searchOperatorJourney,
  unknownObjectId
} from '../helpers/admin-api.js'
import {
  deleteMigrationConflicts,
  insertMigrationConflicts
} from '../helpers/sandbox-mongo.js'
import { nonAdminApiClient } from '../config.js'

/**
 * RA-823: View migration conflicts (epic RA-639).
 *
 * The Admin UI's "Migration conflicts" record type reads the conflicts the
 * Operator journey migration recorded in the backend's `migrationConflicts`
 * collection, through two routes behind the admin-only service client policy:
 *
 * - GET /admin/operator-journey/migration-conflicts: q, matched as a whole
 *   value against the conflict's id, ReEx registration id, registration
 *   entity id, application ids (the kept one too) and ORS id, narrowed by
 *   searchFields. The ReEx registration id and ORS id match in their own case
 *   only; the conflict, registration and application ids match a q of 24 hex
 *   characters in either case. kind, repeatable, its values
 *   ORed; pageNumber, and limit (50 by default, 100 at most). Each row holds
 *   the kind, ReEx registration id, registration id, ORS id, site number, the
 *   number of distinct applications concerned (the kept one too) and when it
 *   was recorded, most recently recorded first, then the newest id first.
 * - GET /admin/operator-journey/migration-conflicts/{id}: the stored conflict,
 *   as relaxed extended JSON, whose winnerApplicationId is the application
 *   whose values were kept.
 *
 * What this proves end to end that the backend's unit tests do not: that
 * conflicts stored as the migration stores them are the ones these routes
 * find, count, order and page; that the registration and application ids a
 * conflict names are the ones RA-754's version pages open, for a registration
 * and applications an operator's real journey wrote; and that the routes
 * answer the signed admin client this stack registers and refuse any other.
 *
 * Only the migration writes conflicts, and no journey a browser can drive
 * runs it, so the spec inserts its own (helpers/sandbox-mongo.js), each
 * naming a run-unique ReEx registration id, ORS id and made-up ids, so
 * conflicts other specs' dual writes record cannot change its counts. The
 * one conflict that names real records names this spec's own applications,
 * in run-unique disposableYear()s, and the registration of organisation
 * 50003 (Plastic), which other specs share: a search by that registration
 * asserts only what holds whatever else is recorded against it. The
 * conflicts are deleted afterwards. The Admin UI page itself has no e2e
 * suite; its own tests cover it, so this spec covers the HTTP contract.
 */
describe('RA-823: migration conflicts on the admin API @docker-only', () => {
  const OBJECT_ID = /^[0-9a-f]{24}$/
  const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
  const EMPTY_PAGE = { pageNumber: 1, limit: 50, totalItems: 0, items: [] }
  const run = randomUUID()
  const reExRegistrationId = `RA-823-REG-${run}`
  const orsId = `RA-823-ORS-${run}`
  // Ids no record has: what the migration would name for records since gone.
  const otherRegistrationId = unknownObjectId()
  const otherApplicationIds = [unknownObjectId(), unknownObjectId()]
  // Whole seconds, so each recordedAt reads back exactly.
  const now = new Date(Math.floor(Date.now() / 1000) * 1000)
  const minutesAgo = (minutes) => new Date(now.getTime() - minutes * 60000)

  // This spec's applications and their registration, as the RA-753 search
  // lists them: the one whose values the conflict kept, and the other.
  let keptApplicationId
  let otherApplicationId
  let registrationId
  // The conflicts, in the order the search lists them, and their ids.
  let conflicts
  let linked
  let renumbered
  let duplicates
  let missingOrsId
  let conflictIds = []
  // More than a page of conflicts under one ReEx registration id, newest
  // first.
  const pagedReExRegistrationId = `RA-823-PAGED-${run}`
  let pagedIds = []

  const search = (params) => searchMigrationConflicts(params)
  const ids = (response) => response.body.items.map((item) => item.id)

  // Every conflict, read a page of the largest size at a time to the total.
  // Dual writes in other specs record conflicts in parallel, and one recorded
  // between two pages moves the rest across them (the newest is listed
  // first), so a read whose pages disagree with each other's total, or whose
  // distinct rows do not add up to it, is read again.
  async function searchAll() {
    const PAGE_SIZE = 100
    const reads = []
    for (let attempt = 1; attempt <= 3; attempt++) {
      const rows = new Map()
      const totals = new Set()
      for (let pageNumber = 1; ; pageNumber++) {
        const response = await search({ pageNumber, limit: PAGE_SIZE })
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
      `No consistent read of every conflict in 3 attempts: ${JSON.stringify(reads)}`
    )
  }

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)

    // Two applications of one registration, each opened (seeded) in a year
    // no other spec uses.
    const years = [disposableYear(), disposableYear()]
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    const applicationIds = []
    for (const year of years) {
      await OperatorPage.open()
      await OperatorPage.navigateToReaccreditationPlastic()
      applicationIds.push((await openApplicationForYear(year)).applicationId)
    }
    keptApplicationId = applicationIds[0]
    otherApplicationId = applicationIds[1]

    const applications = await searchOperatorJourney('applications', {
      applicationType: 'Accreditation',
      year: years
    })
    expect(applications.status).toBe(200)
    expect(applications.body.items.map((row) => row.id).sort()).toEqual(
      [...applicationIds].sort()
    )
    registrationId = applications.body.items[0].registrationId
    expect(registrationId).toMatch(OBJECT_ID)
    expect(applications.body.items[1].registrationId).toBe(registrationId)

    const seeded = {
      // Applications disagreed on the ORS's details; one's were kept.
      linked: {
        kind: 'OrsDetailsDiffer',
        reExRegistrationId,
        registrationId,
        orsId,
        winnerApplicationId: keptApplicationId,
        applicationIds: [otherApplicationId],
        recordedAt: minutesAgo(1)
      },
      renumbered: {
        kind: 'InterimSiteRenumbered',
        reExRegistrationId,
        registrationId: otherRegistrationId,
        orsId,
        siteNumber: '002',
        applicationIds: [otherApplicationIds[0]],
        recordedAt: minutesAgo(2)
      },
      // Recorded at the same time as duplicates, and before it, so it has
      // the older id and is listed after it. Names no registration, ORS or
      // site.
      missingOrsId: {
        kind: 'OrsIdMissing',
        reExRegistrationId,
        applicationIds: [otherApplicationIds[1]],
        recordedAt: minutesAgo(3)
      },
      // Names one application twice, as the kept one and among the rest:
      // it is counted once.
      duplicates: {
        kind: 'DuplicateLiveApplications',
        reExRegistrationId,
        registrationId: otherRegistrationId,
        winnerApplicationId: otherApplicationIds[0],
        applicationIds: otherApplicationIds,
        recordedAt: minutesAgo(3)
      }
    }
    const order = ['missingOrsId', 'duplicates', 'renumbered', 'linked']
    conflictIds = await insertMigrationConflicts(
      order.map((name) => seeded[name])
    )
    const byName = Object.fromEntries(
      order.map((name, index) => [
        name,
        { id: conflictIds[index], ...seeded[name] }
      ])
    )
    ;({ linked, renumbered, duplicates, missingOrsId } = byName)
    conflicts = [linked, renumbered, duplicates, missingOrsId]

    // Inserted oldest first, so each later one is newer by recordedAt.
    pagedIds = (
      await insertMigrationConflicts(
        Array.from({ length: 55 }, (_, index) => ({
          kind: 'SeededDetailsDiffer',
          reExRegistrationId: pagedReExRegistrationId,
          applicationIds: [],
          recordedAt: new Date(now.getTime() - (55 - index) * 1000)
        }))
      )
    ).reverse()
  })

  after(async () => {
    // Signed out even when the clean-up throws, so no session carries into
    // the next spec.
    try {
      const seededIds = [...conflictIds, ...pagedIds]
      if (seededIds.length > 0) {
        await deleteMigrationConflicts(seededIds)
      }
    } finally {
      await LoginPage.signOut()
    }
  })

  describe('listing every conflict', () => {
    it('lists every recorded conflict with no search or filters, most recently recorded first (AC01, AC04)', async () => {
      const rows = await searchAll()
      const listed = rows.map((row) => row.id)
      for (const id of [...conflictIds, ...pagedIds]) {
        expect(listed).toContain(id)
      }
      // This spec's own, newest first: the paged ones were recorded in the
      // last minute, the others a minute or more ago.
      expect(
        listed.filter((id) => conflictIds.includes(id) || pagedIds.includes(id))
      ).toEqual([...pagedIds, ...conflicts.map((conflict) => conflict.id)])
      // And every conflict in order, the newest first.
      const recorded = rows.map((row) => Date.parse(row.recordedAt))
      expect(recorded).toEqual([...recorded].sort((a, b) => b - a))
    })
  })

  describe('searching by an id', () => {
    it('shows each conflict its kind, ReEx registration id, ORS id and site number, the number of applications concerned and when it was recorded (AC04)', async () => {
      const response = await search({ q: reExRegistrationId })
      expect(response.status).toBe(200)
      expect(response.contentType).toContain('application/json')
      const row = (conflict, applicationCount) => ({
        id: conflict.id,
        kind: conflict.kind,
        reExRegistrationId,
        registrationId: conflict.registrationId ?? null,
        orsId: conflict.orsId ?? null,
        siteNumber: conflict.siteNumber ?? null,
        applicationCount,
        recordedAt: expect.stringMatching(ISO_UTC)
      })
      expect(response.body).toEqual({
        pageNumber: 1,
        limit: 50,
        totalItems: 4,
        items: [
          // The kept application and the other.
          row(linked, 2),
          row(renumbered, 1),
          // Its kept application is also among the rest: two, not three.
          row(duplicates, 2),
          row(missingOrsId, 1)
        ]
      })
      // Most recently recorded first; at the same time, the newest id first.
      response.body.items.forEach((item, index) => {
        expect(Date.parse(item.recordedAt)).toBe(
          conflicts[index].recordedAt.getTime()
        )
      })
    })

    it('finds every conflict that names a ReEx registration id, registration id, application id or ORS id (AC02)', async () => {
      const found = async (q, searchFields) => {
        const response = await search(
          searchFields ? { q, searchFields } : { q }
        )
        expect(response.status).toBe(200)
        expect(response.body.totalItems).toBe(response.body.items.length)
        return ids(response)
      }

      expect(await found(reExRegistrationId)).toEqual(
        conflicts.map((conflict) => conflict.id)
      )
      expect(await found(otherRegistrationId)).toEqual([
        renumbered.id,
        duplicates.id
      ])
      // An application named among the rest, as the kept one, or both.
      expect(await found(otherApplicationIds[0])).toEqual([
        renumbered.id,
        duplicates.id
      ])
      expect(await found(otherApplicationIds[1])).toEqual([
        duplicates.id,
        missingOrsId.id
      ])
      expect(await found(keptApplicationId)).toEqual([linked.id])
      expect(await found(otherApplicationId)).toEqual([linked.id])
      expect(await found(orsId)).toEqual([linked.id, renumbered.id])
      expect(await found(linked.id)).toEqual([linked.id])

      // The registration other specs share: this spec's conflict, among any
      // other naming it, and each of them names it.
      const byRegistration = await search({ q: registrationId, limit: 100 })
      expect(ids(byRegistration)).toContain(linked.id)
      for (const item of byRegistration.body.items) {
        expect(item.registrationId).toBe(registrationId)
      }
    })

    it('matches a conflict, registration or application id in either case of hex (AC02)', async () => {
      expect(ids(await search({ q: linked.id.toUpperCase() }))).toEqual([
        linked.id
      ])
      expect(
        ids(await search({ q: otherRegistrationId.toUpperCase() }))
      ).toEqual([renumbered.id, duplicates.id])
      expect(
        ids(await search({ q: otherApplicationIds[1].toUpperCase() }))
      ).toEqual([duplicates.id, missingOrsId.id])
    })

    it('matches only the whole id, an ORS id in its own case, in the search fields given (AC02)', async () => {
      expect((await search({ q: orsId.slice(0, -1) })).body).toEqual(EMPTY_PAGE)
      expect((await search({ q: orsId.toLowerCase() })).body).toEqual(
        EMPTY_PAGE
      )
      expect(
        (await search({ q: orsId, searchFields: 'reExRegistrationId' })).body
      ).toEqual(EMPTY_PAGE)
      expect(
        ids(await search({ q: orsId, searchFields: ['id', 'orsId'] }))
      ).toEqual([linked.id, renumbered.id])
      expect(
        ids(
          await search({
            q: otherApplicationIds[0],
            searchFields: 'applicationId'
          })
        )
      ).toEqual([renumbered.id, duplicates.id])
      expect(
        (
          await search({
            q: otherApplicationIds[0],
            searchFields: 'registrationId'
          })
        ).body
      ).toEqual(EMPTY_PAGE)
    })

    it('answers an empty first page with a total of 0 when nothing matches', async () => {
      const response = await search({ q: `RA-823-NO-SUCH-${randomUUID()}` })
      expect(response.status).toBe(200)
      expect(response.body).toEqual(EMPTY_PAGE)
    })
  })

  describe('filtering by kind', () => {
    it('lists the conflicts of any of the kinds selected, with the search (AC03)', async () => {
      const ofKinds = (kind) => search({ q: reExRegistrationId, kind })

      expect(ids(await ofKinds('OrsIdMissing'))).toEqual([missingOrsId.id])
      const two = await ofKinds([
        'OrsDetailsDiffer',
        'DuplicateLiveApplications'
      ])
      expect(ids(two)).toEqual([linked.id, duplicates.id])
      expect(two.body.totalItems).toBe(2)
      expect((await ofKinds('AccreditationNumberDiffers')).body).toEqual(
        EMPTY_PAGE
      )
    })

    it('filters every conflict by kind with no search (AC03)', async () => {
      const response = await search({
        kind: 'InterimSiteRenumbered',
        limit: 100
      })
      expect(response.status).toBe(200)
      for (const item of response.body.items) {
        expect(item.kind).toBe('InterimSiteRenumbered')
      }
      // This spec's own, recorded minutes ago, is among the newest of its kind.
      expect(ids(response)).toContain(renumbered.id)
      expect(response.body.totalItems).toBeGreaterThanOrEqual(1)
    })
  })

  describe('a conflict', () => {
    it('names its registration and applications, and which application’s values were kept (AC05)', async () => {
      const response = await getMigrationConflict(linked.id)
      expect(response.status).toBe(200)
      expect(response.contentType).toContain('application/json')
      expect(response.body).toEqual({
        _id: { $oid: linked.id },
        kind: 'OrsDetailsDiffer',
        reExRegistrationId,
        registrationId: { $oid: registrationId },
        orsId,
        winnerApplicationId: { $oid: keptApplicationId },
        applicationIds: [{ $oid: otherApplicationId }],
        recordedAt: { $date: expect.stringMatching(ISO_UTC) }
      })
      expect(Date.parse(response.body.recordedAt.$date)).toBe(
        linked.recordedAt.getTime()
      )
    })

    it('names ids that open their records’ version pages (AC05)', async () => {
      const registration = await getOperatorJourneyVersions(
        'registrations',
        registrationId
      )
      expect(registration.status).toBe(200)
      expect(registration.body.entityId).toBe(registrationId)
      expect(registration.body.items.length).toBeGreaterThan(0)

      for (const applicationId of [keptApplicationId, otherApplicationId]) {
        const application = await getOperatorJourneyVersions(
          'applications',
          applicationId
        )
        expect(application.status).toBe(200)
        expect(application.body.entityId).toBe(applicationId)
        expect(application.body.items.length).toBeGreaterThan(0)
      }
    })

    it('leaves out a registration, ORS, site and kept application it does not name', async () => {
      const response = await getMigrationConflict(missingOrsId.id)
      expect(response.status).toBe(200)
      expect(response.body).toEqual({
        _id: { $oid: missingOrsId.id },
        kind: 'OrsIdMissing',
        reExRegistrationId,
        applicationIds: [{ $oid: otherApplicationIds[1] }],
        recordedAt: { $date: expect.stringMatching(ISO_UTC) }
      })
    })

    it('answers 404 record_not_found for an id no conflict has, and 400 invalid_id for one that is not an id', async () => {
      expectProblem(
        await getMigrationConflict(unknownObjectId()),
        404,
        'record_not_found'
      )
      expectProblem(await getMigrationConflict('not-an-id'), 400, 'invalid_id')
    })
  })

  describe('paging', () => {
    const page = (params) => search({ q: pagedReExRegistrationId, ...params })

    it('shows 50 a page with the total on every page, and the next page after (AC06)', async () => {
      const [first, second, pastTheEnd] = [
        await page({}),
        await page({ pageNumber: 2 }),
        await page({ pageNumber: 3 })
      ]
      expect(first.body).toEqual({
        pageNumber: 1,
        limit: 50,
        totalItems: 55,
        items: expect.any(Array)
      })
      expect(ids(first)).toEqual(pagedIds.slice(0, 50))
      expect(second.body).toEqual({
        pageNumber: 2,
        limit: 50,
        totalItems: 55,
        items: expect.any(Array)
      })
      expect(ids(second)).toEqual(pagedIds.slice(50))
      expect(pastTheEnd.status).toBe(200)
      expect(pastTheEnd.body).toEqual({
        pageNumber: 3,
        limit: 50,
        totalItems: 55,
        items: []
      })
    })

    it('takes a limit up to 100 (AC06)', async () => {
      const hundred = await page({ limit: 100 })
      expect(hundred.status).toBe(200)
      expect(hundred.body.limit).toBe(100)
      expect(ids(hundred)).toEqual(pagedIds)
    })
  })

  describe('a search it cannot run', () => {
    it('answers 400 for a limit outside 1 to 100, a page number under 1, a kind there is not, a search field it does not take, a repeated q or a parameter it does not take', async () => {
      expectProblem(await search({ limit: 101 }), 400, 'invalid_limit')
      expectProblem(await search({ limit: 0 }), 400, 'invalid_limit')
      expectProblem(await search({ pageNumber: 0 }), 400, 'invalid_page_number')
      expectProblem(await search({ kind: 'NoSuchKind' }), 400, 'invalid_kind')
      expectProblem(
        await search({ kind: ['OrsIdMissing', 'NoSuchKind'] }),
        400,
        'invalid_kind'
      )
      expectProblem(
        await search({ q: orsId, searchFields: 'siteNumber' }),
        400,
        'invalid_search_fields'
      )
      expectProblem(await search({ q: [orsId, orsId] }), 400, 'invalid_q')
      expectProblem(await search({ year: 2026 }), 400, 'unknown_parameter')
    })
  })

  describe('a caller that is not the admin service client', () => {
    it('is refused the search: 401 unsigned, 403 forbidden for another known client', async () => {
      expectProblem(
        await searchMigrationConflicts({}, { client: null }),
        401,
        'missing_header'
      )
      expectProblem(
        await searchMigrationConflicts({}, { client: nonAdminApiClient() }),
        403,
        'forbidden'
      )
    })

    it('is refused a conflict: 401 unsigned, 403 forbidden for another known client', async () => {
      expectProblem(
        await getMigrationConflict(linked.id, { client: null }),
        401,
        'missing_header'
      )
      expectProblem(
        await getMigrationConflict(linked.id, { client: nonAdminApiClient() }),
        403,
        'forbidden'
      )
    })
  })
})
