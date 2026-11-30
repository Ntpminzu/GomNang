/** Danh mục nội bộ v1. Code dùng trong contract, không phải mã BIN ngân hàng. */
export const BANKS = [
  { code: 'VCB', name: 'Vietcombank' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'VTB', name: 'VietinBank' },
  { code: 'AGR', name: 'Agribank' },
  { code: 'TCB', name: 'Techcombank' },
  { code: 'MB', name: 'MB' },
  { code: 'ACB', name: 'ACB' },
  { code: 'VPB', name: 'VPBank' },
] as const

export function findBank(code: string) {
  return BANKS.find((bank) => bank.code === code)
}
