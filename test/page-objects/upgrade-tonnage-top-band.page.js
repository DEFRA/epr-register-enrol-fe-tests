import { Page } from 'page-objects/page'

// RA-497 (Figma 1:6563): where the Upgrade tonnage link goes for an
// accreditation already on the highest tonnage band
// (/manage/{org}/{reg}/{mat}/upgrade-tonnage/top-band).
class UpgradeTonnageTopBandPage extends Page {
  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get bandLabel() {
    return $('[data-testid="row-band-label"]')
  }

  get bandValue() {
    return $('[data-testid="row-band-value"]')
  }

  get noHigherBand() {
    return $('[data-testid="no-higher-band"]')
  }

  get contactRegulator() {
    return $('[data-testid="contact-regulator"]')
  }

  get returnHomeLink() {
    return $('[data-testid="return-home"]')
  }
}

export default new UpgradeTonnageTopBandPage()
