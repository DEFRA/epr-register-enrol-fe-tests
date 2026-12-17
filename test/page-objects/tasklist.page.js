import { Page } from 'page-objects/page'

class TaskListPage extends Page {
  open(appId) {
    return super.open(`/accreditation/task-list/${appId}`)
  }

  get PRNTagStatus() {
    return $('[data-testid="task-prns-tag"]')
  }

  get businessPlanStatus() {
    return $('[data-testid="task-business-plan-tag"]')
  }

  get SIPlanStatus() {
    return $('[data-testid="task-sampling-plan-tag"]')
  }

  // RA-926: outside a query the sites and their BES evidence are one task.
  get overseasSitesStatus() {
    return $('[data-testid="task-overseas-sites-bes-evidence-tag"]')
  }

  get besStatus() {
    return this.overseasSitesStatus
  }

  get PRNTonnageLink() {
    return $('[data-testid="task-prns-link"]')
  }

  get businessPlanLink() {
    return $('[data-testid="task-business-plan-link"]')
  }

  get SIPlanLink() {
    return $('[data-testid="task-sampling-plan-link"]')
  }

  get overseasSitesLink() {
    return $('[data-testid="task-overseas-sites-bes-evidence-link"]')
  }

  get continueButton() {
    return $('[data-testid="continue-button"]')
  }

  get backLink() {
    return $('[data-testid="back-link"]')
  }

  async assertAllTasksCompleted({ isExporter = false } = {}) {
    await expect(this.PRNTagStatus).toHaveText('Completed')
    await expect(this.businessPlanStatus).toHaveText('Completed')
    await expect(this.SIPlanStatus).toHaveText('Completed')
    if (isExporter) {
      await expect(this.overseasSitesStatus).toHaveText('Completed')
    }
  }

  async continueToSubmit() {
    await this.clickReliably(this.continueButton)
  }
}

export default new TaskListPage()
