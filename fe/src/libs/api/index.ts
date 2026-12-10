import { isMockMode } from '../config/env.ts'
import type { ApiAdapter } from './contracts.ts'
import { httpApi } from './http/index.ts'
export * from './errors.ts'
export * from './demo.ts'
const mock: ApiAdapter = {
  listProjects: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listProjects(...args)),
  getProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getProject(...args)),
  listProvinces: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listProvinces(...args)),
  listProvinceWards: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listProvinceWards(...args)),
  createProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.createProject(...args)),
  updateProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.updateProject(...args)),
  deleteProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.deleteProject(...args)),
  getVerificationQueue: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getVerificationQueue(...args)),
  submitProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.submitProject(...args)),
  reviewProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.reviewProject(...args)),
  requestAiAssessment: (...args) => import('./mock/index.ts').then((m) => m.mockApi.requestAiAssessment(...args)),
  getVerificationProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getVerificationProject(...args)),
  getSubmissionHistory: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getSubmissionHistory(...args)),
  submitChangeRequest: (...args) => import('./mock/index.ts').then((m) => m.mockApi.submitChangeRequest(...args)),
  getChangeRequest: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getChangeRequest(...args)),
  listChangeRequests: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listChangeRequests(...args)),
  withdrawChangeRequest: (...args) => import('./mock/index.ts').then((m) => m.mockApi.withdrawChangeRequest(...args)),
  listPendingChangeRequests: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listPendingChangeRequests(...args)),
  reviewChangeRequest: (...args) => import('./mock/index.ts').then((m) => m.mockApi.reviewChangeRequest(...args)),
  submitMoney: (...args) => import('./mock/index.ts').then((m) => m.mockApi.submitMoney(...args)),
  resubmitMoney: (...args) => import('./mock/index.ts').then((m) => m.mockApi.resubmitMoney(...args)),
  getOwnerContributionProof: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getOwnerContributionProof(...args)),
  actOnMoney: (...args) => import('./mock/index.ts').then((m) => m.mockApi.actOnMoney(...args)),
  listProjectMoney: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listProjectMoney(...args)),
  listMyMoney: (...args) => import('./mock/index.ts').then((m) => m.mockApi.listMyMoney(...args)),
  getMoneyHistory: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getMoneyHistory(...args)),
  startProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.startProject(...args)),
  completeProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.completeProject(...args)),
  cancelProject: (...args) => import('./mock/index.ts').then((m) => m.mockApi.cancelProject(...args)),
  recordOwnContribution: (...args) => import('./mock/index.ts').then((m) => m.mockApi.recordOwnContribution(...args)),
  commitContribution: (...args) => import('./mock/index.ts').then((m) => m.mockApi.commitContribution(...args)),
  transitionContribution: (...args) => import('./mock/index.ts').then((m) => m.mockApi.transitionContribution(...args)),
  postUpdate: (...args) => import('./mock/index.ts').then((m) => m.mockApi.postUpdate(...args)),
  recordExpense: (...args) => import('./mock/index.ts').then((m) => m.mockApi.recordExpense(...args)),
  reviewExpense: (...args) => import('./mock/index.ts').then((m) => m.mockApi.reviewExpense(...args)),
  uploadReceipt: (...args) => import('./mock/index.ts').then((m) => m.mockApi.uploadReceipt(...args)),
  getFile: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getFile(...args)),
  getMyDashboard: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getMyDashboard(...args)),
  getProfile: (...args) => import('./mock/index.ts').then((m) => m.mockApi.getProfile(...args)),
  updateMyProfile: (...args) => import('./mock/index.ts').then((m) => m.mockApi.updateMyProfile(...args))
}
const api = isMockMode ? mock : httpApi
export const { listProvinces, listProvinceWards } = api
export const { listProjects, getProject, createProject, updateProject, deleteProject, getVerificationQueue, submitProject, reviewProject, requestAiAssessment, getVerificationProject, getSubmissionHistory, submitChangeRequest, getChangeRequest, listChangeRequests, withdrawChangeRequest, listPendingChangeRequests, reviewChangeRequest, submitMoney, resubmitMoney, getOwnerContributionProof, actOnMoney, listProjectMoney, listMyMoney, getMoneyHistory, startProject, completeProject, cancelProject, recordOwnContribution, commitContribution, transitionContribution, postUpdate, recordExpense, reviewExpense, uploadReceipt, getFile, getMyDashboard, getProfile, updateMyProfile } = api
export async function resetMockData() { if (isMockMode) (await import('./mock/index.ts')).resetMockData() }
