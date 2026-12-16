import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { browser } from '@wdio/globals'

import { getAccreditationChanges } from './case-management.js'
import { docker, mongosh as mongoshVia, OPERATOR_DATABASE } from './docker.js'

/**
 * Helpers for the @monorepo specs (test/specs/monorepo), which run from this
 * machine against the DEFRA/epr-register-enrol monorepo's local stack
 * (`docker compose up` at its root) rather than this repo's own sandbox:
 * the operator frontend on localhost:3000, its backend, and the real case
 * management services in place of the sandbox's stub. See wdio.monorepo.conf.js.
 */

export const MONOREPO_TAG = '@monorepo'

/**
 * Set by wdio.monorepo.conf.js, and only by it, for its workers. Not
 * ENVIRONMENT: wdio loads .env on every run, and a local .env commonly sets
 * ENVIRONMENT for the integration runs.
 */
export const MONOREPO_RUN_FLAG = 'MONOREPO_RUN'

/**
 * Skips the suite unless it was started by wdio.monorepo.conf.js (npm run
 * test:monorepo). The monorepo specs clear and submit applications through
 * the local stack's MongoDB and Docker, so must never run on a deployed
 * environment such as test - not even named directly with --spec under
 * another config, since the test image carries the whole test folder.
 * Register as the first `before` hook.
 *
 * @param {Mocha.Context} context the `this` of a `before` hook
 */
export function skipUnlessMonorepoRun(context) {
  if (process.env[MONOREPO_RUN_FLAG] !== 'true') {
    context.skip()
  }
}

/**
 * The stub organisations the specs apply for. Both are e2e test organisations
 * in the operator frontend's stub fixtures (src/server/common/stub-operator-orgs.js),
 * not the dev seed user's own organisation or the perf-test ones, so clearing
 * their applications loses nobody's manual work.
 */
export const MONOREPO_ORGS = {
  reprocessor: {
    organisationId: '50016',
    registrationId: 'aaa000000000000000050016',
    material: 'Plastic',
    name: 'Section Lock Test Recycling Ltd'
  },
  exporter: {
    organisationId: '50015',
    registrationId: 'aaa000000000000000050015',
    material: 'Plastic',
    name: 'Exporter Accreditation Test Exports Ltd'
  }
}

export const CASE_MANAGEMENT_DATABASE = 'epr-register-case-management'

/**
 * The references case management gives an ORS in-year change and a
 * submission. RA-497: an in-year change reference's sequence is always 4
 * digits (case management pads and wraps it). The submission sequence is 4
 * digits or more.
 */
export const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{4}$/
export const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/

/**
 * The monorepo's MongoDB container: the compose service named mongodb that
 * publishes 27017 on this machine (this repo's sandbox keeps its MongoDB
 * unpublished, so it never matches). MONOREPO_MONGO_CONTAINER overrides it.
 * Looked up once per worker.
 */
let container

async function mongoContainer() {
  container ??= await findMongoContainer()
  return container
}

async function findMongoContainer() {
  if (process.env.MONOREPO_MONGO_CONTAINER) {
    return process.env.MONOREPO_MONGO_CONTAINER
  }

  const ids = (
    await docker([
      'ps',
      '--quiet',
      '--filter',
      'label=com.docker.compose.service=mongodb',
      '--filter',
      'publish=27017'
    ])
  )
    .split('\n')
    .filter(Boolean)

  if (ids.length !== 1) {
    throw new Error(
      `Expected one running MongoDB container publishing 27017 (the monorepo's), found ${ids.length}. ` +
        'Start the monorepo stack, or set MONOREPO_MONGO_CONTAINER.'
    )
  }
  return ids[0]
}

/**
 * Runs a mongosh script in the monorepo's MongoDB container and returns what
 * it prints as JSON.
 *
 * @param {string} script must end by printing one JSON value
 */
async function mongosh(script) {
  return mongoshVia(['exec', await mongoContainer()], script)
}

/**
 * Deletes every accreditation application the organisation has for the
 * registration, and the case management work items raised for it, so the
 * journey starts from Not started. Visiting the accreditation page afterwards
 * creates a fresh application.
 *
 * @param {{ organisationId: string, registrationId: string }} org
 * @returns {Promise<{ applications: number, workItems: number }>} how many were deleted
 */
export async function clearApplications({ organisationId, registrationId }) {
  const filter = JSON.stringify({ organisationId, registrationId })
  const workItemFilter = JSON.stringify({
    'payload.operatorRegistrationId': registrationId
  })

  return mongosh(`
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications.deleteMany(${filter}).deletedCount
    const workItems = db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}')
      .workItems.deleteMany(${workItemFilter}).deletedCount
    print(JSON.stringify({ applications, workItems }))
  `)
}

/**
 * The case management work items raised for the registration.
 *
 * @param {{ registrationId: string }} org
 * @returns {Promise<Array<{ typeId: string, stateId: string, applicationReference: string }>>}
 */
export async function workItemsFor({ registrationId }) {
  const filter = JSON.stringify({
    'payload.operatorRegistrationId': registrationId
  })

  return mongosh(`
    print(JSON.stringify(
      db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}').workItems
        .find(${filter})
        .toArray()
        .map((w) => ({
          typeId: w.typeId,
          stateId: w.stateId,
          applicationReference: w.payload.applicationReference
        }))
    ))
  `)
}

/** The case management work item type an add-ORS change request raises. */
export const ADD_OVERSEAS_SITE_TYPE_ID = 'add-overseas-site'

// RA-682: ORS changes are add-ORS or ORS update work items. RA-782: a request
// holding both is sent as one submission, under the request's own id.
export const UPDATE_OVERSEAS_SITE_TYPE_ID = 'update-overseas-site'
// RA-659: a brand-new ORS added to a registration ("New registered ORS").
export const ADD_NEW_OVERSEAS_SITE_TYPE_ID = 'add-new-overseas-site'
// RA-676: withdrawing an accredited ORS from the accreditation.
export const WITHDRAW_OVERSEAS_SITE_TYPE_ID = 'withdraw-overseas-site'
const ORS_CHANGE_TYPE_IDS = [
  ADD_OVERSEAS_SITE_TYPE_ID,
  UPDATE_OVERSEAS_SITE_TYPE_ID,
  ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  WITHDRAW_OVERSEAS_SITE_TYPE_ID
]

/**
 * Deletes every in-year change request the organisation has, the add-ORS
 * and ORS update work items case management raised for them, and the
 * submissions those came in, so the organisation's ORSs can be added or
 * changed afresh.
 *
 * @param {{ organisationId: string }} org
 * @returns {Promise<{ changeRequests: number, workItems: number, submissions: number }>} how many were deleted
 */
export async function clearChangeRequests({ organisationId }) {
  const filter = JSON.stringify({ organisationId })
  const workItemFilter = JSON.stringify({
    typeId: { $in: ORS_CHANGE_TYPE_IDS },
    'payload.operatorOrganisationId': organisationId
  })

  return mongosh(`
    const changeRequests = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests.deleteMany(${filter}).deletedCount
    const caseManagement = db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}')
    const requestIds = caseManagement.workItems
      .distinct('payload.operatorRequestId', ${workItemFilter})
    const submissions = caseManagement.submissions
      .deleteMany({ _id: { $in: requestIds } }).deletedCount
    const workItems = caseManagement.workItems
      .deleteMany(${workItemFilter}).deletedCount
    print(JSON.stringify({ changeRequests, workItems, submissions }))
  `)
}

/**
 * RA-667: deletes only the organisation's change requests holding an ORS of
 * one of the names given, and the work items and submissions case management
 * raised for them, so a spec can run on an organisation whose dev-seeded
 * change requests other specs read (50021).
 *
 * @param {{ organisationId: string, siteNames: string[] }} options
 * @returns {Promise<{ changeRequests: number, workItems: number, submissions: number }>} how many were deleted
 */
export async function clearChangeRequestsForSites({
  organisationId,
  siteNames
}) {
  const filter = JSON.stringify({
    organisationId,
    'sites.siteName': { $in: siteNames }
  })
  const workItemFilter = JSON.stringify({
    typeId: { $in: ORS_CHANGE_TYPE_IDS },
    'payload.operatorOrganisationId': organisationId,
    'payload.site.siteName': { $in: siteNames }
  })

  return mongosh(`
    const changeRequests = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests.deleteMany(${filter}).deletedCount
    const caseManagement = db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}')
    const requestIds = caseManagement.workItems
      .distinct('payload.operatorRequestId', ${workItemFilter})
    const submissions = caseManagement.submissions
      .deleteMany({ _id: { $in: requestIds } }).deletedCount
    const workItems = caseManagement.workItems
      .deleteMany(${workItemFilter}).deletedCount
    print(JSON.stringify({ changeRequests, workItems, submissions }))
  `)
}

/**
 * RA-667: the status of the organisation's change request item for the ORS
 * of the name given, read from the operator backend's own store (a
 * registration-only organisation has no accreditation to read it through).
 *
 * @param {{ organisationId: string, siteName: string }} options
 * @returns {Promise<string | null>}
 */
export async function changeRequestItemStatusFor({ organisationId, siteName }) {
  const filter = JSON.stringify({ organisationId, 'sites.siteName': siteName })

  return mongosh(`
    const request = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests.findOne(${filter})
    // No optional-chained method call (request?.sites.find): mongosh's async
    // rewriter fails it with 'TypeError: "this" is null or not defined'.
    const sites = request ? request.sites : []
    const item = sites.find((s) => s.siteName === ${JSON.stringify(siteName)})
    print(JSON.stringify(item ? item.status : null))
  `)
}

/** An item no longer being decided: granted, refused or withdrawn. */
const FINAL_ITEM_STATUSES = ['Approved', 'Rejected', 'Withdrawn']

/**
 * RA-495: each submitted add-ORS item's case management work item id, by
 * site id, read from the operator backend's own store: the change requests
 * view does not show it, and case management's status pushes are keyed by it.
 * Only items still being decided, so a site requested again after a refusal
 * gives its new item's work item.
 *
 * @param {{ organisationId: string }} org
 * @returns {Promise<Record<string, string>>}
 */
export async function changeRequestWorkItemIdsFor({ organisationId }) {
  const filter = JSON.stringify({ organisationId, status: 'Submitted' })
  const final = JSON.stringify(FINAL_ITEM_STATUSES)

  return mongosh(`
    const ids = {}
    db.getSiblingDB('${OPERATOR_DATABASE}').accreditationChangeRequests
      .find(${filter})
      .forEach((r) => r.sites
        .filter((s) => s.caseManagementWorkItemId && !${final}.includes(s.status))
        .forEach((s) => { ids[s.siteId] = String(s.caseManagementWorkItemId) }))
    print(JSON.stringify(ids))
  `)
}

/**
 * RA-495: puts granted ORSs back to registered only, as the dev seed leaves
 * them, so a spec that grants one can run again:
 *
 * - on the organisation's accreditation applications, each site is no longer
 *   selected and has no validFrom, and (3bb.29) the answers a grant wrote
 *   from the request are cleared again for a site seeded without them;
 * - in the domain model, when dual-write is on (as on the monorepo stack;
 *   epr-register-enrol-bnb.29), each site's ORS versions and the
 *   Accreditation's are rolled back to before the first grant. Nothing there
 *   until the application has been migrated.
 *
 * The Accreditation holds every ORS's grant, so rolling it back un-grants
 * them all: pass every ORS a spec may have granted (for org 50019,
 * REGISTERED_ONLY_SITES in fixtures/in-year-change-org.js), or the
 * application and the model disagree. Anything unexpected in the model, or
 * any of the sites the two still disagree on, throws once the rollback has
 * run, listing each, so the spec that left it fails rather than a later one.
 *
 * @param {{ organisationId: string,
 *   sites: { siteId: number, unanswered?: string[] }[] }} org
 *   unanswered: the fields the seed leaves the site without (operationCodes,
 *   conditionsOfExport, coordinates, code1, repatriatedLoads, besEvidence),
 *   cleared again
 * @returns {Promise<{ applications: number, orsVersions: number,
 *   accreditationVersions: number }>} how many applications were changed and
 *   model versions deleted
 */
export async function unaccreditOverseasSites({ organisationId, sites }) {
  // Operation codes are an empty list when unanswered; the others are absent.
  const field = (name) => `overseasSites.sites.$[site].${name}`
  const updates = sites.map(({ siteId, unanswered = [] }) => ({
    siteId,
    update: {
      $set: {
        [field('selected')]: false,
        ...(unanswered.includes('operationCodes')
          ? { [field('operationCodes')]: [] }
          : {})
      },
      $unset: Object.fromEntries(
        [
          'validFrom',
          ...unanswered.filter((name) => name !== 'operationCodes')
        ].map((name) => [field(name), ''])
      )
    }
  }))

  const result = await mongosh(`
    const database = db.getSiblingDB('${OPERATOR_DATABASE}')
    const organisationId = ${JSON.stringify(organisationId)}
    const siteIds = ${JSON.stringify(sites.map((site) => site.siteId))}
    const asNumber = (v) => (typeof v?.toNumber === 'function' ? v.toNumber() : Number(v))
    ${ROLL_BACK_GRANTS}
    let applications = 0
    for (const { siteId, update } of ${JSON.stringify(updates)}) {
      applications += database.accreditationApplications
        .updateMany(
          { organisationId, 'overseasSites.sites.siteId': siteId },
          update,
          { arrayFilters: [{ 'site.siteId': siteId }] }
        )
        .modifiedCount
    }
    let orsVersions = 0
    let accreditationVersions = 0
    database.accreditationApplications
      .find({ organisationId, accreditationEntityId: { $exists: true } })
      .forEach((application) => {
        const reset = application.overseasSites.sites.filter((site) =>
          siteIds.includes(asNumber(site.siteId))
        )
        if (application.registrationEntityId) {
          for (const { orsId } of reset) {
            orsVersions += rollBackGrants(
              database.overseasSiteVersions,
              { registrationId: application.registrationEntityId, orsId },
              'ORS ' + orsId
            )
          }
        }
        accreditationVersions += rollBackGrants(
          database.accreditationVersions,
          { entityId: application.accreditationEntityId },
          'Accreditation'
        )
        // The application and the model must now agree on each site.
        const accreditation = database.accreditationVersions.findOne({
          entityId: application.accreditationEntityId,
          isCurrent: true
        })
        const entries = accreditation ? accreditation.accreditationOverseasSites || [] : []
        const after = database.accreditationApplications.findOne({ _id: application._id })
        for (const site of after.overseasSites.sites) {
          if (!siteIds.includes(asNumber(site.siteId)) || !site.overseasSiteEntityId) continue
          const inModel = entries.some((entry) =>
            String(entry.overseasSiteId) === String(site.overseasSiteEntityId)
          )
          if (inModel !== (site.selected === true)) {
            mismatches.push(
              'ORS ' + site.orsId + ' is ' + (site.selected ? '' : 'not ') +
                'selected on the application but ' + (inModel ? 'is' : 'is not') +
                ' on the Accreditation'
            )
          }
        }
      })
    print(JSON.stringify({ applications, orsVersions, accreditationVersions, mismatches }))
  `)
  const { mismatches, ...counts } = result
  if (mismatches.length > 0) {
    throw new Error(
      `unaccreditOverseasSites left org ${organisationId} with ${mismatches.length} mismatch(es) between the accreditation applications and the domain model, so later specs would start from stale grant state:\n  ${mismatches.join('\n  ')}`
    )
  }
  return counts
}

/**
 * RA-676: puts an accredited ORS in the state a granted withdrawal leaves it
 * in on the organisation's accreditation applications: no longer selected,
 * with the date it was withdrawn, and its BES evidence cleared, and everything
 * else (its answers, ids and, since RA-667, its interim sites) kept, so a spec
 * can add it again. Only the legacy application, which the pages read: the
 * domain model keeps the ORS accredited, as nothing granted a withdrawal
 * there. So a spec that does this must restore the site with
 * `resetOverseasSites`, which puts the application back from its snapshot,
 * and then the two agree again (epr-register-enrol-bnb.29).
 *
 * @param {{ organisationId: string, siteId: number, validTo?: string }} site
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function markOverseasSiteWithdrawn({
  organisationId,
  siteId,
  validTo = '2026-03-01T00:00:00.000Z'
}) {
  const filter = JSON.stringify({
    organisationId,
    'overseasSites.sites.siteId': siteId
  })

  // Per document, as the grant writes each. RA-667: the interim sites are
  // left alone.
  return mongosh(`
    const collection = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
    let applications = 0
    collection.find(${filter}).forEach((application) => {
      const site = application.overseasSites.sites.find(
        (candidate) => candidate.siteId === ${siteId}
      )
      site.selected = false
      delete site.besEvidence
      site.validTo = '${validTo}'
      applications += collection.updateOne(
        { _id: application._id },
        { $set: { 'overseasSites.sites': application.overseasSites.sites } }
      ).modifiedCount
    })
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-495 (3bb.38): gives an ORS on the organisation's accreditation
 * applications the BES evidence files named, Clean, as if uploaded on the
 * application, so a spec can check a change request's upload against the
 * files the site already holds. No names removes them again, as the dev seed
 * leaves the site. Only the legacy application.
 *
 * @param {{ organisationId: string, siteId: number, filenames?: string[] }} site
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function setOverseasSiteBesEvidence({
  organisationId,
  siteId,
  filenames = []
}) {
  const filter = JSON.stringify({
    organisationId,
    'overseasSites.sites.siteId': siteId
  })
  const field = 'overseasSites.sites.$[site].besEvidence'
  const update = JSON.stringify(
    filenames.length === 0
      ? { $unset: { [field]: '' } }
      : {
          $set: {
            [field]: {
              besEvidenceUploads: filenames.map((filename, index) => ({
                fileId: `e2e-held-${siteId}-${index + 1}`,
                filename,
                contentType: 'application/pdf',
                scanStatus: 'Clean',
                besEvidenceValidFromDate: '2026-01-01T00:00:00.000Z',
                besEvidenceExpiryDate: '2027-12-31T00:00:00.000Z',
                s3Key: `bes-evidence/e2e-held-${siteId}-${index + 1}`,
                s3Bucket: 'bes-evidence'
              })),
              doYouWantToUploadMoreEvidence: false
            }
          }
        }
  )
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return mongosh(`
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
      .updateMany(${filter}, ${update}, { arrayFilters: ${arrayFilters} })
      .modifiedCount
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-676: moves an ORS to a country outside the EU and OECD (or any country
 * named), so the add journey needs BES evidence for it. Only the legacy
 * application; `resetOverseasSites` puts the site back.
 *
 * @param {{ organisationId: string, siteId: number, country?: string, isEu?: boolean, isOecd?: boolean }} site
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function setOverseasSiteCountry({
  organisationId,
  siteId,
  country = 'India',
  isEu = false,
  isOecd = false,
  conditionsOfExport
}) {
  const filter = JSON.stringify({
    organisationId,
    'overseasSites.sites.siteId': siteId
  })
  const update = JSON.stringify({
    $set: {
      'overseasSites.sites.$[site].country': country,
      'overseasSites.sites.$[site].isEu': isEu,
      'overseasSites.sites.$[site].isOecd': isOecd,
      ...(conditionsOfExport === undefined
        ? {}
        : {
            'overseasSites.sites.$[site].conditionsOfExport': conditionsOfExport
          })
    }
  })
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return mongosh(`
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
      .updateMany(${filter}, ${update}, { arrayFilters: ${arrayFilters} })
      .modifiedCount
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-683: gives an ORS contact details as given, null for none, so a spec can
 * start from an ORS whose contact name, email and phone are blank. Only the
 * legacy application; `resetOverseasSites` puts the site back.
 *
 * @param {{ organisationId: string, siteId: number, contactName: string|null, contactEmail: string|null, contactPhone: string|null }} site
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function setOverseasSiteContact({
  organisationId,
  siteId,
  contactName,
  contactEmail,
  contactPhone
}) {
  const filter = JSON.stringify({
    organisationId,
    'overseasSites.sites.siteId': siteId
  })
  const update = JSON.stringify({
    $set: {
      'overseasSites.sites.$[site].contactName': contactName,
      'overseasSites.sites.$[site].contactEmail': contactEmail,
      'overseasSites.sites.$[site].contactPhone': contactPhone
    }
  })
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return mongosh(`
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
      .updateMany(${filter}, ${update}, { arrayFilters: ${arrayFilters} })
      .modifiedCount
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-667: gives an ORS on the organisation's accreditation applications the
 * interim sites given (each as the dev seed shapes one, with the mirrored
 * singular `interimSite`), so a spec can manage a registered ORS's interim
 * sites. Only the legacy application; `resetOverseasSites` puts the site back.
 *
 * @param {{ organisationId: string, siteId: number, interimSites: object[] }} site
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function setOverseasSiteInterimSites({
  organisationId,
  siteId,
  interimSites
}) {
  const filter = JSON.stringify({
    organisationId,
    'overseasSites.sites.siteId': siteId
  })
  const shaped = interimSites.map((interim) => ({
    isNewSite: false,
    statusHistory: [],
    ...interim
  }))
  const update = JSON.stringify({
    $set: {
      'overseasSites.sites.$[site].interimSites': shaped,
      ...(shaped.length > 0
        ? { 'overseasSites.sites.$[site].interimSite': shaped[0] }
        : {})
    },
    ...(shaped.length === 0
      ? { $unset: { 'overseasSites.sites.$[site].interimSite': '' } }
      : {})
  })
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return mongosh(`
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
      .updateMany(${filter}, ${update}, { arrayFilters: ${arrayFilters} })
      .modifiedCount
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-495 (3bb.48): gives the organisation's accreditation applications the
 * sampling plan files named, as if uploaded on the application, so a spec can
 * check a change request's BES upload against a name the operator frontend
 * cannot see. Only files this helper added are replaced; no names removes
 * them again. Only the legacy application.
 *
 * @param {{ organisationId: string, filenames?: string[] }} org
 * @returns {Promise<{ applications: number }>} how many were changed
 */
export async function setSamplingPlanFiles({ organisationId, filenames = [] }) {
  const filter = JSON.stringify({ organisationId })
  const pull = JSON.stringify({
    $pull: { 'samplingPlan.files': { fileId: { $regex: '^e2e-plan-' } } }
  })
  const push = JSON.stringify({
    $push: {
      'samplingPlan.files': {
        $each: filenames.map((filename, index) => ({
          fileId: `e2e-plan-${index + 1}`,
          filename,
          contentType: 'application/pdf',
          uploadedByUserId: 'e2e',
          s3Key: `sampling-plan/e2e-plan-${index + 1}`
        }))
      }
    }
  })

  return mongosh(`
    const collection = db.getSiblingDB('${OPERATOR_DATABASE}').accreditationApplications
    collection.updateMany(${filter}, ${pull})
    const applications = ${filenames.length} === 0
      ? 0
      : collection.updateMany(${filter}, ${push}).modifiedCount
    print(JSON.stringify({ applications }))
  `)
}

/**
 * RA-495 (3bb.49): completes a site on the organisation's in-progress change
 * request directly, with the answers given and Clean BES evidence files of
 * the names given, as a draft uploaded before the upload-time checks would
 * be. Skips the CDP uploader, so a spec can set up a draft the upload would
 * now refuse.
 *
 * @param {{ organisationId: string, siteId: number,
 *   answers: object, besFilenames: string[] }} site
 * @returns {Promise<{ changeRequests: number }>} how many were changed
 */
export async function setChangeRequestSite({
  organisationId,
  siteId,
  answers,
  besFilenames
}) {
  const filter = JSON.stringify({ organisationId, status: 'InProgress' })
  const update = JSON.stringify({
    $set: {
      'sites.$[site].answers': answers,
      'sites.$[site].besEvidence': {
        besEvidenceUploads: besFilenames.map((filename, index) => ({
          fileId: `e2e-request-${siteId}-${index + 1}`,
          filename,
          contentType: 'application/pdf',
          scanStatus: 'Clean',
          besEvidenceValidFromDate: '2026-01-01T00:00:00.000Z',
          besEvidenceExpiryDate: '2027-12-31T00:00:00.000Z',
          s3Key: `accreditation-changes/bes-evidence/e2e-request-${siteId}-${index + 1}`,
          s3Bucket: 'bes-evidence'
        })),
        doYouWantToUploadMoreEvidence: false
      }
    }
  })
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return mongosh(`
    const changeRequests = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests
      .updateMany(${filter}, ${update}, { arrayFilters: ${arrayFilters} })
      .modifiedCount
    print(JSON.stringify({ changeRequests }))
  `)
}

/**
 * The ORS work items case management raised for the organisation, one per
 * site: add-ORS and ORS update ones, or only those of the types given. Update
 * items carry what they propose; add-ORS ones the submission they came in.
 *
 * @param {{ organisationId: string, typeIds?: string[] }} org
 * @returns {Promise<Array<{ id: string, typeId: string, stateId: string,
 *   siteId: number, orsId: string, operatorRequestId: string,
 *   applicationReference: string, submissionReference: string,
 *   submissionSize: number, chargePence: number | null, selected: boolean | null,
 *   proposed: object | null, interimSiteChanges: string[],
 *   addedInterimSiteNames: Array<string | null> }>>}
 */
export async function orsWorkItemsFor({
  organisationId,
  typeIds = ORS_CHANGE_TYPE_IDS
}) {
  const filter = JSON.stringify({
    typeId: { $in: typeIds },
    'payload.operatorOrganisationId': organisationId
  })

  return mongosh(`
    print(JSON.stringify(
      db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}').workItems
        .find(${filter})
        .toArray()
        .map((w) => ({
          id: String(w._id),
          typeId: w.typeId,
          stateId: w.stateId,
          siteId: w.payload.site.siteId,
          orsId: w.payload.site.orsId,
          operatorRequestId: w.payload.operatorRequestId,
          applicationReference: w.payload.applicationReference,
          submissionReference: w.payload.submissionReference,
          submissionSize: w.payload.submissionSize,
          chargePence: w.payload.site.chargePence ?? null,
          selected: w.payload.site.selected ?? null,
          proposed: w.payload.site.proposed ?? null,
          interimSiteChanges: (w.payload.site.interimSiteChanges ?? []).map((c) => c.action),
          addedInterimSiteNames: (w.payload.site.interimSiteChanges ?? [])
            .filter((c) => c.action === 'add')
            .map((c) => c.proposed?.siteName ?? null)
        }))
    ))
  `)
}

/**
 * RA-782: the work item's status pushes to the operator backend, read from
 * case management's audit log: every `status-push*` entry (sent, skipped or
 * failed), oldest first, as { action, actionId, toStateId }.
 *
 * @param {string} workItemId
 * @returns {Promise<Array<{ action: string, actionId: string, toStateId: string }>>}
 */
export async function statusPushesFor(workItemId) {
  return mongosh(`
    const workItem = db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}').workItems
      .findOne({ _id: ${JSON.stringify(workItemId)} }, { auditLog: 1 })
    print(JSON.stringify(
      (workItem?.auditLog ?? [])
        .filter((e) => e.action.startsWith('status-push'))
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((e) => ({
          action: e.action,
          actionId: e.details?.actionId,
          toStateId: e.details?.toStateId
        }))
    ))
  `)
}

/**
 * Where `resetOverseasSites` keeps an organisation's ORS snapshot between
 * calls: outside the repo, and on disk rather than in memory, so a run that
 * is killed before its `after` hook leaves it for the next run to restore.
 * Each file is named after the MongoDB container and the applications it
 * holds sites from, so a snapshot left on one stack is never restored over
 * another. A reseed inside the same container keeps the seeded application
 * ids, so only the 24-hour limit guards against that case.
 */
const SNAPSHOT_DIRECTORY = path.join(os.tmpdir(), 'epr-register-enrol-fe-tests')

// A snapshot older than this is not restored: the stack may have been
// reseeded since, with fields the snapshot lacks.
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000

const snapshotPrefix = (organisationId, containerId) =>
  `ors-snapshot-${organisationId}-${containerId.slice(0, 12)}-`

const snapshotName = (organisationId, containerId, applicationIds) =>
  `${snapshotPrefix(organisationId, containerId)}${
    applicationIds.map((id) => id.replace(/[^\w-]/g, '_')).join('-') || 'none'
  }.json`

// Whether a file in SNAPSHOT_DIRECTORY is one of the organisation's
// snapshots, from any stack.
const isOrganisationSnapshot = (file, organisationId) =>
  file.startsWith(`ors-snapshot-${organisationId}-`)

/**
 * The full id of the monorepo's MongoDB container, which a recreated stack
 * does not share even when MONOREPO_MONGO_CONTAINER names it. Looked up once
 * per worker.
 */
let containerId

async function mongoContainerId() {
  containerId ??= (
    await docker(['inspect', '--format', '{{.Id}}', await mongoContainer()])
  ).trim()
  return containerId
}

function logSnapshot(organisationId, message) {
  process.stdout.write(`resetOverseasSites(${organisationId}): ${message}\n`)
}

/**
 * Deletes the organisation's snapshots that can never be restored on this
 * stack: one this stack left for applications it no longer has (reseeded),
 * and one another stack left over SNAPSHOT_MAX_AGE_MS ago. A newer one from another stack is left for it.
 *
 * @param {{ organisationId: string, containerId: string, keep: string }} args
 */
async function discardStaleSnapshots({ organisationId, containerId, keep }) {
  const files = await readdir(SNAPSHOT_DIRECTORY).catch(() => [])
  const thisStack = snapshotPrefix(organisationId, containerId)
  for (const file of files) {
    if (file === keep || !isOrganisationSnapshot(file, organisationId)) {
      continue
    }
    const full = path.join(SNAPSHOT_DIRECTORY, file)
    let reason
    if (file.startsWith(thisStack)) {
      reason = 'its applications are no longer on this stack'
    } else {
      const { mtimeMs } = await stat(full).catch(() => ({ mtimeMs: 0 }))
      if (Date.now() - mtimeMs > SNAPSHOT_MAX_AGE_MS) {
        reason = 'another stack left it over 24 hours ago'
      }
    }
    if (reason) {
      logSnapshot(organisationId, `deleting snapshot ${full}: ${reason}`)
      await rm(full, { force: true })
    }
  }
}

/**
 * The snapshot saved in the file, as an EJSON string, if it was taken on this
 * stack, of these applications, within SNAPSHOT_MAX_AGE_MS. Otherwise null,
 * and a file that fails those checks is deleted, saying why.
 *
 * @param {string} file
 * @param {{ organisationId: string, containerId: string,
 *   applicationIds: string[] }} expected
 * @returns {Promise<string | null>}
 */
async function readSavedSnapshot(file, expected) {
  const text = await readFile(file, 'utf8').catch(() => null)
  if (text === null) {
    return null
  }

  let saved
  try {
    saved = JSON.parse(text)
  } catch {
    saved = {}
  }
  const age = Date.now() - Date.parse(saved.takenAt)
  let reason
  if (typeof saved.snapshot !== 'string') {
    reason = 'it is not a snapshot this version of the suite wrote'
  } else if (saved.containerId !== expected.containerId) {
    reason = `it was taken on MongoDB container ${saved.containerId}, not ${expected.containerId}`
  } else if (
    saved.organisationId !== expected.organisationId ||
    JSON.stringify(saved.applicationIds) !==
      JSON.stringify(expected.applicationIds)
  ) {
    reason = `it holds applications ${saved.applicationIds}, not ${expected.applicationIds}`
  } else if (!(age >= 0 && age <= SNAPSHOT_MAX_AGE_MS)) {
    reason = `it was taken at ${saved.takenAt}, over 24 hours ago`
  }
  if (reason) {
    logSnapshot(
      expected.organisationId,
      `not restoring snapshot ${file}: ${reason}; taking a fresh one`
    )
    await rm(file, { force: true })
    return null
  }
  return saved.snapshot
}

/**
 * The versions a grant writes, in the domain model, are rolled back to the
 * one before the first grant. Mongosh source, for the reset script below:
 * `rollBackGrants(versions, filter, label)` deletes the entity's first
 * ChangeRequestGranted version and every version after it (a version written
 * on top of a grant carries the grant's changes), makes the version before
 * current again and returns how many it deleted. Anything unexpected (a
 * non-grant version on top of a grant, no version before the grant, not
 * exactly one current version, a current version that is itself a grant) is
 * pushed onto `mismatches` rather than skipped silently.
 */
const ROLL_BACK_GRANTS = `
  // RA-676: a withdrawal writes its own reason.
  const GRANTED = ['ChangeRequestGranted', 'ChangeRequestWithdrawalGranted']
  const mismatches = []
  function rollBackGrants(versions, filter, label) {
    let deleted = 0
    // Not migrated: nothing in the model to roll back.
    if (versions.countDocuments(filter) === 0) return 0
    const [firstGrant] = versions
      .find({ ...filter, 'lastChange.reason': { $in: GRANTED } })
      .sort({ version: 1 })
      .limit(1)
      .toArray()
    if (firstGrant) {
      versions
        .find({
          ...filter,
          version: { $gt: firstGrant.version },
          'lastChange.reason': { $nin: GRANTED }
        })
        .forEach((v) => mismatches.push(
          label + ' version ' + v.version + ' (' + v.lastChange?.reason +
            ') was written on top of a grant and is deleted with it'
        ))
      deleted = versions
        .deleteMany({ ...filter, version: { $gte: firstGrant.version } })
        .deletedCount
      const [before] = versions.find(filter).sort({ version: -1 }).limit(1).toArray()
      if (before) {
        versions.updateOne(
          { _id: before._id },
          { $set: { isCurrent: true, validTo: ISODate('9999-12-31T23:59:59.999Z') } }
        )
      } else {
        mismatches.push(label + ' has no version before its first grant')
      }
    }
    const current = versions.find({ ...filter, isCurrent: true }).toArray()
    if (current.length !== 1) {
      mismatches.push(label + ' has ' + current.length + ' current versions')
    } else if (GRANTED.includes(current[0].lastChange?.reason)) {
      mismatches.push(label + ' version ' + current[0].version + ', now current, is a grant')
    }
    return deleted
  }
`

/**
 * The organisation's ORSs with the site ids given, as they stand now on each
 * of its accreditation applications: the ids of the applications holding
 * them (sorted), the applications' sites as canonical EJSON (so numeric types
 * survive a restore) and the sites as plain JSON.
 *
 * @param {{ organisationId: string, siteIds: number[] }} org
 * @returns {Promise<{ applicationIds: string[], snapshot: string,
 *   sites: object[] }>}
 */
async function readOverseasSites({ organisationId, siteIds }) {
  return mongosh(`
    const siteIds = ${JSON.stringify(siteIds)}
    const asNumber = (v) => (typeof v?.toNumber === 'function' ? v.toNumber() : Number(v))
    const applications = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationApplications
      // Unpromoted, so an Int32, Long or Double reads as one and the
      // canonical EJSON below keeps its type.
      .find(
        { organisationId: ${JSON.stringify(organisationId)} },
        {},
        { promoteValues: false }
      )
      .sort({ _id: 1 })
      .toArray()
      .map((a) => ({
        _id: a._id,
        sites: (a.overseasSites?.sites ?? []).filter((s) => siteIds.includes(asNumber(s.siteId)))
      }))
      .filter((a) => a.sites.length > 0)
    print(JSON.stringify({
      applicationIds: applications
        .map((a) => String(a._id))
        .sort(),
      snapshot: EJSON.stringify(applications, { relaxed: false }),
      sites: JSON.parse(
        EJSON.stringify(applications.flatMap((a) => a.sites), { relaxed: true })
      )
    }))
  `)
}

/**
 * RA-782: puts the organisation's accredited ORSs with the site ids given
 * back as they were before the spec changed them, so a spec that grants an
 * update to one (its details, interim sites or BES evidence) can run again:
 *
 * - on the organisation's accreditation applications, each site is replaced
 *   by its snapshot, keeping the domain model id (`overseasSiteEntityId`) the
 *   site has now, if any: that id is never taken from the snapshot;
 * - in the domain model, when dual-write is on (as on the monorepo stack),
 *   each ORS's versions and the Accreditation's versions are rolled back to
 *   before the first grant (a grant that adds BES evidence writes an
 *   Accreditation version too). Nothing there until the application has been
 *   migrated.
 *
 * The snapshot is the one an earlier call left on disk for this stack and
 * these applications within the last 24 hours, if any (a run killed before
 * its `after` hook), otherwise the sites as they are now, saved to disk for
 * the `after` hook. Restoring a snapshot taken now changes nothing on the
 * applications, so the domain model is not rolled back either (any grant
 * found there is reported as a mismatch): both are restored, or neither.
 * `discardOverseasSitesSnapshot` removes the snapshot once the spec has
 * finished. A first run on an organisation already changed by a run that
 * left no snapshot would snapshot the changed sites: the spec checks the
 * names it starts from, as read back after the restore.
 *
 * @param {{ organisationId: string, siteIds: number[] }} org
 * @returns {Promise<{ snapshot: 'saved earlier' | 'taken now',
 *   applications: number, orsVersions: number, accreditationVersions: number,
 *   mismatches: string[], gone: string[], sites: object[] }>} how many
 *   applications were changed and model versions deleted, anything unexpected
 *   in the model, the snapshot's applications that no longer exist, and the
 *   sites as read back after the restore
 */
export async function resetOverseasSites({ organisationId, siteIds }) {
  const stack = await mongoContainerId()
  const current = await readOverseasSites({ organisationId, siteIds })
  const { applicationIds } = current
  const name = snapshotName(organisationId, stack, applicationIds)
  const file = path.join(SNAPSHOT_DIRECTORY, name)

  await discardStaleSnapshots({
    organisationId,
    containerId: stack,
    keep: name
  })
  const saved = await readSavedSnapshot(file, {
    organisationId,
    containerId: stack,
    applicationIds
  })
  const snapshot = saved ?? current.snapshot
  if (!saved) {
    await mkdir(SNAPSHOT_DIRECTORY, { recursive: true })
    await writeFile(
      file,
      JSON.stringify({
        containerId: stack,
        organisationId,
        applicationIds,
        takenAt: new Date().toISOString(),
        snapshot
      })
    )
  }

  const result = await mongosh(`
    const database = db.getSiblingDB('${OPERATOR_DATABASE}')
    const snapshot = EJSON.parse(${JSON.stringify(snapshot)}, { relaxed: false })
    // Only a snapshot saved earlier rolls the model back (see above).
    const rollBack = ${Boolean(saved)}
    ${ROLL_BACK_GRANTS}
    const asNumber = (v) => (typeof v?.toNumber === 'function' ? v.toNumber() : Number(v))
    function grantsLeft(versions, filter, label) {
      const grants = versions.countDocuments({ ...filter, 'lastChange.reason': { $in: GRANTED } })
      if (grants > 0) {
        mismatches.push(
          label + ' has ' + grants + ' grant version(s), left as they are: ' +
            'the snapshot was taken now, so the application is not restored either'
        )
      }
      return 0
    }
    const restoreModel = rollBack ? rollBackGrants : grantsLeft
    let applications = 0
    let orsVersions = 0
    let accreditationVersions = 0
    const gone = []
    for (const saved of snapshot) {
      // Unpromoted, so the sites written back unchanged keep their types.
      const [application] = database.accreditationApplications
        .find({ _id: saved._id, organisationId: ${JSON.stringify(organisationId)} }, {}, { promoteValues: false })
        .limit(1)
        .toArray()
      if (!application) {
        gone.push(String(saved._id))
        mismatches.push('accreditation application ' + saved._id + ' is gone')
        continue
      }
      const next = (application.overseasSites?.sites ?? []).map((site) => {
        const copy = saved.sites.find((s) => asNumber(s.siteId) === asNumber(site.siteId))
        if (!copy) return site
        // The domain model id is the current site's, never the snapshot's.
        const { overseasSiteEntityId, ...restored } = copy
        return site.overseasSiteEntityId === undefined
          ? restored
          : { ...restored, overseasSiteEntityId: site.overseasSiteEntityId }
      })
      applications += database.accreditationApplications.updateOne(
        { _id: application._id },
        { $set: { 'overseasSites.sites': next } }
      ).modifiedCount

      if (application.registrationEntityId) {
        for (const { orsId } of saved.sites) {
          orsVersions += restoreModel(
            database.overseasSiteVersions,
            { registrationId: application.registrationEntityId, orsId },
            'ORS ' + orsId
          )
        }
      }
      if (application.accreditationEntityId) {
        accreditationVersions += restoreModel(
          database.accreditationVersions,
          { entityId: application.accreditationEntityId },
          'Accreditation'
        )
      }
    }
    print(JSON.stringify({ applications, orsVersions, accreditationVersions, mismatches, gone }))
  `)
  if (result.mismatches.length > 0) {
    logSnapshot(
      organisationId,
      `${result.mismatches.length} mismatch(es):\n  ${result.mismatches.join('\n  ')}`
    )
  }
  const { sites } = await readOverseasSites({ organisationId, siteIds })
  return { snapshot: saved ? 'saved earlier' : 'taken now', ...result, sites }
}

/**
 * Deletes the snapshots `resetOverseasSites` saved for the organisation on
 * this stack, once the spec has put the sites back, so the next run
 * snapshots them afresh.
 *
 * @param {string} organisationId
 */
export async function discardOverseasSitesSnapshot(organisationId) {
  const prefix = snapshotPrefix(organisationId, await mongoContainerId())
  const files = await readdir(SNAPSHOT_DIRECTORY).catch(() => [])
  await Promise.all(
    files
      .filter((file) => file.startsWith(prefix))
      .map((file) => rm(path.join(SNAPSHOT_DIRECTORY, file), { force: true }))
  )
}

/**
 * The operator backend's change request item for an accreditation application
 * that `matches` (a predicate on the item), in the newest request that holds
 * it (the API lists requests newest first); undefined when there is none.
 *
 * @param {{ organisationId: string, applicationId: string, matches: (item: object) => boolean }} options
 */
export async function backendChangeItem({
  organisationId,
  applicationId,
  matches
}) {
  const { requests } = await getAccreditationChanges(
    organisationId,
    applicationId
  )
  return requests.flatMap((r) => r.sites).find(matches)
}

/**
 * Waits for the operator backend's item (see backendChangeItem) to reach
 * `status`: the status pushes from case management land in the background.
 * Resolves to the item.
 *
 * @param {{ organisationId: string, applicationId: string, matches: (item: object) => boolean, status: string, timeout?: number }} options
 */
export async function waitForBackendItemStatus({
  status,
  timeout = 30000,
  ...lookup
}) {
  let item
  await browser.waitUntil(
    async () => {
      item = await backendChangeItem(lookup)
      return item?.status === status
    },
    {
      timeout,
      interval: 1000,
      timeoutMsg: `The operator backend's item did not become ${status}`
    }
  )
  return item
}
