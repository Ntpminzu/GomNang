'use client'

import type { ProjectAddressInput } from '@gomnang/domain/project-address.ts'
import type { FieldErrors } from '@gomnang/domain/validate-project.ts'
import { listProvinces, listProvinceWards } from '@/libs/api/index.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'

type Props = {
  value: ProjectAddressInput
  errors: FieldErrors
  legacyLocation?: string
  onChange: (value: ProjectAddressInput) => void
}

export function ProjectAddressFields({ value, errors, legacyLocation, onChange }: Props) {
  const provinces = useLoad(listProvinces)
  const provinceId = 'address.provinceCode'
  const detailId = 'address.detail'

  return (
    <fieldset id="address" tabIndex={-1} className="min-w-0 space-y-3">
      <legend className="text-sm font-semibold">Địa điểm dự án</legend>
      {legacyLocation && <p className="break-words text-sm text-muted-foreground">Địa điểm đang lưu: {legacyLocation}. Hãy bổ sung thông tin theo danh mục hiện hành.</p>}
      {errors.address && <p role="alert" className="text-sm text-destructive">{errors.address}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id={provinceId} label="Tỉnh/thành phố" required error={errors[provinceId]} className="min-w-0">
          <NativeSelect
            {...a11yProps(provinceId, errors[provinceId])}
            aria-required
            className="h-11 w-full"
            value={value.provinceCode}
            disabled={provinces.state.status !== 'ok'}
            onChange={(event) => onChange({ ...value, provinceCode: event.target.value, wardCode: '' })}
          >
            <NativeSelectOption value="">{provinces.state.status === 'loading' ? 'Đang tải tỉnh/thành phố…' : 'Chọn tỉnh/thành phố'}</NativeSelectOption>
            {provinces.state.status === 'ok' && provinces.state.data.items.map((area) => (
              <NativeSelectOption key={area.code} value={area.code}>{area.name}</NativeSelectOption>
            ))}
          </NativeSelect>
          {provinces.state.status === 'error' && (
            <div>
              <ErrorAlert error={provinces.state.error} />
              <Button type="button" variant="outline" onClick={provinces.reload}>Tải lại tỉnh/thành phố</Button>
            </div>
          )}
        </Field>
        <WardSelect
          key={value.provinceCode}
          provinceCode={value.provinceCode}
          wardCode={value.wardCode}
          error={errors['address.wardCode']}
          onChange={(wardCode) => onChange({ ...value, wardCode })}
        />
      </div>
      <Field id={detailId} label="Địa chỉ chi tiết" required error={errors[detailId]} hint="Nhập số nhà, tên đường, thôn/ấp, tên trường hoặc điểm tập kết. Tối đa 200 ký tự.">
        <Input
          {...a11yProps(detailId, errors[detailId], true)}
          aria-required
          className="h-11 text-base"
          value={value.detail}
          onChange={(event) => onChange({ ...value, detail: event.target.value })}
          placeholder="Trường UTE, cổng chính"
        />
      </Field>
    </fieldset>
  )
}

/** Mỗi tỉnh có vòng tải riêng. Khi đổi tỉnh, useLoad bỏ kết quả của bộ chọn cũ. */
function WardSelect({ provinceCode, wardCode, error, onChange }: { provinceCode: string; wardCode: string; error?: string; onChange: (code: string) => void }) {
  const { state, reload } = useLoad((mode) => provinceCode ? listProvinceWards(provinceCode, mode) : Promise.resolve(null), [provinceCode])
  const id = 'address.wardCode'
  return (
    <Field id={id} label="Phường/xã/đặc khu" required error={error} className="min-w-0">
      <NativeSelect
        {...a11yProps(id, error)}
        aria-required
        className="h-11 w-full"
        disabled={!provinceCode || state.status !== 'ok'}
        value={wardCode}
        onChange={(event) => onChange(event.target.value)}
      >
        <NativeSelectOption value="">{!provinceCode ? 'Chọn tỉnh/thành phố trước' : state.status === 'loading' ? 'Đang tải phường/xã…' : 'Chọn phường/xã/đặc khu'}</NativeSelectOption>
        {state.status === 'ok' && state.data?.items.map((area) => (
          <NativeSelectOption key={area.code} value={area.code}>{area.name}</NativeSelectOption>
        ))}
      </NativeSelect>
      {state.status === 'error' && (
        <div>
          <ErrorAlert error={state.error} />
          <Button type="button" variant="outline" onClick={reload}>Tải lại phường/xã</Button>
        </div>
      )}
    </Field>
  )
}
