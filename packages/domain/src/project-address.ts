import { getProvince, getWard } from './administrative-areas.ts'

export type ProjectAddressInput = { provinceCode: string; wardCode: string; detail: string }

export type ProjectAddressView = {
  provinceCode: string
  provinceName: string
  wardCode: string
  wardName: string
  detail: string | null
}

export type ProjectLocationSnapshot = { location: string; address: ProjectAddressView | null }

export const ADDRESS_DETAIL_MAX = 200
export const PROJECT_LOCATION_MAX = 300
export const PROVINCE_CODE = /^[0-9]{2}$/
export const WARD_CODE = /^[0-9]{5}$/

export function readProjectAddress(wardCode?: string | null, detail?: string | null): ProjectAddressView | null {
  const ward = wardCode ? getWard(wardCode) : undefined
  const province = ward ? getProvince(ward.provinceCode) : undefined
  if (!ward || !province) return null
  return { provinceCode: province.code, provinceName: province.name, wardCode: ward.code, wardName: ward.name, detail: detail ?? null }
}

export function normalizeProjectAddress(input: ProjectAddressInput):
  | { ok: true; location: string; address: ProjectAddressView }
  | { ok: false; errors: Record<string, string> } {
  const detail = input.detail.trim()
  const errors: Record<string, string> = {}
  const province = getProvince(input.provinceCode)
  const address = readProjectAddress(input.wardCode, detail)
  if (!province) errors['address.provinceCode'] = 'Tỉnh/thành phố không có trong danh mục.'
  if (!address || (province && address.provinceCode !== province.code))
    errors['address.wardCode'] = 'Phường/xã không thuộc tỉnh/thành phố đã chọn.'
  if (!detail || detail.length > ADDRESS_DETAIL_MAX)
    errors['address.detail'] = 'Địa chỉ chi tiết phải có từ 1 đến 200 ký tự.'
  if (Object.keys(errors).length || !address) return { ok: false, errors }
  const location = [detail, address.wardName, address.provinceName].join(', ')
  if (location.length > PROJECT_LOCATION_MAX)
    return { ok: false, errors: { 'address.detail': 'Địa chỉ đầy đủ tối đa 300 ký tự.' } }
  return { ok: true, location, address }
}

export function hasCompleteProjectAddress(address?: ProjectAddressView | null): boolean {
  return Boolean(address?.detail && normalizeProjectAddress({
    provinceCode: address.provinceCode, wardCode: address.wardCode, detail: address.detail,
  }).ok)
}
