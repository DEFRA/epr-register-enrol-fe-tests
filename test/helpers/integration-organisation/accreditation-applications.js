import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A flat file of every accreditation application an integrated run has
// submitted on an organisation it seeded for the purpose, one JSON object per
// line: which organisation, which Defra ID user and Defra organisation it was
// made as, and the application's id and reference. Unlike
// created-organisations.jsonl nothing ever removes a line, so it stays a log
// of what was submitted after the organisation itself has been deleted.

export const ACCREDITATION_APPLICATIONS_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.integration/accreditation-applications.jsonl'
)

/**
 * @typedef {object} AccreditationApplication
 * @property {number} orgId
 * @property {string} organisationId the organisation's id (not its orgId)
 * @property {string} defraIdEmail the Defra ID user the application was made as
 * @property {string} defraIdUserId the Re-Ex Defra ID stub's id for that user
 * @property {{id: string, name: string}} defraOrganisation the Defra ID
 *   organisation the organisation is linked to
 * @property {string} wasteProcessingType
 * @property {string} material
 * @property {string} registrationNumber
 * @property {string} applicationId
 * @property {string} applicationReference
 * @property {string} [spec] the integration spec that applied, e.g.
 *   'tonnage-upgrade', so a retry of it can tell its own applications from
 *   another spec's
 */

/** @param {AccreditationApplication} application */
export function recordAccreditationApplication(application) {
  mkdirSync(dirname(ACCREDITATION_APPLICATIONS_FILE), { recursive: true })
  appendFileSync(
    ACCREDITATION_APPLICATIONS_FILE,
    `${JSON.stringify({
      ...application,
      environment: process.env.ENVIRONMENT,
      submittedAt: new Date().toISOString()
    })}\n`
  )
}

/**
 * The applications recorded on the organisation (its id, not its orgId) since
 * the run started (INTEGRATION_RUN_STARTED_AT, which onPrepare sets), retries
 * included.
 *
 * @param {string} organisationId
 * @returns {AccreditationApplication[]}
 */
export function applicationsThisRun(organisationId) {
  const startedAt = process.env.INTEGRATION_RUN_STARTED_AT
  if (!startedAt) {
    throw new Error(
      'INTEGRATION_RUN_STARTED_AT is not set: run through wdio.conf.js or wdio.integration.conf.js, whose onPrepare sets it'
    )
  }
  if (!existsSync(ACCREDITATION_APPLICATIONS_FILE)) {
    return []
  }
  return readFileSync(ACCREDITATION_APPLICATIONS_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(
      (application) =>
        application.organisationId === organisationId &&
        application.submittedAt >= startedAt
    )
}

// A glass registration is recorded by its recycling process (glass_re_melt,
// glass_other): both are glass.
export const materialOf = (recorded) =>
  recorded.startsWith('glass') ? 'glass' : recorded

// An application's registration: its waste processing type and material. A
// reprocessor and an exporter registration of one material are different
// registrations, each with its own accreditation.
export const registrationKey = ({ wasteProcessingType, material }) =>
  `${wasteProcessingType} ${materialOf(material)}`

/**
 * The materials of `wasteProcessingType` applied for on the organisation so
 * far this run by any spec but `exceptSpec`, so a spec can choose one no
 * other spec has used. Its own (from an earlier attempt, as wdio retries a
 * failed spec file from the start) are left out, for it to reuse.
 *
 * @param {string} organisationId
 * @param {{wasteProcessingType: string, exceptSpec?: string}} options
 * @returns {Set<string>}
 */
export function materialsAppliedForThisRun(
  organisationId,
  { wasteProcessingType, exceptSpec }
) {
  return new Set(
    applicationsThisRun(organisationId)
      .filter(
        (application) =>
          application.wasteProcessingType === wasteProcessingType &&
          (!exceptSpec || application.spec !== exceptSpec)
      )
      .map(({ material }) => materialOf(material))
  )
}

/**
 * The materials of `wasteProcessingType` that `spec` itself applied for on
 * the organisation this run: on a retry, what its earlier attempt submitted.
 *
 * @param {string} organisationId
 * @param {{wasteProcessingType: string, spec: string}} options
 * @returns {Set<string>}
 */
export function ownMaterialsThisRun(
  organisationId,
  { wasteProcessingType, spec }
) {
  return new Set(
    applicationsThisRun(organisationId)
      .filter(
        (application) =>
          application.wasteProcessingType === wasteProcessingType &&
          application.spec === spec
      )
      .map(({ material }) => materialOf(material))
  )
}
