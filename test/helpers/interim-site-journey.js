import { browser, expect, $$ } from '@wdio/globals'
import OperatorPage from 'page-objects/operator.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import TaskListPage from 'page-objects/tasklist.page'
import AddInterimSiteCountryPage from 'page-objects/add-interim-site-country.page'
import AddInterimSiteSiteNamePage from 'page-objects/add-interim-site-site-name.page'
import AddInterimSiteSiteLocationPage from 'page-objects/add-interim-site-site-location.page'
import AddInterimSiteSiteContactPage from 'page-objects/add-interim-site-site-contact.page'
import AddInterimSiteRecyclingOperationPage from 'page-objects/add-interim-site-recycling-operation.page'
import AddInterimSiteCyaPage from 'page-objects/add-interim-site-cya.page'
import { completePrnBusinessPlanSamplingPlan } from './accreditation-journey.js'
import { addOverseasSiteViaWizard } from './overseas-site-wizard.js'

/**
 * Every ORS that has at least one interim site renders exactly one
 * `<details data-testid="interim-sites-disclosure-{orsSiteId}">`. Reading that
 * set before and after the journey identifies the ORS this call created without
 * depending on its name, on which of the four `testIdPrefix` sections it lands
 * in, or on the page being otherwise empty.
 *
 * Scoped to `details` deliberately: the prefix also matches the summary span,
 * and matching both would double every id.
 */
async function interimDisclosureOrsIds() {
  const nodes = await $$('details[data-testid^="interim-sites-disclosure-"]')
  const ids = []
  for (const node of [...nodes]) {
    ids.push(
      (await node.getAttribute('data-testid')).replace(
        'interim-sites-disclosure-',
        ''
      )
    )
  }
  return ids
}

/**
 * Builds the state RA-603 starts from: an accreditation with one overseas
 * reprocessing site that already has one interim site.
 *
 * Lifted out of interim-site.e2e.js, which walks exactly this journey inline
 * before making its own assertions. RA-603's spec needs the same starting point
 * and nothing about how it got there, so it lives here rather than being typed
 * out twice. That spec could adopt this too; it has not been changed, to keep
 * this from touching six hundred lines of working assertions.
 *
 * Leaves the browser on the select-overseas-sites page.
 *
 * Returns the created ORS's own siteId as well as the ids of the accreditation
 * it belongs to. Callers need it: every test here shares one accreditation (the
 * fixed interim-site test org, resumed rather than recreated) and adds its own
 * ORS to it, so "the first ORS on the page" is some earlier test's, and a
 * page-wide interim-site-row query returns every test's rows at once. Assert
 * against this id, never against position.
 *
 * @returns {Promise<{organisationId: string, applicationId: string, orsSiteId: string}>}
 */
export async function createOrsWithInterimSite({
  orsName,
  interimSiteName,
  interimOperationCodes = ['R12']
}) {
  await OperatorPage.navigateToInterimSiteTestOrg()
  const landingUrl = await browser.getUrl()
  const [, organisationId] = new URL(landingUrl).pathname
    .split('/')
    .filter(Boolean)

  await OperatorAccreditationPage.clickContinue()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/accreditation/task-list/')
  )
  const applicationId = (await browser.getUrl())
    .split('/accreditation/task-list/')[1]
    .split('?')[0]

  await completePrnBusinessPlanSamplingPlan({ skipCompletedTasks: true })

  await TaskListPage.overseasSitesLink.click()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/accreditation/select-overseas-sites')
  )
  const orsIdsBefore = await interimDisclosureOrsIds()

  await addOverseasSiteViaWizard({
    siteName: orsName,
    addressLine1: 'Entkopplungsweg 1',
    townOrCity: 'Munich',
    country: 'Germany',
    coordinates: '48.1351, 11.5820',
    contactName: 'Test Contact',
    contactEmail: 'test@ra603.example.com',
    contactPhone: '+49 89 7654321',
    operationCode: 'R3',
    baselCodes: ['A1181'],
    repatriatedLoadsDescription:
      'Rejected loads are returned within 30 days at our expense via licensed courier.',
    submitViaAddInterimSite: true
  })

  await addInterimSite({
    siteName: interimSiteName,
    operationCodes: interimOperationCodes
  })

  // The ORS just built is the one whose disclosure was not there before. It has
  // exactly one now, because addInterimSite above gave it its first.
  const orsIdsAfter = await interimDisclosureOrsIds()
  const created = orsIdsAfter.filter((id) => !orsIdsBefore.includes(id))
  if (created.length !== 1) {
    throw new Error(
      `Expected exactly one new ORS disclosure, got ${created.length} ` +
        `(before: [${orsIdsBefore}], after: [${orsIdsAfter}]). ` +
        `Cannot identify the ORS this call created.`
    )
  }

  return { organisationId, applicationId, orsSiteId: created[0] }
}

/**
 * Walks the add-interim-site wizard from its first step to its CYA submit.
 *
 * Assumes the browser is already on /country — i.e. something has just entered
 * the wizard, either "Save and add interim site" on the ORS CYA page or
 * RA-603's "Add another interim site" link.
 *
 * Leaves the browser on the select-overseas-sites page.
 */
export async function addInterimSite({
  siteName,
  country = 'Germany',
  location = {
    addressLine1: 'Entkopplungsweg 2',
    townOrCity: 'Munich',
    stateOrRegion: 'Bavaria',
    postcode: '80331'
  },
  contact = {
    name: 'Interim Contact',
    email: 'interim@ra603.example.com',
    phone: '+49 89 7654322'
  },
  operationCodes = ['R12']
}) {
  await expect(browser).toHaveUrl(expect.stringContaining('/country'))
  await AddInterimSiteCountryPage.enterCountry(country)
  await AddInterimSiteCountryPage.continue()

  await expect(browser).toHaveUrl(expect.stringContaining('/site-name'))
  await AddInterimSiteSiteNamePage.enterSiteName(siteName)
  await AddInterimSiteSiteNamePage.continue()

  await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
  await AddInterimSiteSiteLocationPage.enterLocation(location)
  await AddInterimSiteSiteLocationPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/site-contact-details')
  )
  await AddInterimSiteSiteContactPage.enterContactDetails(contact)
  await AddInterimSiteSiteContactPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/recycling-operation-details')
  )
  for (const code of operationCodes) {
    await AddInterimSiteRecyclingOperationPage.selectOperationCode(code)
  }
  await AddInterimSiteRecyclingOperationPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/check-your-answers')
  )
  // The row, not value-recycling-operation: the deployed interim
  // check-your-answers page renders only row-recycling-operation, and the row
  // text carries the codes.
  await expect(AddInterimSiteCyaPage.recyclingOperationRow).toHaveText(
    expect.stringContaining(operationCodes.join(', '))
  )
  await AddInterimSiteCyaPage.submit()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/select-overseas-sites')
  )
}
