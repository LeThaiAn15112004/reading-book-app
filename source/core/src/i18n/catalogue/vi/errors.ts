import type { AreaShape } from '../../types.js'
import type { en } from '../en/errors.js'

/** Area `errors` in Vietnamese (glossary: specs/012-app-ui-i18n/contracts/glossary.md; spec 024). */
export const vi = {
  inline: {
    message: 'Không hiển thị được phần này.',
    exhausted: 'Phần này vẫn chưa hiển thị được. Hãy về Thư viện hoặc khởi động lại ứng dụng.',
  },
  page: {
    title: 'Màn hình này gặp sự cố',
    body: 'Sách và ghi chú vẫn an toàn. Hãy thử lại, hoặc chuyển sang chỗ khác trong ứng dụng.',
    exhausted: 'Màn hình này vẫn chưa hiển thị được. Hãy về Thư viện, hoặc khởi động lại ứng dụng nếu còn lặp lại.',
    libraryBody: 'Sách và ghi chú vẫn an toàn. Hãy thử lại, hoặc khởi động lại ứng dụng nếu còn lặp lại.',
    savedLatest: 'Thay đổi mới nhất đã được lưu.',
    notSavedLatest: 'Không lưu được thay đổi mới nhất.',
  },
  startup: {
    title: 'Không khởi động được Readmate',
    body: 'Sách và ghi chú vẫn an toàn. Hãy thử lại; nếu vẫn lặp lại, hãy khởi động lại thiết bị.',
  },
  toast: {
    actionFailed: 'Thao tác chưa thực hiện được. Hãy thử lại, hoặc khởi động lại ứng dụng nếu vẫn lặp lại.',
  },
  minimal: {
    message: 'Đã có sự cố. Tải lại để tiếp tục.',
  },
  actions: {
    retry: 'Thử lại',
    back: 'Quay lại',
    library: 'Về Thư viện',
    reopenBook: 'Mở lại sách',
    restart: 'Khởi động lại ứng dụng',
    reload: 'Tải lại',
    close: 'Đóng',
  },
  details: {
    show: 'Chi tiết',
    hide: 'Ẩn chi tiết',
    code: 'Mã: {code}',
    time: 'Thời gian: {time}',
    copy: 'Sao chép',
    copied: 'Đã sao chép',
  },
} as const satisfies AreaShape<typeof en>
