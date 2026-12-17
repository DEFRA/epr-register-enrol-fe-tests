import { Page } from 'page-objects/page'

class QueryDeclarationPage extends Page {
  open(appId) {
    return super.open(`/accreditation/query-declaration/${appId}`)
  }

  get pageHeading() {
    return $('[data-testid="page-heading"]')
  }

  get fullNameInput() {
    return $('[data-testid="full-name-input"]')
  }

  get emailInput() {
    return $('[data-testid="email-input"]')
  }

  get roleInput() {
    return $('[data-testid="role-input"]')
  }

  get resubmitButton() {
    return $('[data-testid="resubmit-button"]')
  }

  get errorSummary() {
    return $('[data-testid="error-summary"]')
  }

  get fullNameError() {
    return $('[data-testid="full-name-error"]')
  }

  get roleError() {
    return $('[data-testid="role-error"]')
  }

  randomFullName() {
    const names = [
      'Priya Sharma',
      'Tom Baker',
      'Fatima Khan',
      'Liam Connor',
      'Sofia Rossi'
    ]
    return names[Math.floor(Math.random() * names.length)]
  }

  async fillDeclaration({ fullName, role } = {}) {
    await this.fullNameInput.waitForDisplayed()
    await this.fullNameInput.setValue(fullName ?? this.randomFullName())
    await this.roleInput.setValue(role ?? 'Compliance Officer')
  }

  async submitResubmission({ fullName, role } = {}) {
    await this.fillDeclaration({ fullName, role })
    await this.clickReliably(this.resubmitButton)
  }

  async clickResubmit() {
    await this.clickReliably(this.resubmitButton)
  }
}

export default new QueryDeclarationPage()
