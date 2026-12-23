import { z } from 'zod'
// các schema được dùng để validate input của các API chat
// message: câu hỏi chat, history: lịch sử chat trước đó (role + content)
//message dài tối đa 1000 ký tự, content tối đa 3000 ký tự, history tối đa 8 turn
export const chatMessage = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine(
    (text) => !/[\u0000\p{Surrogate}]/u.test(text),
    'Câu hỏi chứa ký tự không hợp lệ.'
  )
