import { randomBytes } from 'node:crypto'

import { expect } from '@wdio/globals'
import { request } from 'undici'

import { adminApiClient, backendUrl } from '../config.js'
import { serviceClientHeaders } from './service-client-signing.js'

// RA-751: direct calls to epr-register-enrol-backend's /admin API, the
// read-only API the internal Admin UI (epr-register-enrol-admin) reads
// through, signed as one of the service clients this suite's compose stack
// registers on the backend (test/config.js reads their ids and secrets from
// the environment).
//
// Only usable against this repo's docker-compose sandbox: a deployed
// environment's admin secret is a CDP secret this suite does not hold, so
// specs that use this are @docker-only.

async function adminApiRequest(method, path, { client = adminApiClient() }) {
  const { statusCode, headers, body } = await request(`${backendUrl}${path}`, {
    method,
    headers: client ? serviceClientHeaders(client) : {}
  })
  const text = await body.text()
  return {
    status: statusCode,
    contentType: String(headers['content-type']),
    retryAfter: headers['retry-after'],
    body: text ? JSON.parse(text) : null
  }
}

/**
 * GETs a path on the backend's /admin API.
 *
 * @param {string} path e.g. /admin/accreditation-application-statuses?workItemId=...
 * @param {object} [options]
 * @param {{ clientId: string, secret: string } | null} [options.client] the
 *   client to sign as (default the admin client); null sends it unsigned
 * @returns {Promise<{status: number, contentType: string, retryAfter: string | undefined, body: any}>}
 */
export const getAdminApi = (path, options = {}) =>
  adminApiRequest('GET', path, options)

/**
 * RA-754: POSTs to a path on the backend's /admin API, which has no POST
 * route: for a spec that checks it answers 405.
 *
 * @param {string} path
 * @param {object} [options] as getAdminApi
 */
export const postAdminApi = (path, options = {}) =>
  adminApiRequest('POST', path, options)

/**
 * Asserts an /admin response is an application/problem+json error.
 *
 * @param {Awaited<ReturnType<typeof getAdminApi>>} response
 * @param {number} status
 * @param {string} code
 * @param {string} [detail] the exact text, or omitted where only its presence
 *   is asserted (a problem that is not the route's own, such as the
 *   service-client authentication in front of /admin, or one whose wording
 *   the spec does not pin)
 */
export function expectProblem(response, status, code, detail) {
  expect(response.status).toBe(status)
  expect(response.contentType).toContain('application/problem+json')
  expect(response.body.code).toBe(code)
  if (detail) {
    expect(response.body.detail).toBe(detail)
  } else {
    expect(response.body.detail).toBeTruthy()
  }
}

/**
 * GETs the Legacy accreditation application status of each case management
 * work item, in one batch.
 *
 * @param {string[]} workItemIds
 * @param {object} [options] as getAdminApi
 */
export function getLegacyApplicationStatuses(workItemIds, options) {
  const query = new URLSearchParams(
    workItemIds.map((workItemId) => ['workItemId', workItemId])
  )
  return getAdminApi(
    `/admin/accreditation-application-statuses?${query}`,
    options
  )
}

/**
 * GETs the table of which application status each case management push sets.
 *
 * @param {object} [options] as getAdminApi
 */
export const getCaseManagementStatusMapping = (options) =>
  getAdminApi('/admin/case-management-status-mapping', options)

/**
 * RA-753: the Operator journey record types the Admin UI searches, each read
 * from its own domain model collection under /admin/operator-journey/.
 * RA-824: `applications` is every application type, Accreditation or not.
 */
export const OPERATOR_JOURNEY_RECORD_TYPES = [
  'accreditations',
  'applications',
  'registrations',
  'organisations',
  'overseas-sites'
]

/**
 * RA-824: the application types the applications record type holds, as the
 * applicationType filter takes them: the backend's ApplicationType names.
 */
export const APPLICATION_TYPES = [
  'Accreditation',
  'OrsChange',
  'TonnageChange',
  'NewRegistration',
  'AnnualCharge'
]

/**
 * RA-753: searches one Operator journey record type.
 *
 * @param {string} type one of OPERATOR_JOURNEY_RECORD_TYPES
 * @param {Record<string, string | number | boolean | Array<string | number | boolean>>} [params]
 *   q, searchFields, the type's filters, pageNumber and limit; an array
 *   sends that parameter once per value
 * @param {object} [options] as getAdminApi
 */
export function searchOperatorJourney(type, params = {}, options) {
  if (!OPERATOR_JOURNEY_RECORD_TYPES.includes(type)) {
    throw new Error(`${type} is not an Operator journey record type`)
  }
  return getAdminApi(
    `/admin/operator-journey/${type}?${searchQuery(params)}`,
    options
  )
}

// A search's query string: an array sends that parameter once per value.
const searchQuery = (params) =>
  new URLSearchParams(
    Object.entries(params).flatMap(([name, value]) =>
      [value].flat().map((each) => [name, String(each)])
    )
  )

/**
 * RA-753: the countries current overseas sites hold, for the country filter.
 *
 * @param {object} [options] as getAdminApi
 */
export const getOverseasSiteCountries = (options) =>
  getAdminApi('/admin/operator-journey/overseas-site-countries', options)

/**
 * RA-754: the Operator journey record types that are versioned, each with a
 * `*Versions` collection. Organisations are overwritten in place, so they have
 * no versions.
 */
export const VERSIONED_RECORD_TYPES = OPERATOR_JOURNEY_RECORD_TYPES.filter(
  (type) => type !== 'organisations'
)

/**
 * RA-754: a well-formed record id (24 hex characters) that no record has.
 */
export const unknownObjectId = () => randomBytes(12).toString('hex')

/**
 * RA-754: lists every version of a record, newest first.
 *
 * @param {string} type one of VERSIONED_RECORD_TYPES, or 'organisations' to
 *   ask the route that always answers 404 not_versioned
 * @param {string} entityId the record's stable id: the `id` of a search row
 * @param {object} [options] as getAdminApi
 */
export function getOperatorJourneyVersions(type, entityId, options) {
  return getAdminApi(
    `/admin/operator-journey/${type}/${entityId}/versions`,
    options
  )
}

/**
 * RA-754: reads one stored document, as relaxed extended JSON, by its Mongo
 * `_id`: a version's `id` from the versions list, or an organisation's.
 *
 * @param {string} type one of OPERATOR_JOURNEY_RECORD_TYPES
 * @param {string} id
 * @param {object} [options] as getAdminApi
 */
export function getOperatorJourneyRecord(type, id, options) {
  return getAdminApi(`/admin/operator-journey/${type}/${id}`, options)
}

/**
 * RA-823: searches the conflicts the Operator journey migration recorded.
 *
 * @param {Record<string, string | number | Array<string | number>>} [params]
 *   q, searchFields, kind, pageNumber and limit; an array sends that
 *   parameter once per value
 * @param {object} [options] as getAdminApi
 */
export const searchMigrationConflicts = (params = {}, options) =>
  getAdminApi(
    `/admin/operator-journey/migration-conflicts?${searchQuery(params)}`,
    options
  )

/**
 * RA-823: reads one migration conflict, as relaxed extended JSON, by its id.
 *
 * @param {string} id
 * @param {object} [options] as getAdminApi
 */
export const getMigrationConflict = (id, options) =>
  getAdminApi(`/admin/operator-journey/migration-conflicts/${id}`, options)
