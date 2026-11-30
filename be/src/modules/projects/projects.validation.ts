import type { ProjectInput } from '@gomnang/domain/types.ts'
import { validateProject } from '@gomnang/domain/validate-project.ts'
import { HttpError } from '../../common/errors/http-error.ts'
export function checkProjectRules(today: string, input: ProjectInput, coordinatorId: string) {
  const errors = validateProject(input, {
    today,
    coordinatorId,
  })
  if (Object.keys(errors).length > 0) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', errors)
  }
}
