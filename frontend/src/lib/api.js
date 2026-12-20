import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api',
  timeout: 120000,
})

/** Lấy thông báo lỗi thân thiện từ response của backend hoặc lỗi mạng. */
export function getErrorMessage(error, fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.') {
  const message = error?.response?.data?.message || error?.message
  if (!message) return fallback
  if (error?.code === 'ECONNABORTED' || /timeout/i.test(message)) {
    return 'Máy chủ phản hồi quá lâu. Vui lòng thử lại sau ít phút.'
  }
  if (!error?.response && /network/i.test(message)) {
    return 'Không kết nối được máy chủ. Kiểm tra backend có đang chạy không.'
  }
  return message
}

/** Base URL không kèm /api — dùng để mở file Excel tải về. */
export const apiBase = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api').replace('/api', '')

export default api
