import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'

import { getAccreditationApi } from '../helpers/accreditation-api.js'
import { assertSummary } from './shapes.js'
import {
  assertProblem,
  loadApiContext,
  notConfigured,
  year
} from './support.js'

// RA-778: GET /v2/accreditations/fetch, for a client that reads every
// accreditation. It pages by cursor (page[size], links.next) with JSON:API's
// filter parameters, takes no sort, and returns the same records as the /v1
// search.

const FETCH = '/v2/accreditations/fetch'
// The largest batch fetch takes.
const MAX_FETCH_SIZE = 500
const DEFAULT_SIZE = 20
// A walk longer than this is not ending.
const MAX_BATCHES = 1000

async function getBatch(path) {
  const { status, body } = await getAccreditationApi(path)
  assert.equal(status, 200, `GET ${path}: ${JSON.stringify(body)}`)
  assert.deepEqual(Object.keys(body), ['data', 'links', 'meta'], path)
  return body
}

// Follows links.next, as given, until it is null.
async function walk(path) {
  const batches = []
  let next = path
  while (next) {
    assert.ok(batches.length < MAX_BATCHES, `${path}: the walk does not end`)
    const batch = await getBatch(next)
    batches.push(batch)
    next = batch.links.next
  }
  return batches
}

const recordsOf = (batches) => batches.flatMap(({ data }) => data)

const numbersOf = (records) =>
  records.map(({ accreditationNumber }) => accreditationNumber)

const byNumber = (records) =>
  [...records].sort((a, b) =>
    a.accreditationNumber.localeCompare(b.accreditationNumber)
  )

describe('Accreditation API: v2 fetch', { skip: notConfigured }, () => {
  let served
  let organisationFilter

  before(async () => {
    const context = await loadApiContext()
    served = context.served
    organisationFilter =
      `filter[accreditationYear]=${year}` +
      `&filter[organisationNumber]=${context.organisation.orgId}`
  })

  it('returns what the v1 search does, one batch at a time, each once', async () => {
    assert.ok(served.length > 0, 'the organisation has nothing granted')

    const batches = await walk(`${FETCH}?${organisationFilter}&page[size]=1`)

    for (const batch of batches) {
      assert.ok(batch.data.length <= 1)
      assert.equal(batch.meta.page.size, 1)
    }
    const records = recordsOf(batches)
    assert.equal(new Set(numbersOf(records)).size, records.length)
    records.forEach(assertSummary)
    assert.deepEqual(byNumber(records), byNumber(served))
  })

  it('returns the same records in the same order on every walk', async () => {
    const path = `${FETCH}?${organisationFilter}&page[size]=1`

    const first = numbersOf(recordsOf(await walk(path)))
    const second = numbersOf(recordsOf(await walk(path)))

    assert.deepEqual(second, first)
  })

  it('reads every accreditation, each once, with no filter', async () => {
    const records = recordsOf(
      await walk(`${FETCH}?page[size]=${MAX_FETCH_SIZE}`)
    )

    // Keyed by more than the number: other teams' data can repeat a number.
    const keys = records.map(
      (r) =>
        `${r.organisationNumber}/${r.registrationNumber}/${r.accreditationYear}/${r.accreditationNumber}`
    )
    assert.equal(new Set(keys).size, keys.length)
    const numbers = new Set(numbersOf(records))
    for (const { accreditationNumber } of served) {
      assert.ok(numbers.has(accreditationNumber), accreditationNumber)
    }
  })

  it(`defaults to batches of ${DEFAULT_SIZE}, and gives its own address`, async () => {
    const { data, links, meta } = await getBatch(FETCH)

    assert.equal(meta.page.size, DEFAULT_SIZE)
    assert.ok(data.length <= DEFAULT_SIZE)
    assert.equal(links.self, FETCH)
  })

  it('filters by registration number', async () => {
    const [{ registrationNumber, accreditationNumber }] = served

    const records = recordsOf(
      await walk(
        `${FETCH}?${organisationFilter}&filter[registrationNumber]=${registrationNumber}`
      )
    )

    assert.deepEqual(numbersOf(records), [accreditationNumber])
  })

  it('filters by status, matching any of the values given', async () => {
    const records = recordsOf(
      await walk(
        `${FETCH}?${organisationFilter}&filter[latestStatus.status]=approved,suspended`
      )
    )

    assert.deepEqual(byNumber(records), byNumber(served))
  })

  it('answers a filter that matches nothing with an empty batch and no next', async () => {
    const { data, links } = await getBatch(
      `${FETCH}?${organisationFilter}&filter[latestStatus.status]=suspended`
    )

    assert.deepEqual(data, [])
    assert.equal(links.next, null)
  })

  for (const [what, query, code] of [
    ['a sort', 'sort=accreditationNumber', 'sort_not_supported'],
    ['a v1 filter name', `year=${year}`, 'unknown_parameter'],
    ['a v1 page size', 'limit=500', 'unknown_parameter'],
    ['a page number', 'page[number]=2', 'unknown_parameter'],
    ['a size over the maximum', 'page[size]=501', 'invalid_paging'],
    ['a size of 0', 'page[size]=0', 'invalid_paging'],
    ['a cursor it did not issue', 'page[after]=nonsense', 'invalid_cursor'],
    ['a bad year', 'filter[accreditationYear]=26', 'invalid_year'],
    ['a bad status', 'filter[latestStatus.status]=granted', 'invalid_status']
  ]) {
    it(`answers 400 ${code} for ${what}`, async () => {
      assertProblem(await getAccreditationApi(`${FETCH}?${query}`), 400, code)
    })
  }

  it('answers 400 invalid_cursor for a cursor sent with other filters', async (t) => {
    if (served.length < 2) {
      t.skip('needs two accreditations to have a next batch')
      return
    }
    const { links } = await getBatch(
      `${FETCH}?${organisationFilter}&page[size]=1`
    )
    const cursor = links.next.split('page[after]=')[1]

    assertProblem(
      await getAccreditationApi(`${FETCH}?page[after]=${cursor}`),
      400,
      'invalid_cursor'
    )
  })

  it('answers 401 missing_header with no auth headers', async () => {
    assertProblem(
      await getAccreditationApi(FETCH, { signed: false }),
      401,
      'missing_header'
    )
  })
})
