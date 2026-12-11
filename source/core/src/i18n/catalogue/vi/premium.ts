import type { AreaShape } from '../../types.js'
import type { en } from '../en/premium.js'

/** Area `premium` in Vietnamese (glossary: specs/012-app-ui-i18n/contracts/glossary.md; spec 025). */
export const vi = {
  section: {
    label: 'Premium',
    description: 'Không quảng cáo, thêm công cụ đọc',
  },
  hero: {
    title: 'Readmate Premium',
    lead: 'Đọc không quảng cáo, thêm công cụ cho người đọc nhiều',
  },
  benefits: {
    noAds: 'Không quảng cáo',
    translation: 'Dịch ngay trên máy',
    transcription: 'Chuyển sách nói thành chữ',
    pdfAdvancedTools: 'Typewriter, hình vẽ, vẽ tay và đính kèm PDF',
    readAloudExtras: 'Hẹn giờ tắt và đọc to tới 3×',
    miniPlayer: 'Cửa sổ nổi của sách nói',
    readingStats: 'Thống kê đọc và nhắc đọc',
  },
  plans: {
    groupAria: 'Chọn gói',
    yearly: 'Năm',
    monthly: 'Tháng',
    perYear: '{price} / năm',
    perMonth: '{price} / tháng',
    saving: 'Tiết kiệm {percent}%',
    cancelAnytime: 'Huỷ bất cứ lúc nào',
    loading: 'Đang tải giá…',
    unavailable: 'Hiện chưa lấy được giá.',
    retry: 'Thử lại',
  },
  cta: {
    subscribeYearly: 'Đăng ký gói Năm',
    subscribeMonthly: 'Đăng ký gói Tháng',
    working: 'Đang chờ store…',
    pending: 'Giao dịch đang chờ',
  },
  legal: {
    autoRenew: 'Tự gia hạn. Huỷ trong cài đặt tài khoản của store.',
    restore: 'Khôi phục giao dịch',
    terms: 'Điều khoản',
    privacy: 'Chính sách quyền riêng tư',
  },
  status: {
    premium: 'Premium đang hoạt động',
    grace: 'Premium vẫn hoạt động nhưng lần thanh toán gần nhất bị lỗi. Cập nhật cách thanh toán trong store.',
    pending: 'Giao dịch đang chờ. Premium bắt đầu khi store xác nhận.',
    renews: 'Gia hạn hoặc kết thúc ngày {date}',
    offline: 'Đang dùng kết quả kiểm tra trước đó — store sẽ được hỏi lại khi có mạng.',
    manage: 'Quản lý gói',
  },
  unavailable: {
    title: 'Không mua được ở bản này',
    body: 'Premium mua được ở bản Readmate trên App Store, Google Play hoặc Microsoft Store.',
  },
  notice: {
    purchased: 'Premium đã được kích hoạt.',
    pending: 'Giao dịch đang chờ. Premium bắt đầu khi store xác nhận.',
    restored: 'Đã khôi phục Premium.',
    nothingToRestore: 'Không tìm thấy giao dịch nào của tài khoản store này.',
    error: 'Store chưa hoàn tất được. Thử lại.',
    notAllowed: 'Thiết bị này đang tắt chức năng mua.',
    network: 'Không kết nối được store. Kiểm tra mạng rồi thử lại.',
  },
} as const satisfies AreaShape<typeof en>
