import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { escapeRegExp } from './escape-regexp.js'
import {
  docker,
  lastJsonLine,
  mongosh,
  mongoshArgs,
  OPERATOR_DATABASE
} from './docker.js'
import { CASE_MANAGEMENT_DATABASE } from './monorepo.js'

/**
 * Helpers that reach into the docker-compose sandbox's MongoDB (compose.yml's
 * unpublished `mongodb` service) through `docker compose exec`, for states a
 * browser cannot produce on its own. They need the docker CLI on the machine
 * running wdio and the sandbox started from this repo's root, as CI's
 * run-journey-tests action does, so only call them from @docker-only specs.
 */

// This repo's root, where compose.yml lives. Running `docker compose` from it
// resolves the same project `docker compose up` started there.
const COMPOSE_PROJECT_DIR = fileURLToPath(new URL('../../', import.meta.url))

// How long to wait for the upload under test to create its pending record.
const PENDING_UPLOAD_TIMEOUT_MS = 30000

const EXEC_MONGODB = ['compose', 'exec', '-T', 'mongodb']

// What watchWithMongosh's scripts print, followed by their mongosh process id
// in the MongoDB container, once they are watching.
const READY = '__watching__'
const READY_LINE = new RegExp(`${READY} (\\d+)`)

function sandboxMongosh(script) {
  return mongosh(EXEC_MONGODB, script, { cwd: COMPOSE_PROJECT_DIR })
}

// Starts a long-running mongosh script that prints READY_LINE once it is
// watching, and its JSON result last. `ready` settles on the READY_LINE,
// `result` on the script's exit; both reject if it fails or exits early.
// `stop()` ends the script if it may still be running: killing the local
// `docker compose exec` client alone would leave mongosh running in the
// container (exec does not forward signals), so it kills that process by the
// id the script printed. The local client exiting on its own means mongosh has
// ended; it being killed (stop(), or spawn's `timeout`) does not. With no id
// printed, it cannot be stopped, so stop() throws rather than leave it running.
function watchWithMongosh(script, timeout) {
  const child = spawn('docker', mongoshArgs(EXEC_MONGODB, script), {
    cwd: COMPOSE_PROJECT_DIR,
    timeout
  })
  let stdout = ''
  let stderr = ''
  let containerPid
  let markReady
  const ready = new Promise((resolve) => {
    markReady = resolve
  })
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stdout += chunk
    const match = READY_LINE.exec(stdout)
    if (match && containerPid === undefined) {
      containerPid = match[1]
      markReady()
    }
  })
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr += chunk
  })
  const result = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code !== 0) {
        reject(
          new Error(
            `mongosh watcher exited with ${code ?? signal}: ${stderr.trim()}`
          )
        )
        return
      }
      resolve(lastJsonLine(stdout))
    })
  })
  const exitedOnItsOwn = () => child.exitCode !== null
  const killLocalClient = () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill()
    }
  }

  async function stop() {
    // No pid: docker never started (the spawn `error`), so nothing is running.
    if (child.pid === undefined || exitedOnItsOwn()) {
      return
    }
    if (containerPid === undefined) {
      killLocalClient()
      throw new Error(
        "Could not stop the pendingUploads watcher: mongosh never printed its process id, so it may still be running in the mongodb container and delete a later upload's record"
      )
    }
    // The shell's own kill, so it needs nothing from the image. Succeeds if
    // the kill did, or if the process is already gone (it finished between
    // the exitedOnItsOwn() check and here); fails only if mongosh is still
    // running.
    const script = `kill ${containerPid} 2>/dev/null || [ ! -e /proc/${containerPid} ]`
    try {
      await docker([...EXEC_MONGODB, 'sh', '-c', script], {
        cwd: COMPOSE_PROJECT_DIR
      })
    } catch (err) {
      killLocalClient()
      throw new Error(
        `Could not stop the pendingUploads watcher (mongosh pid ${containerPid} in the mongodb container); it may still delete a later upload's record: ${err.message}`,
        { cause: err }
      )
    }
    killLocalClient()
  }

  // An early exit rejects `result`; make `ready` give up with it too.
  return { ready: Promise.race([ready, result]), result, stop }
}

/**
 * Runs `upload` (which must start one CDP upload whose S3 path ends with
 * `s3PathSuffix`) and deletes the backend's `pendingUploads` record for it as
 * soon as the upload creates it: what the collection's TTL index does once a
 * record's `expiresAt` passes, without the 24 hours' wait. The backend's
 * status route then answers 404 for that upload, as it does for any expired or
 * never-issued `fileUploadId`.
 *
 * Records already there before `upload` runs are left alone, so earlier
 * uploads to the same application are untouched. The watcher is stopped
 * however `upload` ends.
 *
 * @param {string} s3PathSuffix e.g. `accreditation/sampling-plan/${applicationId}`
 * @param {() => Promise<void>} upload
 * @returns {Promise<string>} the deleted record's fileUploadId
 */
export async function expirePendingUploadOf(s3PathSuffix, upload) {
  const filter = JSON.stringify({
    s3Path: { $regex: `${escapeRegExp(s3PathSuffix)}$` }
  })
  const collection = `db.getSiblingDB('${OPERATOR_DATABASE}').pendingUploads`

  const existingIds = await sandboxMongosh(`
    print(JSON.stringify(
      ${collection}.find(${filter}, { _id: 1 }).toArray().map((u) => u._id)
    ))
  `)

  // Running before the upload starts, so the record goes within a poll
  // interval of being created: before the backend can mark it complete, and
  // before the browser's first status check.
  const watcher = watchWithMongosh(
    `
    const existing = new Set(${JSON.stringify(existingIds)})
    const deadline = Date.now() + ${PENDING_UPLOAD_TIMEOUT_MS}
    let deletedId = null
    print('${READY} ' + process.pid)
    while (deletedId === null && Date.now() < deadline) {
      const created = ${collection}
        .find(${filter}, { _id: 1 })
        .toArray()
        .find((u) => !existing.has(u._id))
      if (created) {
        ${collection}.deleteOne({ _id: created._id })
        deletedId = created._id
      } else {
        sleep(100)
      }
    }
    print(JSON.stringify(deletedId))
  `,
    PENDING_UPLOAD_TIMEOUT_MS + 30000
  )
  // Always stopped, so a failed upload (or a watcher that never got ready)
  // cannot leave it running to delete a later upload's record.
  let deletedId
  let failure
  try {
    await watcher.ready
    await upload()
    deletedId = await watcher.result
  } catch (err) {
    failure = err
  }
  try {
    await watcher.stop()
  } catch (stopFailure) {
    // Report both: the watcher left running, and whatever stopped the upload.
    throw failure
      ? new AggregateError([failure, stopFailure], stopFailure.message)
      : stopFailure
  }
  if (failure) {
    throw failure
  }
  if (deletedId === null) {
    throw new Error(
      `No pending upload record for an S3 path ending ${s3PathSuffix} appeared within ${PENDING_UPLOAD_TIMEOUT_MS}ms`
    )
  }
  return deletedId
}

/**
 * RA-698: puts one seeded change request item back to Queried, as the
 * backend's dev seed (DevChangeRequestSeedService) leaves it: the regulator's
 * note, no answers and no BES evidence of its own. The query-response spec
 * answers the item, which is one-way (Updated), so it restores the item before
 * it starts and after it finishes, leaving the item as RA-697's read-only
 * specs expect it. The request, an id of its own, stays Submitted.
 *
 * @param {{ requestId: string, siteId: number, queryNote: string }} item
 * @returns {Promise<{ matched: number, modified: number }>}
 */
export async function resetQueriedChangeItem({ requestId, siteId, queryNote }) {
  const update = JSON.stringify({
    $set: {
      'sites.$[site].status': 'Queried',
      'sites.$[site].answers': { interimSites: [] },
      'sites.$[site].besEvidence': null,
      'sites.$[site].query': {
        queryNote,
        raisedAt: '__NOW__',
        besFileIdsAtQuery: [],
        answersAtQuery: { interimSites: [] },
        querySubmissions: []
      }
    }
  }).replace('"__NOW__"', 'new Date()')
  const arrayFilters = JSON.stringify([{ 'site.siteId': siteId }])

  return sandboxMongosh(`
    const result = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests
      .updateOne(
        { _id: ${JSON.stringify(requestId)} },
        ${update},
        { arrayFilters: ${arrayFilters} }
      )
    print(JSON.stringify({
      matched: result.matchedCount,
      modified: result.modifiedCount
    }))
  `)
}

function assertOrganisationId(organisationId) {
  if (!/^\d+$/.test(organisationId)) {
    throw new Error(`${organisationId} is not an organisation id`)
  }
}

/**
 * RA-659: deletes every in-year change request the organisation has, so a
 * spec that leaves its change application in progress starts afresh on a
 * re-run. The sandbox runs no case management, so there is nothing else to
 * clear. Only for an organisation no other spec in the sandbox drives.
 *
 * @param {string} organisationId
 * @returns {Promise<{ changeRequests: number }>} how many were deleted
 */
export async function clearSandboxChangeRequests(organisationId) {
  assertOrganisationId(organisationId)
  const filter = JSON.stringify({ organisationId })
  return sandboxMongosh(
    `print(JSON.stringify({ changeRequests: db.getSiblingDB('${OPERATOR_DATABASE}').accreditationChangeRequests.deleteMany(${filter}).deletedCount }))`
  )
}

/**
 * RA-875: records a paid GOV.UK Pay card payment for every charged item of a
 * submitted in-year change request, as the backend does when the operator
 * comes back from GOV.UK Pay with a successful payment (PaymentRecords.New,
 * then the return's success). The sandbox has no GOV.UK Pay to take the card
 * (its API keys are placeholders), so a spec stands in for it here once the
 * operator has chosen to pay by card. The request's payment state is then
 * Paid. Case Management is marked as told, so the backend's follow-up leaves
 * it alone.
 *
 * @param {string} requestId
 * @returns {Promise<{ paymentId: string, items: number, amountPence: number }>}
 */
export async function recordCardPayment(requestId) {
  return sandboxMongosh(`
    const db0 = db.getSiblingDB('${OPERATOR_DATABASE}')
    const request = db0.accreditationChangeRequests.findOne({ _id: ${JSON.stringify(requestId)} })
    if (!request) throw new Error('No change request ' + ${JSON.stringify(requestId)})
    const charged = (request.sites ?? []).filter(
      (site) => site.chargePence > 0 &&
        !['Rejected', 'Withdrawn', 'InProgress'].includes(site.status)
    )
    if (charged.length === 0) throw new Error('Nothing to pay for on ' + request._id)
    const now = new Date()
    const paymentId = UUID().toString('hex')
    const amountPence = charged.reduce((sum, site) => sum + site.chargePence, 0)
    db0.payments.insertOne({
      paymentId,
      schemaVersion: 1,
      version: 1,
      organisationId: request.organisationId,
      purpose: 'OrsChange',
      regulator: { code: 'EA', nation: 'GB-ENG' },
      submissionReference: request.submissionReference ?? null,
      attempt: 1,
      applications: charged.map((site) => ({
        legacy: { requestId: request._id, itemId: site.itemId, requestVersion: request.version },
        model: null,
        applicationReference: site.caseManagementReference ?? null,
        workItemId: site.caseManagementWorkItemId ?? null,
        label: site.siteName ?? null,
        chargePence: site.chargePence,
        caseManagementNotifiedAt: now,
        caseManagementRejectedAt: null
      })),
      amountPence,
      currency: 'GBP',
      paymentReference: null,
      description: 'e2e: paid by card',
      method: 'GovUkPay',
      status: 'Succeeded',
      finished: true,
      paid: true,
      paidAmountPence: amountPence,
      paidAt: now,
      govUkPay: {
        paymentId: 'e2e-' + paymentId,
        service: 'EA',
        account: 'test',
        returnTokenHash: 'e2e-' + paymentId,
        createdDate: now,
        state: { status: 'success', finished: true, code: null, message: null },
        walletType: null,
        lastResponse: null,
        lastCheckedAt: now
      },
      offline: null,
      history: [],
      initiatedBy: null,
      updatedBy: null,
      createdAt: now,
      updatedAt: now
    })
    print(JSON.stringify({ paymentId, items: charged.length, amountPence }))
  `)
}

/**
 * RA-875: marks every charged item of a submitted in-year change request duly
 * made, as the backend does when Case Management pushes DulyMade for it
 * (ChangeRequestStatusEndpoints' ApplyPushAsync), once the regulator has the
 * operator's bank transfer. The sandbox runs no case management to push it.
 * A duly made item counts as paid with no payment record (PaymentRules'
 * IsItemPaid), so the request's payment state is then Paid.
 *
 * @param {string} requestId
 * @returns {Promise<{ items: number }>} how many items were marked
 */
export async function markChangeRequestDulyMade(requestId) {
  return sandboxMongosh(`
    const requests = db.getSiblingDB('${OPERATOR_DATABASE}').accreditationChangeRequests
    const request = requests.findOne({ _id: ${JSON.stringify(requestId)} })
    if (!request) throw new Error('No change request ' + ${JSON.stringify(requestId)})
    const charged = (request.sites ?? []).filter(
      (site) => site.chargePence > 0 &&
        !['Rejected', 'Withdrawn', 'InProgress'].includes(site.status)
    )
    if (charged.length === 0) throw new Error('Nothing to duly make on ' + request._id)
    const now = new Date()
    const result = requests.updateOne(
      { _id: request._id, version: request.version },
      {
        $set: {
          'sites.$[site].status': 'DulyMade',
          'sites.$[site].caseManagementStatusUpdatedAt': now
        },
        $inc: { version: 1 }
      },
      {
        arrayFilters: [{
          'site.itemId': { $in: charged.map((site) => site.itemId) }
        }]
      }
    )
    if (result.modifiedCount !== 1) throw new Error('Did not update ' + request._id)
    print(JSON.stringify({ items: charged.length }))
  `)
}

const APPLICATIONS = `db.getSiblingDB('${OPERATOR_DATABASE}').accreditationApplications`

/**
 * RA-667: the names of the ORSs selected on the organisation's accreditation
 * applications, the legacy record the pages read an ORS's accreditation from.
 * A New approved ORS is selected there only once case management grants it
 * (the backend's ChangeRequestNewSiteGrant), and the sandbox runs none, so a
 * spec can check that submitting one left it pending.
 *
 * @param {string} organisationId
 * @returns {Promise<string[]>}
 */
export async function selectedOverseasSiteNames(organisationId) {
  assertOrganisationId(organisationId)
  const { names } = await sandboxMongosh(`
    const names = []
    ${APPLICATIONS}
      .find({ organisationId: ${JSON.stringify(organisationId)} })
      .forEach((application) => {
        for (const site of application.overseasSites?.sites ?? []) {
          if (site.selected === true) names.push(site.siteName)
        }
      })
    print(JSON.stringify({ names }))
  `)
  return names
}
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const OBJECT_ID = /^[0-9a-f]{24}$/

function objectIdLiteral(id) {
  if (!OBJECT_ID.test(id)) {
    throw new Error(`${id} is not an object id`)
  }
  return `ObjectId('${id}')`
}

/**
 * RA-751: inserts a Legacy application linked to case management work item
 * `workItemId` with no applicationStatus, a document the frontend can never
 * write, so a spec can see how the admin batch answers one it cannot read.
 * Its organisation is run-unique too, so no other spec's organisation lists
 * it. Remove it with deleteApplication.
 *
 * @param {string} workItemId a lower-case GUID no other application uses
 * @returns {Promise<string>} the application's id
 */
export async function insertApplicationWithoutStatus(workItemId) {
  if (!GUID.test(workItemId)) {
    throw new Error(`${workItemId} is not a lower-case GUID`)
  }
  const organisationId = JSON.stringify(`ra-751-no-status-${workItemId}`)
  const { insertedId } = await sandboxMongosh(
    `const { insertedId } = ${APPLICATIONS}.insertOne({ organisationId: ${organisationId}, caseManagementWorkItemId: UUID('${workItemId}') }); print(JSON.stringify({ insertedId: insertedId.toHexString() }))`
  )
  return insertedId
}

/**
 * Deletes an application by its id, and throws unless exactly one went.
 *
 * @param {string} applicationId
 */
export async function deleteApplication(applicationId) {
  const { deletedCount } = await sandboxMongosh(
    `print(JSON.stringify(${APPLICATIONS}.deleteOne({ _id: ${objectIdLiteral(applicationId)} })))`
  )
  if (deletedCount !== 1) {
    throw new Error(
      `Deleted ${deletedCount} applications with id ${applicationId}, not 1`
    )
  }
}

/**
 * RA-751, RA-754: makes the sandbox MongoDB answer the next find on a
 * collection with MaxTimeMSExpired (code 50), which the backend reads as a
 * query that ran past its limit. Uses the failCommand fail point, so it needs
 * the test commands compose.yml enables on the mongodb service. Narrowed to
 * finds on that one collection, and to one of them, but any caller's find
 * there consumes it: only call it from a spec in test/serial-specs, which run
 * alone. Always clear it with clearFindTimeout.
 *
 * @param {string} collection a collection of the operator database, such as
 *   'accreditationApplications' (the Legacy applications) or
 *   'applicationVersions'
 * @returns {Promise<number>} how many times the fail point has fired since
 *   mongod started, to compare with clearFindTimeout's
 */
export async function failNextFindWithTimeout(collection) {
  const { ok, count } = await sandboxMongosh(
    `print(JSON.stringify(db.adminCommand({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], namespace: '${OPERATOR_DATABASE}.${collection}', errorCode: 50 } })))`
  )
  if (ok !== 1) {
    throw new Error('Could not set the failCommand fail point')
  }
  return count
}

/**
 * Switches the failCommand fail point off, whether or not it fired.
 *
 * @returns {Promise<number>} how many times the fail point has fired since
 *   mongod started
 */
export async function clearFindTimeout() {
  const { ok, count } = await sandboxMongosh(
    `print(JSON.stringify(db.adminCommand({ configureFailPoint: 'failCommand', mode: 'off' })))`
  )
  if (ok !== 1) {
    throw new Error('Could not switch the failCommand fail point off')
  }
  return count
}

/**
 * RA-667: makes one interim site on an application look carried over from a
 * previous accreditation (isNewSite false), as a re-accreditation's are. The
 * sandbox has no approved accreditation to re-accredit from with interim
 * sites, and only a carried-over site is soft-removed and offered "Add".
 *
 * @param {string} applicationId
 * @param {number|string} interimSiteId
 * @returns {Promise<{ matched: number, modified: number }>}
 */
export async function markInterimSiteCarriedOver(applicationId, interimSiteId) {
  const objectId = objectIdLiteral(applicationId)
  const id = Number(interimSiteId)
  if (!Number.isInteger(id)) {
    throw new Error(`${interimSiteId} is not an interim site id`)
  }
  const update = JSON.stringify({
    $set: { 'overseasSites.sites.$[].interimSites.$[interim].isNewSite': false }
  })
  const arrayFilters = JSON.stringify([{ 'interim.siteId': id }])
  return sandboxMongosh(`
    const result = ${APPLICATIONS}.updateOne(
      { _id: ${objectId} },
      ${update},
      { arrayFilters: ${arrayFilters} }
    )
    print(JSON.stringify({
      matched: result.matchedCount,
      modified: result.modifiedCount
    }))
  `)
}

const MIGRATION_CONFLICTS = `db.getSiblingDB('${OPERATOR_DATABASE}').migrationConflicts`
/**
 * RA-823: inserts migration conflicts, as the Operator journey migration
 * records them in `migrationConflicts` (the backend's
 * DomainModel/Migration/MigrationConflict.cs: camel-case elements, the kind as
 * its name, ids as object ids). The migration is the only writer, and no
 * journey a browser can drive runs it, so a spec seeds the conflicts it
 * searches for. Remove them with deleteMigrationConflicts.
 *
 * @param {Array<{
 *   kind: string,
 *   reExRegistrationId: string,
 *   registrationId?: string,
 *   orsId?: string,
 *   siteNumber?: string,
 *   winnerApplicationId?: string,
 *   applicationIds: string[],
 *   recordedAt: Date
 * }>} conflicts an optional field left out is left out of the document, as
 *   the backend leaves out a null (its IgnoreIfNullConvention)
 * @returns {Promise<string[]>} each conflict's id, in the order given
 */
export async function insertMigrationConflicts(conflicts) {
  const documents = conflicts.map((conflict) => {
    const fields = [
      `kind: ${JSON.stringify(conflict.kind)}`,
      `reExRegistrationId: ${JSON.stringify(conflict.reExRegistrationId)}`
    ]
    for (const name of ['registrationId', 'winnerApplicationId']) {
      if (conflict[name] !== undefined) {
        fields.push(`${name}: ${objectIdLiteral(conflict[name])}`)
      }
    }
    for (const name of ['orsId', 'siteNumber']) {
      if (conflict[name] !== undefined) {
        fields.push(`${name}: ${JSON.stringify(conflict[name])}`)
      }
    }
    fields.push(
      `applicationIds: [${conflict.applicationIds.map(objectIdLiteral).join(', ')}]`,
      `recordedAt: ISODate(${JSON.stringify(conflict.recordedAt.toISOString())})`
    )
    return `{ ${fields.join(', ')} }`
  })
  const { insertedIds } = await sandboxMongosh(
    `const { insertedIds } = ${MIGRATION_CONFLICTS}.insertMany([${documents.join(', ')}]); print(JSON.stringify({ insertedIds: Object.values(insertedIds).map((id) => id.toHexString()) }))`
  )
  if (insertedIds.length !== conflicts.length) {
    throw new Error(
      `Inserted ${insertedIds.length} migration conflicts, not ${conflicts.length}`
    )
  }
  return insertedIds
}

/**
 * RA-823: deletes migration conflicts by their ids, and throws unless every
 * one went.
 *
 * @param {string[]} ids
 */
export async function deleteMigrationConflicts(ids) {
  const { deletedCount } = await sandboxMongosh(
    `print(JSON.stringify(${MIGRATION_CONFLICTS}.deleteMany({ _id: { $in: [${ids.map(objectIdLiteral).join(', ')}] } })))`
  )
  if (deletedCount !== ids.length) {
    throw new Error(
      `Deleted ${deletedCount} migration conflicts, not ${ids.length}`
    )
  }
}

const APPLICATION_VERSIONS = `db.getSiblingDB('${OPERATOR_DATABASE}').applicationVersions`

// RA-824: the details each application type stores (RA-745), as the
// backend's class maps write them: camelCase, `_t` the type's name. Each holds
// the fields the applicationVersions validator requires of that type and no
// more. Mongosh expressions, built in the script.
const DETAILS = {
  OrsChange: `(() => { const overseasSiteId = new ObjectId(); return { _t: 'OrsChange', schemaVersion: 1, targetAccreditationId: new ObjectId(), overseasSiteId, changeKinds: ['AddNewSite'], site: { siteId: 1, overseasSiteId, selected: true, isNewSite: false, registeredNowAccredited: false, previousSites: [], interimSites: [] } } })()`,
  TonnageChange: `({ _t: 'TonnageChange', schemaVersion: 1, targetAccreditationId: new ObjectId(), fromBand: 'up_to_500', toBand: 'up_to_5000' })`,
  NewRegistration: `({ _t: 'NewRegistration', schemaVersion: 1, sections: [] })`,
  AnnualCharge: `({ _t: 'AnnualCharge', schemaVersion: 1, chargeYear: 2031 })`
}

/**
 * RA-824: inserts an application of a type no journey in this stack writes
 * yet (ORS change, tonnage change, new registration, annual charge: RA-745
 * types with no create endpoint), as the current and only version of a new
 * record. It copies the envelope of an Accreditation application's current
 * version, so it is the same organisation's and registration's and the
 * search joins them in as for that one, and replaces its type, details,
 * reference and status. It holds no exclusivity key, case management work
 * item, submission or query, so it collides with nothing, and it was last
 * changed now, after every record written before it.
 *
 * @param {string} sourceEntityId the Accreditation application's record id
 * @param {object} application
 * @param {'OrsChange' | 'TonnageChange' | 'NewRegistration' | 'AnnualCharge'} application.applicationType
 * @param {string} application.applicationReference
 * @param {string} application.status an ApplicationStatus name
 * @returns {Promise<string>} the new application's record id
 */
export async function insertApplicationOfType(
  sourceEntityId,
  { applicationType, applicationReference, status }
) {
  if (!/^[0-9a-f]{24}$/.test(sourceEntityId)) {
    throw new Error(`${sourceEntityId} is not an application id`)
  }
  const details = DETAILS[applicationType]
  if (!details) {
    throw new Error(`${applicationType} is not a type this helper inserts`)
  }
  const fields = JSON.stringify({
    applicationType,
    applicationReference,
    status
  })
  const { entityId } = await sandboxMongosh(
    `const source = ${APPLICATION_VERSIONS}.findOne({ entityId: ObjectId('${sourceEntityId}'), isCurrent: true });
if (!source || source.applicationType !== 'Accreditation') { throw new Error('No current Accreditation application ${sourceEntityId}') }
const { _id, exclusivityKey, caseManagementWorkItemId, caseManagementStatusUpdatedAt, submissionReference, paymentReference, query, ...envelope } = source;
const entityId = new ObjectId();
const now = new Date();
${APPLICATION_VERSIONS}.insertOne({ ...envelope, ...${fields}, _id: new ObjectId(), entityId, version: NumberLong(1), validFrom: now, dateLastEdited: now, createdAt: now, details: ${details} });
print(JSON.stringify({ entityId: entityId.toHexString() }))`
  )
  return entityId
}

/**
 * RA-824: deletes the applications insertApplicationOfType inserted, every
 * version of each, so a search of their organisation finds none of them on
 * a later run. Throws, deleting nothing, unless every one of them is there.
 *
 * @param {string[]} entityIds the applications' record ids
 */
export async function deleteApplicationVersions(entityIds) {
  const { found } = await sandboxMongosh(
    `const filter = { entityId: { $in: [${entityIds.map(objectIdLiteral).join(', ')}] } };
const found = ${APPLICATION_VERSIONS}.distinct('entityId', filter).length;
if (found === ${entityIds.length}) { ${APPLICATION_VERSIONS}.deleteMany(filter) }
print(JSON.stringify({ found }))`
  )
  if (found !== entityIds.length) {
    throw new Error(
      `Found ${found} of ${entityIds.length} applications to delete, so deleted none`
    )
  }
}

/**
 * RA-824: unlinks an application from its registration, as one is until the
 * migration or dual-write links it (the backend's ApplicationEntity: its
 * registrationId is null until then). Removes registrationId from every
 * version of the record, and throws unless the record has a current version.
 *
 * @param {string} entityId the application's record id
 */
export async function unlinkApplicationFromRegistration(entityId) {
  const { matchedCount } = await sandboxMongosh(
    `print(JSON.stringify(${APPLICATION_VERSIONS}.updateMany({ entityId: ${objectIdLiteral(entityId)} }, { $unset: { registrationId: '' } })))`
  )
  if (matchedCount < 1) {
    throw new Error(`No application ${entityId} to unlink`)
  }
}

// PlannedTonnageBand as the accreditation application stores it: an int, the
// enum member's ordinal (the backend's AccreditationApplicationPrns.cs,
// UpTo500 first). Reordering or inserting a member there changes these.
const STORED_TONNAGE_BAND = Object.freeze({
  UpTo500: 0,
  UpTo5000: 1,
  UpTo10000: 2,
  Over10000: 3
})

const STORED_TONNAGE_BAND_NAMES = Object.fromEntries(
  Object.entries(STORED_TONNAGE_BAND).map(([name, stored]) => [stored, name])
)

/**
 * RA-497: puts the accreditation application on tonnage band `band`
 * (UpTo500, UpTo5000, UpTo10000 or Over10000), or takes its band away when
 * `band` is null (the dev seed gives every Approved current-year accreditation
 * a band; without one the upgrade assumes the lowest). Returns the band it
 * had, to put back.
 *
 * @param {string} applicationId
 * @param {string|null} band
 * @returns {Promise<string|null>} the band before
 */
export async function setAccreditationTonnageBand(applicationId, band) {
  const objectId = objectIdLiteral(applicationId)
  if (band !== null && !(band in STORED_TONNAGE_BAND)) {
    throw new Error(`${band} is not a tonnage band`)
  }
  const update = JSON.stringify(
    band === null
      ? { $unset: { 'prns.plannedTonnageBand': '' } }
      : { $set: { 'prns.plannedTonnageBand': STORED_TONNAGE_BAND[band] } }
  )
  const { matched, before } = await sandboxMongosh(`
    const before = ${APPLICATIONS}.findOne({ _id: ${objectId} })
    const result = ${APPLICATIONS}.updateOne({ _id: ${objectId} }, ${update})
    print(JSON.stringify({
      matched: result.matchedCount,
      before: before?.prns?.plannedTonnageBand ?? null
    }))
  `)
  if (matched !== 1) {
    throw new Error(`No accreditation application ${applicationId}`)
  }
  return before === null ? null : STORED_TONNAGE_BAND_NAMES[before]
}

// A tonnage band upgrade's case management work item type, which the frontend's
// change requests list filters by too (?type=).
export const TONNAGE_UPGRADE_TYPE_ID = 'upgrade-tonnage-band'

/**
 * RA-497: deletes the organisation's tonnage band upgrade requests (and none
 * of its ORS change requests) and, where the stack runs case management (the
 * monorepo's), the work items and submissions it raised for them, so the
 * Upgrade tonnage link starts from no request. Only for an organisation no
 * other spec asks for a tonnage band upgrade on.
 *
 * @param {string} organisationId
 * @returns {Promise<{ changeRequests: number, workItems: number, submissions: number }>}
 */
export async function clearTonnageBandUpgrades(organisationId) {
  assertOrganisationId(organisationId)
  const workItemFilter = JSON.stringify({
    typeId: TONNAGE_UPGRADE_TYPE_ID,
    'payload.operatorOrganisationId': organisationId
  })
  const requestFilter = JSON.stringify({
    organisationId,
    tonnageBandUpgrade: { $ne: null }
  })
  return sandboxMongosh(`
    const caseManagement = db.getSiblingDB('${CASE_MANAGEMENT_DATABASE}')
    const requestIds = caseManagement.workItems.distinct(
      'payload.operatorRequestId',
      ${workItemFilter}
    )
    const submissions = caseManagement.submissions
      .deleteMany({ _id: { $in: requestIds } }).deletedCount
    const workItems = caseManagement.workItems
      .deleteMany(${workItemFilter}).deletedCount
    const changeRequests = db.getSiblingDB('${OPERATOR_DATABASE}')
      .accreditationChangeRequests.deleteMany(${requestFilter}).deletedCount
    print(JSON.stringify({ changeRequests, workItems, submissions }))
  `)
}

/**
 * RA-497: marks a submitted tonnage band upgrade duly made, as the backend
 * does when Case Management pushes DulyMade for it once the regulator has the
 * operator's bank transfer (markChangeRequestDulyMade, for its one item). A
 * duly made item counts as paid, so the request is then waiting for the
 * regulator's decision.
 *
 * @param {string} requestId
 * @returns {Promise<{ modified: number }>}
 */
export async function markTonnageBandUpgradeDulyMade(requestId) {
  return sandboxMongosh(`
    const requests = db.getSiblingDB('${OPERATOR_DATABASE}').accreditationChangeRequests
    const request = requests.findOne({ _id: ${JSON.stringify(requestId)} })
    if (!request?.tonnageBandUpgrade) throw new Error('No tonnage band upgrade request ' + ${JSON.stringify(requestId)})
    if (request.tonnageBandUpgrade.status !== 'Submitted') throw new Error('Tonnage band upgrade ' + request._id + ' is ' + request.tonnageBandUpgrade.status + ', not Submitted')
    const result = requests.updateOne(
      { _id: request._id, version: request.version },
      {
        $set: {
          'tonnageBandUpgrade.status': 'DulyMade',
          'tonnageBandUpgrade.caseManagementStatusUpdatedAt': new Date()
        },
        $inc: { version: 1 }
      }
    )
    if (result.modifiedCount !== 1) throw new Error('Did not update ' + request._id)
    print(JSON.stringify({ modified: result.modifiedCount }))
  `)
}
