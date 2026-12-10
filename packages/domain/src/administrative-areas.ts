import { fold } from './catalog.ts'
import { ADMINISTRATIVE_AREA_VERSION, PROVINCES, WARDS } from './data/administrative-areas.ts'
import { FORMER_DISTRICTS, FORMER_PROVINCES } from './data/former-areas.ts'

export { ADMINISTRATIVE_AREA_VERSION, PROVINCES, WARDS }

type Ward = (typeof WARDS)[number]

const provinceByCode = new Map(PROVINCES.map((province) => [province.code, province]))
const wardByCode = new Map(WARDS.map((ward) => [ward.code, ward]))
const wardsByProvince = new Map<string, Ward[]>()
const wardsByName = new Map<string, Ward[]>()
const provinceCodesByName = new Map<string, Set<string>>()
const formerProvinceCodesByName = new Map<string, Set<string>>()
const formerDistrictCodesByName = new Map<string, Set<string>>()
const key = (text: string) => fold(text).replace(/[^a-z0-9]+/g, ' ').trim()
const provincePrefix = /^(?:tinh|thanh pho|tp)\s+/
const wardPrefix = /^(phuong|p|xa|x|dac khu|dk)\s+/
const formerDistrictPrefix = /^(?:quan|q|huyen|h|thi xa|tx|thanh pho|tp)\s+/
const wardKind: Record<string, Ward['kind']> = { phuong: 'ward', p: 'ward', xa: 'commune', x: 'commune', 'dac khu': 'special_zone', dk: 'special_zone' }

for (const ward of WARDS) {
  const wardName = key(ward.name).replace(wardPrefix, '')
  for (const [index, indexKey] of [[wardsByProvince, ward.provinceCode], [wardsByName, wardName]] as const) {
    const entries = index.get(indexKey)
    if (entries) entries.push(ward)
    else index.set(indexKey, [ward])
  }
}

function registerName(index: Map<string, Set<string>>, name: string, code: string) {
  const codes = index.get(name)
  if (codes) codes.add(code)
  else index.set(name, new Set([code]))
}

function registerProvinces(index: Map<string, Set<string>>, provinces: readonly (readonly [string, string])[]) {
  for (const [name, code] of provinces) {
    const full = key(name)
    const short = full.replace(provincePrefix, '')
    registerName(index, full, code)
    registerName(index, short, code)
    if (full.startsWith('thanh pho ')) registerName(index, 'tp ' + short, code)
  }
}

registerProvinces(provinceCodesByName, PROVINCES.map(({ name, code }) => [name, code]))
registerProvinces(formerProvinceCodesByName, FORMER_PROVINCES)
for (const name of ['hcm', 'tphcm', 'tp hcm', 'thanh pho hcm', 'tp ho chi minh', 'sai gon']) {
  registerName(provinceCodesByName, name, '79')
}
for (const name of ['hn', 'tp hn', 'tphn']) registerName(provinceCodesByName, name, '01')

for (const [name, code] of FORMER_DISTRICTS) {
  const full = key(name)
  const short = full.replace(formerDistrictPrefix, '')
  registerName(formerDistrictCodesByName, full, code)
  if (!/^[0-9]+$/.test(short)) registerName(formerDistrictCodesByName, short, code)
}

export const getProvince = (code: string) => provinceByCode.get(code)
export const getWard = (code: string) => wardByCode.get(code)
export const listWards = (provinceCode: string): readonly Ward[] => wardsByProvince.get(provinceCode) ?? []

function matchingWards(name: string, provinceCode?: string) {
  const explicit = name.match(wardPrefix)?.[1]
  return (wardsByName.get(name.replace(wardPrefix, '')) ?? []).filter((ward) =>
    (!provinceCode || ward.provinceCode === provinceCode) && (!explicit || ward.kind === wardKind[explicit]))
}

const partsOf = (text: string) => text.split(/[,;\n]+/).map((raw) => ({ raw: raw.trim(), name: key(raw) }))
  .filter(({ name }) => name && name !== 'viet nam')

const formerDistrictCodes = (name: string) => [...(formerDistrictCodesByName.get(name
  .replace(/ cu$/, '').replace(/^q /, 'quan ').replace(/^h /, 'huyen ').replace(/^tp /, 'thanh pho ').replace(/^tx /, 'thi xa ')) ?? [])]
const legacyProvinceCodes = (name: string) => [...(provinceCodesByName.get(name) ?? formerProvinceCodesByName.get(name) ?? [])]
const currentProvinceNames = [...provinceCodesByName.keys()].sort((a, b) => b.length - a.length)
const single = (codes: readonly string[]) => codes.length === 1 ? codes[0] : undefined

function searchLocationParts(text: string) {
  const parts = partsOf(text).map(({ name }) => name)
  const [only] = parts
  if (parts.length !== 1 || provinceCodesByName.has(only)) return parts
  const suffix = currentProvinceNames.find((name) => only.endsWith(' ' + name))
  if (!suffix) return parts
  const locality = only.slice(0, -(suffix.length + 1))
  return matchingWards(locality).length || formerDistrictCodes(locality).length ? [locality, suffix] : parts
}

export type SearchLocation =
  | { kind: 'province'; provinceCode: string }
  | { kind: 'ward'; wardCode: string; provinceCode: string }
  | { kind: 'clarification'; message: string }

export function resolveSearchLocation(text: string): SearchLocation {
  const parts = searchLocationParts(text)
  const scope = parts.at(-1) ?? ''
  const provinceCode = single([...(provinceCodesByName.get(scope) ?? [])])
  if (parts.length === 1 && provinceCode) return { kind: 'province', provinceCode }
  const wardName = parts[0] ?? ''
  const former = [...formerDistrictCodes(wardName), ...(formerProvinceCodesByName.get(wardName) ?? [])]
  const explicitWard = wardPrefix.test(wardName)
  if (!explicitWard && former.length && (!provinceCode || former.includes(provinceCode))) {
    const candidateCodes = new Set([...former, ...matchingWards(wardName).map((ward) => ward.provinceCode)])
    const city = getProvince(provinceCode ?? single([...candidateCodes]) ?? '')
    return {
      kind: 'clarification',
      message: city
        ? 'Bạn muốn tìm ở phường/xã nào, hay trên toàn ' + city.name + '?'
        : 'Bạn muốn tìm ở phường/xã nào và thuộc tỉnh/thành phố nào?',
    }
  }
  const knownFormerDistrict = formerDistrictPrefix.test(parts[1] ?? '') && formerDistrictCodes(parts[1]).includes(provinceCode ?? '')
  if (parts.length === 1 || (provinceCode && (parts.length === 2 ||
    (parts.length === 3 && explicitWard && knownFormerDistrict)))) {
    const wards = matchingWards(wardName, provinceCode)
    if (wards.length === 1) return { kind: 'ward', wardCode: wards[0].code, provinceCode: wards[0].provinceCode }
  }
  return { kind: 'clarification', message: 'Bạn cho mình biết tên tỉnh/thành phố hoặc tên phường/xã kèm tỉnh/thành phố cần tìm nhé.' }
}

export type LegacyAddress =
  | { kind: 'ward_known'; provinceCode: string; wardCode: string; detail: string | null }
  | { kind: 'province_only'; provinceCode: string }
  | { kind: 'unknown'; reason: 'empty' | 'unrecognized' | 'ambiguous' | 'conflicting' }

export function resolveLegacyAddress(text: string): LegacyAddress {
  const parts = partsOf(text)
  const last = parts.at(-1)
  if (!last) return { kind: 'unknown', reason: 'empty' }
  const provinces = legacyProvinceCodes(last.name)
  if (provinces.length > 1) return { kind: 'unknown', reason: 'ambiguous' }

  const provinceCode = single(provinces)
  if (provinceCode && !provinceCodesByName.has(last.name) && !provincePrefix.test(last.name)) {
    const alternatives = [...formerDistrictCodes(last.name), ...matchingWards(last.name).map((ward) => ward.provinceCode)]
    const preceding = parts.at(-2)?.name ?? ''
    if (alternatives.some((code) => code !== provinceCode) &&
      !(formerDistrictPrefix.test(preceding) && single(formerDistrictCodes(preceding)) === provinceCode)) {
      return { kind: 'unknown', reason: 'ambiguous' }
    }
  }
  if (provinceCode && parts.slice(0, -1).some(({ name }) =>
    legacyProvinceCodes(name).length > 0 && !legacyProvinceCodes(name).includes(provinceCode))) {
    return { kind: 'unknown', reason: 'conflicting' }
  }
  let localityIndex = parts.length - (provinceCode ? 2 : 1)
  const formerSuffix = parts[localityIndex]
  const beforeFormerSuffix = parts[localityIndex - 1]
  let parent = provinceCode
  let hasFormerDistrictSuffix = false
  if (formerSuffix && beforeFormerSuffix && formerDistrictPrefix.test(formerSuffix.name) && wardPrefix.test(beforeFormerSuffix.name)) {
    const districts = formerDistrictCodes(formerSuffix.name)
    const districtProvince = provinceCode ? districts.find((code) => code === provinceCode) : single(districts)
    if (provinceCode && districts.length && !districtProvince) return { kind: 'unknown', reason: 'conflicting' }
    if (districtProvince) {
      parent ??= districtProvince
      localityIndex--
      hasFormerDistrictSuffix = true
    }
  }
  const locality = parts[localityIndex]
  const explicitWard = locality && wardPrefix.test(locality.name)
  const former = locality && !explicitWard ? formerDistrictCodes(locality.name) : []
  if (former.length && locality) {
    const explicitFormer = formerDistrictPrefix.test(locality.name)
    if (parent && explicitFormer && !former.includes(parent)) return { kind: 'unknown', reason: 'conflicting' }
    if (parent && former.includes(parent)) return { kind: 'province_only', provinceCode: parent }
    if (!parent) {
      const candidates = new Set([...former, ...matchingWards(locality.name).map((ward) => ward.provinceCode)])
      if (candidates.size === 1) return { kind: 'province_only', provinceCode: former[0] }
      return { kind: 'unknown', reason: 'ambiguous' }
    }
  }

  if (locality && (explicitWard || parent)) {
    if (parts.slice(0, localityIndex).some(({ name }) => wardPrefix.test(name) ||
      (formerDistrictPrefix.test(name) && formerDistrictCodes(name).length))) {
      return { kind: 'unknown', reason: 'conflicting' }
    }
    const all = matchingWards(locality.name)
    const withinProvince = parent ? all.filter((ward) => ward.provinceCode === parent) : all
    if (explicitWard && all.length && !withinProvince.length) return { kind: 'unknown', reason: 'conflicting' }
    // Tỉnh của quận/huyện cũ có thể xác định, nhưng phạm vi phường hiện tại cần chứng cứ riêng.
    if (withinProvince.length === 1 && !hasFormerDistrictSuffix) {
      const ward = withinProvince[0]
      return {
        kind: 'ward_known', provinceCode: ward.provinceCode, wardCode: ward.code,
        detail: parts.slice(0, localityIndex).map(({ raw }) => raw).join(', ') || null,
      }
    }
  }

  if (parent) return { kind: 'province_only', provinceCode: parent }
  return { kind: 'unknown', reason: explicitWard ? 'ambiguous' : 'unrecognized' }
}
