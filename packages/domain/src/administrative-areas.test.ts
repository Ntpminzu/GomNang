import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { PROVINCES, WARDS, getProvince, getWard, resolveLegacyAddress, resolveSearchLocation } from './administrative-areas.ts'
import { FORMER_DISTRICTS, FORMER_PROVINCES } from './data/former-areas.ts'

test('administrative catalog has unique codes and a province for every ward', () => {
  assert.equal(PROVINCES.length, 34)
  assert.equal(WARDS.length, 3321)
  assert.equal(new Set(PROVINCES.map(({ code }) => code)).size, PROVINCES.length)
  assert.equal(new Set(WARDS.map(({ code }) => code)).size, WARDS.length)
  assert.ok(PROVINCES.every(({ code }) => /^[0-9]{2}$/.test(code)))
  assert.ok(WARDS.every(({ code, provinceCode }) => /^[0-9]{5}$/.test(code) && getProvince(provinceCode)))
  assert.ok(getProvince('01'))
  assert.ok(WARDS.some(({ code }) => code.startsWith('0') && getWard(code)))
  const data = JSON.stringify({ provinces: PROVINCES, wards: WARDS })
  assert.equal(createHash('sha256').update(data).digest('hex'), 'a0be4a1793d8f024e58f94918cce9ca471d7233719791e1cc47aa1f7aa7cf525')
  assert.equal(FORMER_DISTRICTS.length, 696)
  assert.equal(FORMER_PROVINCES.length, 63)
  assert.ok([...FORMER_DISTRICTS, ...FORMER_PROVINCES].every(([, code]) => getProvince(code)))
})

test('search resolves HCM variants and asks about old boundaries and duplicate wards', () => {
  for (const name of ['HCM', 'TP.HCM', 'Hồ Chí Minh', 'TP. Hồ Chí Minh']) {
    assert.deepEqual(resolveSearchLocation(name), { kind: 'province', provinceCode: '79' })
  }
  for (const name of ['Phường Linh Xuân, Hồ Chí Minh', 'P. Linh Xuân TP.HCM', 'Linh Xuân, HCM']) {
    assert.deepEqual(resolveSearchLocation(name), { kind: 'ward', provinceCode: '79', wardCode: '26800' })
  }
  for (const name of ['Gò Vấp', 'Thủ Đức', 'quận Gò Vấp cũ', 'phường Hòa Bình', 'Gò Vấp, HCM', 'Cầu Giấy', 'Bà Rịa']) {
    assert.equal(resolveSearchLocation(name).kind, 'clarification', name)
  }
  assert.equal(resolveSearchLocation('phường Gò Vấp').kind, 'ward')
})

test('legacy parsing distinguishes an administrative segment from a venue name', () => {
  assert.deepEqual(resolveLegacyAddress('Trường UTE, Phường Linh Xuân, TP.HCM'), {
    kind: 'ward_known', provinceCode: '79', wardCode: '26800', detail: 'Trường UTE',
  })
  assert.deepEqual(resolveLegacyAddress('Trường UTE, Phường Linh Xuân, TP. Thủ Đức, TP.HCM'), {
    kind: 'province_only', provinceCode: '79',
  })
  assert.deepEqual(resolveLegacyAddress('Phường Linh Xuân, TP.HCM'), {
    kind: 'ward_known', provinceCode: '79', wardCode: '26800', detail: null,
  })
  assert.deepEqual(resolveLegacyAddress('Quận Gò Vấp, TP.HCM'), { kind: 'province_only', provinceCode: '79' })
  assert.equal(resolveLegacyAddress('Trường UTE, Thủ Đức').kind, 'province_only')
  assert.equal(resolveLegacyAddress('Cơ sở HCM tình nguyện').kind, 'unknown')
  assert.equal(resolveLegacyAddress('Phường Linh Xuân, Hà Nội').kind, 'unknown')
  assert.equal(resolveLegacyAddress('Quận Gò Vấp, Hà Nội').kind, 'unknown')
  assert.equal(resolveLegacyAddress('Cơ sở, Quận Gò Vấp, Phường Cầu Giấy, Hà Nội').kind, 'unknown')
  assert.equal(resolveLegacyAddress('Trường UTE, Phường Linh Xuân, Quận 3, Phường Gò Vấp, TP.HCM').kind, 'unknown')
  assert.deepEqual(resolveLegacyAddress('Bệnh viện A, Quận Cầu Giấy'), { kind: 'province_only', provinceCode: '01' })
  assert.deepEqual(resolveLegacyAddress('Huyện Đồng Văn, tỉnh Hà Giang'), { kind: 'province_only', provinceCode: '08' })
  assert.equal(resolveLegacyAddress('Trường A, Hòa Bình').kind, 'unknown')
  assert.deepEqual(resolveLegacyAddress('Huyện Tân Phú'), { kind: 'province_only', provinceCode: '75' })
  assert.equal(resolveLegacyAddress('Tân Phú').kind, 'unknown')
  assert.deepEqual(resolveLegacyAddress('Tân Phú, Đồng Nai'), { kind: 'province_only', provinceCode: '75' })
})
