import { browser, expect, $, $$ } from '@wdio/globals'
import ReexHomePage from 'page-objects/reex-home.page'
import ReexRegistrationPage from 'page-objects/reex-registration.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'
import AddOrsConditionsOfExportPage from 'page-objects/add-ors-conditions-of-export.page'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import { accreditationYear } from '../../config.js'
import { addInterimSite } from '../interim-site-journey.js'
import { addOverseasSiteWithInterimSite } from '../query-response-journey.js'
import { waitForPath } from '../wait-for-url.js'
import {
  handOffToRegisterEnrol,
  openRegisterEnrolPage
} from './register-enrol-sign-in.js'
import { seededOrganisation } from './seeded-organisation.js'
import { signInAsSeededOperator } from './sign-in.js'

// Steps the test-environment scenarios share, on the organisation seeded for
// the run: opening one particular registration's accreditation, and working
// through its overseas reprocessing sites.

// The application statuses a journey can still be driven to submission from.
// Submitted, Updated and Queried all mean somebody (a previous run, or a
// regulator) has moved the application past the point a journey starts from.
export const APPLICABLE_STATUSES = ['Not started', 'In progress']

const noCheck = async () => {}

/**
 * The seeded organisation's registrations of one waste processing type, in
 * the order a scenario should try them: `preferred` materials first, then the
 * rest by number of overseas sites, most first.
 *
 * @param {'reprocessor' | 'exporter'} wasteProcessingType
 * @param {string[]} [preferred]
 * @param {import('./seeded-organisation.js').SeededOrganisation} [organisation]
 *   the organisation, when not the one seeded for the run
 */
export function seededRegistrations(
  wasteProcessingType,
  preferred = [],
  organisation = seededOrganisation()
) {
  const rank = (registration) => {
    const index = preferred.indexOf(registration.material)
    return index === -1 ? preferred.length : index
  }
  return organisation.registrations
    .filter(
      (registration) => registration.wasteProcessingType === wasteProcessingType
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Object.keys(b.overseasSites).length -
          Object.keys(a.overseasSites).length
    )
}

/**
 * Signs in to the Re-Ex frontend as the seeded operator, opens one
 * registration from the home page and follows its hand-off into its
 * accreditation. Leaves the browser on the accreditation landing page.
 *
 * @param {import('./seeded-organisation.js').SeededRegistration} registration
 * @param {import('./seeded-organisation.js').SeededOrganisation} [organisation]
 *   the organisation it belongs to, when not the one seeded for the run
 * @returns {Promise<string | null>} the application's status there, or null
 *   when the registration offers no accreditation for accreditationYear
 */
export async function openSeededAccreditation(
  registration,
  organisation = seededOrganisation()
) {
  await signInAsSeededOperator(organisation)
  if (registration.wasteProcessingType === 'exporter') {
    await ReexHomePage.openExporting()
  } else {
    await ReexHomePage.openReprocessing()
  }

  const row = (await ReexHomePage.materialRows()).find((candidate) =>
    candidate.href?.includes(
      `/registrations/${registration.registrationNumber}/`
    )
  )
  if (!row) {
    throw new Error(
      `Registration ${registration.registrationNumber} is not on organisation ${organisation.orgId}'s home page`
    )
  }
  await ReexHomePage.openMaterial(row)

  if (
    await ReexRegistrationPage.applyForAccreditationLink(
      accreditationYear
    ).isExisting()
  ) {
    await handOffToRegisterEnrol(accreditationYear, organisation.email)
    return OperatorAccreditationPage.applicationStatus.getText()
  }

  // From Re-Ex's switch-over (REG_ACCRED_MANAGE_LINK_SHOW_FROM, 2026-01-01 on
  // test) the page offers a manage link instead, for any approved
  // registration. The landing page by organisation and registration number
  // only opens an application the register-enrol backend already holds (its
  // by-number lookup 404s a registration with none), so a new application is
  // opened by Re-Ex's ids, as the "apply for" link did.
  if (!(await ReexRegistrationPage.manageLink.isExisting())) {
    return null
  }
  const target = `${new URL(await ReexRegistrationPage.manageLink.getAttribute('href')).origin}/operator-accreditation/${organisation.id}/${registration.registrationId}/${registration.material}/${accreditationYear}`
  await openRegisterEnrolPage(target, organisation.email)
  await OperatorAccreditationPage.pageHeading.waitForDisplayed({
    timeout: 30000
  })
  return OperatorAccreditationPage.applicationStatus.getText()
}

/**
 * Opens the first of `registrations` whose accreditation can still be applied
 * for, and continues to its task list.
 *
 * @param {object[]} registrations
 * @param {object} [options]
 * @param {import('./seeded-organisation.js').SeededOrganisation} [options.organisation]
 *   the organisation they belong to, when not the one seeded for the run
 * @returns {Promise<{registration: object, applicationId: string}>}
 */
export async function startFirstApplicableAccreditation(
  registrations,
  { organisation } = {}
) {
  const skipped = []
  for (const registration of registrations) {
    const status = await openSeededAccreditation(registration, organisation)
    const name = `${registration.wasteProcessingType} ${registration.glassRecyclingProcess ?? registration.material}`
    if (!APPLICABLE_STATUSES.includes(status)) {
      skipped.push(
        `${name}: ${status ?? `no ${accreditationYear} hand-off link`}`
      )
      continue
    }

    await OperatorAccreditationPage.clickContinue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/task-list/')
    )
    const applicationId = (await browser.getUrl())
      .split('/accreditation/task-list/')[1]
      .split('?')[0]
    return { registration, applicationId }
  }

  throw new Error(
    `None of the organisation's registrations can be applied for in ${accreditationYear}:\n  ${skipped.join('\n  ')}`
  )
}

const frontendOrigin = async () => new URL(await browser.getUrl()).origin

async function openSelectOverseasSites(applicationId) {
  await browser.url(
    `${await frontendOrigin()}/accreditation/select-overseas-sites/${applicationId}`
  )
  await OverseasReprocessingSitesPage.pageHeading.waitForDisplayed()
}

async function testIdSuffixes(selector, prefix) {
  const ids = []
  for (const element of await $$(selector)) {
    ids.push((await element.getAttribute('data-testid')).slice(prefix.length))
  }
  return ids
}

// Submits the form the browser is on and waits for the next page to load.
async function continueFrom(page) {
  const from = await browser.getUrl()
  await page.continue()
  await page.waitToLeave(from)
}

/**
 * Adds every site the select-overseas-sites page lists as registered (but not
 * accredited) to the accreditation. "Add to application" opens the site in
 * the add-overseas-site wizard's check-your-answers page, and saving it there
 * is what adds it, so the details it is missing are filled in first. Leaves
 * the browser on the select-overseas-sites page.
 *
 * @param {string} applicationId
 * @param {object} [options]
 * @returns {Promise<string[]>} the ORS ids added
 */
export async function addRegisteredSitesToAccreditation(
  applicationId,
  { baselCode = 'B3011', checkPage = noCheck } = {}
) {
  await openSelectOverseasSites(applicationId)
  await checkPage('Select overseas sites')
  const prefix = 'add-button-registered-'
  const ids = await testIdSuffixes(`[data-testid^="${prefix}"]`, prefix)
  const links = []
  for (const id of ids) {
    links.push({
      id,
      href: await OverseasReprocessingSitesPage.addToAccreditationButton(
        id
      ).getAttribute('href')
    })
  }

  for (const { id, href } of links) {
    await browser.url(new URL(href, await frontendOrigin()).toString())
    await expect(browser).toHaveUrl(
      expect.stringContaining('/check-your-answers')
    )
    await completeSiteDetails(applicationId, id, { baselCode, checkPage })
  }

  await openSelectOverseasSites(applicationId)
  for (const { id } of links) {
    await expect(
      OverseasReprocessingSitesPage.addToAccreditationButton(id)
    ).not.toBeExisting()
  }
  return ids
}

/**
 * Fills in what an overseas site's check-your-answers page shows as missing
 * (contact, recycling operations, Basel codes, rejected loads), page by page,
 * and saves it. Starts and ends on that check-your-answers page's site list.
 */
async function completeSiteDetails(
  applicationId,
  orsId,
  { baselCode, checkPage }
) {
  const wizard = `${await frontendOrigin()}/accreditation/add-overseas-site/${applicationId}`
  const n = Number(orsId)
  const fill = async (path, pageName, page, enter) => {
    await browser.url(`${wizard}/${path}?from=check-your-answers`)
    await page.continueButton.waitForDisplayed()
    await checkPage(pageName)
    await enter()
    await continueFrom(page)
  }

  await fill(
    'site-contact-details',
    'Overseas site contact details',
    AddOrsSiteContactPage,
    () =>
      AddOrsSiteContactPage.enterContactDetails({
        name: 'Anna Becker',
        email: `ors${orsId}.contact@example.com`,
        phone: `+49 203 555 ${String(n).padStart(4, '0')}`
      })
  )
  await fill(
    'recycling-operation-details',
    'Overseas site recycling operations',
    AddOrsRecyclingOperationPage,
    async () => {
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.selectOperationCodes(['R12', 'R13'])
    }
  )
  await fill(
    'basel-convention-and-oecd-code',
    'Overseas site Basel codes',
    AddOrsBaselCodesPage,
    () => AddOrsBaselCodesPage.enterCodes([baselCode])
  )
  await fill(
    'repatriated-loads',
    'Overseas site repatriated loads',
    AddOrsRepatriatedLoadsPage,
    () =>
      AddOrsRepatriatedLoadsPage.enterDescription(
        'Rejected or returned loads are held in a segregated bay and repatriated to the UK exporter within 30 days.'
      )
  )

  await browser.url(`${wizard}/check-your-answers`)
  await AddOrsCyaPage.summaryList.waitForDisplayed()
  // Only asked for materials with export conditions to meet (aluminium and
  // steel).
  if (
    /Conditions of export\s*Not provided/.test(
      await AddOrsCyaPage.summaryList.getText()
    )
  ) {
    await fill(
      'conditions-of-export',
      'Overseas site conditions of export',
      AddOrsConditionsOfExportPage,
      () => AddOrsConditionsOfExportPage.selectYes()
    )
    await browser.url(`${wizard}/check-your-answers`)
    await AddOrsCyaPage.summaryList.waitForDisplayed()
  }
  // Some sites (e.g. those set up by hand on dev) have no coordinates.
  if (
    /Coordinates\s*Not provided/.test(await AddOrsCyaPage.summaryList.getText())
  ) {
    await fill(
      'site-location',
      'Overseas site location',
      AddOrsSiteLocationPage,
      () => AddOrsSiteLocationPage.coordinatesInput.setValue('51.4344, 6.7623')
    )
    await browser.url(`${wizard}/check-your-answers`)
    await AddOrsCyaPage.summaryList.waitForDisplayed()
  }
  await checkPage('Overseas site check your answers')
  await expect(AddOrsCyaPage.summaryList).not.toHaveText(
    expect.stringContaining('Not provided')
  )
  await AddOrsCyaPage.submit()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/accreditation/select-overseas-sites/')
  )
}

/**
 * Completes every site the select-overseas-sites page tags "Incomplete", in
 * whichever section it is listed, through its Change link. Leaves the browser
 * on that page with none left.
 *
 * @param {string} applicationId
 * @param {object} [options]
 * @returns {Promise<string[]>} the ORS ids completed
 */
export async function completeIncompleteOverseasSites(
  applicationId,
  { baselCode = 'B3011', checkPage = noCheck, section } = {}
) {
  // section: only that section's sites ('accredited-site', say), so a
  // registered site is never completed, which would add it to the application.
  const tagSelector = section
    ? `[data-testid^="${section}-incomplete-"]`
    : '[data-testid*="-incomplete-"]'
  const completed = []
  for (let pass = 0; pass < 3; pass++) {
    await openSelectOverseasSites(applicationId)
    const incomplete = []
    for (const tag of await $$(tagSelector)) {
      const testId = await tag.getAttribute('data-testid')
      const [prefix, id] = testId.split('-incomplete-')
      const edit = $(`[data-testid="${prefix}-row-${id}"] a[href*="/edit/"]`)
      incomplete.push({ id, href: await edit.getAttribute('href') })
    }
    if (!incomplete.length) {
      return completed
    }

    for (const { id, href } of incomplete) {
      await browser.url(new URL(href, await frontendOrigin()).toString())
      await expect(browser).toHaveUrl(
        expect.stringContaining('/check-your-answers')
      )
      await completeSiteDetails(applicationId, id, { baselCode, checkPage })
      completed.push(id)
    }
  }

  await openSelectOverseasSites(applicationId)
  const left = await $$('[data-testid*="-incomplete-"]')
  throw new Error(
    `${left.length} overseas site(s) still incomplete after three passes`
  )
}

// Interim site row ids under one overseas site's disclosure.
async function interimSiteIds(orsId) {
  const prefix = 'interim-site-row-'
  return testIdSuffixes(
    `[data-testid="interim-sites-disclosure-${orsId}"] [data-testid^="${prefix}"]`,
    prefix
  )
}

/**
 * From the select-overseas-sites page, adds a new overseas site with an
 * interim site, and then more interim sites until there are
 * `interimSiteCount` in all. Leaves the browser on that page.
 *
 * An overseas site offers "Add another interim site" (RA-603), so all of them
 * go on the new site.
 *
 * @returns {Promise<{orsId: string, interimSites: {orsId: string, interimSiteId: string, name: string}[]}>}
 *   the new site's ORS id, and every interim site added with its ORS and name
 */
export async function addNewSiteWithInterimSites(
  applicationId,
  { site, interimSite, interimSiteCount, checkPage = noCheck }
) {
  await openSelectOverseasSites(applicationId)
  const prefix = 'new-site-row-'
  const before = await testIdSuffixes(`[data-testid^="${prefix}"]`, prefix)

  // Every interim site is numbered, from 1, so no name is part of another's
  // and each can be looked for on its own.
  const interimSiteName = (n) => `${interimSite.name} ${n}`
  await addOverseasSiteWithInterimSite({
    site,
    interimSite: { ...interimSite, name: interimSiteName(1) }
  })
  await checkPage('Select overseas sites with interim site')

  const after = await testIdSuffixes(`[data-testid^="${prefix}"]`, prefix)
  const created = after.filter((id) => !before.includes(id))
  if (created.length !== 1) {
    throw new Error(
      `Expected one new overseas site, found [${created}] (before: [${before}])`
    )
  }
  const [orsId] = created
  await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsId)
  const interimSites = (await interimSiteIds(orsId)).map((interimSiteId) => ({
    orsId,
    interimSiteId,
    name: interimSiteName(1)
  }))
  expect(interimSites).toHaveLength(1)

  for (let n = 2; n <= interimSiteCount; n++) {
    await OverseasReprocessingSitesPage.addAnotherInterimSite(orsId)
    // addInterimSite's own address, a German one, for the second and later.
    const name = interimSiteName(n)
    await addInterimSite({ siteName: name, operationCodes: ['R12'] })

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(orsId)
    const ids = await interimSiteIds(orsId)
    const known = interimSites.map(({ interimSiteId }) => interimSiteId)
    const added = ids.filter((id) => !known.includes(id))
    expect(added).toHaveLength(1)
    interimSites.push({ orsId, interimSiteId: added[0], name })
  }

  return { orsId, interimSites }
}

/**
 * Waits STATUS_STEP_PAUSE_MS (0, so not at all, unless set) between status
 * changes, so each lands at a clearly different time: e.g. to rule out timing
 * when an interim site's statusHistory shows two changes at the same moment.
 *
 * @param {string} what what the pause comes after, for the log
 */
export async function pauseBetweenStatusChanges(what) {
  const ms = Number(process.env.STATUS_STEP_PAUSE_MS) || 0
  if (ms <= 0) {
    return
  }
  process.stdout.write(
    `Pausing ${Math.round(ms / 1000)}s ${what} (${new Date().toISOString()})\n`
  )
  // A deliberate gap in time, not a wait for the page: nothing to wait on.
  // The browser is asked for its URL every 15s meanwhile, so a long pause
  // never leaves the WebDriver session idle.
  const until = Date.now() + ms
  while (Date.now() < until) {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(15000, until - Date.now()))
    )
    await browser.getUrl()
  }
}

/**
 * The registration's "Manage registration and accreditation" page on
 * epr-register-enrol-frontend at `origin`, by the organisation's number, the
 * registration number and the material, as Re/Ex links to it (RA-739).
 *
 * @param {string} origin
 * @param {import('./seeded-organisation.js').SeededRegistration} registration
 * @param {import('./seeded-organisation.js').SeededOrganisation} [organisation]
 */
export const manageUrl = (
  origin,
  registration,
  organisation = seededOrganisation()
) =>
  `${origin}/manage/${organisation.orgId}/${registration.registrationNumber}/${registration.material}`

/**
 * RA-682, for the accreditation API's interim site status tests (RA-781): on
 * the registration's granted accreditation, asks in an "Update approved ORS"
 * request for one of an approved overseas site's interim sites to be removed
 * and another added in its place, and submits it. An update is never charged
 * for, so the declaration goes straight on to the confirmation. Leaves the
 * browser there.
 *
 * Approving the request withdraws the removed interim site, which the
 * accreditation keeps, and adds the other as a separate one: the "withdrawn"
 * and "replacement" histories (INTERIM_SITE_STATUSES).
 *
 * The /manage pages show the current year's accreditation: during 2026, on
 * test, a 2027 one only with the frontend's CURRENT_YEAR_OVERRIDE set to 2027
 * as well as inYearChangesEnabled on.
 *
 * @param {object} options
 * @param {string} options.origin epr-register-enrol-frontend's origin
 * @param {import('./seeded-organisation.js').SeededRegistration} options.registration
 * @param {import('./seeded-organisation.js').SeededOrganisation} [options.organisation]
 * @param {string} options.siteName the approved overseas site's name
 * @param {string} options.remove the name of its interim site to remove
 * @param {{name: string, country: string}} options.add the interim site to add
 * @returns {Promise<{overseasSitesUrl: string, siteId: number, updateUrl: string, submissionReference: string}>}
 *   the Manage overseas sites page, which a new frontend session has to open
 *   before the update details page, as that page reads the organisation from
 *   the session; the overseas site's id and its update details page; and the
 *   request's SUB reference
 */
export async function requestInterimSiteReplacement({
  origin,
  registration,
  organisation = seededOrganisation(),
  siteName,
  remove,
  add
}) {
  const overseasSitesUrl = `${manageUrl(origin, registration, organisation)}/overseas-sites`
  await openRegisterEnrolPage(overseasSitesUrl, organisation.email)
  await ManageOverseasSitesPage.table.waitForDisplayed({
    timeout: 30000,
    timeoutMsg:
      `${overseasSitesUrl} shows no overseas sites: are in-year changes ` +
      '(and, during 2026, the 2027 fallback) on?'
  })

  const siteId = await ManageOverseasSitesPage.siteIdNamed(siteName)
  if (siteId === undefined) {
    throw new Error(
      `${siteName} is not on ${overseasSitesUrl}, so it shows another ` +
        "accreditation than the one granted: is the frontend's 2027 " +
        'fallback (RA-858) on?'
    )
  }
  await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
    'Approved'
  )
  await ManageOverseasSitesPage.changeSite(siteId)
  const updateUrl = await waitForPath(`/update/${siteId}`)
  await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')

  const removed = await UpdateOverseasSitePage.interimKeyNamed(remove)
  if (!removed) {
    throw new Error(`${siteName} has no interim site named ${remove}`)
  }
  await UpdateOverseasSitePage.removeInterim(removed)
  await waitForPath(`/update/${siteId}`)
  await expect(UpdateOverseasSitePage.interimState(removed)).toHaveText(
    'To be removed'
  )

  await UpdateOverseasSitePage.newInterimSite({
    siteName: add.name,
    country: add.country,
    codes: ['R12']
  })
  await waitForPath(`/update/${siteId}`)
  // Throws when the added site is not listed.
  await UpdateOverseasSitePage.addedInterimKey(add.name)

  await UpdateOverseasSitePage.saveAndContinue()
  await waitForPath('/change-application')
  await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(1)
  await expect(AccreditationRequestsPage.chargeInset).not.toExist()
  await AccreditationRequestsPage.continue()
  await waitForPath('/declaration')
  await SubmitApplicationPage.submitApplication()
  // Reached once case management has accepted the request.
  await waitForPath('/submitted', { timeout: 60000 })
  await expect(UpdateOverseasSitePage.submittedReference).toHaveText(
    /^SUB-\d{4}-\d{4,}$/
  )
  const submissionReference = (
    await UpdateOverseasSitePage.submittedReference.getText()
  ).trim()
  return { overseasSitesUrl, siteId, updateUrl, submissionReference }
}

/**
 * From the select-overseas-sites page, gives every accredited site that has no
 * interim site one, through its check-your-answers page's "Save and add
 * interim site". Adds no overseas site and touches no registered one. Leaves
 * the browser on that page.
 *
 * @param {string} applicationId
 * @param {object} options
 * @param {(n: number, orsId: string) => string} options.name the interim
 *   site's name, from its number (from 1) and its overseas site
 * @returns {Promise<{orsId: string, interimSiteId: string, name: string}[]>}
 */
export async function addInterimSiteToEachAccreditedSite(
  applicationId,
  { name, checkPage = noCheck }
) {
  await openSelectOverseasSites(applicationId)
  const prefix = 'accredited-site-row-'
  const hosts = []
  for (const id of await testIdSuffixes(`[data-testid^="${prefix}"]`, prefix)) {
    if (
      !(await OverseasReprocessingSitesPage.interimSiteDisclosure(
        id
      ).isExisting())
    ) {
      hosts.push(id)
    }
  }

  const added = []
  for (const [i, host] of hosts.entries()) {
    const href =
      await OverseasReprocessingSitesPage.editAccreditedButton(
        host
      ).getAttribute('href')
    await browser.url(new URL(href, await frontendOrigin()).toString())
    await expect(browser).toHaveUrl(
      expect.stringContaining('/check-your-answers')
    )
    await AddOrsCyaPage.saveAndAddInterimSite()
    const siteName = name(i + 1, host)
    await addInterimSite({ siteName, operationCodes: ['R12'] })
    await checkPage('Select overseas sites with interim site')

    await OverseasReprocessingSitesPage.openInterimSiteDisclosure(host)
    const ids = await interimSiteIds(host)
    expect(ids).toHaveLength(1)
    added.push({ orsId: host, interimSiteId: ids[0], name: siteName })
  }
  return added
}
