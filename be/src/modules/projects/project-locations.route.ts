import { Router } from 'express'
import { ADMINISTRATIVE_AREA_VERSION, PROVINCES, getProvince, listWards } from '@gomnang/domain/administrative-areas.ts'
import { PROVINCE_CODE } from '@gomnang/domain/project-address.ts'
import { HttpError } from '../../common/errors/http-error.ts'

export function projectLocationRoutes() {
  const router = Router()
  router.get('/api/locations/provinces', (_req, res) => {
    res.json({ catalogVersion: ADMINISTRATIVE_AREA_VERSION, items: PROVINCES })
  })
  router.get('/api/locations/provinces/:provinceCode/wards', (req, res) => {
    const { provinceCode } = req.params
    if (!PROVINCE_CODE.test(provinceCode)) throw new HttpError(400, 'BAD_REQUEST', 'Mã tỉnh/thành phố phải có 2 chữ số.')
    if (!getProvince(provinceCode)) throw new HttpError(404, 'PROVINCE_NOT_FOUND', 'Không tìm thấy tỉnh/thành phố.')
    res.json({ catalogVersion: ADMINISTRATIVE_AREA_VERSION, items: listWards(provinceCode) })
  })
  return router
}
