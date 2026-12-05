import type { AreaShape } from '../../types.js'
import type { en } from '../en/ads.js'

/** Area `ads` in Vietnamese (glossary: specs/012-app-ui-i18n/contracts/glossary.md; spec 023). */
export const vi = {
  privacyChoices: {
    title: 'Quyền riêng tư và lựa chọn quảng cáo',
    hint: 'Đổi cách quảng cáo dùng dữ liệu của thiết bị',
  },
} as const satisfies AreaShape<typeof en>
