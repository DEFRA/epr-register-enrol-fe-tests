import { browser, expect, $ } from '@wdio/globals'
import { Page } from 'page-objects/page'
import OverseasReprocessingSitesPage from 'page-objects/overseas-reprocessing-sites.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'

// RA-470: shared "add a new overseas site via the wizard, submit, land back on
// select-overseas-sites with the success banner" walk, for tests that only
// need a freshly-added site to act on (e.g. as setup for a subsequent Remove
// or Change). Assumes the caller has already navigated to select-overseas-sites.
export async function addOverseasSiteViaWizard({
  siteName,
  addressLine1,
  townOrCity,
  country,
  coordinates,
  contactName,
  contactEmail,
  contactPhone,
  operationCode = 'R3',
  baselCodes = ['A1181'],
  repatriatedLoadsDescription,
  // RA-486: "Save and add interim site" is now always available on the CYA
  // page, independent of which recycling-operation codes were selected —
  // callers that need to reach the interim-site wizard set this instead of
  // taking the normal "Add this site" submit path.
  submitViaAddInterimSite = false
}) {
  await OverseasReprocessingSitesPage.addNewOrsButton.waitForDisplayed()
  await OverseasReprocessingSitesPage.addNewOrsButton.click()
  await expect(browser).toHaveUrl(expect.stringContaining('/site-name'))

  await AddOrsSiteNamePage.enterSiteName(siteName)
  await AddOrsSiteNamePage.continue()

  await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
  await AddOrsSiteLocationPage.enterLocation({
    addressLine1,
    townOrCity,
    country,
    coordinates
  })
  await AddOrsSiteLocationPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/site-contact-details')
  )
  await AddOrsSiteContactPage.enterContactDetails({
    name: contactName,
    email: contactEmail,
    phone: contactPhone
  })
  await AddOrsSiteContactPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/recycling-operation-details')
  )
  await AddOrsRecyclingOperationPage.selectOperationCode(operationCode)
  await AddOrsRecyclingOperationPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/basel-convention-and-oecd-code')
  )
  await AddOrsBaselCodesPage.enterCodes(baselCodes)
  await AddOrsBaselCodesPage.continue()

  await expect(browser).toHaveUrl(expect.stringContaining('/repatriated-loads'))
  await AddOrsRepatriatedLoadsPage.enterDescription(repatriatedLoadsDescription)
  await AddOrsRepatriatedLoadsPage.continue()

  await expect(browser).toHaveUrl(
    expect.stringContaining('/check-your-answers')
  )

  if (submitViaAddInterimSite) {
    await AddOrsCyaPage.saveAndAddInterimSite()
    return
  }

  await AddOrsCyaPage.submit()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/select-overseas-sites')
  )
  await expect(OverseasReprocessingSitesPage.successBanner).toBeDisplayed()
}

// The add-overseas-site wizard steps from the location on: location, contact
// details, conditions of export (steel and aluminium only), recycling
// operations, Basel/OECD codes and repatriated loads.
const MAX_STEPS_TO_CHECK_YOUR_ANSWERS = 6

// Whichever wizard step is open: only the base page's click and wait are used.
const wizardStep = new Page()

// From a wizard step reached through a check-your-answers Change link,
// continues from it and through each later step, keeping its saved answer,
// until back on check your answers, as an operator changing one answer does.
export async function continueWizardToCheckYourAnswers() {
  for (let step = 0; step < MAX_STEPS_TO_CHECK_YOUR_ANSWERS; step++) {
    const url = await browser.getUrl()
    if (url.includes('/check-your-answers')) {
      return
    }
    await wizardStep.clickReliably($('[data-testid="continue-button"]'))
    await wizardStep.waitToLeave(url)
  }
  await expect(browser).toHaveUrl(
    expect.stringContaining('/check-your-answers')
  )
}

// From select-overseas-sites, opens a saved site's check your answers and
// follows its location Change link to the site-location step.
export async function openSiteLocationToChange(siteId) {
  await OverseasReprocessingSitesPage.editSite(siteId)
  await expect(browser).toHaveUrl(
    expect.stringContaining('/check-your-answers')
  )
  await AddOrsCyaPage.changeLink('location').click()
  await expect(browser).toHaveUrl(expect.stringContaining('/site-location'))
}

// From a site being changed, on check your answers or a wizard step after a
// Change link, saves it and lands back on select-overseas-sites with the
// edit success banner.
export async function saveChangedSite() {
  await continueWizardToCheckYourAnswers()
  await AddOrsCyaPage.submit()
  await expect(browser).toHaveUrl(
    expect.stringContaining('/select-overseas-sites')
  )
  await expect(OverseasReprocessingSitesPage.editSuccessBanner).toBeDisplayed()
}
