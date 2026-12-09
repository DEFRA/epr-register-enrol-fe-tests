import { randomUUID } from 'node:crypto'

import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import { getApplication } from '../helpers/case-management.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import { submitApplicationForYear } from '../helpers/accreditation-journey.js'
import {
  deleteApplicationVersions,
  insertApplicationOfType,
  unlinkApplicationFromRegistration
} from '../helpers/sandbox-mongo.js'
import {
  APPLICATION_TYPES,
  expectProblem,
  getAdminApi,
  getOperatorJourneyRecord,
  getOperatorJourneyVersions,
  searchOperatorJourney
} from '../helpers/admin-api.js'

/**
 * RA-824: Search every Operator journey application type (epic RA-639).
 *
 * The Admin UI's "Operator journey: applications" search lists applications
 * of every type in applicationVersions, not only accreditations, through
 * GET /admin/operator-journey/applications (renamed from
 * accreditation-applications, which is gone), with a repeatable
 * applicationType filter of Accreditation, OrsChange, TonnageChange,
 * NewRegistration and AnnualCharge, none meaning all five. The accreditation
 * year filter applies to Accreditation applications alone, so the backend
 * refuses a year sent with any other type, or with none, rather than
 * silently dropping the applications it cannot apply to. Material and nation
 * are an application's linked registration's, so an application with no
 * linked current registration has neither: the material and nation filters
 * each take NotKnown ("Not known"), which matches it (and, for nation, an
 * application whose registration has no nation), alone or as one of the
 * values selected, while real values alone still do not match it. That way
 * neither filter silently drops a record. Only the applications search takes
 * NotKnown. The record page's
 * read by id and versions list take every type too. The Admin UI page itself
 * has no e2e suite; its own tests cover it, so this spec covers the HTTP
 * contract.
 *
 * What this proves end to end that the backend's unit tests do not: that an
 * application of each type, stored in the sandbox's real applicationVersions
 * collection (past its $jsonSchema validator) alongside an Accreditation
 * application an operator submitted through the frontend, is found by the
 * type filter, by its reference and by its registration's and organisation's
 * numbers, with the registration and organisation the backend joins in from
 * their own collections, and is read back by the record routes.
 *
 * Only the Accreditation application can be made through a journey: the
 * other four types have no create endpoint yet (RA-745), so each is inserted
 * straight into MongoDB as a copy of that application's envelope (same
 * organisation and registration) with its own type's details
 * (insertApplicationOfType). Organisation 50003 (Delta Green Ltd, Plastic)
 * and its registration are shared with other specs, so a search by their
 * numbers is read in full and asserted only for what holds whatever else
 * those specs write: this spec's applications are among the rows, in the
 * order they were written, and every row is of a type selected.
 */
describe('RA-824: Operator journey applications of every type on the admin API @docker-only', () => {
  const OBJECT_ID = /^[0-9a-f]{24}$/
  const PAGE_SIZE = 100
  const YEAR_NEEDS_ACCREDITATION_ONLY =
    'year is the accreditation year, which only accreditation applications have. Send it with applicationType=Accreditation and no other applicationType, or leave year out.'
  const INVALID_APPLICATION_TYPE =
    'applicationType must each be one of Accreditation, OrsChange, TonnageChange, NewRegistration, AnnualCharge.'

  const year = disposableYear()
  // A run-unique stem every inserted application's reference shares, so a
  // search by part of a reference finds those four and nothing else.
  const referenceStem = `RA824-${randomUUID().slice(0, 8)}`

  // The application types other than Accreditation, in the order this spec
  // writes them, each with a status of its own.
  const INSERTED = [
    { applicationType: 'OrsChange', status: 'Submitted' },
    { applicationType: 'TonnageChange', status: 'Saved' },
    { applicationType: 'NewRegistration', status: 'Started' },
    { applicationType: 'AnnualCharge', status: 'AwaitingDecision' }
  ]

  // Each application's search row, by type.
  const rows = {}

  const search = (params, options) =>
    searchOperatorJourney('applications', params, options)
  const ids = (response) => response.body.items.map((item) => item.id)
  // This spec's application ids, newest first: the order a search lists them.
  const newestFirst = () =>
    ['Accreditation', ...INSERTED.map((each) => each.applicationType)]
      .reverse()
      .map((type) => rows[type].id)

  // Every row of a search, paging through it, in the order listed.
  async function searchAll(params) {
    const all = []
    for (let pageNumber = 1; ; pageNumber++) {
      const response = await search({ ...params, pageNumber, limit: PAGE_SIZE })
      expect(response.status).toBe(200)
      all.push(...response.body.items)
      if (pageNumber * PAGE_SIZE >= response.body.totalItems) {
        return all
      }
    }
  }

  // This spec's rows among a shared search's, in the order listed.
  // Every application this spec inserts, deleted after it, so its rows
  // never turn up in a later run or another spec's search of 50003.
  const inserted = []
  const insert = async (application) => {
    const id = await insertApplicationOfType(rows.Accreditation.id, application)
    inserted.push(id)
    return id
  }

  const mine = (all) => {
    const own = new Set(Object.values(rows).map((row) => row.id))
    return all.filter((row) => own.has(row.id)).map((row) => row.id)
  }

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)

    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    await OperatorPage.open()
    await OperatorPage.navigateToReaccreditationPlastic()
    const { organisationId, applicationId } =
      await submitApplicationForYear(year)
    const { applicationReference } = await getApplication(
      organisationId,
      applicationId
    )
    expect(applicationReference).toEqual(expect.any(String))

    const accreditation = await search({
      applicationType: 'Accreditation',
      year
    })
    expect(accreditation.status).toBe(200)
    expect(accreditation.body.totalItems).toBe(1)
    rows.Accreditation = accreditation.body.items[0]
    expect(rows.Accreditation.applicationReference).toBe(applicationReference)

    // One at a time, so each was changed after the one before.
    for (const [i, { applicationType, status }] of INSERTED.entries()) {
      const id = await insert({
        applicationType,
        applicationReference: `${referenceStem}-${i + 1}`,
        status
      })
      const found = await search({ q: id, searchFields: 'id' })
      expect(found.status).toBe(200)
      expect(found.body.totalItems).toBe(1)
      rows[applicationType] = found.body.items[0]
    }
  })

  after(async () => {
    try {
      if (inserted.length > 0) {
        await deleteApplicationVersions(inserted)
      }
    } finally {
      await LoginPage.signOut()
    }
  })

  describe('each row (AC05)', () => {
    it('shows the application type as well as its reference, status, organisation (name and number) and last changed date', () => {
      for (const [i, { applicationType, status }] of INSERTED.entries()) {
        expect(rows[applicationType]).toEqual({
          id: expect.stringMatching(OBJECT_ID),
          applicationType,
          applicationReference: `${referenceStem}-${i + 1}`,
          // Only an Accreditation application has an accreditation number
          // and year.
          accreditationNumber: null,
          status,
          year: null,
          // The Accreditation application's, whose envelope it copies,
          // joined in from registrations and organisations as for it.
          registrationId: rows.Accreditation.registrationId,
          registrationNumber: rows.Accreditation.registrationNumber,
          material: 'Plastic',
          nation: rows.Accreditation.nation,
          organisation: {
            id: expect.stringMatching(OBJECT_ID),
            name: expect.any(String),
            number: 50003
          },
          updatedAt: expect.stringMatching(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
          )
        })
        expect(rows[applicationType].organisation).toEqual(
          rows.Accreditation.organisation
        )
      }

      expect(rows.Accreditation).toEqual(
        expect.objectContaining({
          applicationType: 'Accreditation',
          status: 'Submitted',
          year: Number(year),
          material: 'Plastic',
          organisation: rows.OrsChange.organisation
        })
      )
    })

    it('lists the rows with the most recently changed first', async () => {
      const all = await searchAll({
        q: rows.Accreditation.registrationNumber,
        searchFields: 'registrationNumber'
      })

      expect(mine(all)).toEqual(newestFirst())
      const changed = all.map((row) => Date.parse(row.updatedAt))
      expect(changed).toEqual([...changed].sort((a, b) => b - a))
    })
  })

  describe('the application type filter (AC01)', () => {
    it('lists applications of every type when no type is selected, and the same when all five are', async () => {
      const params = {
        q: String(rows.Accreditation.organisation.number),
        searchFields: 'organisationNumber'
      }
      const none = await searchAll(params)
      const all = await searchAll({
        ...params,
        applicationType: APPLICATION_TYPES
      })

      expect(mine(none)).toEqual(newestFirst())
      expect(mine(all)).toEqual(newestFirst())
    })

    for (const selected of [
      ['OrsChange'],
      ['TonnageChange', 'AnnualCharge'],
      ['Accreditation', 'NewRegistration'],
      ['OrsChange', 'TonnageChange', 'NewRegistration', 'AnnualCharge']
    ]) {
      it(`lists applications of any of the types selected, and no other: ${selected.join(', ')}`, async () => {
        const all = await searchAll({
          q: rows.Accreditation.registrationNumber,
          searchFields: 'registrationNumber',
          applicationType: selected
        })

        expect(mine(all)).toEqual(
          newestFirst().filter((id) =>
            selected.some((type) => rows[type].id === id)
          )
        )
        for (const row of all) {
          expect(selected).toContain(row.applicationType)
        }
      })
    }

    it('narrows a search by reference to the types selected', async () => {
      const ors = await search({
        q: rows.OrsChange.applicationReference,
        applicationType: 'OrsChange'
      })
      expect(ors.body.items).toEqual([rows.OrsChange])

      const otherType = await search({
        q: rows.OrsChange.applicationReference,
        applicationType: ['Accreditation', 'TonnageChange']
      })
      expect(otherType.status).toBe(200)
      expect(otherType.body.totalItems).toBe(0)
    })

    it('answers 400 invalid_application_type for a value that is not a type name', async () => {
      for (const applicationType of [
        'ORS change',
        'orsChange',
        'Reapply',
        'Legacy'
      ]) {
        expectProblem(
          await search({ applicationType }),
          400,
          'invalid_application_type',
          INVALID_APPLICATION_TYPE
        )
      }
      expectProblem(
        await search({ applicationType: ['Accreditation', 'Tonnage'] }),
        400,
        'invalid_application_type',
        INVALID_APPLICATION_TYPE
      )
    })
  })

  describe('the accreditation year filter (AC03)', () => {
    it('filters by year when Accreditation is the only type selected', async () => {
      const response = await search({ applicationType: 'Accreditation', year })
      expect(response.status).toBe(200)
      expect(response.body.items).toEqual([rows.Accreditation])

      // The same type twice is still Accreditation alone.
      const twice = await search({
        applicationType: ['Accreditation', 'Accreditation'],
        year
      })
      expect(twice.body.items).toEqual([rows.Accreditation])
    })

    it('answers 400 year_needs_accreditation_only for a year with no type, another type, or Accreditation and another, rather than drop the applications it does not apply to', async () => {
      for (const applicationType of [
        undefined,
        'AnnualCharge',
        ['Accreditation', 'OrsChange'],
        APPLICATION_TYPES
      ]) {
        expectProblem(
          await search(applicationType ? { applicationType, year } : { year }),
          400,
          'year_needs_accreditation_only',
          YEAR_NEEDS_ACCREDITATION_ONLY
        )
      }
    })

    it('still answers 400 invalid_year for a year that is not one, whatever the types', async () => {
      expectProblem(await search({ year: 'abc' }), 400, 'invalid_year')
    })

    it('applies the status, material and nation filters to every type, so none is dropped', async () => {
      const params = {
        q: rows.Accreditation.registrationNumber,
        searchFields: 'registrationNumber'
      }

      const byStatus = await searchAll({
        ...params,
        status: ['Submitted', 'AwaitingDecision']
      })
      expect(mine(byStatus)).toEqual([
        rows.AnnualCharge.id,
        rows.OrsChange.id,
        rows.Accreditation.id
      ])

      const byRegistration = await searchAll({
        ...params,
        material: 'Plastic',
        nation: rows.Accreditation.nation
      })
      expect(mine(byRegistration)).toEqual(newestFirst())
    })
  })

  describe('an application not yet linked to a registration (AC03)', () => {
    // A stem of its own, not under referenceStem, so the searches by part of
    // a reference still find only the rows the spec lists.
    const applicationReference = `RA824U-${randomUUID().slice(0, 8)}`
    // Narrowed to its own reference, so no other row is in the way.
    const byReference = {
      q: applicationReference,
      searchFields: 'applicationReference'
    }
    let id

    before(async () => {
      // An annual charge application whose registration is not migrated
      // yet, so not linked to it.
      id = await insert({
        applicationType: 'AnnualCharge',
        applicationReference,
        status: 'Submitted'
      })
      await unlinkApplicationFromRegistration(id)

      const found = await search(byReference)
      expect(found.status).toBe(200)
      expect(ids(found)).toEqual([id])
      expect(found.body.items[0].registrationId).toBeNull()
    })

    it('is found by a material of Not known, by a nation of Not known, and by both', async () => {
      for (const filter of [
        { material: 'NotKnown' },
        { nation: 'NotKnown' },
        { material: 'NotKnown', nation: 'NotKnown' }
      ]) {
        const response = await search({ ...byReference, ...filter })
        expect(response.status).toBe(200)
        expect(ids(response)).toEqual([id])
      }
    })

    it('is found when Not known is selected along with a real material or nation, as are the applications with that material or nation', async () => {
      for (const filter of [
        { material: [rows.Accreditation.material, 'NotKnown'] },
        { nation: [rows.Accreditation.nation, 'NotKnown'] }
      ]) {
        const response = await search({ ...byReference, ...filter })
        expect(response.status).toBe(200)
        expect(ids(response)).toEqual([id])

        // Across organisation 50003, whose number it keeps: it and this
        // spec's linked applications are all among the rows, so Not known
        // adds to the real value rather than replacing it.
        const all = await searchAll({
          q: String(rows.Accreditation.organisation.number),
          searchFields: 'organisationNumber',
          ...filter
        })
        expect(all.map((row) => row.id)).toEqual(
          expect.arrayContaining([id, ...newestFirst()])
        )
      }
    })

    it("is not found by a real material or nation alone, since they are its registration's", async () => {
      for (const filter of [
        { material: rows.Accreditation.material },
        { nation: rows.Accreditation.nation }
      ]) {
        const response = await search({ ...byReference, ...filter })
        expect(response.status).toBe(200)
        expect(response.body.totalItems).toBe(0)
      }
    })

    it('is a value of the applications search alone: the registrations search answers 400 invalid_material for it', async () => {
      expectProblem(
        await searchOperatorJourney('registrations', { material: 'NotKnown' }),
        400,
        'invalid_material'
      )
    })
  })

  describe('searching by reference (AC04)', () => {
    it('finds each application by its exact reference, whatever its type', async () => {
      for (const type of APPLICATION_TYPES) {
        const response = await search({
          q: rows[type].applicationReference,
          searchFields: 'applicationReference'
        })
        expect(response.status).toBe(200)
        expect(response.body.items).toEqual([rows[type]])
      }
    })

    it('finds the applications of every type by part of a reference', async () => {
      const response = await search({
        q: referenceStem.toLowerCase(),
        searchFields: 'applicationReference',
        applicationType: APPLICATION_TYPES
      })
      expect(ids(response)).toEqual(newestFirst().slice(0, INSERTED.length))
    })

    it('finds the applications of every selected type by their registration number', async () => {
      const all = await searchAll({
        q: rows.Accreditation.registrationNumber,
        searchFields: 'registrationNumber',
        applicationType: APPLICATION_TYPES
      })
      expect(mine(all)).toEqual(newestFirst())
      for (const row of all) {
        expect(row.registrationNumber).toBe(
          rows.Accreditation.registrationNumber
        )
      }
    })

    it('finds the applications of every selected type by their organisation number', async () => {
      const all = await searchAll({
        q: String(rows.Accreditation.organisation.number),
        searchFields: 'organisationNumber',
        applicationType: APPLICATION_TYPES
      })
      expect(mine(all)).toEqual(newestFirst())
      for (const row of all) {
        expect(row.organisation.number).toBe(
          rows.Accreditation.organisation.number
        )
      }
    })
  })

  describe('the record routes', () => {
    it('lists the versions of an application of any type, and reads each as stored', async () => {
      for (const { applicationType } of INSERTED) {
        const { id } = rows[applicationType]
        const versions = await getOperatorJourneyVersions('applications', id)
        expect(versions.status).toBe(200)
        expect(versions.body.entityId).toBe(id)
        expect(versions.body.totalVersions).toBe(1)
        expect(versions.body.items).toEqual([
          expect.objectContaining({
            version: 1,
            isCurrent: true,
            status: rows[applicationType].status
          })
        ])

        const document = await getOperatorJourneyRecord(
          'applications',
          versions.body.items[0].id
        )
        expect(document.status).toBe(200)
        expect(document.body.entityId).toEqual({ $oid: id })
        expect(document.body.applicationType).toBe(applicationType)
        expect(document.body.details._t).toBe(applicationType)
      }
    })
  })

  describe('the old accreditation-applications path', () => {
    it('is gone: search, read by id and versions answer 404', async () => {
      const { id } = rows.Accreditation
      for (const path of [
        '/admin/operator-journey/accreditation-applications',
        `/admin/operator-journey/accreditation-applications/${id}`,
        `/admin/operator-journey/accreditation-applications/${id}/versions`
      ]) {
        expect((await getAdminApi(path)).status).toBe(404)
      }
    })
  })
})
