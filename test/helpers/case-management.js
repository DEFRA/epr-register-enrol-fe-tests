import { request } from 'undici'
import { backendUrl, frontendSharedSecret } from '../config.js'

function apiUrl(path) {
  return `${backendUrl}/api/v1/accreditation-applications${path}`
}

// Every route in this file except raiseQuery/pushStatusChanged (below) sits behind
// FrontendAuthenticationHandler — impersonate epr-register-enrol-frontend's own outbound
// header. See config.js's frontendSharedSecret for why this is a no-op locally.
function frontendAuthHeaders() {
  return frontendSharedSecret
    ? { authorization: `Bearer ${frontendSharedSecret}` }
    : {}
}

export async function getApplication(organisationId, applicationId) {
  const { statusCode, body } = await request(
    apiUrl(`/${organisationId}/${applicationId}`),
    { headers: frontendAuthHeaders() }
  )
  if (statusCode !== 200) {
    throw new Error(
      `Failed to fetch application ${applicationId}: HTTP ${statusCode}`
    )
  }
  return body.json()
}

// Every application the backend holds for an organisation, newest first.
// Withdrawn records are included, so this is the accessor to reach for when a
// journey needs to prove what a year now holds rather than just what the
// landing page chose to render.
export async function listApplications(organisationId) {
  const { statusCode, body } = await request(apiUrl(`/${organisationId}`), {
    headers: frontendAuthHeaders()
  })
  if (statusCode !== 200) {
    throw new Error(
      `Failed to list applications for organisation ${organisationId}: HTTP ${statusCode}`
    )
  }
  return body.json()
}

// One accreditation year can hold more than one application — restarting after
// a withdrawal keeps the withdrawn record and adds a live one alongside it — so
// callers need the whole set for a year, not a single "the" application.
export async function listApplicationsForYear(
  organisationId,
  { registrationId, materialType, year }
) {
  const applications = await listApplications(organisationId)
  return applications.filter(
    (application) =>
      application.registrationId === registrationId &&
      application.materialType === materialType &&
      application.year === Number(year)
  )
}

// Direct-API accessor for the overseas sites nested under an application, so
// isNewSite (RA-297) can be asserted without a dashboard — management-fe is
// out of scope for this suite, see the RA-311 precedent above. Each site may
// itself carry a nested `interimSite` (RA-294's 1:1 add-interim-site wizard
// result), which also carries its own isNewSite.
export async function getOverseasSites(organisationId, applicationId) {
  const application = await getApplication(organisationId, applicationId)
  return application.overseasSites?.sites ?? []
}

// One overseas site of an application, by its id, as the backend holds it.
export async function getOverseasSite(organisationId, applicationId, siteId) {
  const sites = await getOverseasSites(organisationId, applicationId)
  return sites.find((site) => site.siteId === siteId)
}

// RA-597: every overseas site in the application must have everything a fresh
// add asks for, and ReEx supplies only a name, address and coordinates - never
// contact details, recycling operations, Basel/OECD codes or repatriated loads.
// The stub seeds some organisations' applications with such sites already
// selected, so a journey that is about something else would be stopped at the
// site list. This fills in whatever is missing, through the backend, so those
// journeys can carry on; a journey about the completeness check itself leaves
// the seeded sites alone and goes through the UI.
const COMPLETE_SITE_DETAILS = {
  addressLine1: '1 Hafenstrasse',
  townOrCity: 'Hamburg',
  coordinates: '53.5511, 9.9937',
  contactName: 'Greta Schmidt',
  contactEmail: 'greta.schmidt@example.com',
  code1: 'A1181',
  repatriatedLoads: 'Rejected loads are returned within 30 days.'
}

// The "material" recycling code each material accepts (R3/R4/R5).
const CORE_RECYCLING_CODE = {
  Aluminium: 'R4',
  Fibre: 'R3',
  Glass: 'R5',
  Paper: 'R3',
  Plastic: 'R3',
  Steel: 'R4',
  Wood: 'R3'
}

const NEEDS_CONDITIONS_OF_EXPORT = new Set(['Steel', 'Aluminium'])

function fillMissingDetails(site, materialType) {
  const filled = { ...site }
  for (const [field, value] of Object.entries(COMPLETE_SITE_DETAILS)) {
    filled[field] = filled[field] || value
  }
  if (!filled.operationCodes?.length) {
    filled.operationCodes = [CORE_RECYCLING_CODE[materialType]]
  }
  if (
    NEEDS_CONDITIONS_OF_EXPORT.has(materialType) &&
    typeof filled.conditionsOfExport !== 'boolean'
  ) {
    filled.conditionsOfExport = true
  }
  return filled
}

// `overrides`, keyed by site id, replaces those sites' details after the gaps are
// filled, for a journey that needs a site saved with data the wizard would not
// produce itself (RA-914/916/917: a carried-over country, town or coordinates).
// The PATCH stores what it is sent without validating it, as it would data
// brought in from ReEx, except coordinates, which the backend trims to 10
// decimal places.
export async function completeOverseasSites(
  organisationId,
  applicationId,
  overrides = {}
) {
  const application = await getApplication(organisationId, applicationId)
  const sites = (application.overseasSites?.sites ?? []).map((site) => {
    const completed =
      site.selected === false
        ? site
        : fillMissingDetails(site, application.materialType)
    return { ...completed, ...overrides[site.siteId] }
  })

  const { statusCode, body } = await request(
    apiUrl(`/${organisationId}/${applicationId}/overseas-sites`),
    {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...frontendAuthHeaders()
      },
      body: JSON.stringify({ sites })
    }
  )
  if (statusCode !== 200) {
    const text = await body.text()
    throw new Error(
      `Failed to complete the overseas sites of application ${applicationId}: HTTP ${statusCode} ${text}`
    )
  }
  return body.json()
}

// Submit's click returns before the POST lands and the backend creates the CM
// work item, so a caller that goes straight from submitApplication() to here can
// read the application before caseManagementWorkItemId is set.
export async function waitForWorkItemId(
  organisationId,
  applicationId,
  purpose
) {
  const deadline = Date.now() + 30000
  for (;;) {
    const { caseManagementWorkItemId } = await getApplication(
      organisationId,
      applicationId
    )
    if (caseManagementWorkItemId) {
      return caseManagementWorkItemId
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Application ${applicationId} has no caseManagementWorkItemId to ${purpose}`
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}

// Simulates case-management-backend raising a query against an application,
// bypassing the management-fe UI (out of scope for this repo, see RA-311).
//
// case-management/* routes sit behind CaseManagementAuthenticationHandler (HMAC
// signature + timestamp + nonce, not the Bearer scheme frontendAuthHeaders() sends),
// same as before FrontendAuthenticationHandler existed — this call has never carried
// that signature and relies entirely on the backend's Development-mode bypass, same
// as it always has. Out of scope here; flagging rather than silently leaving unnoted.
export async function raiseQuery(
  organisationId,
  applicationId,
  { queryNote, sectionKeys }
) {
  const workItemId = await waitForWorkItemId(
    organisationId,
    applicationId,
    'raise a query against'
  )

  const { statusCode, body } = await request(
    apiUrl(`/case-management/${workItemId}/query`),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queryNote, sectionKeys })
    }
  )
  if (statusCode !== 200) {
    const text = await body.text()
    throw new Error(
      `Failed to raise query against work item ${workItemId}: HTTP ${statusCode} ${text}`
    )
  }
  return body.json()
}

// Simulates case-management pushing a generic status change to OJ (RA-368),
// bypassing management-fe (out of scope for this repo, see RA-311 precedent
// above). Unlike raiseQuery, this covers the other CM transitions
// (duly-made, approved, rejected, ...) that OJ's ApplicationStatus now
// projects directly from CM state ids.
export async function pushStatusChanged(
  organisationId,
  applicationId,
  { toStateId, toStateDisplayName, actionId, actionDisplayName, occurredAt }
) {
  const workItemId = await waitForWorkItemId(
    organisationId,
    applicationId,
    'push a status change against'
  )

  const { statusCode, body } = await request(
    apiUrl(`/case-management/${workItemId}/status`),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toStateId,
        toStateDisplayName,
        actionId,
        actionDisplayName,
        occurredAt: occurredAt ?? new Date().toISOString()
      })
    }
  )
  if (statusCode !== 200) {
    const text = await body.text()
    throw new Error(
      `Failed to push status change against work item ${workItemId}: HTTP ${statusCode} ${text}`
    )
  }
  return body.json()
}

// RA-753: simulates case management issuing an application's accreditation
// number, step 1 of its approval (RA-783), bypassing management-fe as
// pushStatusChanged does. With DomainModel__DualWrite on, an approval push for
// an application with no accreditation number is refused (409
// AccreditationNumberMissing), so call this before pushing `approved`. Same
// case-management caller identity, and the same Development-mode bypass, as
// raiseQuery above. It takes no body: the number comes from the
// application's own year and registration.
export async function issueAccreditationNumber(organisationId, applicationId) {
  const { statusCode, body } = await request(
    apiUrl(`/${organisationId}/${applicationId}/accreditation-number`),
    { method: 'POST' }
  )
  const text = await body.text()
  if (statusCode !== 200) {
    throw new Error(
      `Failed to issue an accreditation number for application ${applicationId}: HTTP ${statusCode} ${text}`
    )
  }
  return text ? JSON.parse(text) : null
}

// Simulates case management approving an application: its accreditation
// number first (issueAccreditationNumber), then the `approved` status push,
// which, with DomainModel__DualWrite on, creates the application's
// accreditation in the domain model. occurredAt, now unless given, is the
// approval time the accreditation keeps as its approvedAt.
export async function approveApplication(
  organisationId,
  applicationId,
  { occurredAt = new Date().toISOString() } = {}
) {
  await issueAccreditationNumber(organisationId, applicationId)
  return pushStatusChanged(organisationId, applicationId, {
    toStateId: 'approved',
    toStateDisplayName: 'Approved',
    actionId: 'approve',
    actionDisplayName: 'Approve',
    occurredAt
  })
}

// Calls the OJ Withdraw endpoint directly, the same bypass-the-UI approach
// as patchSection below, to prove the backend's own withdraw guard - not
// just the frontend withdraw link's visibility - accepts the request. Added
// for RA-368: the guard used to wrongly 409 once AwaitingDecision became a
// reachable status (see status-push.e2e.js).
export async function withdrawApplication(
  organisationId,
  applicationId,
  { reason }
) {
  const { statusCode, body } = await request(
    apiUrl(`/${organisationId}/${applicationId}/withdraw`),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...frontendAuthHeaders() },
      body: JSON.stringify({ reason })
    }
  )
  return { statusCode, text: await body.text() }
}

// Calls a section PATCH endpoint directly, to prove the backend's own
// status/section-editability gate rejects the write server-side — the
// frontend redirect is a UX affordance only, not the real enforcement.
export async function patchSection(
  organisationId,
  applicationId,
  sectionPath,
  payload = {}
) {
  const { statusCode, body } = await request(
    apiUrl(`/${organisationId}/${applicationId}/${sectionPath}`),
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', ...frontendAuthHeaders() },
      body: JSON.stringify(payload)
    }
  )
  return { statusCode, text: await body.text() }
}

// RA-492: in-year change requests against an approved (granted) accreditation
// live under their own backend route, keyed by that approved application.
function accreditationChangesUrl(organisationId, applicationId, path = '') {
  return `${backendUrl}/api/v1/accreditation-changes/${organisationId}/${applicationId}${path}`
}

// The approved application's sites (each with accreditationStatus and any
// pending request) plus every change request against it, newest first.
export async function getAccreditationChanges(organisationId, applicationId) {
  const { statusCode, body } = await request(
    accreditationChangesUrl(organisationId, applicationId),
    { headers: frontendAuthHeaders() }
  )
  if (statusCode !== 200) {
    throw new Error(
      `Failed to fetch accreditation changes for ${applicationId}: HTTP ${statusCode}`
    )
  }
  return body.json()
}

// Asks the backend to add a registered site to the in-progress change request
// and returns only the status code, so a spec can prove the server-side guard
// (AC09: 409 once the site is in a Submitted request) rather than just the UI
// hiding the link.
export async function addSiteToChangeRequest(
  organisationId,
  applicationId,
  siteId,
  changeType = 'add-overseas-site'
) {
  const { statusCode, body } = await request(
    accreditationChangesUrl(
      organisationId,
      applicationId,
      '/requests/current/sites'
    ),
    {
      method: 'POST',
      headers: { ...frontendAuthHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ siteId, changeType })
    }
  )
  await body.dump()
  return statusCode
}

// Asks the backend to change a site's answers in the in-progress change
// request, and returns the status code and the parsed body, so a spec can
// prove the server-side lock on fields already recorded on the ORS rather
// than just the UI offering no action for them.
export async function patchChangeRequestSite(
  organisationId,
  applicationId,
  siteId,
  answers
) {
  const { statusCode, body } = await request(
    accreditationChangesUrl(
      organisationId,
      applicationId,
      `/requests/current/sites/${siteId}`
    ),
    {
      method: 'PATCH',
      headers: { ...frontendAuthHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify(answers)
    }
  )
  return { statusCode, body: await body.json() }
}

// RA-935: takes a site's change back out of the in-progress change request
// (the last one out deletes the draft), so a spec that started one through the
// API leaves the request as it found it. Returns only the status code.
export async function removeChangeRequestSite(
  organisationId,
  applicationId,
  siteId
) {
  const { statusCode, body } = await request(
    accreditationChangesUrl(
      organisationId,
      applicationId,
      `/requests/current/sites/${siteId}`
    ),
    { method: 'DELETE', headers: frontendAuthHeaders() }
  )
  await body.dump()
  return statusCode
}

// RA-698: asks the backend to change a Queried item's answers, or one of its
// interim sites' (the item-keyed route, not the draft's), and returns the
// status code and the parsed body, so a spec can prove the server-side lock on
// the fields a query leaves closed, and on an item that is no longer Queried,
// rather than just the UI offering no way to change them.
export async function patchQueriedItem(
  organisationId,
  applicationId,
  itemId,
  answers,
  { interimSiteId } = {}
) {
  const path = interimSiteId
    ? `/items/${itemId}/interim-sites/${interimSiteId}/answers`
    : `/items/${itemId}/answers`
  const { statusCode, body } = await request(
    accreditationChangesUrl(organisationId, applicationId, path),
    {
      method: 'PATCH',
      headers: { ...frontendAuthHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify(answers)
    }
  )
  const text = await body.text()
  return { statusCode, body: text ? JSON.parse(text) : null }
}
