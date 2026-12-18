import { browser } from '@wdio/globals'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import AddOrsCyaPage from 'page-objects/add-ors-cya.page'

/**
 * RA-926: outside a query the evidence is managed from each site's
 * check-your-answers page. Starting on the site list, opens every site tagged
 * "Evidence needed" with Change, uploads `fileCount` files there, and saves
 * the site back to the list. Leaves the operator on the site list, ready to
 * continue. Fails if a site is still tagged after its evidence was saved.
 *
 * @param {string} filename
 * @param {{fileCount?: number}} [options]
 */
export async function uploadEvidenceForSitesNeedingIt(
  filename,
  { fileCount = 1 } = {}
) {
  let tags = await BesEvidencePage.evidenceNeededTags
  const maxSites = tags.length
  for (let done = 0; tags.length > 0; done++) {
    if (done >= maxSites) {
      throw new Error(
        `${tags.length} site(s) still need evidence after uploading for ${maxSites}`
      )
    }
    await BesEvidencePage.startUploadForFirstSiteNeedingIt()
    await BesEvidencePage.uploadFile(filename)
    for (let n = 1; n < fileCount; n++) {
      await BesEvidencePage.selectYes()
      await BesEvidencePage.uploadFile(filename)
    }
    await BesEvidencePage.selectNo()
    await BesEvidencePage.confirmEvidence()
    await AddOrsCyaPage.submit()
    await browser.waitUntil(
      async () =>
        (await browser.getUrl()).includes(
          '/accreditation/select-overseas-sites'
        ),
      {
        timeout: 10000,
        timeoutMsg: 'Did not return to the site list after saving the site'
      }
    )
    tags = await BesEvidencePage.evidenceNeededTags
  }
}
