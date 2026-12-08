# EduNext Auto

Extension Chrome (Manifest V3) tự trả lời chatbot bài học trên EduNext THPT (FPT School) bằng Google Gemini.

## Tính năng
- Tự đọc câu hỏi của bot, hỏi Gemini, điền và nộp đáp án (đọc được cả câu có hình).
- Tự bấm "Bắt đầu học", "Bắt đầu bài tập" và khung "Làm rõ ý định".
- Tick chọn bài muốn làm; chạy nhiều bài, nhiều môn liên tiếp.
- Popup có hai thanh Lượt/Bài trừ dần, nhật ký, chẩn đoán, ảnh nền chỉnh được, cửa sổ lớn, hướng dẫn tích hợp.

## Cài đặt
1. Tải mã nguồn (Code > Download ZIP) và giải nén.
2. Mở `chrome://extensions`, bật **Chế độ nhà phát triển**.
3. Bấm **Tải tiện ích đã giải nén**, chọn thư mục vừa giải nén.
4. Lấy API key Gemini miễn phí tại https://aistudio.google.com/apikey, dán vào popup: **Cấu hình AI > Lưu cấu hình**.
5. Mở trang chat bài học EduNext, bấm **AUTO ANSWER**.

Key chỉ lưu trong `chrome.storage.local` của máy bạn và gửi thẳng tới Google. Mỗi người dùng key riêng.

## Giới hạn đã biết
- AI có thể trả lời sai.
- Gói Gemini miễn phí có giới hạn lượt (lỗi 429 = hết lượt).
- Câu đúng/sai (true/false) chưa điền được.
- Chưa kiểm chứng đầy đủ trên trang thật; giao diện EduNext đổi có thể làm tool đứng. Dùng nút Chẩn đoán và Lưu nhật ký khi báo lỗi.

## Lưu ý sử dụng
Nhà trường có thể không cho phép tự động trả lời bài học. Người dùng tự chịu trách nhiệm khi sử dụng.

Lịch sử cập nhật: xem [STATUS.md](STATUS.md).