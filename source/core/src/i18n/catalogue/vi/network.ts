import type { AreaShape } from '../../types.js'
import type { en } from '../en/network.js'

/** Area `network` in Vietnamese (glossary: specs/012-app-ui-i18n/contracts/glossary.md; spec 021 FR-016). */
export const vi = {
  url: {
    markLabel: 'Cần kết nối internet',
    markDetail: 'Sách sẽ được tải khi có mạng trở lại',
    dialogOffline:
      'Chưa thể tải sách lúc này — việc này cần kết nối internet — sách sẽ được thêm khi có mạng trở lại',
  },
  cloud: {
    entryLabel: 'Cần kết nối internet để xem tệp trên {provider}',
    entryDetail: 'Chọn lại khi có mạng trở lại',
    queuedShort: '{title} đã vào hàng đợi nhập',
    panel: {
      offlineList:
        'Chưa thể liệt kê tệp trên {provider} lúc này — việc này cần kết nối internet — danh sách sẽ hiện lại khi có mạng trở lại',
      staleList:
        'Danh sách này có thể đã cũ — làm mới cần kết nối internet — tệp thêm từ đây sẽ chờ có mạng',
      serverUnreachable:
        'Chưa thể liệt kê tệp trên {provider} lúc này — {provider} không phản hồi dù internet vẫn hoạt động — thử lại sau',
      linkDisabledLabel: 'Cần kết nối internet',
      linkDisabledDetail: 'Liên kết tài khoản khi có mạng trở lại',
      reassuranceShort: 'Sách trong thư viện vẫn mở bình thường',
    },
  },
  translate: {
    needsDownload:
      'Bản dịch {pair} cần tải về một lần — việc tải cần kết nối internet — thử lại khi có mạng trở lại',
    downloadStopped:
      'Việc tải bản dịch {pair} đã dừng — kết nối internet bị mất — thử lại khi có mạng trở lại',
    tryAgainOfflineShort: 'Dùng được lại khi có mạng trở lại',
  },
  speech: {
    needsDownload:
      'Chưa thể tải mô hình giọng nói lúc này — việc tải cần kết nối internet — tải về khi có mạng trở lại',
    downloadDisabledLabel: 'Cần kết nối internet',
    downloadStopped:
      'Việc tải mô hình giọng nói đã dừng — kết nối internet bị mất — thử lại khi có mạng trở lại',
  },
  queue: {
    waitingLabel: 'Đang chờ kết nối',
    waitingDetail: 'Tự bắt đầu khi có mạng trở lại',
    offlineAll: 'Việc tải đang tạm dừng — việc tải cần kết nối internet — sẽ tự tiếp tục khi có mạng trở lại',
    connectionDropped: 'Chưa thể thêm {name} — kết nối internet liên tục bị ngắt — thử lại hoặc gỡ khỏi danh sách',
    relinkProvider:
      'Chưa thể tải sách từ {provider} — tài khoản không còn được liên kết — liên kết lại tài khoản {provider}',
    serverUnreachable: 'Chưa thể tải {name} — máy chủ không phản hồi dù internet vẫn hoạt động — thử lại sau',
    reassuranceShort: 'Sách trong thư viện vẫn mở bình thường',
  },
  notice: {
    lost: {
      other: 'Chưa thể thêm {count} cuốn sách lúc này — kết nối internet bị mất — sách sẽ được thêm khi có mạng trở lại',
    },
    backShort: { other: 'Đã có mạng trở lại — đang thêm {count} cuốn sách' },
    closeLabel: 'Đóng thông báo',
  },
  opening: {
    backOnlineNoteShort: 'Có thể mở khi có mạng trở lại',
  },
} as const satisfies AreaShape<typeof en>
